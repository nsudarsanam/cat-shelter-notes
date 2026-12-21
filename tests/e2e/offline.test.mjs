import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

test('[R27] once loaded, the whole app works offline, including reading a kennel sheet', async () => {
  const app = await env.open({ sw: true });
  await app.goto();
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.waitForFunction(async () => (await (await caches.open('catnotes-v1')).keys()).length >= 17, null, { timeout: 90_000 });

  await app.ctx.setOffline(true);
  await app.reload(); // loads from the offline cache
  await app.page.click('text=Start today');
  await app.page.waitForSelector('text=Scan kennel sheet');
  await app.scanSheet(['Name: Pixel', 'ACR 1234567890123']);
  assert.equal(await app.page.inputValue('input[placeholder="ACR number"]'), '1234567890123');
  await app.page.click('text=Use this cat');
  await app.writeNote('Written with no signal.');
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.page.waitForSelector('.photos img');
  assert.equal(await app.report(), 'Pixel - Written with no signal.');
  await app.done();
});

test('[R28] the app never talks to any other site (notes, photos and scans stay on the phone)', async () => {
  const app = await env.open();
  await app.seed({ shifts: [{ id: 's1', date: day(1), blocks: [] }] });
  await app.scanSheet(['Name: Pixel', 'ACR 1234567890123']);
  await app.page.click('text=Use this cat');
  await app.writeNote('A private note.');
  await app.chooseFile('text=Take photo', await app.image(['cat']));
  await app.page.waitForSelector('.photos img');
  await app.report();
  await app.nav('#/cats');
  await app.nav('#/settings');
  const foreign = app.requests.filter((u) => !u.startsWith(env.base) && !u.startsWith('blob:') && !u.startsWith('data:'));
  assert.deepEqual(foreign, []);
  // and nothing is sent to our own server beyond static files
  assert.ok(app.requests.every((u) => !/[?&](note|name|acr)=/i.test(u)));
  await app.done();
});
