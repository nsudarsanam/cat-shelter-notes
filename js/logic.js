// Pure logic (no DOM, no storage) so it can be unit-tested with `npm test`.

export const normAcr = (a) => (a || '').toUpperCase().replace(/^ACR/, '').replace(/[^A-Z0-9]/g, '');
/** A cat's note: the text read from the sheet, then the extra notes typed or dictated. */
// Kennel-sheet entries start with a date and the writer's name; neither belongs in the report.
const DATE = String.raw`\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?`;
const NAME = String.raw`\p{Lu}[\p{L}'’.]*`;
const WHO = `${NAME}(?: ${NAME})?`;
const HEADER = [
  // on its own line: "3/4", "3/4 Sam", "Sam - 3/4"
  new RegExp(`^(?:${DATE}(?:[ ,:–-]+${WHO})?|${WHO}[ ,:–-]+${DATE})[ ,:–-]*(?:\\n|$)`, 'u'),
  // in front of the words: "3/4 Sam: played", "Sam 3/4 - played"
  new RegExp(`^(?:${DATE}[ ,-]+${WHO}|${WHO}[ ,-]+${DATE}) ?[:–-] +`, 'u'),
];
export const stripHeader = (text) => HEADER.reduce((t, re) => t.replace(re, ''), (text || '').trim()).trim();

export const noteText = (b) => [stripHeader(b.sheetText), (b.text || '').trim()].filter(Boolean).join(' ');

export const OUTCOMES = { looking: 'Just looking', return: 'May come back', application: 'Application started', adopted: 'Adopted' };

const listJoin = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

/** The report paragraph for an adoption visit. Private details (name, contact, household) are never used. */
export function visitText(b, cats) {
  const nm = (id) => (cats.get(id) ? catLabel(cats.get(id)) : 'a cat');
  const viewed = (b.viewed || []).map((v) => `${nm(v.catId)}${(v.reaction || '').trim() ? ` (${v.reaction.trim()})` : ''}`);
  const out = [viewed.length ? `A PA came in and looked at ${listJoin(viewed)}.` : 'A PA came in.'];
  const cat = b.outcomeCatId ? nm(b.outcomeCatId) : '';
  if (b.outcome === 'looking') out.push('They were just looking.');
  if (b.outcome === 'return') out.push('They may come back.');
  if (b.outcome === 'application') out.push(`They started an application${cat ? ` for ${cat}` : ''}.`);
  if (b.outcome === 'adopted') out.push(cat ? `${cat} was adopted.` : 'They adopted a cat.');
  if ((b.text || '').trim()) out.push(b.text.trim());
  return out.join(' ');
}

/** What a block contributes to the report. */
export const blockText = (b, cats) => (b.type === 'visit' ? visitText(b, cats) : noteText(b));

export const hasText = (b) =>
  b.type === 'visit' ? !!((b.viewed || []).length || b.outcome || (b.text || '').trim()) : noteText(b).length > 0;
/** An "Other note" or visit with nothing typed or chosen. Cat blocks are never empty: they are the roster. */
export function isEmptyBlock(b) {
  if (b.type === 'cat') return false;
  const typed = [b.text, b.name, b.contact, b.household].some((t) => (t || '').trim());
  return !typed && !(b.viewed || []).length && !b.outcome;
}

/** What to call a cat: its name, or its ACR number when it has no name. */
export const catLabel = (cat) => cat?.name?.trim() || (cat?.acr ? `ACR ${cat.acr}` : 'Unknown cat');

/** The words a block puts in the report: the fleshed-out version if it still matches the notes, else the notes. */
export function reportText(b, cats) {
  const source = blockText(b, cats);
  return b.polished?.trim() && b.polishedFrom === source ? b.polished.trim() : source;
}

/** The photo that stands for a cat: the one the person chose, else the sharpest (newest if tied). */
export function bestPhoto(photos, chosenId) {
  const own = photos.filter((p) => p.kind === 'cat' && p.thumb);
  return own.find((p) => p.id === chosenId) || own.sort((a, b) => (b.score || 0) - (a.score || 0) || b.createdAt - a.createdAt)[0] || null;
}

export const catBlocks = (s) => s.blocks.filter((b) => b.type === 'cat');
export const safeName = (s) => s.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'cat';

/** The report pasted into the portal: "Name - note" paragraphs plus other notes, in order. */
/** Which part of the report a block belongs to. */
export const sectionOf = (b, cats) => (b.type === 'cat' && cats.get(b.catId)?.priority ? 'priority' : b.type);

/** Blocks in the order the report lists them: cats, adoption visits, priority cats, other notes. */
export function reportOrder(blocks, cats) {
  return ['cat', 'visit', 'priority', 'general'].flatMap((s) => blocks.filter((b) => sectionOf(b, cats) === s));
}

const LONGEST_VISIT = 180; // minutes; anything longer is a gap, not time with one cat

/**
 * Minutes spent with a cat, worked out from when things happened; null if it can't be told.
 * Starts at the first sheet scan or photo. Ends with the photo of the notes, taken on leaving the
 * cat (or the last photo). A notes photo taken after moving on to another cat doesn't count.
 */
export function visitMinutes(b, shift, photos) {
  if (b.minutes != null) return b.minutes || null; // typed in by hand
  const live = photos.filter((p) => p.shiftId === shift.id && !p.library);
  const mine = live.filter((p) => p.catId === b.catId);
  const seen = mine.filter((p) => p.kind !== 'notes').map((p) => p.createdAt);
  if (!seen.length) return null;
  const start = Math.min(...seen);
  let end = Math.max(...seen);
  for (const n of mine.filter((p) => p.kind === 'notes').sort((a, c) => a.createdAt - c.createdAt)) {
    const movedOn = live.some((p) => p.catId !== b.catId && p.createdAt > end && p.createdAt < n.createdAt);
    if (!movedOn && n.createdAt > end) end = n.createdAt;
  }
  const minutes = Math.round((end - start) / 60_000);
  return minutes >= 1 && minutes <= LONGEST_VISIT ? minutes : null;
}

/** The shift post, in the forum's BBCode: a bold name over each note, and bold section headings. */
export function buildPost(shift, cats, photos = []) {
  const included = shift.blocks.filter(hasText);
  const of = (s) => included.filter((b) => sectionOf(b, cats) === s);
  // Time only gets a mention for a long visit.
  const long = (b) => {
    const m = visitMinutes(b, shift, photos);
    return m >= 30 ? `\nWe spent about ${Math.round(m / 5) * 5} minutes together.` : '';
  };
  const entry = (b) => `[b]${catLabel(cats.get(b.catId))}[/b]\n${reportText(b, cats)}${long(b)}`;
  const other = of('general').map((b) => reportText(b, cats));
  return [
    ...of('cat').map(entry),
    ...(of('priority').length ? [`[b]Priority Cats[/b]\n${of('priority').map(entry).join('\n\n')}`] : []),
    ...(other.length ? [`[b]Other[/b]\n${other.join('\n\n')}`] : []),
  ].join('\n\n');
}

/** Adoption visits are posted on their own. */
export function buildAdoptionPost(shift, cats) {
  const visits = shift.blocks.filter((b) => b.type === 'visit' && hasText(b)).map((b) => reportText(b, cats));
  return visits.length ? `[b]Adoptions[/b]\n${visits.join('\n\n')}` : '';
}

/** Most recent earlier note for a cat, or null. `shifts` may be in any order. */
export function previousNote(shifts, shift, catId) {
  const older = shifts.filter((s) => s.date < shift.date).sort((a, b) => b.date.localeCompare(a.date));
  for (const s of older) {
    const b = s.blocks.find((x) => x.type === 'cat' && x.catId === catId && hasText(x));
    if (b) return { date: s.date, text: noteText(b) };
  }
  return null;
}

/** Cat ids for a new shift: last shift's order first, then any other active cats by name. */
export function newShiftCatOrder(prevShift, cats) {
  const active = [...cats.values()].filter((c) => c.status !== 'gone');
  const order = prevShift ? catBlocks(prevShift).map((b) => b.catId) : [];
  return [
    ...order.filter((id) => active.some((c) => c.id === id)),
    ...active.filter((c) => !order.includes(c.id)).sort((a, b) => catLabel(a).localeCompare(catLabel(b))).map((c) => c.id),
  ];
}

/**
 * File names for the photo hand-off, numbered in report order so the portal gallery
 * matches the post. Photos of cats without a note follow at the end.
 * Returns [{ photo, filename }].
 */
export function planPhotoExport(shift, photos, cats) {
  const out = [];
  const used = new Set();
  let n = 0;
  const pad = () => String(n).padStart(2, '0');
  const nameFor = (catId) => safeName(cats.get(catId) ? catLabel(cats.get(catId)) : 'cat');
  for (const b of shift.blocks.filter((x) => x.type === 'cat' && hasText(x))) {
    const ps = photos.filter((p) => p.catId === b.catId).sort((a, c) => a.createdAt - c.createdAt);
    if (!ps.length) continue;
    n++;
    ps.forEach((photo, k) => {
      out.push({ photo, filename: `${pad()}_${nameFor(b.catId)}${k ? '_' + (k + 1) : ''}.jpg` });
      used.add(photo);
    });
  }
  for (const photo of photos.filter((p) => !used.has(p))) {
    n++;
    out.push({ photo, filename: `${pad()}_${nameFor(photo.catId)}.jpg` });
  }
  return out;
}

/** Clears visitors' private details on visits older than `days` (0 = never). Returns the shifts that changed. */
export function clearOldVisitorDetails(shifts, days, today) {
  if (!days) return [];
  const cutoff = new Date(today).getTime() - days * 864e5;
  const changed = [];
  for (const s of shifts) {
    if (new Date(s.date).getTime() > cutoff) continue;
    let touched = false;
    for (const b of s.blocks) {
      if (b.type === 'visit' && (b.name || b.contact || b.household)) {
        b.name = b.contact = b.household = '';
        touched = true;
      }
    }
    if (touched) changed.push(s);
  }
  return changed;
}

/** A copy of the shifts that is safe to put in a backup file: no visitor details. */
export const withoutVisitorDetails = (shifts) =>
  shifts.map((s) => ({ ...s, blocks: s.blocks.map((b) => (b.type === 'visit' ? { ...b, name: '', contact: '', household: '' } : b)) }));
