import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const A = cat('a', 'Pixel'), B = cat('b', 'Dax'), C = cat('c', 'Olive');
const shift = (blocks, date = day(1)) => ({ id: 's' + date, date, blocks });

test('[R1] each cat has its own note box and notes survive a reload', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [shift([{ catId: 'a' }, { catId: 'b' }])] });
  await app.openCat('Pixel');
  await app.writeNote('Pixel note');
  await app.openCat('Dax');
  assert.equal(await app.page.inputValue('textarea >> nth=0'), '', 'Dax starts empty');
  await app.writeNote('Dax note');
  await app.reload();
  await app.openCat('Pixel');
  assert.equal(await app.page.inputValue('textarea >> nth=0'), 'Pixel note');
  await app.openCat('Dax');
  assert.equal(await app.page.inputValue('textarea >> nth=0'), 'Dax note');
  await app.done();
});

test('[R2] the report is "Name - note" paragraphs with other notes between, skipping cats without notes', async () => {
  const app = await env.open();
  await app.seed({
    cats: [A, B, C],
    shifts: [shift([
      { catId: 'a', text: 'Played with the noodle.' },
      { catId: 'b', text: '   ' },
      { type: 'general', text: 'A PA came in looking for kittens.' },
      { catId: 'c', text: 'Cage was clean.' },
    ])],
  });
  assert.equal(await app.report(), 'Pixel - Played with the noodle.\n\nA PA came in looking for kittens.\n\nOlive - Cage was clean.');
  await app.done();
});

test('[R3] the report order can be changed', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [shift([{ catId: 'a', text: 'one' }, { catId: 'b', text: 'two' }])] });
  await app.nav('#/review');
  await app.page.click('.card.row >> nth=0 >> button:has-text("▼")');
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.textContent('pre.out'), 'Dax - two\n\nPixel - one');
  await app.page.click('.card.row >> nth=1 >> button:has-text("▲")');
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.textContent('pre.out'), 'Pixel - one\n\nDax - two');
  await app.done();
});

test('[R4] Copy report puts exactly the report on the clipboard and is disabled when empty', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a', text: 'Hello there.' }])] });
  await app.nav('#/review');
  await app.page.click('text=Copy report');
  assert.equal(await app.page.evaluate(() => navigator.clipboard.readText()), 'Pixel - Hello there.');
  await app.done();

  const empty = await env.open();
  await empty.seed({ cats: [A], shifts: [shift([{ catId: 'a' }])] });
  await empty.nav('#/review');
  assert.equal(await empty.page.isDisabled('button:has-text("Copy report")'), true);
  await empty.done();
});

test('[R5] the most recent earlier note for the cat is shown above the note box', async () => {
  const app = await env.open();
  await app.seed({
    cats: [A, B],
    shifts: [
      shift([{ catId: 'a', text: 'old note' }, { catId: 'b', text: 'only note' }], day(1)),
      shift([{ catId: 'a', text: 'newer note' }, { catId: 'b' }], day(8)),
      shift([{ catId: 'a' }, { catId: 'b' }], day(15)),
    ],
  });
  await app.openCat('Pixel');
  assert.match(await app.page.textContent('.last'), /newer note/);
  assert.doesNotMatch(await app.page.textContent('.last'), /old note/);
  await app.openCat('Dax');
  assert.match(await app.page.textContent('.last'), /only note/);
  await app.done();

  const first = await env.open();
  await first.seed({ cats: [A], shifts: [shift([{ catId: 'a' }])] });
  await first.openCat('Pixel');
  assert.equal(await first.page.locator('.last').count(), 0, 'nothing shown when there is no earlier note');
  await first.done();
});

test('[R6] progress shows how many cats have notes', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B, C], shifts: [shift([{ catId: 'a', text: 'x' }, { catId: 'b' }, { catId: 'c' }])] });
  await app.nav('#/');
  assert.match(await app.page.textContent('.page'), /1 of 3 cats have notes/);
  await app.openCat('Dax');
  await app.writeNote('now written');
  await app.nav('#/');
  assert.match(await app.page.textContent('.page'), /2 of 3 cats have notes/);
  await app.done();
});

test('[R7] phrases and people shortcuts insert text and can be customised', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a' }])] });
  // customise in Settings
  await app.nav('#/settings');
  await app.page.fill('textarea >> nth=0', 'Wiggled the feather toy\nChecked the water bowl');
  await app.page.press('textarea >> nth=0', 'Tab');
  await app.page.fill('textarea >> nth=1', 'Mary\nSanny');
  await app.page.press('textarea >> nth=1', 'Tab');
  await app.settle();
  await app.reload();
  await app.openCat('Pixel');
  assert.equal(await app.page.locator('button.chip:has-text("Gave dry treats")').count(), 0, 'old defaults replaced');
  await app.page.click('button.chip:has-text("Wiggled the feather toy")');
  await app.page.click('button.chip:has-text("Sanny")');
  assert.equal(await app.page.inputValue('textarea >> nth=0'), 'Wiggled the feather toy. Sanny');
  await app.settle();
  assert.equal(await app.report(), 'Pixel - Wiggled the feather toy. Sanny');
  await app.done();
});

test('[R8] flagging a cat shows on the shift list and the Finish screen, and can be cleared', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [shift([{ catId: 'a', text: 'warm ears' }, { catId: 'b', text: 'fine' }])] });
  await app.openCat('Pixel');
  await app.page.click('text=Flag for staff');
  await app.nav('#/');
  assert.equal(await app.page.locator('.card.tap:has-text("Pixel") .badge.flag').count(), 1);
  assert.equal(await app.page.locator('.card.tap:has-text("Dax") .badge.flag').count(), 0);
  await app.nav('#/review');
  assert.match(await app.page.textContent('.page'), /Flagged: Pixel/);
  await app.openCat('Pixel');
  await app.page.click('text=Flagged for staff');
  await app.nav('#/review');
  assert.doesNotMatch(await app.page.textContent('.page'), /Flagged:/);
  await app.done();
});

test('[R9] Sheet view shows the short text, else the note, in large type', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a' }])] });
  await app.openCat('Pixel');
  await app.page.click('text=Sheet view');
  assert.equal((await app.page.textContent('.sheetview')).replace('Close', '').trim(), '(no note yet)');
  await app.page.click('.sheetview .x');
  await app.writeNote('The long note about Pixel.');
  await app.page.click('text=Sheet view');
  assert.match(await app.page.textContent('.sheetview'), /The long note about Pixel\./);
  const size = await app.page.$eval('.sheetview', (el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(size >= 28, `large type, got ${size}px`);
  await app.page.click('.sheetview .x');
  await app.page.fill('textarea >> nth=1', 'Short version.');
  await app.settle();
  await app.page.click('text=Sheet view');
  const text = await app.page.textContent('.sheetview');
  assert.match(text, /Short version\./);
  assert.doesNotMatch(text, /long note/);
  assert.equal(await app.report(), 'Pixel - The long note about Pixel.', 'the short text is only for the kennel paper');
  await app.done();
});

test('[R10] other notes can be added, edited and deleted', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a', text: 'cat note' }])] });
  await app.nav('#/');
  await app.page.click('button:has-text("+ Note")');
  await app.page.fill('textarea', 'MaryD and I loaded Howl.');
  await app.settle();
  assert.equal(await app.report(), 'Pixel - cat note\n\nMaryD and I loaded Howl.');
  await app.nav('#/');
  await app.page.click('.card.tap:has-text("Other note")');
  await app.page.fill('textarea', 'Edited text.');
  await app.settle();
  assert.equal(await app.report(), 'Pixel - cat note\n\nEdited text.');
  await app.nav('#/');
  await app.page.click('.card.tap:has-text("Other note")');
  await app.page.click('text=Delete note');
  await app.page.waitForSelector('text=Scan kennel sheet'); // back on the shift list
  assert.equal(await app.report(), 'Pixel - cat note');
  await app.done();
});
