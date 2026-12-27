import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const A = cat('a', 'Pixel'), B = cat('b', 'Dax'), C = cat('c', 'Olive');
const WEEK = 7 * 864e5;

test('[R21] Take photo opens the camera directly; From library is a separate choice', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }] });
  await app.openCat('Pixel');
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.chooseFile('text=From library', await app.image(['cat']));
  const inputs = await app.page.evaluate(() => window.__inputs);
  assert.deepEqual(inputs.map((i) => i.capture), ['environment', null]);
  assert.equal(inputs[1].multiple, true);
  await app.done();
});

test('[R22] photos are shrunk to at most 1600 px and under 500 KB, with a small thumbnail', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }] });
  await app.openCat('Pixel');
  await app.chooseFile('text=Take photo', await app.image(['big photo'], { w: 4000, h: 3000 }));
  await app.page.waitForSelector('.photos img');
  const [p] = await app.dump('photos');
  assert.ok(Math.max(p.blob.w, p.blob.h) <= 1600, `full size ${p.blob.w}x${p.blob.h}`);
  assert.ok(p.blob.size < 500_000, `full size file ${p.blob.size} bytes`);
  assert.ok(Math.max(p.thumb.w, p.thumb.h) <= 240, `thumbnail ${p.thumb.w}x${p.thumb.h}`);
  assert.ok(p.thumb.size < 30_000);
  await app.done();
});

test('[R23] each photo is tagged with its cat and shift; photos can be viewed and deleted', async () => {
  const app = await env.open();
  await app.seed({ cats: [A, B], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }, { catId: 'b' }] }] });
  await app.openCat('Pixel');
  await app.chooseFile('text=Take photo', await app.image(['one']));
  await app.page.waitForSelector('.photos img');
  await app.chooseFile('text=Take photo', await app.image(['two']));
  await app.page.waitForFunction(() => document.querySelectorAll('.photos img').length === 2);
  await app.openCat('Dax');
  assert.equal(await app.page.locator('.photos img').count(), 0, "Dax doesn't see Pixel's photos");
  const photos = await app.dump('photos');
  assert.equal(photos.length, 2);
  assert.ok(photos.every((p) => p.catId === 'a' && p.shiftId === 's1' && p.kind === 'cat'));

  await app.openCat('Pixel');
  await app.page.click('.photos img >> nth=0');
  await app.page.waitForSelector('.overlay img');
  await app.page.click('.overlay >> text=Delete');
  await app.page.waitForFunction(() => document.querySelectorAll('.photos img').length === 1);
  assert.equal((await app.dump('photos')).length, 1);
  await app.done();
});

const exportSetup = async (app, extra = {}) => {
  await app.seed({
    cats: [A, B, C],
    shifts: [{ id: 's1', date: day(1), blocks: [
      { catId: 'b', text: 'dax note' }, { catId: 'a', text: 'pixel note' }, { catId: 'c' },
    ] }],
    photos: [
      { id: 'p1', catId: 'a', shiftId: 's1', createdAt: 5 },
      { id: 'p2', catId: 'b', shiftId: 's1', createdAt: 2 },
      { id: 'p3', catId: 'a', shiftId: 's1', createdAt: 1 },
      { id: 'p4', catId: 'c', shiftId: 's1', createdAt: 9 }, // no note for Olive
      ...(extra.photos || []),
    ],
  });
  await app.nav('#/review');
};

test('[R24] Send photos shares files named NN_Name.jpg in report order and marks them sent after confirming', async () => {
  const app = await env.open();
  await exportSetup(app);
  await app.page.click('text=Send 4 photos');
  await app.page.waitForFunction(() => window.__shared);
  const shared = await app.page.evaluate(() => window.__shared);
  assert.deepEqual(shared.map((f) => f.name), ['01_Dax.jpg', '02_Pixel.jpg', '02_Pixel_2.jpg', '03_Olive.jpg']);
  assert.ok(shared.every((f) => f.type === 'image/jpeg' && f.size > 0));
  await app.settle();
  assert.ok((await app.dump('photos')).every((p) => p.exported), 'confirmed, so marked sent');
  await app.done();
});

test('[R24] photos are not marked sent when the person says they did not save', async () => {
  const app = await env.open();
  await exportSetup(app);
  app.answers.push(false);
  await app.page.click('text=Send 4 photos');
  await app.page.waitForFunction(() => window.__shared);
  await app.settle();
  assert.ok((await app.dump('photos')).every((p) => !p.exported));
  await app.done();
});

test('[R24] Send photos is disabled when there are no photos', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'x' }] }] });
  await app.nav('#/review');
  assert.equal(await app.page.isDisabled('button:has-text("Send 0 photos")'), true);
  await app.done();
});

test('[R25] Clear sent photos removes full-size copies of sent photos only, and keeps thumbnails', async () => {
  const app = await env.open();
  await exportSetup(app, {});
  await app.page.evaluate(() => 0);
  // mark two as already sent
  await app.seed({ photos: [], shifts: [], cats: [] }); // no-op reload
  const db = await app.dump('photos');
  assert.equal(db.length, 4);
  await app.page.evaluate(async () => {
    const d = await new Promise((res) => { const r = indexedDB.open('catnotes', 1); r.onsuccess = () => res(r.result); });
    const t = d.transaction('photos', 'readwrite'); const st = t.objectStore('photos');
    for (const id of ['p1', 'p2']) { const g = st.get(id); g.onsuccess = () => st.put({ ...g.result, exported: true }); }
    await new Promise((res) => (t.oncomplete = res)); d.close();
  });
  await app.reload();
  await app.nav('#/review');
  await app.page.click('text=Clear sent photos');
  await app.settle();
  const photos = await app.dump('photos');
  for (const p of photos) {
    assert.ok(p.thumb, `${p.id} keeps its thumbnail`);
    assert.equal(p.blob === null, ['p1', 'p2'].includes(p.id), `${p.id} full-size ${p.blob ? 'kept' : 'cleared'}`);
  }
  await app.done();
});

test('[R25] photos older than the chosen number of weeks are cleared automatically', async () => {
  const app = await env.open();
  await app.seed({
    cats: [A],
    shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }],
    photos: [
      { id: 'old', catId: 'a', shiftId: 's1', createdAt: Date.now() - 10 * WEEK },
      { id: 'new', catId: 'a', shiftId: 's1', createdAt: Date.now() - 1 * WEEK },
    ],
    settings: { keepWeeks: 4 },
  });
  const photos = await app.dump('photos');
  assert.equal(photos.find((p) => p.id === 'old').blob, null);
  assert.ok(photos.find((p) => p.id === 'old').thumb, 'thumbnail kept');
  assert.ok(photos.find((p) => p.id === 'new').blob, 'recent photo kept');
  await app.done();

  const never = await env.open();
  await never.seed({
    cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }],
    photos: [{ id: 'old', catId: 'a', shiftId: 's1', createdAt: Date.now() - 52 * WEEK }],
  });
  assert.ok((await never.dump('photos'))[0].blob, 'default is never auto-delete');
  await never.done();
});

test('[R50] the camera button stays on screen, photos show at the top, and phrases are folded', async () => {
  const app = await env.open();
  await app.seed({ cats: [{ id: 'a', name: 'Pixel', acr: '', status: 'active' }], shifts: [{ id: 's1', date: '2020-01-04', blocks: [{ catId: 'a' }] }] });
  await app.openCat('Pixel');
  await app.page.setViewportSize({ width: 390, height: 640 });
  assert.equal(await app.page.locator('button.chip:visible').count(), 0);
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.page.waitForSelector('.photos img');
  const shoot = app.page.locator('.actionbar .shoot');
  const tabs = await app.page.locator('.tabbar').boundingBox();
  for (const y of [0, 9999]) {
    await app.page.evaluate((v) => window.scrollTo(0, v), y);
    const b = await shoot.boundingBox();
    assert.ok(b.y > 300 && b.y + b.height <= tabs.y, `camera button off screen or under the tabs at ${y}: ${b.y}`);
  }
  // the last button on the page can still be scrolled clear of the bar
  const last = await app.page.locator('text=Not here today').boundingBox();
  assert.ok(last.y + last.height <= (await app.page.locator('.actionbar').boundingBox()).y);
  await app.page.evaluate(() => window.scrollTo(0, 0));
  assert.ok((await app.page.locator('.photos >> nth=0').boundingBox()).y < 150, "today's photos at the top");
  await app.done();
});

test('[R52] in the photo viewer Delete is on the left and Close on the right', async () => {
  const app = await env.open();
  await app.seed({ cats: [{ id: 'a', name: 'Pixel', acr: '', status: 'active' }], shifts: [{ id: 's1', date: '2020-01-04', blocks: [{ catId: 'a' }] }] });
  await app.openCat('Pixel');
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.page.click('.photos img');
  await app.page.waitForSelector('.overlay .row button');
  const buttons = app.page.locator('.overlay .row button');
  assert.deepEqual(await buttons.allTextContents(), ['Delete', 'Use as cat’s picture', 'Close']);
  await app.done();
});

test('[R54] photos of a cat can be swiped through, and Delete acts on the one shown', async () => {
  const app = await env.open();
  await app.seed({ cats: [{ id: 'a', name: 'Pixel', acr: '', status: 'active' }], shifts: [{ id: 's1', date: '2020-01-04', blocks: [{ catId: 'a' }] }] });
  await app.openCat('Pixel');
  for (const [n, word] of ['one', 'two', 'three'].entries()) {
    await app.chooseFile('text=Take photo', await app.image([word]));
    await app.page.waitForFunction((k) => document.querySelectorAll('.photos img').length === k, n + 1);
  }
  await app.page.click('.photos img >> nth=0');
  const shown = () => app.page.textContent('.pager span');
  const swipe = async (dx) => {
    const b = await app.page.locator('.overlay img').boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await app.page.mouse.move(x, y);
    await app.page.mouse.down();
    await app.page.mouse.move(x + dx, y + 5, { steps: 4 });
    await app.page.mouse.up();
  };
  await app.page.waitForSelector('.pager');
  assert.match(await shown(), /^1 of 3/);
  await swipe(-120);
  assert.match(await shown(), /^2 of 3/);
  await swipe(-10); // a tap or wobble doesn't move
  assert.match(await shown(), /^2 of 3/);
  await swipe(120);
  await swipe(120); // stops at the first
  assert.match(await shown(), /^1 of 3/);
  await app.page.click('[aria-label="Next photo"]');
  const second = (await app.dump('photos')).sort((a, b) => a.createdAt - b.createdAt)[1];
  await app.page.click('.overlay >> text=Delete');
  await app.page.waitForFunction(() => document.querySelectorAll('.photos img').length === 2);
  assert.ok(!(await app.dump('photos')).some((p) => p.id === second.id), 'the shown photo was deleted');
  await app.done();
});
