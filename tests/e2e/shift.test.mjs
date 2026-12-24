import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const A = cat('a', 'Pixel'), B = cat('b', 'Dax'), C = cat('c', 'Olive', { status: 'gone' }), D = cat('d', 'Binx');

test('[R17] a new shift carries over active cats in the previous order and leaves out gone cats', async () => {
  const app = await env.open();
  await app.seed({
    cats: [A, B, C, D],
    shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'b', text: 'x' }, { catId: 'c' }, { catId: 'a' }] }],
  });
  await app.clickStart();
  assert.deepEqual(await app.rosterNames(), ['Dax', 'Pixel', 'Binx']); // previous order, then new active cats
  const today = (await app.dump('shifts')).find((s) => s.id !== 's1');
  assert.ok(today.blocks.every((b) => b.text === ''), 'notes are not copied forward');
  await app.done();
});

test('[R17] the very first shift starts empty and onboarding explains what to do', async () => {
  const app = await env.open();
  await app.goto();
  assert.match(await app.page.textContent('.page'), /Start today/);
  await app.clickStart();
  assert.deepEqual(await app.rosterNames(), []);
  await app.done();
});

test('[R18] marking a cat gone removes it from the roster and later shifts', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }, { catId: 'b' }] }] });
  await app.clickStart();
  await app.openCat('Pixel');
  await app.page.click('text=Mark gone');
  assert.deepEqual(await app.rosterNames(), ['Dax']);
  assert.equal((await app.dump('cats')).find((c) => c.id === 'a').status, 'gone');
  await app.done();
});

test('[R18] "Not here today" removes the cat from this shift only', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }, { catId: 'b' }] }] });
  await app.openCat('Pixel');
  await app.page.click('text=Not here today');
  assert.deepEqual(await app.rosterNames(), ['Dax']);
  assert.equal((await app.dump('cats')).find((c) => c.id === 'a').status, 'active');
  await app.done();
});

test('[R19] starting today twice does not create a second shift, and older shifts can be reopened', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'old week note' }] }] });
  await app.clickStart();
  await app.reload();
  assert.equal(await app.page.locator('text=Start today').count(), 0, 'no start button once today exists');
  assert.equal((await app.dump('shifts')).length, 2);
  // reopen the old shift from the picker
  const options = await app.page.locator('select option').allTextContents();
  assert.equal(options.length, 2);
  await app.page.selectOption('select', { index: 1 });
  await app.page.waitForSelector('.preview');
  assert.match(await app.page.textContent('.card.tap'), /old week note/);
  await app.done();
});

test('[R20] History shows earlier notes; cats can be searched by name or ACR; a missing cat can be added to the shift', async () => {
  const app = await env.open();
  await app.seed({
    cats: [cat('a', 'Pixel', { acr: '1234567890123' }), cat('b', 'Dax', { acr: '9876543210987' })],
    shifts: [
      { id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'week one' }] },
      { id: 's2', date: day(8), blocks: [{ catId: 'a', text: 'week two' }] },
    ],
  });
  await app.nav('#/cats');
  await app.page.fill('input[type=text]', 'dax');
  assert.deepEqual(await app.page.locator('.card .name').allTextContents(), ['Dax']);
  await app.page.fill('input[type=text]', '12345');
  assert.deepEqual(await app.page.locator('.card .name').allTextContents(), ['Pixel']);
  await app.page.fill('input[type=text]', '');
  await app.page.click('.card.tap:has-text("Pixel")');
  await app.page.waitForSelector('.last'); // History page has loaded
  const history = await app.page.textContent('.page');
  assert.match(history, /week one/);
  assert.match(history, /week two/);
  // Dax is not in the current shift: add him
  await app.nav('#/cats');
  await app.page.click('.card.tap:has-text("Dax")');
  await app.page.click('text=Add to this shift');
  await app.page.waitForSelector('textarea');
  assert.equal(await app.page.textContent('h1'), 'Dax');
  await app.done();
});

test('[R10] [R31] "+ Note" and "+ Visit" keep nothing if left empty, however you leave', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }, { type: 'general' }] }] }); // one stale empty note
  await app.nav('#/');
  assert.equal(await app.page.locator('text=Other note').count(), 0, 'old empty notes are tidied away');
  for (const [button, away] of [['+ Note', '#/'], ['+ Visit', '#/review'], ['+ Visit', '#/scan'], ['+ Note', '#/cats']]) {
    await app.nav('#/');
    await app.page.click(`button:has-text("${button}")`);
    await app.page.waitForSelector('h1:has-text("Other note"), h1:has-text("Adoption visit")');
    await app.nav(away);
  }
  await app.settle();
  assert.deepEqual((await app.dump('shifts'))[0].blocks.map((b) => b.type), ['cat']);
  await app.done();
});

test('[R18] a cat marked gone that has a note stays listed with a "gone" badge', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'said goodbye' }, { catId: 'b' }] }] });
  await app.openCat('Pixel');
  await app.page.click('text=Mark gone');
  await app.page.waitForSelector('text=Scan kennel sheet');
  assert.equal(await app.page.locator('.card.tap:has-text("Pixel") .badge.gone').textContent(), 'gone');
  assert.equal(await app.page.locator('.card.tap:has-text("Dax") .badge.gone').count(), 0);
  await app.done();
});
