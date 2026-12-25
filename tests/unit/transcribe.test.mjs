import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrompt, buildRequest, extractText, describeHttpError, endpoint, DEFAULT_MODEL } from '../../js/transcribe.js';
import { noteText, hasText, buildPost, previousNote } from '../../js/logic.js';

test('[R33] the prompt asks for only the newest handwritten entry, verbatim, and includes today\'s date', () => {
  const p = buildPrompt('2026-12-20');
  assert.match(p, /ONLY the newest handwritten entry/);
  assert.match(p, /Today's date is 2026-12-20/);
  assert.match(p, /exactly NONE/);
  assert.match(p, /\[\?\]/);
});

test('[R33] the request carries the photo as inline JPEG data and is deterministic', () => {
  const r = buildRequest('QUJD', '2026-12-20');
  const parts = r.contents[0].parts;
  assert.equal(parts[1].inline_data.mime_type, 'image/jpeg');
  assert.equal(parts[1].inline_data.data, 'QUJD');
  assert.equal(r.generationConfig.temperature, 0);
});

test('[R33] extractText joins parts, trims, and turns NONE into nothing', () => {
  const reply = (t) => ({ candidates: [{ content: { parts: [{ text: t }] } }] });
  assert.equal(extractText(reply('  Played with the noodle.  ')), 'Played with the noodle.');
  assert.equal(extractText(reply('NONE')), '');
  assert.equal(extractText(reply('none.')), '');
  assert.equal(extractText({ candidates: [{ content: { parts: [{ text: 'a ' }, { text: 'b' }] } }] }), 'a b');
  assert.throws(() => extractText({ promptFeedback: { blockReason: 'SAFETY' } }), /SAFETY/);
  assert.throws(() => extractText({}), /no text/);
});

test('[R34] HTTP errors are explained in plain words', () => {
  assert.match(describeHttpError(403, { error: { message: 'API key not valid' } }), /key/i);
  assert.match(describeHttpError(400, null), /key/i);
  assert.match(describeHttpError(429), /limit/i);
  assert.match(describeHttpError(404), /model/i);
  assert.match(describeHttpError(500), /problem/i);
});

test('[R36] the key is sent in a header, never in the address', () => {
  assert.doesNotMatch(endpoint('m'), /key=/i);
  assert.match(endpoint(), new RegExp(DEFAULT_MODEL));
  const src = readFileSync(new URL('../../js/transcribe.js', import.meta.url), 'utf8');
  assert.match(src, /'x-goog-api-key': key/);
  assert.doesNotMatch(src, /[?&]key=/);
});

test('[R35] a cat note is the sheet text followed by the extra notes', () => {
  assert.equal(noteText({ sheetText: 'From the sheet.', text: 'Extra.' }), 'From the sheet. Extra.');
  assert.equal(noteText({ sheetText: ' only sheet ' }), 'only sheet');
  assert.equal(noteText({ text: 'only typed' }), 'only typed');
  assert.equal(hasText({ sheetText: '  ', text: '' }), false);
  assert.equal(hasText({ sheetText: 'x' }), true);
});

test('[R35] the report and "last time" use both parts', () => {
  const cats = new Map([['a', { name: 'Pixel' }]]);
  const shift = { date: '2026-01-02', blocks: [{ type: 'cat', catId: 'a', sheetText: 'Brushed him.', text: 'Gave treats.' }] };
  assert.equal(buildPost(shift, cats), '[b]Pixel[/b]\nBrushed him. Gave treats.');
  assert.deepEqual(previousNote([shift], { date: '2026-01-09' }, 'a'), { date: '2026-01-02', text: 'Brushed him. Gave treats.' });
});
