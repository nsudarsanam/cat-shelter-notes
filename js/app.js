import { log, watchUsage, usageText } from './usage.js';
import * as db from './db.js';
import { h, uid, dateKey, fmtDate, fmtBytes, debounce, toast, copyText, autosize } from './util.js';
import { normAcr, hasText, noteText, blockText, visitText, OUTCOMES, clearOldVisitorDetails, withoutVisitorDetails, catBlocks, isEmptyBlock, catLabel, reportText, bestPhoto, stripHeader, reportOrder, sectionOf, buildAdoptionPost, visitMinutes, buildPost as buildPostText, previousNote as previousNoteIn, newShiftCatOrder, planPhotoExport } from './logic.js';
import { processImage, ocrCanvas } from './images.js';
import { readText, parseSheet } from './ocr.js';
import { transcribe, testKey, polishNotes, DEFAULT_MODEL } from './transcribe.js';

const BUILD = 'BUILD_ID'; // the deploy replaces this with the commit, so a screenshot shows which version ran
const VERSION = BUILD.startsWith('BUILD') ? 'dev' : BUILD;

const DEFAULT_PHRASES = [
  'Played with the wand toy', 'Played with the noodle', 'Gave dry treats', 'Gave wet food',
  'Brushed his/her fur', 'Sat with them for a bit', 'Cleaned the kennel', 'Eating well',
  'Friendly, came to the front', 'Shy, stayed in the back', 'Sneezing a bit', 'Eyes clear',
];

const S = { cats: new Map(), shifts: [], settings: { phrases: DEFAULT_PHRASES, people: [], keepWeeks: 0, geminiOn: false, geminiKey: '', geminiModel: '', clearVisitorDays: 0 }, curId: null };
const app = document.getElementById('app');
let urls = [];
const objURL = (b) => {
  const u = URL.createObjectURL(b);
  urls.push(u);
  return u;
};
const pending = new Set(); // debounced savers to flush when the app is backgrounded

// ---------- data helpers ----------
const sortShifts = () => S.shifts.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
const curShift = () => S.shifts.find((s) => s.id === S.curId) || S.shifts[0] || null;
const saveShift = (s) => db.put('shifts', s);
const saveCat = (c) => db.put('cats', c);
const nameOf = (b) => catLabel(S.cats.get(b.catId));

async function load() {
  const [cats, shifts, settings, cur] = await Promise.all([
    db.all('cats'), db.all('shifts'), db.getMeta('settings', {}), db.getMeta('cur', null),
  ]);
  S.cats = new Map(cats.map((c) => [c.id, c]));
  S.shifts = shifts;
  sortShifts();
  S.settings = { ...S.settings, ...settings };
  S.curId = cur;
  await pruneOldPhotos();
  for (const sh of clearOldVisitorDetails(S.shifts, Number(S.settings.clearVisitorDays) || 0, dateKey())) await saveShift(sh);
  // Sheet text read before headers were left out still starts with the date and name: tidy it.
  for (const sh of S.shifts) {
    let changed = false;
    for (const b of sh.blocks) {
      const clean = b.sheetText ? stripHeader(b.sheetText) : b.sheetText;
      if (clean !== b.sheetText) { b.sheetText = clean; changed = true; }
    }
    if (changed) await saveShift(sh);
  }
}

async function pruneOldPhotos() {
  const weeks = Number(S.settings.keepWeeks) || 0;
  if (!weeks) return;
  const cutoff = Date.now() - weeks * 7 * 864e5;
  for (const p of await db.all('photos')) {
    if (p.blob && p.createdAt < cutoff) await db.put('photos', { ...p, blob: null });
  }
}

async function startShift(date = dateKey()) {
  let s = S.shifts.find((x) => x.date === date);
  if (!s) {
    const ids = newShiftCatOrder(S.shifts[0], S.cats);
    s = {
      id: uid(), date, createdAt: Date.now(),
      blocks: ids.map((catId) => ({ id: uid(), type: 'cat', catId, text: '', flag: false })),
    };
    S.shifts.push(s);
    sortShifts();
    await saveShift(s);
  }
  S.curId = s.id;
  await db.setMeta('cur', s.id);
  return s;
}

const previousNote = (shift, catId) => previousNoteIn(S.shifts, shift, catId);

function findCat(acr, name) {
  const a = normAcr(acr);
  if (a) for (const c of S.cats.values()) if (normAcr(c.acr) === a) return { cat: c, how: 'acr' };
  const n = (name || '').trim().toLowerCase();
  if (n) for (const c of S.cats.values()) if (c.name.toLowerCase() === n) return { cat: c, how: 'name' };
  return null;
}

async function addToShift(shift, cat) {
  let b = shift.blocks.find((x) => x.type === 'cat' && x.catId === cat.id);
  if (!b) {
    b = { id: uid(), type: 'cat', catId: cat.id, text: '', flag: false };
    shift.blocks.push(b);
  }
  b.seen = true; // picked by hand or scanned: it belongs under "Seen today"
  await saveShift(shift);
  return b;
}

async function ensureCat({ name, acr, sex }) {
  const m = findCat(acr, name);
  let cat;
  if (m) {
    cat = m.cat;
    if (m.how === 'name' && normAcr(acr) && normAcr(cat.acr) !== normAcr(acr)) {
      if (cat.acr && !confirm(`There is already a cat named ${catLabel(cat)} with ACR ${cat.acr}. Is this the same cat?\n\nOK = same cat (update the ACR)\nCancel = a different cat`)) {
        cat = null;
      } else if (cat) cat.acr = normAcr(acr);
    }
    if (cat && cat.status === 'gone') {
      cat.status = 'active';
      toast(`${catLabel(cat)} is back`);
    }
  }
  if (cat && !cat.name && name.trim()) cat.name = name.trim();
  if (!cat) cat = { id: uid(), name: name.trim(), acr: normAcr(acr), status: 'active', createdAt: Date.now() };
  if (sex) cat.sex = sex;
  S.cats.set(cat.id, cat);
  await saveCat(cat);
  return cat;
}

async function addPhotos(files, { catId, shiftId, kind, library }) {
  for (const f of files) {
    const { full, thumb, score } = await processImage(f, kind === 'sheet' ? 1200 : kind === 'notes' ? 2000 : 1600);
    await db.put('photos', {
      id: uid(), catId, shiftId, kind, blob: full, thumb, score, createdAt: Date.now(), exported: false,
      ...(library ? { library: true } : {}), // when it was added says nothing about when it was taken
      ...(kind === 'notes' ? { status: 'waiting', error: '' } : {}),
    });
  }
}

function pickFiles({ capture, multiple }, cb) {
  const inp = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
  if (capture) inp.setAttribute('capture', 'environment');
  if (multiple) inp.multiple = true;
  inp.onchange = () => {
    const files = [...inp.files];
    inp.remove();
    if (files.length) cb(files);
  };
  document.body.append(inp);
  inp.click();
}

// ---------- handwriting transcription (optional, Gemini) ----------
let transcribing = false;
let transcribeAgain = false; // a photo arrived while another was being read
let retryAsked = false; // "Transcribe now" was tapped meanwhile
const queued = new Set(); // photos whose turn comes after the one being read
const toRead = (p, retryFailed) => p.kind === 'notes' && (['waiting', 'reading'].includes(p.status) || (retryFailed && p.status === 'failed'));
const notesChanged = () => document.dispatchEvent(new Event('notes-updated'));
const transcriptionReady = () => !!(S.settings.geminiOn && S.settings.geminiKey);

async function transcribeQueue({ retryFailed = false } = {}) {
  if (!transcriptionReady()) return;
  retryAsked ||= retryFailed;
  if (transcribing) {
    transcribeAgain = true;
    const behind = (await db.all('photos')).filter((p) => toRead(p, retryFailed) && p.status !== 'reading');
    if (!transcribing) return;
    for (const p of behind) queued.add(p.id);
    notesChanged();
    return;
  }
  transcribing = true;
  try {
    // Go round again if anything asked while this pass was running, even one that ended offline:
    // the connection may have come back in between. Offline with nothing new asking, it stops.
    do {
      transcribeAgain = false;
      const retry = retryAsked;
      retryAsked = false;
      await transcribeWaiting(retry);
    } while (transcribeAgain);
  } finally {
    transcribing = false;
    queued.clear();
    notesChanged();
  }
}

// Nothing may hang: opening a photo or waiting for an answer gives up after a while.
function within(promise) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Took too long')), window.READ_LIMIT_MS || 170_000); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function transcribeWaiting(retryFailed) {
  const todo = (await db.all('photos')).filter((p) => toRead(p, retryFailed));
  for (const p of todo) queued.add(p.id);
  for (const p of todo) {
    queued.delete(p.id);
    try {
      // Take our own copy before the record is updated (see db.js).
      p.blob = await within(db.inMemory(p.blob));
      p.thumb = await within(db.inMemory(p.thumb));
      if (!p.blob) throw new Error('no data');
    } catch {
      await db.put('photos', { ...p, blob: null, status: 'failed', error: `This photo can no longer be opened. Delete it and take it again. (version ${VERSION})` });
      notesChanged();
      continue;
    }
    await db.put('photos', { ...p, status: 'reading', error: '' });
    notesChanged();
    let step = 'starting';
    const began = Date.now();
    const took = () => Math.round((Date.now() - began) / 1000);
    const where = () => `(while ${step}, ${Math.round(p.blob.size / 1024)} KB photo, version ${VERSION})`;
    try {
      const text = await within(transcribe({ blob: p.blob, key: S.settings.geminiKey, model: S.settings.geminiModel || DEFAULT_MODEL, today: dateKey(), onStep: (s) => { step = s; } }));
      const sh = S.shifts.find((x) => x.id === p.shiftId);
      const b = sh?.blocks.find((x) => x.type === 'cat' && x.catId === p.catId);
      step = 'saving the text';
      if (b && text) {
        b.sheetText = b.sheetText?.trim() ? `${b.sheetText.trimEnd()}\n${text}` : text;
        await saveShift(sh);
      }
      await db.put('photos', { ...p, status: 'done', error: text ? '' : 'No handwriting found in this photo.' });
      log(`read ${text ? 'ok' : 'none'} ${took()}s`);
    } catch (e) {
      log(`read ${e.slow ? 'slow' : e.offline ? 'offline' : 'failed'} ${took()}s`);
      if (e.offline) {
        await db.put('photos', { ...p, status: 'waiting', error: e.slow ? `${e.message}. It will be tried again. ${where()}` : 'No connection. It will be read when you are back online.' });
        notesChanged();
        return;
      }
      await db.put('photos', { ...p, status: 'failed', error: `${e.message} ${where()}` });
    }
    notesChanged();
  }
}

// ---------- layout ----------
const nav = (hash) => (location.hash = hash);
const top = (title, back, right) =>
  h('div.top', {},
    back ? h('button.back', { onclick: () => (typeof back === 'string' ? nav(back) : history.back()) }, '‹ Back') : null,
    h('h1', {}, title), right);

function tabbar(route) {
  const tabs = [['#/', '🐾', 'Shift', ['home', 'cat', 'other', 'visit']], ['#/scan', '📷', 'Scan', ['scan']],
    ['#/review', '📋', 'Post', ['review']], ['#/cats', '😺', 'Cats', ['cats', 'catinfo']], ['#/settings', '⚙️', 'Settings', ['settings']]];
  return h('nav.tabbar', {}, tabs.map(([href, ic, label, rs]) =>
    h('a', { href, class: rs.includes(route) ? 'on' : '' }, h('span', {}, ic), label)));
}

function overlay(...kids) {
  const o = h('div.overlay', {}, ...kids);
  document.body.append(o);
  return o;
}

// One picture per cat for the lists. Thumbnails are never removed by clean-up, so it stays.
async function catPictures() {
  const byCat = new Map();
  for (const p of await db.all('photos')) byCat.set(p.catId, [...(byCat.get(p.catId) || []), p]);
  return (catId) => {
    const p = bestPhoto(byCat.get(catId) || [], S.cats.get(catId)?.photoId);
    return p ? h('img.avatar', {
      src: objURL(p.thumb), alt: '',
      onclick: (e) => { e.stopPropagation(); viewPhoto(p, () => render({ keepScroll: true })); },
    }) : null;
  };
}

async function viewPhoto(first, onChange) {
  // Every photo of this cat of the same sort, oldest first, so they can be swiped through.
  const all = (await db.byIndex('photos', 'catId', first.catId)).filter((x) => x.kind === first.kind).sort((a, c) => a.createdAt - c.createdAt);
  let at = Math.max(0, all.findIndex((x) => x.id === first.id));
  let p = all[at] || first;
  const o = overlay();
  const close = () => o.remove();
  const img = h('img', { alt: '', draggable: 'false' });
  const cleared = h('div.mute', {}, 'Full-size copy was cleared; showing thumbnail');
  const count = h('span');
  const prev = h('button.small', { 'aria-label': 'Previous photo', onclick: () => show(at - 1) }, '‹');
  const next = h('button.small', { 'aria-label': 'Next photo', onclick: () => show(at + 1) }, '›');
  const show = (i) => {
    if (i < 0 || i >= all.length) return;
    at = i;
    p = all[at];
    img.src = objURL(p.blob || p.thumb);
    cleared.hidden = !!p.blob;
    count.textContent = `${at + 1} of ${all.length} · ${fmtDate(dateKey(new Date(p.createdAt)), { month: 'short', day: 'numeric' })}`;
    prev.disabled = at === 0;
    next.disabled = at === all.length - 1;
  };
  let from = null;
  o.classList.add('viewer');
  o.onpointerdown = (e) => { from = e.target.closest('button') ? null : { x: e.clientX, y: e.clientY }; };
  o.onpointerup = (e) => {
    if (!from) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    from = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      log('swipe');
      show(at + (dx < 0 ? 1 : -1));
    }
  };
  o.append(
    img,
    cleared,
    all.length > 1 ? h('div.pager', {}, prev, count, next) : null,
    h('div.row', {},
      h('button.danger', {
        onclick: async () => {
          if (!confirm('Delete this photo?')) return;
          await db.del('photos', p.id);
          close();
          onChange?.();
        },
      }, 'Delete'),
      first.kind === 'cat' && S.cats.get(first.catId) ? h('button', {
        onclick: async () => {
          const c = S.cats.get(p.catId);
          c.photoId = p.id;
          await saveCat(c);
          close();
          toast('Set as this cat’s picture');
          onChange?.();
        },
      }, 'Use as cat’s picture') : null,
      h('button', { onclick: close }, 'Close')),
  );
  show(at);
}

// ---------- pages ----------
async function Home() {
  const sh = curShift();
  const page = h('div.page');
  if (!sh) {
    page.append(
      h('h1', {}, '🐾 Cat Notes'),
      h('p', {}, 'One place to write your Saturday notes, photos and visitors, then paste the whole report into the portal.'),
      h('button.primary.full', { onclick: async () => { await startShift(); render(); } }, 'Start today’s shift'),
    );
    return page;
  }
  const title = top(fmtDate(sh.date) + (S.shifts.length > 1 ? ' ▾' : ''));
  if (S.shifts.length > 1) {
    const sel = h('select', { 'aria-label': 'Choose a shift', onchange: async () => { S.curId = sel.value; await db.setMeta('cur', S.curId); render(); } },
      S.shifts.map((s) => h('option', { value: s.id, selected: s.id === sh.id }, fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))));
    title.classList.add('datepick');
    title.append(sel);
  }
  page.append(title);
  if (sh.date !== dateKey()) {
    page.append(h('div.banner', {},
      h('div', {}, `This shift is from ${fmtDate(sh.date)}.`),
      h('button.primary.small', { style: 'margin-top:8px', onclick: async () => { await startShift(); render(); } }, 'Start today’s shift')));
  }
  const cats = catBlocks(sh);
  const done = cats.filter(hasText).length;
  const photos = await db.byIndex('photos', 'shiftId', sh.id);
  const count = new Map();
  for (const p of photos) if (p.kind === 'cat') count.set(p.catId, (count.get(p.catId) || 0) + 1);
  const search = h('input', { type: 'search', placeholder: 'Find a cat: name or ACR number', 'aria-label': 'Find a cat', autocomplete: 'off', autocorrect: 'off' });
  const results = h('div.results');
  const list = h('div');
  page.append(
    h('div.searchbar', {}, search),
    results,
    list,
  );
  list.append(
    h('div.mute', {}, `${done} of ${cats.length} cats have notes`),
    h('div.bar', {}, h('i', { style: `width:${cats.length ? (done / cats.length) * 100 : 0}%` })),
    h('div.btns.quick', {},
      h('button.primary', { onclick: () => nav('#/scan') }, '📷 Scan'),
      h('button', { onclick: addOther }, '+ Note'),
      h('button', { onclick: addVisit }, '+ Visit')),
  );
  if (!sh.blocks.length) list.append(h('p.mute', {}, 'No cats yet. Scan a kennel sheet, or type a name above to add one.'));
  const picture = await catPictures();
  const card = (b) => {
    if (b.type === 'cat') {
      const c = S.cats.get(b.catId);
      return h('div.card.tap', { onclick: () => nav(`#/cat/${b.id}`) },
        h('div.row', {},
          picture(b.catId),
          h('div.grow', {}, h('span.name', {}, nameOf(b)),
            c?.name && c.acr ? h('span.mute', {}, ` · ACR ${c.acr}`) : null,
            c?.priority ? h('span.badge', {}, '★ priority') : null,
            b.flag ? h('span.badge.flag', {}, 'flag') : null,
            c?.status === 'gone' ? h('span.badge.gone', {}, c.adoptedOn ? 'adopted' : 'gone') : null,
            count.get(b.catId) ? h('span.badge', {}, `📷 ${count.get(b.catId)}`) : null),
          hasText(b) ? h('span.badge.done', {}, '✓') : null),
        hasText(b) ? h('div.preview', {}, noteText(b)) : h('div.mute', {}, 'No note yet'));
    } else if (b.type === 'visit') {
      return h('div.card.tap', { onclick: () => nav(`#/visit/${b.id}`) },
        h('div.name', {}, 'Adoption visit', b.outcome === 'adopted' ? h('span.badge.done', {}, 'adopted') : null),
        hasText(b) ? h('div.preview', {}, visitText(b, S.cats)) : h('div.mute', {}, 'Empty'));
    } else {
      return h('div.card.tap', { onclick: () => nav(`#/other/${b.id}`) },
        h('div.name', {}, 'Other note'),
        b.text ? h('div.preview', {}, b.text) : h('div.mute', {}, 'Empty'));
    }
  };

  // What you're working on comes first; the report keeps its own order.
  const worked = new Set(photos.filter((p) => p.kind !== 'sheet').map((p) => p.catId));
  const isSeen = (b) => b.type !== 'cat' || b.seen || b.flag || hasText(b) || worked.has(b.catId);
  const seen = sh.blocks.filter(isSeen);
  const others = sh.blocks.filter((b) => !isSeen(b));
  if (seen.length) list.append(h('h2', {}, 'Seen today'), ...seen.map(card));
  if (others.length) list.append(h('h2', {}, seen.length ? 'Other cats' : 'Cats'), ...others.map(card));

  search.oninput = () => {
    const q = search.value.trim();
    list.hidden = !!q;
    if (!q) return results.replaceChildren();
    const text = q.toLowerCase(), num = normAcr(q);
    const found = [...S.cats.values()]
      .filter((c) => catLabel(c).toLowerCase().includes(text) || (num && normAcr(c.acr).includes(num)))
      .sort((a, c) => (a.status === 'gone') - (c.status === 'gone') || catLabel(a).localeCompare(catLabel(c)));
    const exact = found.some((c) => c.name.toLowerCase() === text || (num && normAcr(c.acr) === num));
    results.replaceChildren(
      ...found.map((c) => h('div.card.tap', {
        onclick: async () => {
          if (c.status === 'gone') return nav(`#/catinfo/${c.id}`);
          const b = await addToShift(sh, c);
          nav(`#/cat/${b.id}`);
        },
      }, h('div.row', {}, picture(c.id), h('div.grow', {}, h('span.name', {}, catLabel(c)),
        c.name && c.acr ? h('span.mute', {}, ` · ACR ${c.acr}`) : null,
        c.status === 'gone' ? h('span.badge.gone', {}, 'gone') : null)))),
      exact ? null : h('button.full', { onclick: () => addCatManually(q) }, `+ Add new cat “${q}”`),
    );
  };
  return page;
}

async function addCatManually(query = '') {
  const sh = curShift();
  if (!sh) return;
  const isNumber = /^(acr)?[\s#:-]*\d+$/i.test(query);
  const typed = prompt('Cat’s name? (leave blank if it has none)', isNumber ? '' : query);
  if (typed === null) return;
  const name = typed.trim();
  const acr = prompt(name ? 'ACR number (optional)' : 'ACR number', isNumber ? query : '') || '';
  if (!name && !normAcr(acr)) {
    alert('Enter a name or an ACR number.');
    return;
  }
  const cat = await ensureCat({ name, acr });
  const b = await addToShift(sh, cat);
  nav(`#/cat/${b.id}`);
}

async function addVisit() {
  const sh = curShift();
  if (!sh) return;
  const b = { id: uid(), type: 'visit', name: '', contact: '', household: '', viewed: [], outcome: '', outcomeCatId: '', text: '' };
  sh.blocks.push(b);
  await saveShift(sh);
  nav(`#/visit/${b.id}`);
}

// Adopting a cat in a visit marks that cat gone; undoing the outcome brings it back.
async function syncAdoption(sh, b) {
  const want = b.outcome === 'adopted' && b.outcomeCatId ? b.outcomeCatId : null;
  if (b.adoptedCatId && b.adoptedCatId !== want) {
    const c = S.cats.get(b.adoptedCatId);
    if (c) {
      c.status = 'active';
      delete c.adoptedOn;
      await saveCat(c);
      await addToShift(sh, c);
    }
    b.adoptedCatId = null;
  }
  if (want && b.adoptedCatId !== want) {
    const c = S.cats.get(want);
    if (c) {
      c.status = 'gone';
      c.adoptedOn = sh.date;
      await saveCat(c);
      const cb = sh.blocks.find((x) => x.type === 'cat' && x.catId === c.id);
      if (cb && !hasText(cb)) sh.blocks = sh.blocks.filter((x) => x !== cb);
      b.adoptedCatId = want;
    }
  }
  await saveShift(sh);
}

async function VisitPage(blockId) {
  const sh = curShift();
  const b = sh?.blocks.find((x) => x.id === blockId && x.type === 'visit');
  if (!b) return h('div.page', {}, top('Not found', '#/'));
  b.viewed ||= [];
  const page = h('div.page');
  const preview = h('div.last');
  const refresh = () => preview.replaceChildren(h('b', {}, 'In the report'), visitText(b, S.cats));
  const saveNow = debounce(async () => { await saveShift(sh); pending.delete(saveNow); }, 300);
  const changed = () => { pending.add(saveNow); saveNow(); refresh(); };
  const textInput = (key, placeholder) => {
    const i = h('input', { type: 'text', value: b[key] || '', placeholder });
    i.oninput = () => { b[key] = i.value; changed(); };
    return i;
  };
  const household = textEditor(b, sh, { placeholder: 'Other pets, kids, home… (private)', field: 'household', rows: 2 });
  household.style.minHeight = '60px';
  const notes = textEditor(b, sh, { placeholder: 'Anything else for the report, for example “wants a quiet lap cat” or “follow up next week”', field: 'text', rows: 3 });
  notes.addEventListener('input', refresh);

  // cats they looked at
  const viewedBox = h('div');
  const chipBox = h('div.chips');
  const search = h('input', { type: 'text', placeholder: 'Search cats to add' });
  const outcomeBox = h('div');
  const catName = (id) => catLabel(S.cats.get(id));
  const drawViewed = () => viewedBox.replaceChildren(...b.viewed.map((v) => {
    const r = h('input', { type: 'text', value: v.reaction || '', placeholder: 'Reaction (e.g. loved her, cat was shy)' });
    r.oninput = () => { v.reaction = r.value; changed(); };
    return h('div.card', {}, h('div.row', {}, h('div.grow.name', {}, catName(v.catId)),
      h('button.small', { onclick: async () => {
        b.viewed = b.viewed.filter((x) => x !== v);
        if (b.outcomeCatId === v.catId) { b.outcomeCatId = ''; await syncAdoption(sh, b); }
        drawAll(); changed();
      } }, 'Remove')), r);
  }));
  const drawChips = () => {
    const q = search.value.trim().toLowerCase();
    const list = [...S.cats.values()].filter((c) => c.status !== 'gone' && !b.viewed.some((v) => v.catId === c.id) && (!q || catLabel(c).toLowerCase().includes(q)))
      .sort((a, c) => catLabel(a).localeCompare(catLabel(c)));
    chipBox.replaceChildren(...list.map((c) => h('button.chip', { onclick: () => { b.viewed.push({ catId: c.id, reaction: '' }); drawAll(); changed(); } }, `+ ${catLabel(c)}`)));
    if (!list.length) chipBox.append(h('span.mute', {}, 'No more cats to add'));
  };
  search.oninput = drawChips;
  const drawOutcome = () => {
    const needCat = b.outcome === 'adopted' || b.outcome === 'application';
    const pool = b.viewed.length ? b.viewed.map((v) => S.cats.get(v.catId)).filter(Boolean) : [...S.cats.values()].filter((c) => c.status !== 'gone');
    const sel = h('select', { onchange: async () => { b.outcomeCatId = sel.value; await syncAdoption(sh, b); drawOutcome(); changed(); } },
      h('option', { value: '' }, b.outcome === 'adopted' ? '— which cat was adopted? —' : '— which cat? (optional) —'),
      pool.map((c) => h('option', { value: c.id, selected: c.id === b.outcomeCatId }, catLabel(c))));
    outcomeBox.replaceChildren(
      h('div.chips', {}, Object.entries(OUTCOMES).map(([k, label]) => h('button.chip', {
        'data-outcome': k, style: b.outcome === k ? 'background:var(--accent);color:var(--accent-ink)' : '',
        onclick: async () => {
          b.outcome = b.outcome === k ? '' : k;
          if (!['adopted', 'application'].includes(b.outcome)) b.outcomeCatId = '';
          else if (!b.outcomeCatId && b.viewed.length === 1) b.outcomeCatId = b.viewed[0].catId;
          await syncAdoption(sh, b);
          drawOutcome(); changed();
        },
      }, label))),
      needCat ? sel : null);
  };
  const drawAll = () => { drawViewed(); drawChips(); drawOutcome(); };
  drawAll();
  refresh();

  page.append(
    top('Adoption visit', '#/'),
    preview,
    h('h2', {}, 'Cats they looked at'), viewedBox, search, chipBox,
    h('h2', {}, 'Outcome'), outcomeBox,
    h('label', {}, 'Notes for the report'), notes,
    h('h2', {}, '🔒 Private (never in the report or backups)'),
    h('label', {}, 'Visitor name'), textInput('name', 'Name'),
    h('label', {}, 'Phone or email'), textInput('contact', 'Contact'),
    h('label', {}, 'Household'), household,
    h('div.btns', {}, h('button.danger', {
      onclick: async () => {
        if (!confirm('Delete this visit?' + (b.adoptedCatId ? ' The adopted cat will be marked as back at the shelter.' : ''))) return;
        b.outcome = '';
        await syncAdoption(sh, b);
        sh.blocks = sh.blocks.filter((x) => x !== b);
        await saveShift(sh);
        nav('#/');
      },
    }, 'Delete visit')));
  return page;
}

async function addOther() {
  const sh = curShift();
  if (!sh) return;
  const b = { id: uid(), type: 'general', text: '' };
  sh.blocks.push(b);
  await saveShift(sh);
  nav(`#/other/${b.id}`);
}

function textEditor(block, shift, { placeholder, field = 'text', rows } = {}) {
  const ta = h('textarea', { placeholder, rows, 'data-field': field });
  ta.value = block[field] || '';
  const save = debounce(async () => { await saveShift(shift); pending.delete(save); }, 300);
  ta.addEventListener('input', () => {
    block[field] = ta.value;
    autosize(ta);
    pending.add(save);
    save();
  });
  ta._save = save;
  setTimeout(() => autosize(ta), 0);
  return ta;
}

function insertInto(ta, str) {
  const sep = ta.value && !/\s$/.test(ta.value) ? ' ' : '';
  ta.value += sep + str;
  ta.dispatchEvent(new Event('input'));
  ta.focus();
}

// Stays on the cat from shift to shift; priority cats get their own section in the report.
const priorityButton = (cat, small) => h('button', {
  class: (cat.priority ? 'primary' : '') + (small ? ' star' : ''),
  'aria-label': cat.priority ? 'Remove priority' : 'Mark as priority cat',
  onclick: async () => { cat.priority = !cat.priority; await saveCat(cat); render({ keepScroll: true }); },
}, small ? (cat.priority ? '★' : '☆') : cat.priority ? '★ Priority cat (tap to remove)' : '☆ Mark as priority cat');

let phrasesOpen = false; // stays as left while the app is open
// A past note, cut to three lines; tap to read the rest.
const NOTES_SHOWN = 3;
function shortNote(heading, text) {
  const box = h('div.last', { onclick: () => box.classList.toggle('open') }, h('b', {}, heading), h('div.text', {}, text));
  return box;
}

async function CatPage(blockId) {
  const sh = curShift();
  const b = sh?.blocks.find((x) => x.id === blockId);
  if (!b) return h('div.page', {}, top('Not found', '#/'));
  const cat = S.cats.get(b.catId);
  const page = h('div.page');
  const notesPhotos = (await db.byIndex('photos', 'shiftId', sh.id)).filter((p) => p.catId === cat.id && p.kind === 'notes').sort((a, c) => a.createdAt - c.createdAt);
  const showSheet = !!b.sheetText || notesPhotos.length > 0;
  const sheetText = showSheet ? textEditor(b, sh, { placeholder: 'Text read from your handwriting appears here. Fix anything it got wrong.', field: 'sheetText' }) : null;
  const note = textEditor(b, sh, { placeholder: showSheet ? 'Anything to add (typed or dictated)' : 'What did you do? How was the cat? Any physical issues?' });
  const prev = previousNote(sh, cat.id);
  const photoRow = h('div.photos');
  const loadPhotos = async () => {
    const ps = (await db.byIndex('photos', 'shiftId', sh.id)).filter((p) => p.catId === cat.id && p.kind === 'cat').sort((a, c) => a.createdAt - c.createdAt); // in the order taken
    photoRow.replaceChildren(...ps.map((p) => h('img', { src: objURL(p.thumb), onclick: () => viewPhoto(p, loadPhotos) })));
    if (!ps.length) photoRow.append(h('span.mute', {}, 'No photos yet'));
  };
  await loadPhotos();
  const addP = (capture) => pickFiles({ capture, multiple: !capture }, async (files) => {
    toast('Saving photo…');
    await addPhotos(files, { catId: cat.id, shiftId: sh.id, kind: 'cat', library: !capture });
    loadPhotos();
  });
  const addNotesPhoto = () => pickFiles({ capture: true }, async (files) => {
    toast('Saving photo…');
    await addPhotos(files, { catId: cat.id, shiftId: sh.id, kind: 'notes' });
    await render({ keepScroll: true });
    transcribeQueue();
  });
  const nameIn = h('input', { type: 'text', value: cat.name });
  const acrIn = h('input', { type: 'text', value: cat.acr, placeholder: 'ACR number' });
  // A cat needs a name or an ACR number; either one can be blank if the other is there.
  const retitle = () => { const t = page.querySelector('h1'); if (t) t.textContent = catLabel(cat); };
  nameIn.onchange = async () => {
    const v = nameIn.value.trim();
    if (!v && !cat.acr) { nameIn.value = cat.name; return; }
    cat.name = v;
    await saveCat(cat);
    retitle();
  };
  acrIn.onchange = async () => {
    const v = normAcr(acrIn.value);
    if (!v && !cat.name) { acrIn.value = cat.acr; return; }
    cat.acr = v;
    await saveCat(cat);
    retitle();
  };

  const chip = (label, text) => h('button.chip', { onclick: () => insertInto(note, text) }, label);
  const phrases = h('details.phrases', { open: phrasesOpen },
    h('summary', {}, '＋ Quick phrases'),
    h('div.chips', {}, S.settings.people.map((p) => chip(p, p))),
    h('div.chips', {}, S.settings.phrases.map((p) => chip(p, p.replace(/\.?$/, '.')))));
  phrases.ontoggle = () => { phrasesOpen = phrases.open; };

  const auto = visitMinutes({ ...b, minutes: null }, sh, await db.byIndex('photos', 'shiftId', sh.id));
  const minutesIn = h('input', { type: 'number', inputmode: 'numeric', min: 0, value: b.minutes ?? '', placeholder: auto ? `About ${auto} (from your photos)` : 'Not known yet' });
  minutesIn.onchange = async () => {
    b.minutes = minutesIn.value === '' ? null : Math.max(0, Math.round(Number(minutesIn.value)));
    await saveShift(sh);
  };
  const sexIn = sexSelect(cat.sex);
  sexIn.onchange = async () => { cat.sex = sexIn.value; await saveCat(cat); };

  page.classList.add('withbar');
  page.append(
    top(catLabel(cat), '#/', priorityButton(cat, true)),
    photoRow,
    prev ? shortNote(`Last time · ${fmtDate(prev.date, { month: 'short', day: 'numeric' })}`, prev.text) : null,
    notesPhotos.length ? h('div.photos', {}, notesPhotos.map((p) => h('div.nphoto', {},
      h('img', { src: objURL(p.thumb), onclick: () => viewPhoto(p, () => render({ keepScroll: true })) }),
      h('span.badge', { class: queued.has(p.id) ? 'badge' : p.status === 'failed' ? 'badge flag' : p.status === 'done' ? 'badge done' : 'badge' },
        queued.has(p.id) ? 'queued' : { waiting: 'waiting', reading: 'reading…', done: '✓ read', failed: 'failed' }[p.status] || p.status)))) : null,
    ...notesPhotos.filter((p) => p.error && !queued.has(p.id)).map((p) => h('div.mute', {}, p.error)),
    notesPhotos.length && !transcriptionReady() ? h('div.banner', {}, 'Reading handwriting is off. Turn it on in Settings (Handwriting) to have these photos turned into text.') : null,
    notesPhotos.some((p) => ['waiting', 'failed'].includes(p.status)) && transcriptionReady()
      ? h('button.small', { onclick: () => { toast(transcribing ? 'Queued' : 'Reading…'); transcribeQueue({ retryFailed: true }); } }, 'Transcribe now') : null,
    showSheet ? h('label', {}, 'From the sheet') : null, sheetText,
    showSheet ? h('label', {}, 'Extra notes') : null,
    h('div.notebox', {}, note),
    phrases,
    h('label', {}, 'Minutes with this cat'), minutesIn,
    // Always on screen, where the thumb is: taking the cat's photo comes first during a shift.
    h('div.actionbar', {},
      h('button.primary.shoot', { onclick: () => addP(true) }, '📷 Take photo'),
      h('button', { onclick: () => addNotesPhoto() }, '✍️ Notes')),
    h('div.btns', {}, h('button', { onclick: () => addP(false) }, 'From library')),
    h('div.btns', {}, h('button', {
      class: b.flag ? 'danger' : '',
      onclick: async () => { b.flag = !b.flag; await saveShift(sh); render({ keepScroll: true }); },
    }, b.flag ? '⚑ Flagged for staff (tap to clear)' : '⚐ Flag for staff')),
    h('label', {}, 'Name'), nameIn, h('label', {}, 'ACR number'), acrIn, h('label', {}, 'Sex'), sexIn,
    h('div.btns', {},
      h('button', { onclick: () => nav(`#/catinfo/${cat.id}`) }, 'History'),
      h('button.danger', {
        onclick: async () => {
          if (!confirm(`Mark ${catLabel(cat)} as gone (adopted or transferred)? They won’t be added to future shifts.`)) return;
          cat.status = 'gone';
          await saveCat(cat);
          if (!hasText(b)) { sh.blocks = sh.blocks.filter((x) => x !== b); await saveShift(sh); }
          nav('#/');
        },
      }, 'Mark gone'),
      h('button', {
        onclick: async () => {
          if (hasText(b) && !confirm('This removes the cat and its note from this shift. Continue?')) return;
          sh.blocks = sh.blocks.filter((x) => x !== b);
          await saveShift(sh);
          nav('#/');
        },
      }, 'Not here today')),
  );
  return page;
}

async function OtherPage(blockId) {
  const sh = curShift();
  const b = sh?.blocks.find((x) => x.id === blockId);
  if (!b) return h('div.page', {}, top('Not found', '#/'));
  const ta = textEditor(b, sh, { placeholder: 'Anything not about one cat: visitors, who you worked with, hand-offs for the next crew…' });
  return h('div.page', {},
    top('Other note', '#/'), ta,
    h('div.chips', {}, S.settings.people.map((p) => h('button.chip', { onclick: () => insertInto(ta, p) }, p))),
    h('div.btns', {}, h('button.danger', {
      onclick: async () => {
        if (b.text && !confirm('Delete this note?')) return;
        sh.blocks = sh.blocks.filter((x) => x !== b);
        await saveShift(sh);
        nav('#/');
      },
    }, 'Delete note')));
}

const sexSelect = (value) =>
  h('select', { 'data-field': 'sex' }, [['', 'Not known'], ['female', 'Female'], ['male', 'Male']].map(([v, label]) => h('option', { value: v, selected: v === (value || '') }, label)));

// Cats scanned before the sex was kept: read it once from the saved sheet, on the phone.
async function fillSexFromSheets() {
  for (const cat of [...S.cats.values()]) {
    if (cat.sex !== undefined || cat.sexChecked) continue;
    const sheet = (await db.byIndex('photos', 'catId', cat.id)).filter((p) => p.kind === 'sheet' && p.blob).sort((a, c) => c.createdAt - a.createdAt)[0];
    if (!sheet) continue;
    try {
      const { sex } = parseSheet(await readText(await ocrCanvas(await db.inMemory(sheet.blob))));
      if (cat.sex !== undefined) continue; // set by hand meanwhile
      if (sex) cat.sex = sex;
      cat.sexChecked = true;
      await saveCat(cat);
    } catch {
      return; // the reader isn't available; try again next time
    }
  }
}

async function ScanPage() {
  const sh = curShift();
  const page = h('div.page', {}, top('Scan kennel sheet'));
  if (!sh) return h('div.page', {}, top('Scan kennel sheet'), h('p', {}, 'Start today’s shift first.'), h('button.primary', { onclick: () => nav('#/') }, 'Go to shift'));
  const body = h('div');
  page.append(body);
  let sheetFile = null;

  const form = (parsed) => {
    const acr = h('input', { type: 'text', value: parsed.acr, placeholder: 'ACR number' });
    const name = h('input', { type: 'text', value: parsed.name, placeholder: 'Cat’s name' });
    const sex = sexSelect(parsed.sex);
    const status = h('div.mute');
    const refresh = () => {
      const m = findCat(acr.value, name.value);
      status.textContent = m ? `Known cat: ${catLabel(m.cat)}${m.cat.status === 'gone' ? ' (marked gone, will be reactivated)' : ''}` : 'New cat';
    };
    acr.oninput = name.oninput = refresh;
    refresh();
    const m0 = findCat(parsed.acr, parsed.name);
    if (m0 && !name.value) name.value = m0.cat.name;
    if (m0 && !sex.value) sex.value = m0.cat.sex || '';
    refresh();
    body.append(
      parsed.candidates?.length > 1 ? h('div.chips', {}, h('span.mute', {}, 'Other numbers found:'), parsed.candidates.slice(1).map((c) => h('button.chip', { onclick: () => { acr.value = c; refresh(); } }, c))) : null,
      h('label', {}, 'ACR number (check it matches the sheet)'), acr,
      h('label', {}, 'Name (leave blank if the cat has none)'), name, status,
      h('label', {}, 'Sex'), sex,
      h('div.btns', {},
        h('button.primary', {
          onclick: async () => {
            const found = findCat(acr.value, name.value);
            const nm = name.value.trim() || found?.cat.name;
            if (!nm && !normAcr(acr.value)) { alert('Please type a name or an ACR number.'); return; }
            const cat = await ensureCat({ name: nm || '', acr: acr.value, sex: sex.value });
            const b = await addToShift(sh, cat);
            if (sheetFile) await addPhotos([sheetFile], { catId: cat.id, shiftId: sh.id, kind: 'sheet' });
            nav(`#/cat/${b.id}`);
          },
        }, 'Use this cat'),
        h('button', { onclick: start }, 'Start over')));
  };

  const start = () => {
    sheetFile = null;
    body.replaceChildren(
      h('p.mute', {}, 'Point the camera at the kennel sheet so the ACR number is in focus. Reading happens on your phone and works offline.'),
      h('button.primary.full', {
        onclick: () => pickFiles({ capture: true }, async (files) => {
          sheetFile = files[0];
          const status = h('div', {}, 'Reading sheet…');
          body.replaceChildren(h('img.scanimg', { src: objURL(sheetFile) }), status);
          let parsed = { acr: '', name: '', candidates: [] };
          try {
            const canvas = await ocrCanvas(sheetFile);
            const text = await readText(canvas, (m) => { if (m.status) status.textContent = `${m.status}${m.progress ? ' ' + Math.round(m.progress * 100) + '%' : ''}`; });
            parsed = parseSheet(text);
            status.textContent = parsed.acr ? 'Found a number. Please check it.' : 'Couldn’t find an ACR number. Type it below.';
          } catch (e) {
            status.textContent = 'Couldn’t read the sheet (' + e.message + '). Type it below.';
          }
          form(parsed);
        }),
      }, '📷 Take photo of sheet'),
      h('button.full', { style: 'margin-top:10px', onclick: () => { body.replaceChildren(); form({ acr: '', name: '', sex: '', candidates: [] }); } }, 'Type it instead'));
  };
  start();
  return page;
}

const buildPost = (sh, photos) => buildPostText(sh, S.cats, photos);

async function ReviewPage() {
  const sh = curShift();
  if (!sh) return h('div.page', {}, top('Finish shift'), h('p', {}, 'No shift yet.'));
  const page = h('div.page', {}, top('Finish shift'));
  const included = reportOrder(sh.blocks, S.cats).filter(hasText);
  const skipped = catBlocks(sh).filter((b) => !hasText(b));
  const photos = (await db.byIndex('photos', 'shiftId', sh.id)).filter((p) => p.kind === 'cat');
  const withFull = photos.filter((p) => p.blob);
  const allPhotos = await db.all('photos');
  const notesWaiting = allPhotos.filter((p) => p.kind === 'notes' && p.shiftId === sh.id && ['waiting', 'reading', 'failed'].includes(p.status));
  const clearable = allPhotos.filter((p) => p.blob && (p.exported || (p.kind === 'notes' && p.status === 'done')));
  const post = buildPost(sh, allPhotos);
  const adoption = buildAdoptionPost(sh, S.cats);
  const flagged = catBlocks(sh).filter((b) => b.flag).map(nameOf);

  page.append(h('div.card', {},
    h('div', {}, `✓ ${catBlocks(sh).filter(hasText).length} cat notes · ${included.filter((b) => b.type === 'general').length} other notes · ${included.filter((b) => b.type === 'visit').length} visits`),
    h('div', {}, `${photos.length ? '✓' : '·'} ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'} (${withFull.length} ready to send)`),
    flagged.length ? h('div', { style: 'color:var(--warn)' }, `⚑ Flagged: ${flagged.join(', ')}`) : null,
    notesWaiting.length ? h('div', { style: 'color:var(--warn)' }, `✍️ ${notesWaiting.length} handwritten ${notesWaiting.length === 1 ? 'note is' : 'notes are'} not transcribed yet, so they are missing from the report.`) : null,
    notesWaiting.length && transcriptionReady() ? h('button.small', { style: 'margin-top:8px', onclick: async () => { toast('Reading…'); await transcribeQueue({ retryFailed: true }); render({ keepScroll: true }); } }, 'Transcribe now') : null,
    skipped.length ? h('div.mute', {}, `No note yet: ${skipped.map(nameOf).join(', ')}`) : null));

  const fleshable = included.filter((b) => b.type !== 'visit' || (b.text || '').trim() || (b.viewed || []).length);
  const fleshed = fleshable.filter((b) => b.polished && b.polishedFrom === blockText(b, S.cats));
  page.append(h('h2', {}, 'Flesh out my notes (optional)'));
  if (!transcriptionReady()) {
    page.append(h('p.mute', {}, 'To turn bullet points into full sentences, add your Gemini key and switch Gemini on in Settings.'));
  } else {
    const go = h('button.full', {
      disabled: !fleshable.length,
      onclick: async () => {
        go.disabled = true;
        go.textContent = 'Writing…';
        // Visitors' private details are never part of a block's report text.
        // The cat's sex, where known, so the writing says he or she correctly.
        const sexOf = (id) => S.cats.get(id)?.sex;
        const entries = fleshable.map((b) => {
          const known = (b.viewed || []).filter((v) => sexOf(v.catId)).map((v) => `${catLabel(S.cats.get(v.catId))}: ${sexOf(v.catId)}`);
          return {
            id: b.id,
            label: b.type === 'cat' ? nameOf(b) : b.type === 'visit' ? 'adoption visit' : 'general',
            ...(b.type === 'cat' && sexOf(b.catId) ? { sex: sexOf(b.catId) } : {}),
            ...(known.length ? { catSexes: known.join(', ') } : {}),
            text: blockText(b, S.cats),
          };
        });
        try {
          const out = await polishNotes({ entries, key: S.settings.geminiKey, model: S.settings.geminiModel || DEFAULT_MODEL, sample: S.settings.writingSample || '' });
          for (const b of fleshable) {
            if (!out.has(b.id)) continue;
            b.polished = out.get(b.id);
            b.polishedFrom = entries.find((e) => e.id === b.id).text;
          }
          await saveShift(sh);
          render({ keepScroll: true });
        } catch (e) {
          alert(e.offline ? 'No connection. Your own notes are still in the report.' : e.message);
          go.disabled = false;
          go.textContent = 'Flesh out my notes';
        }
      },
    }, fleshed.length ? 'Flesh out again' : 'Flesh out my notes');
    page.append(h('p.mute', {}, 'Sends this shift’s notes and cat names to Google’s Gemini (never visitors’ names or contacts). Check each one: it should say nothing you didn’t.'), go);
    for (const b of fleshed) {
      const ta = textEditor(b, sh, { field: 'polished' });
      ta.addEventListener('input', () => {
        const pre = page.querySelector('pre.out.shift'), visits = page.querySelector('pre.out.adoption');
        if (pre) pre.textContent = buildPost(sh, allPhotos);
        if (visits) visits.textContent = buildAdoptionPost(sh, S.cats);
      });
      page.append(h('div.card', {}, h('div.name', {}, b.type === 'cat' ? nameOf(b) : b.type === 'visit' ? 'Adoption visit' : 'Other note'),
        h('div.mute', {}, `Your notes: ${blockText(b, S.cats)}`), ta));
    }
    if (fleshed.length) page.append(h('button.small', {
      onclick: async () => {
        for (const b of fleshed) { delete b.polished; delete b.polishedFrom; }
        await saveShift(sh);
        render({ keepScroll: true });
      },
    }, 'Use my own words instead'));
  }

  page.append(h('h2', {}, 'Order'));
  included.forEach((b, i) => {
    const move = async (d) => {
      const a = sh.blocks.indexOf(b), o = sh.blocks.indexOf(included[i + d]);
      [sh.blocks[a], sh.blocks[o]] = [sh.blocks[o], sh.blocks[a]];
      await saveShift(sh);
      render({ keepScroll: true });
    };
    page.append(h('div.card.row', {},
      h('div.grow', {}, h('span.name', {}, b.type === 'cat' ? nameOf(b) : b.type === 'visit' ? 'Adoption visit' : 'Other note'), h('div.preview', {}, blockText(b, S.cats))),
      h('button.small', { disabled: !included[i - 1] || sectionOf(included[i - 1], S.cats) !== sectionOf(b, S.cats), onclick: () => move(-1) }, '▲'),
      h('button.small', { disabled: !included[i + 1] || sectionOf(included[i + 1], S.cats) !== sectionOf(b, S.cats), onclick: () => move(1) }, '▼')));
  });

  page.append(
    h('h2', {}, 'Step 1 · Paste the shift report'),
    post ? h('pre.out.shift', {}, post) : h('p.mute', {}, 'Nothing to copy yet. Write some notes first.'),
    h('button.primary.full', { disabled: !post, onclick: async () => toast((await copyText(buildPost(sh, allPhotos))) ? 'Shift report copied' : 'Copy failed, select the text and copy it') }, 'Copy shift report'),
    adoption ? [
      h('h2', {}, 'Adoption report (paste separately)'),
      h('pre.out.adoption', {}, adoption),
      h('button.primary.full', { onclick: async () => toast((await copyText(buildAdoptionPost(sh, S.cats))) ? 'Adoption report copied' : 'Copy failed, select the text and copy it') }, 'Copy adoption report'),
    ] : null,
    h('h2', {}, 'Step 2 · Send the photos'),
    h('p.mute', {}, 'Choose “Save to Files” in the share sheet, then pick that folder in the portal’s photo uploader. Files are numbered in the same order as the report. They never go to your Photos library.'),
    h('button.primary.full', { disabled: !withFull.length, onclick: () => exportPhotos(sh, included, withFull) }, `Send ${withFull.length} ${withFull.length === 1 ? 'photo' : 'photos'}`),
    h('h2', {}, 'Step 3 · Back up'),
    h('p.mute', {}, 'Your notes live only on this phone. Choose “Drive” in the share sheet to keep a copy in your Google Drive.'),
    h('button.full', { onclick: async () => { if (await exportBackup()) { toast('Backup saved'); render({ keepScroll: true }); } } }, 'Back up notes'),
    h('p.mute', {}, lastBackupText()),
    h('h2', {}, 'Step 4 · Clean up'),
    h('p.mute', {}, 'Removes the full-size copies of photos you already sent. Small thumbnails stay on each cat’s history.'),
    h('button.full', {
      disabled: !clearable.length,
      onclick: async () => {
        const list = clearable;
        if (!confirm(`Remove full-size copies of ${list.length} sent or transcribed photos?`)) return;
        for (const p of list) await db.put('photos', { ...p, blob: null });
        toast('Cleared');
        render({ keepScroll: true });
      },
    }, 'Clear sent photos'));
  return page;
}

const lastBackupText = () =>
  S.settings.lastBackup ? `Last backup: ${fmtDate(S.settings.lastBackup, { month: 'short', day: 'numeric' })}` : 'Never backed up';

// Returns false if the share sheet was closed without saving.
async function exportBackup() {
  const { geminiKey: _omit, ...safeSettings } = S.settings; // the key never goes into a backup
  const photos = await db.all('photos');
  const data = { version: 1, exportedAt: new Date().toISOString(), settings: safeSettings, cats: [...S.cats.values()], shifts: withoutVisitorDetails(S.shifts),
    photos: await Promise.all(photos.map(async (p) => ({ ...p, blob: null, thumb: p.thumb ? await blobToDataURL(p.thumb) : null }))) };
  const file = new File([JSON.stringify(data)], `catnotes-backup-${dateKey()}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else download(file.name, file);
  } catch (e) {
    if (e.name === 'AbortError') return false;
    download(file.name, file);
  }
  S.settings.lastBackup = dateKey();
  await db.setMeta('settings', S.settings);
  return true;
}

async function shareUsage() {
  const file = new File([usageText()], `catnotes-usage-${dateKey()}.txt`, { type: 'text/plain' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else download(file.name, file);
  } catch (e) { if (e.name !== 'AbortError') download(file.name, file); }
}

async function exportPhotos(sh, included, photos) {
  const plan = planPhotoExport({ ...sh, blocks: reportOrder(sh.blocks, S.cats) }, photos, S.cats);
  const files = plan.map(({ photo, filename }) => new File([photo.blob], filename, { type: 'image/jpeg' }));
  const sent = plan.map((x) => x.photo);
  try {
    if (navigator.canShare?.({ files })) await navigator.share({ files, title: `Shelter ${sh.date}` });
    else for (const f of files) { const a = h('a', { href: objURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); await new Promise((r) => setTimeout(r, 250)); }
  } catch (e) {
    if (e.name === 'AbortError') return;
    alert('Could not open the share sheet: ' + e.message);
    return;
  }
  if (confirm('Did the photos save OK? Tap OK to mark them as sent.')) {
    for (const p of sent) await db.put('photos', { ...p, exported: true });
    render({ keepScroll: true });
  }
}

async function CatsPage() {
  const page = h('div.page', {}, top('Cats'));
  const picture = await catPictures();
  const q = h('input', { type: 'text', placeholder: 'Search by name or ACR' });
  const list = h('div');
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    const cats = [...S.cats.values()].filter((c) => !s || catLabel(c).toLowerCase().includes(s) || normAcr(c.acr).includes(normAcr(s) || '~~')).sort((a, b) => catLabel(a).localeCompare(catLabel(b)));
    list.replaceChildren(...cats.map((c) => h('div.card.tap', { onclick: () => nav(`#/catinfo/${c.id}`) },
      h('div.row', {}, picture(c.id), h('div', {}, h('span.name', {}, catLabel(c)), c.name && c.acr ? h('span.mute', {}, ` · ACR ${c.acr}`) : null, c.status === 'gone' ? h('span.badge', {}, 'gone') : null)))));
    if (!cats.length) list.append(h('p.mute', {}, 'No cats found.'));
  };
  q.oninput = draw;
  draw();
  page.append(q, list);
  return page;
}

async function CatInfoPage(catId) {
  const cat = S.cats.get(catId);
  if (!cat) return h('div.page', {}, top('Not found', '#/cats'));
  const page = h('div.page', {}, top(catLabel(cat), '#/cats'));
  const sh = curShift();
  page.append(h('div.mute', {}, `${cat.acr ? 'ACR ' + cat.acr + ' · ' : ''}${cat.status === 'gone' ? (cat.adoptedOn ? 'Adopted ' + fmtDate(cat.adoptedOn, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Gone (adopted or transferred)') : 'Active'}`));
  const btns = h('div.btns');
  if (sh && cat.status !== 'gone' && !sh.blocks.some((b) => b.catId === cat.id)) {
    btns.append(h('button.primary', { onclick: async () => { const b = await addToShift(sh, cat); nav(`#/cat/${b.id}`); } }, 'Add to this shift'));
  }
  btns.append(h('button', {
    onclick: async () => { cat.status = cat.status === 'gone' ? 'active' : 'gone'; if (cat.status === 'active') delete cat.adoptedOn; await saveCat(cat); render({ keepScroll: true }); },
  }, cat.status === 'gone' ? 'Mark active' : 'Mark gone'));
  btns.append(priorityButton(cat));
  page.append(btns);

  const photos = (await db.byIndex('photos', 'catId', cat.id)).sort((a, b) => b.createdAt - a.createdAt);
  const sheets = photos.filter((p) => p.kind === 'sheet');
  if (sheets.length) page.append(h('h2', {}, 'Kennel sheet'), h('div.photos', {}, h('img', { src: objURL(sheets[0].blob || sheets[0].thumb), onclick: () => viewPhoto(sheets[0], () => render({ keepScroll: true })) })));
  const cp = photos.filter((p) => p.kind === 'cat');
  if (cp.length) page.append(h('h2', {}, 'Photos'), h('div.photos', {}, cp.map((p) => h('img', { src: objURL(p.thumb), onclick: () => viewPhoto(p, () => render({ keepScroll: true })) }))));
  page.append(h('h2', {}, 'Notes'));
  const notes = [];
  for (const s of S.shifts) {
    const b = s.blocks.find((x) => x.type === 'cat' && x.catId === cat.id && hasText(x));
    const m = b && visitMinutes(b, s, photos);
    if (b) notes.push(shortNote(fmtDate(s.date) + (m ? ` · about ${m} min` : ''), noteText(b)));
  }
  // Only the latest few show, so a long-stay cat's page doesn't grow without end.
  page.append(...notes.slice(0, NOTES_SHOWN));
  if (notes.length > NOTES_SHOWN) {
    const more = h('button.full', { onclick: () => more.replaceWith(...notes.slice(NOTES_SHOWN)) }, `Show ${notes.length - NOTES_SHOWN} older`);
    page.append(more);
  }
  if (!notes.length) page.append(h('p.mute', {}, 'No notes yet.'));
  return page;
}

function download(name, blob) {
  const a = h('a', { href: objURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

const blobToDataURL = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });

async function SettingsPage() {
  const page = h('div.page', {}, top('Settings'));
  const photos = await db.all('photos');
  const full = photos.filter((p) => p.blob);
  const bytes = photos.reduce((n, p) => n + (p.blob?.size || 0) + (p.thumb?.size || 0), 0);
  const persisted = (await navigator.storage?.persisted?.()) ? 'on' : 'off';

  const phrases = h('textarea', { rows: 6 });
  phrases.value = S.settings.phrases.join('\n');
  const people = h('textarea', { rows: 3, placeholder: 'Mary\nSanny\nElsa' });
  people.value = S.settings.people.join('\n');
  const weeks = h('input', { type: 'number', min: '0', value: String(S.settings.keepWeeks || 0) });
  const clearDays = h('input', { type: 'number', min: '0', value: String(S.settings.clearVisitorDays || 0) });
  const gOn = h('input', { type: 'checkbox', checked: !!S.settings.geminiOn, style: 'width:auto' });
  const gKey = h('input', { type: 'password', value: S.settings.geminiKey || '', placeholder: 'Paste your Gemini API key', autocomplete: 'off' });
  const gModel = h('input', { type: 'text', value: S.settings.geminiModel || '', placeholder: DEFAULT_MODEL });
  const sample = h('textarea', { placeholder: 'Paste one of your past posts, one you like the sound of', 'data-field': 'writingSample' });
  sample.value = S.settings.writingSample || '';
  const saveSettings = async () => {
    S.settings.writingSample = sample.value.trim();
    S.settings.phrases = phrases.value.split('\n').map((x) => x.trim()).filter(Boolean);
    S.settings.people = people.value.split('\n').map((x) => x.trim()).filter(Boolean);
    S.settings.keepWeeks = Number(weeks.value) || 0;
    S.settings.clearVisitorDays = Number(clearDays.value) || 0;
    S.settings.geminiOn = gOn.checked;
    S.settings.geminiKey = gKey.value.trim();
    S.settings.geminiModel = gModel.value.trim();
    await db.setMeta('settings', S.settings);
    toast('Saved');
    transcribeQueue();
  };
  [phrases, people, weeks, clearDays, gOn, gKey, gModel, sample].forEach((el) => (el.onchange = saveSettings));

  page.append(
    h('div.mute', {}, `App version: ${VERSION}`),
    h('h2', {}, 'Quick phrases'), h('div.mute', {}, 'One per line. They appear as tap-to-insert chips on each cat.'), phrases,
    h('h2', {}, 'People shortcuts'), h('div.mute', {}, 'Names of staff and volunteers you mention often.'), people,
    h('h2', {}, 'Visitor privacy'),
    h('label', {}, 'Clear visitors’ names and contact details after this many days (0 = never)'), clearDays,
    h('h2', {}, 'Handwriting (optional)'),
    h('p.mute', {}, 'Have Google’s Gemini turn the newest handwritten entry in a notes photo into text, and flesh out your bullet points on the Finish screen. Only those notes photos, and the notes you choose to flesh out, are sent to Google, using your own key from Google AI Studio. The key stays on this phone. Leave this off to keep everything on the phone.'),
    h('label.row', { style: 'color:var(--ink)' }, gOn, 'Use Gemini (read my handwriting, flesh out my notes)'),
    h('label', {}, 'Gemini API key'), gKey,
    h('label', {}, 'Model (leave blank for the default)'), gModel,
    h('label', {}, 'My writing style'), sample,
    h('p.mute', {}, '“Flesh out my notes” copies the voice of this post, not its facts. It is sent to Google with your notes, so leave out anything you would not want sent.'),
    h('div.btns', {}, h('button', {
      onclick: async () => {
        await saveSettings();
        if (!gKey.value.trim()) { alert('Paste your Gemini key first.'); return; }
        try {
          await testKey({ key: gKey.value.trim(), model: gModel.value.trim() || DEFAULT_MODEL });
          toast('Key works');
          // A working key does nothing until Gemini is switched on.
          if (!gOn.checked && confirm('Key works. Switch Gemini on now, so your notes photos get read?')) {
            gOn.checked = true;
            await saveSettings();
          }
        }
        catch (e) { alert(e.offline ? 'No connection right now.' : e.message); }
      },
    }, 'Test key')),
    h('h2', {}, 'Storage'),
    h('div.card', {},
      h('div', {}, `Photos: ${fmtBytes(bytes)} (${full.length} full-size, ${photos.length} total)`),
      h('div.mute', {}, `Keep-my-data protection: ${persisted}`)),
    h('label', {}, 'Auto-delete full-size photos after this many weeks (0 = never)'), weeks,
    h('h2', {}, 'Usage log'),
    h('p.mute', {}, 'Which screens and buttons you use, and when. No notes, names or numbers. It stays on this phone unless you share it.'),
    h('button.full', { onclick: shareUsage }, 'Share usage log'),
    h('h2', {}, 'Backup'),
    h('p.mute', {}, 'Notes, cats and photo thumbnails. Save the file to Google Drive after each shift, since the app holds your only copy.'), h('p.mute', {}, lastBackupText()),
    h('div.btns', {},
      h('button', { onclick: async () => { if (await exportBackup()) toast('Backup saved'); } }, 'Export backup'),
      h('button', {
        onclick: () => {
          const inp = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none' });
          inp.onchange = async () => {
            try {
              const d = JSON.parse(await inp.files[0].text());
              if (!confirm(`Restore ${d.cats.length} cats and ${d.shifts.length} shifts? Existing items with the same id are replaced.`)) return;
              for (const c of d.cats) await db.put('cats', c);
              for (const s of d.shifts) await db.put('shifts', s);
              for (const p of d.photos || []) await db.put('photos', { ...p, thumb: p.thumb ? await (await fetch(p.thumb)).blob() : null });
              if (d.settings) await db.setMeta('settings', { ...d.settings, geminiKey: S.settings.geminiKey || '' });
              await load();
              toast('Restored');
              render();
            } catch (e) { alert('That file could not be restored: ' + e.message); }
          };
          document.body.append(inp);
          inp.click();
        },
      }, 'Restore backup')));
  return page;
}

// ---------- router ----------
const routes = { visit: VisitPage, home: Home, cat: CatPage, other: OtherPage, scan: ScanPage, review: ReviewPage, cats: CatsPage, catinfo: CatInfoPage, settings: SettingsPage };
let lastHash = null;

// Tapping "+ Note" or "+ Visit" and leaving without entering anything keeps nothing.
async function dropEmptyBlocks(editingId) {
  for (const s of S.shifts) {
    const kept = s.blocks.filter((b) => b.id === editingId || !isEmptyBlock(b));
    if (kept.length === s.blocks.length) continue;
    s.blocks = kept;
    await saveShift(s);
  }
}

async function render({ keepScroll } = {}) {
  for (const f of pending) f.flush();
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  const [route, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const name = route || 'home';
  await dropEmptyBlocks(['other', 'visit'].includes(name) ? arg : null);
  const y = window.scrollY;
  let page;
  try {
    page = await (routes[name] || Home)(arg);
  } catch (e) {
    console.error(e);
    page = h('div.page', {}, h('p', {}, 'Something went wrong: ' + e.message));
  }
  app.replaceChildren(page, tabbar(routes[name] ? name : 'home'));
  const same = lastHash === location.hash;
  if (!same) log(`screen ${routes[name] ? name || 'home' : 'home'}`);
  lastHash = location.hash;
  window.scrollTo(0, keepScroll || same ? y : 0);
  document.body.dataset.rendered = location.hash; // lets tests wait until a screen is fully drawn
}

window.addEventListener('hashchange', () => render());
window.addEventListener('online', () => transcribeQueue());
document.addEventListener('visibilitychange', () => { if (!document.hidden) transcribeQueue(); });
document.addEventListener('notes-updated', () => {
  if (!/^#\/(cat|review)/.test(location.hash)) return;
  const typing = ['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName);
  if (typing) document.addEventListener('focusout', () => render({ keepScroll: true }), { once: true });
  else render({ keepScroll: true });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const f of pending) f.flush(); });
window.addEventListener('pagehide', () => { for (const f of pending) f.flush(); });

// iPhone home-screen apps can stay open for days: look for a new version each time the app comes
// to the front, and reload into it once it is ready (typed notes are saved on the way out).
function keepUpToDate() {
  if (!('serviceWorker' in navigator)) return;
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne) location.reload(); }, { once: true });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (!reg) return; // service workers blocked
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}

watchUsage();

(async () => {
  await load();
  navigator.storage?.persist?.();
  keepUpToDate();
  fillSexFromSheets();
  render();
  transcribeQueue();
})();
