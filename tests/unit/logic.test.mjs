import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normAcr, buildPost, previousNote, newShiftCatOrder, planPhotoExport, safeName } from '../../js/logic.js';

const cat = (id, name, status = 'active') => [id, { id, name, acr: '', status }];
const cats = new Map([cat('a', 'Pixel'), cat('b', 'Dax'), cat('c', 'Olive'), cat('d', 'Howl', 'gone')]);
const blk = (catId, text = '', type = 'cat') => ({ id: `b-${catId}-${text.length}`, type, catId, text });

test('normAcr strips the ACR prefix, spaces and punctuation', () => {
  assert.equal(normAcr('ACR 123-456'), '123456');
  assert.equal(normAcr('acr1234567890123'), '1234567890123');
  assert.equal(normAcr(' a123 '), 'A123');
  assert.equal(normAcr(''), '');
  assert.equal(normAcr(undefined), '');
});

test('buildPost formats "Name - note" paragraphs in order and skips empty blocks', () => {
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
    'Pixel - Played with the noodle.\n\nA PA came in looking for kittens.\n\nOlive - Cage was clean.',
  );
});

test('buildPost is empty when nothing has been written', () => {
  assert.equal(buildPost({ blocks: [blk('a', '   ')] }, cats), '');
});

test('previousNote finds the latest earlier note, ignoring empty and later shifts', () => {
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

test('newShiftCatOrder keeps last order, drops gone cats, appends new ones by name', () => {
  const prev = { blocks: [blk('c'), blk('d'), blk('a')] };
  const withNew = new Map([...cats, cat('e', 'Binx'), cat('f', 'Amber')]);
  assert.deepEqual(newShiftCatOrder(prev, withNew), ['c', 'a', 'f', 'e', 'b']);
  assert.deepEqual(newShiftCatOrder(null, cats), ['b', 'c', 'a']);
});

test('planPhotoExport numbers files in report order, one number per cat', () => {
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

test('safeName makes file-friendly names', () => {
  assert.equal(safeName('Mr. Whiskers!'), 'Mr_Whiskers');
  assert.equal(safeName('???'), 'cat');
});
