import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normAcr, buildPost, previousNote, newShiftCatOrder, planPhotoExport, safeName } from '../../js/logic.js';

const cat = (id, name, status = 'active') => [id, { id, name, acr: '', status }];
const cats = new Map([cat('a', 'Pixel'), cat('b', 'Dax'), cat('c', 'Olive'), cat('d', 'Howl', 'gone')]);
const blk = (catId, text = '', type = 'cat') => ({ id: `b-${catId}-${text.length}`, type, catId, text });

test('[R11] normAcr strips the ACR prefix, spaces and punctuation', () => {
  assert.equal(normAcr('ACR 123-456'), '123456');
  assert.equal(normAcr('acr1234567890123'), '1234567890123');
  assert.equal(normAcr(' a123 '), 'A123');
  assert.equal(normAcr(''), '');
  assert.equal(normAcr(undefined), '');
});

test('[R2] buildPost writes bold names over notes, then headed sections, and skips empty blocks', () => {
  const shift = {
    blocks: [
      blk('a', '  Played with the noodle.  '),
      blk('b', ''),
      { id: 'g', type: 'general', text: 'A PA came in looking for kittens.' },
      blk('c', 'Cage was clean.'),
    ],
  };
  assert.equal(
    buildPost(shift, cats),
    '[b]Pixel[/b]\nPlayed with the noodle.\n\n[b]Olive[/b]\nCage was clean.\n\n[b]Other[/b]\nA PA came in looking for kittens.',
  );
});

test('[R2] [R4] buildPost is empty when nothing has been written', () => {
  assert.equal(buildPost({ blocks: [blk('a', '   ')] }, cats), '');
});

test('[R5] previousNote finds the latest earlier note, ignoring empty and later shifts', () => {
  const shifts = [
    { date: '2026-12-06', blocks: [blk('a', 'First visit')] },
    { date: '2026-12-13', blocks: [blk('a', '')] },
    { date: '2026-12-20', blocks: [blk('a', 'Today')] },
    { date: '2026-12-27', blocks: [blk('a', 'Future')] },
  ];
  assert.deepEqual(previousNote(shifts, shifts[2], 'a'), { date: '2026-12-06', text: 'First visit' });
  assert.equal(previousNote(shifts, shifts[0], 'a'), null);
  assert.equal(previousNote(shifts, shifts[2], 'zzz'), null);
});

test('[R17] newShiftCatOrder keeps last order, drops gone cats, appends new ones by name', () => {
  const prev = { blocks: [blk('c'), blk('d'), blk('a')] };
  const withNew = new Map([...cats, cat('e', 'Binx'), cat('f', 'Amber')]);
  assert.deepEqual(newShiftCatOrder(prev, withNew), ['c', 'a', 'f', 'e', 'b']);
  assert.deepEqual(newShiftCatOrder(null, cats), ['b', 'c', 'a']);
});

test('[R3] [R24] planPhotoExport numbers files in report order, one number per cat', () => {
  const shift = { blocks: [blk('b', 'Dax note'), blk('a', 'Pixel note'), blk('c', '')] };
  const photos = [
    { id: 1, catId: 'a', createdAt: 5 },
    { id: 2, catId: 'b', createdAt: 2 },
    { id: 3, catId: 'a', createdAt: 1 },
    { id: 4, catId: 'c', createdAt: 9 }, // cat with no note: goes last
  ];
  const names = planPhotoExport(shift, photos, cats).map((x) => [x.photo.id, x.filename]);
  assert.deepEqual(names, [
    [2, '01_Dax.jpg'],
    [3, '02_Pixel.jpg'],
    [1, '02_Pixel_2.jpg'],
    [4, '03_Olive.jpg'],
  ]);
});

test('[R24] safeName makes file-friendly names', () => {
  assert.equal(safeName('Mr. Whiskers!'), 'Mr_Whiskers');
  assert.equal(safeName('???'), 'cat');
});

test('[R2] buildPost uses the cat\'s current name and keeps line breaks inside a note', () => {
  const shift = { blocks: [blk('a', 'Line one.\nLine two.')] };
  assert.equal(buildPost(shift, new Map([cat('a', 'Pixel the Great')])), '[b]Pixel the Great[/b]\nLine one.\nLine two.');
});

test('[R17] newShiftCatOrder with no previous shift lists active cats by name', () => {
  assert.deepEqual(newShiftCatOrder(undefined, cats), ['b', 'c', 'a']);
});

test('[R24] planPhotoExport gives photos of cats without notes the numbers after the last noted cat', () => {
  const shift = { blocks: [blk('a', 'note')] };
  const photos = [{ catId: 'c', createdAt: 1 }, { catId: 'a', createdAt: 2 }];
  assert.deepEqual(planPhotoExport(shift, photos, cats).map((x) => x.filename), ['01_Pixel.jpg', '02_Olive.jpg']);
});

// ---- adoption visits ----
import { visitText, hasText as hasTextL, blockText, clearOldVisitorDetails, withoutVisitorDetails } from '../../js/logic.js';

test('[R38] visitText builds one paragraph from cats, reactions, outcome and notes', () => {
  const visit = {
    type: 'visit', viewed: [{ catId: 'a', reaction: 'loved her, she was shy' }, { catId: 'b', reaction: '' }, { catId: 'c', reaction: 'not a fit' }],
    outcome: 'adopted', outcomeCatId: 'a', text: 'Has a yard.',
  };
  assert.equal(visitText(visit, cats), 'A PA came in and looked at Pixel (loved her, she was shy), Dax and Olive (not a fit). Pixel was adopted. Has a yard.');
});

test('[R38] visitText covers each outcome and a visit with no cats', () => {
  const v = (o) => visitText({ type: 'visit', viewed: [{ catId: 'a' }], outcome: o.outcome, outcomeCatId: o.cat, text: '' }, cats);
  assert.equal(v({ outcome: 'looking' }), 'A PA came in and looked at Pixel. They were just looking.');
  assert.equal(v({ outcome: 'return' }), 'A PA came in and looked at Pixel. They may come back.');
  assert.equal(v({ outcome: 'application', cat: 'a' }), 'A PA came in and looked at Pixel. They started an application for Pixel.');
  assert.equal(v({ outcome: 'application' }), 'A PA came in and looked at Pixel. They started an application.');
  assert.equal(v({ outcome: 'adopted' }), 'A PA came in and looked at Pixel. They adopted a cat.');
  assert.equal(visitText({ type: 'visit', viewed: [], text: "looking for kittens, we didn't have any" }, cats), "A PA came in. looking for kittens, we didn't have any");
});

test('[R38] a visit is part of the report in order, and an empty visit is left out', () => {
  const shift = { blocks: [blk('a', 'Pixel note'), { type: 'visit', viewed: [{ catId: 'b' }], outcome: 'looking' }, { type: 'visit', viewed: [] }] };
  assert.equal(buildPost(shift, cats), '[b]Pixel[/b]\nPixel note');
  assert.equal(buildAdoptionPost(shift, cats), '[b]Adoptions[/b]\nA PA came in and looked at Dax. They were just looking.');
  assert.equal(hasTextL({ type: 'visit', viewed: [] }), false);
  assert.equal(hasTextL({ type: 'visit', viewed: [], outcome: 'return' }), true);
  assert.equal(blockText({ type: 'visit', viewed: [], text: 'x' }, cats), 'A PA came in. x');
});

test('[R39] private visitor details never appear in the report text', () => {
  const visit = { type: 'visit', name: 'Jane Smith', contact: 'jane@example.com', household: 'two kids, a dog', viewed: [{ catId: 'a' }], outcome: 'looking' };
  const text = buildAdoptionPost({ blocks: [visit] }, cats);
  for (const secret of ['Jane', 'Smith', 'jane@example.com', 'kids', 'dog']) assert.ok(!text.includes(secret), secret);
});

test('[R39] backups drop visitor details but keep the rest of the visit', () => {
  const shifts = [{ blocks: [{ type: 'visit', name: 'Jane', contact: 'x@y.z', household: 'dog', viewed: [{ catId: 'a' }], text: 'keep' }, blk('a', 'cat note')] }];
  const safe = withoutVisitorDetails(shifts);
  assert.deepEqual([safe[0].blocks[0].name, safe[0].blocks[0].contact, safe[0].blocks[0].household], ['', '', '']);
  assert.equal(safe[0].blocks[0].text, 'keep');
  assert.equal(shifts[0].blocks[0].name, 'Jane', 'original is untouched');
});

test('[R41] old visitor details are cleared, recent ones and the report paragraph are kept', () => {
  const mk = (date) => ({ date, blocks: [{ type: 'visit', name: 'Jane', contact: 'c', household: 'h', viewed: [{ catId: 'a' }], outcome: 'looking' }] });
  const shifts = [mk('2026-01-01'), mk('2026-12-01')];
  const changed = clearOldVisitorDetails(shifts, 30, '2026-12-20');
  assert.deepEqual(changed, [shifts[0]]);
  assert.equal(shifts[0].blocks[0].name, '');
  assert.equal(shifts[1].blocks[0].name, 'Jane');
  assert.equal(shifts[0].blocks[0].outcome, 'looking');
  assert.deepEqual(clearOldVisitorDetails([mk('2020-01-01')], 0, '2026-12-20'), [], '0 means never');
});

import { isEmptyBlock } from '../../js/logic.js';

test('[R10] [R31] only untouched notes and visits count as empty', () => {
  assert.equal(isEmptyBlock({ type: 'general', text: '  ' }), true);
  assert.equal(isEmptyBlock({ type: 'visit', viewed: [], name: '', outcome: '', text: '' }), true);
  for (const b of [{ type: 'general', text: 'x' }, { type: 'visit', name: 'Jane' }, { type: 'visit', outcome: 'looking' }, { type: 'visit', viewed: [{ catId: 'a' }] }, { type: 'cat', text: '' }]) {
    assert.equal(isEmptyBlock(b), false, JSON.stringify(b));
  }
});

import { catLabel, reportText, bestPhoto, buildAdoptionPost } from '../../js/logic.js';
import { parsePolish } from '../../js/transcribe.js';

test('[R11] [R2] [R24] a nameless cat is called by its ACR number, including in photo file names', () => {
  const only = new Map([['x', { id: 'x', name: '', acr: '123' }]]);
  assert.equal(catLabel(only.get('x')), 'ACR 123');
  assert.equal(buildPost({ blocks: [blk('x', 'fine')] }, only), '[b]ACR 123[/b]\nfine');
  assert.equal(planPhotoExport({ blocks: [blk('x', 'fine')] }, [{ catId: 'x', createdAt: 1 }], only)[0].filename, '01_ACR_123.jpg');
});

test('[R43] a fleshed-out paragraph is only used while the notes it came from are unchanged', () => {
  const b = { type: 'cat', catId: 'a', text: '- ate', polished: 'He ate.', polishedFrom: '- ate' };
  assert.equal(reportText(b, cats), 'He ate.');
  assert.equal(reportText({ ...b, text: '- hid' }, cats), '- hid');
});

test('[R43] only requested ids are accepted from Gemini', () => {
  const out = parsePolish('```json\n[{"id":"1","text":" ok "},{"id":"9","text":"no"},{"id":"2","text":""}]\n```', ['1', '2']);
  assert.deepEqual([...out], [['1', 'ok']]);
  assert.throws(() => parsePolish('sorry', ['1']), /could not be read/);
});

test('[R44] bestPhoto prefers the chosen one, then the sharpest, and ignores notes photos', () => {
  const p = (id, score, kind = 'cat') => ({ id, score, kind, thumb: {}, createdAt: 1 });
  const all = [p('a', 1), p('b', 9), p('n', 99, 'notes')];
  assert.equal(bestPhoto([...all], null).id, 'b');
  assert.equal(bestPhoto([...all], 'a').id, 'a');
  assert.equal(bestPhoto([], null), null);
});

import { stripHeader, noteText as words } from '../../js/logic.js';

test('[R45] the date and name heading a sheet entry are removed', () => {
  for (const head of ['3/4 Sam\n', '3/4/26 Sam Lee\n', 'Sam 3/4\n', 'Sam - 3/4:\n', '3/4\n', '3/4 Sam: ', 'Sam 3/4 - ']) {
    assert.equal(stripHeader(`${head}Played a little.`), 'Played a little.', JSON.stringify(head));
  }
  assert.equal(words({ sheetText: '12/24 Sam\nCuddled.', text: 'Swept.' }), 'Cuddled. Swept.');
});

test('[R45] ordinary notes that mention dates or names are left alone', () => {
  for (const t of ['Played with Sam on 3/4.', 'Ate 1/2 can of food', '1/2 can eaten', 'Sam played.', '3/4 of dinner gone\nThen slept']) {
    assert.equal(stripHeader(t), t);
  }
});

test('[R47] [R2] priority cats are grouped before other notes, without the adoption visits', () => {
  const two = new Map([['a', { id: 'a', name: 'Pixel', priority: true }], ['b', { id: 'b', name: 'Dax' }]]);
  const shift = { blocks: [blk('a', 'hissy'), { type: 'general', text: 'Quiet day.' }, { type: 'visit', viewed: [], text: 'x' }, blk('b', 'purred')] };
  assert.equal(buildPost(shift, two), '[b]Dax[/b]\npurred\n\n[b]Priority Cats[/b]\n[b]Pixel[/b]\nhissy\n\n[b]Other[/b]\nQuiet day.');
});

test('[R48] the usage log is compact and never grows past its limit', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) };
  const { log, usageText, LIMIT } = await import('../../js/usage.js');
  log('open', 1_000_000_000_000);
  log('screen cat', 1_000_000_004_000);
  assert.equal(usageText(), '@2001-09-09T01:46\n0 open\n4 screen cat\n');
  for (let i = 0; i < 8000; i++) log('tap copy', 1_000_000_005_000 + i * 1000);
  assert.ok(usageText().length <= LIMIT);
  assert.ok(usageText().endsWith('1 tap copy\n'));
  delete globalThis.localStorage;
});

import { visitMinutes } from '../../js/logic.js';

const at = (min, catId, kind = 'cat', extra = {}) => ({ shiftId: 's', catId, kind, createdAt: 1_000_000 + min * 60_000, ...extra });
const visit = (b, photos) => visitMinutes({ catId: 'a', ...b }, { id: 's' }, photos);

test('[R53] time runs from the first scan or photo to the notes photo taken on leaving', () => {
  assert.equal(visit({}, [at(0, 'a', 'sheet'), at(10, 'a'), at(25, 'a', 'notes')]), 25);
  assert.equal(visit({}, [at(0, 'a', 'notes')]), null);
  assert.equal(visit({}, [at(0, 'a')]), null);
});

test('[R53] notes photographed in a batch at the end do not stretch the time', () => {
  const batch = [at(0, 'a'), at(12, 'a'), at(20, 'b'), at(30, 'b'), at(90, 'a', 'notes'), at(91, 'b', 'notes')];
  assert.equal(visit({}, batch), 12);
  assert.equal(visitMinutes({ catId: 'b' }, { id: 's' }, batch), 10);
});

test('[R53] a typed number wins, and library photos and long gaps are ignored', () => {
  assert.equal(visit({ minutes: 55 }, [at(0, 'a'), at(5, 'a')]), 55);
  assert.equal(visit({ minutes: 0 }, [at(0, 'a'), at(5, 'a')]), null);
  assert.equal(visit({}, [at(0, 'a'), at(8, 'a'), at(600, 'a', 'cat', { library: true })]), 8);
  assert.equal(visit({}, [at(0, 'a'), at(600, 'a', 'notes')]), null);
});

test('[R53] [R2] only visits of 30 minutes or more are mentioned in the report', () => {
  const names = new Map([['a', { id: 'a', name: 'Pixel' }]]);
  const shift = { id: 's', blocks: [blk('a', 'purred')] };
  assert.equal(buildPost(shift, names, [at(0, 'a'), at(29, 'a')]), '[b]Pixel[/b]\npurred');
  assert.equal(buildPost(shift, names, [at(0, 'a'), at(43, 'a')]), '[b]Pixel[/b]\npurred\nWe spent about 45 minutes together.');
});
