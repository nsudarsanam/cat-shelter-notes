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
  assert.equal(await app.report(), '[b]Pixel[/b]\nPlayed with the noodle.\n\n[b]Olive[/b]\nCage was clean.\n\n[b]Other[/b]\nA PA came in looking for kittens.');
  await app.done();
});

test('[R3] the report order can be changed', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [shift([{ catId: 'a', text: 'one' }, { catId: 'b', text: 'two' }])] });
  await app.nav('#/review');
  await app.page.click('.card.row >> nth=0 >> button:has-text("▼")');
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.textContent('pre.out'), '[b]Dax[/b]\ntwo\n\n[b]Pixel[/b]\none');
  await app.page.click('.card.row >> nth=1 >> button:has-text("▲")');
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.textContent('pre.out'), '[b]Pixel[/b]\none\n\n[b]Dax[/b]\ntwo');
  await app.done();
});

test('[R4] Copy shift report puts exactly the report on the clipboard and is disabled when empty', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a', text: 'Hello there.' }])] });
  await app.nav('#/review');
  await app.page.click('text=Copy shift report');
  assert.equal(await app.page.evaluate(() => navigator.clipboard.readText()), '[b]Pixel[/b]\nHello there.');
  await app.done();

  const empty = await env.open();
  await empty.seed({ cats: [A], shifts: [shift([{ catId: 'a' }])] });
  await empty.nav('#/review');
  assert.equal(await empty.page.isDisabled('button:has-text("Copy shift report")'), true);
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
  await app.page.click('text=Quick phrases');
  await app.page.click('button.chip:has-text("Wiggled the feather toy")');
  await app.page.click('button.chip:has-text("Sanny")');
  assert.equal(await app.page.inputValue('textarea >> nth=0'), 'Wiggled the feather toy. Sanny');
  await app.settle();
  assert.equal(await app.report(), '[b]Pixel[/b]\nWiggled the feather toy. Sanny');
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

test('[R10] other notes can be added, edited and deleted', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [shift([{ catId: 'a', text: 'cat note' }])] });
  await app.nav('#/');
  await app.page.click('button:has-text("+ Note")');
  await app.page.fill('textarea', 'MaryD and I loaded Howl.');
  await app.settle();
  assert.equal(await app.report(), '[b]Pixel[/b]\ncat note\n\n[b]Other[/b]\nMaryD and I loaded Howl.');
  await app.nav('#/');
  await app.page.click('.card.tap:has-text("Other note")');
  await app.page.fill('textarea', 'Edited text.');
  await app.settle();
  assert.equal(await app.report(), '[b]Pixel[/b]\ncat note\n\n[b]Other[/b]\nEdited text.');
  await app.nav('#/');
  await app.page.click('.card.tap:has-text("Other note")');
  await app.page.click('text=Delete note');
  await app.page.waitForSelector('input[type=search]'); // back on the shift list
  assert.equal(await app.report(), '[b]Pixel[/b]\ncat note');
  await app.done();
});

test('[R9] the cat page has no sheet view or kennel-paper box', async () => {
  const app = await env.open();
  await app.seed({ cats: [{ id: 'a', name: 'Pixel', acr: '', status: 'active' }], shifts: [{ id: 's1', date: '2020-01-01', blocks: [{ catId: 'a', text: 'ok' }] }] });
  await app.openCat('Pixel');
  assert.equal(await app.page.locator('text=Sheet view').count(), 0);
  assert.equal(await app.page.locator('textarea').count(), 1);
  assert.doesNotMatch(await app.page.textContent('.page'), /kennel paper/i);
  await app.done();
});
