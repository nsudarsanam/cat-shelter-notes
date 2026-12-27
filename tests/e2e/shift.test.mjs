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
  await app.page.waitForSelector('input[type=search]');
  assert.equal(await app.page.locator('.card.tap:has-text("Pixel") .badge.gone').textContent(), 'gone');
  assert.equal(await app.page.locator('.card.tap:has-text("Dax") .badge.gone').count(), 0);
  await app.done();
});

const roster = {
  cats: [
    { id: 'a', name: 'Bento', acr: '981020002666766', status: 'active' },
    { id: 'b', name: '', acr: '934460', status: 'active' },
    { id: 'c', name: 'Lemon', acr: '', status: 'active' },
    { id: 'z', name: 'Gonzo', acr: '', status: 'gone' },
  ],
  shifts: [{ id: 's1', date: '2020-01-04', blocks: [{ catId: 'a' }, { catId: 'b' }, { catId: 'c' }] }],
};

test('[R46] search finds a cat by name or the end of its ACR number and opens it', async () => {
  const app = await env.open();
  await app.seed(roster);
  await app.nav('#/');
  await app.page.fill('input[type=search]', '4460');
  assert.deepEqual(await app.page.locator('.card.tap:visible .name').allTextContents(), ['ACR 934460']);
  await app.page.click('.card.tap:visible');
  await app.page.waitForSelector('textarea');
  await app.nav('#/');
  assert.deepEqual(await app.page.locator('h2').allTextContents(), ['Seen today', 'Other cats']);
  assert.deepEqual(await app.rosterNames(), ['ACR 934460', 'Bento', 'Lemon']);
  await app.page.fill('input[type=search]', 'lem');
  assert.deepEqual(await app.page.locator('.card.tap:visible .name').allTextContents(), ['Lemon']);
  await app.page.fill('input[type=search]', '');
  assert.equal(await app.page.locator('.card.tap:visible').count(), 3);
  await app.done();
});

test('[R46] [R16] search offers to add a cat that is not there, and shows gone cats without adding them', async () => {
  const app = await env.open();
  await app.seed(roster);
  await app.nav('#/');
  await app.page.fill('input[type=search]', 'Lemon');
  assert.equal(await app.page.locator('text=Add new cat').count(), 0, 'no duplicate offered');
  await app.page.fill('input[type=search]', 'gon');
  await app.page.click('.card.tap:visible:has-text("Gonzo")');
  await app.page.waitForSelector('text=Mark active');
  assert.equal((await app.dump('shifts'))[0].blocks.length, 3);
  await app.nav('#/');
  app.answers.push('Pip', '');
  await app.addByHand('Pip');
  await app.page.waitForSelector('textarea');
  await app.nav('#/');
  assert.deepEqual(await app.rosterNames(), ['Pip', 'Bento', 'ACR 934460', 'Lemon']);
  await app.done();
});

test('[R46] a note moves a cat to the top without changing the report order; the search bar stays on screen', async () => {
  const app = await env.open();
  await app.seed(roster);
  await app.openCat('Lemon');
  await app.writeNote('purred');
  await app.openCat('Bento');
  await app.writeNote('played');
  await app.nav('#/');
  assert.deepEqual(await app.rosterNames(), ['Bento', 'Lemon', 'ACR 934460']);
  await app.page.setViewportSize({ width: 390, height: 400 });
  await app.page.evaluate(() => window.scrollTo(0, 9999));
  const box = await app.page.locator('input[type=search]').boundingBox();
  assert.ok(box.y >= 0 && box.y < 80, `search bar scrolled away (${box.y})`);
  await app.done();
});

test('[R47] a cat marked priority stays so, is badged, and is grouped in the report', async () => {
  const app = await env.open();
  await app.seed(roster);
  await app.openCat('Bento');
  await app.writeNote('shy');
  await app.page.click('button.star');
  await app.page.waitForSelector('button.star:text("★")');
  assert.equal(await app.report(), '[b]Priority Cats[/b]\n[b]Bento[/b]\nshy');
  await app.nav('#/');
  assert.equal(await app.page.locator('.card.tap:has-text("Bento") :text("★ priority")').count(), 1);
  await app.openCat('Bento');
  await app.page.click('button.star');
  await app.page.waitForSelector('button.star:text("☆")');
  assert.equal(await app.report(), '[b]Bento[/b]\nshy');
  await app.done();
});

test('[R53] a cat photo then the notes photo times the visit; the minutes can be typed over', async () => {
  const app = await env.open();
  await app.seed(roster);
  await app.openCat('Bento');
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.page.waitForSelector('.photos img');
  await app.writeNote('cuddled');
  await app.page.evaluate(() => { const real = Date.now; Date.now = () => real() + 35 * 60_000; });
  await app.chooseFile('button:has-text("✍️ Notes")', await app.image(['notes']));
  await app.page.waitForSelector('.nphoto img');
  await app.settle();
  assert.match(await app.report(), /We spent about 35 minutes together\.$/);
  await app.openCat('Bento');
  const box = 'input[type=number]';
  assert.match(await app.page.getAttribute(box, 'placeholder'), /About 35/);
  await app.page.fill(box, '10');
  await app.page.press(box, 'Tab');
  await app.settle();
  assert.equal(await app.report(), '[b]Bento[/b]\ncuddled');
  await app.done();
});
