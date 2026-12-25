import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

test('[R26] a backup can be exported, the data wiped, and then restored', async () => {
  const app = await env.open();
  await app.seed({
    cats: [cat('a', 'Pixel', { acr: '123456789012' }), cat('b', 'Dax')],
    shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'Pixel note' }, { catId: 'b', text: 'Dax note' }] }],
    photos: [{ id: 'p1', catId: 'a', shiftId: 's1' }],
    settings: { phrases: ['Custom phrase'], people: ['Mary'], keepWeeks: 3 },
  });
  await app.nav('#/settings');
  await app.page.click('text=Export backup');
  await app.page.waitForFunction(() => window.__sharedFiles);
  const json = await app.page.evaluate(() => window.__sharedFiles[0].text());
  const name = await app.page.evaluate(() => window.__sharedFiles[0].name);
  assert.match(name, /^catnotes-backup-\d{4}-\d\d-\d\d\.json$/);
  const data = JSON.parse(json);
  assert.equal(data.cats.length, 2);
  assert.equal(data.shifts[0].blocks.length, 2);
  assert.ok(data.photos[0].thumb.startsWith('data:image/jpeg'), 'thumbnails included');
  assert.equal(data.photos[0].blob, null, 'full-size photos are not in the backup');

  await app.wipe();
  await app.reload();
  assert.equal((await app.dump('cats')).length, 0);

  await app.nav('#/settings');
  await app.chooseFile('text=Restore backup', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await app.page.waitForSelector('text=Restored');
  assert.equal((await app.dump('cats')).length, 2);
  assert.equal(await app.report(), '[b]Pixel[/b]\nPixel note\n\n[b]Dax[/b]\nDax note');
  const photos = await app.dump('photos');
  assert.equal(photos.length, 1);
  assert.ok(photos[0].thumb.w > 0);
  await app.nav('#/settings');
  assert.equal(await app.page.inputValue('label:has-text("Auto-delete") + input'), '3');
  await app.done();
});

test('[R26] restoring a file that is not a backup shows an error and keeps the data', async () => {
  const app = await env.open();
  await app.seed({ cats: [cat('a', 'Pixel')], shifts: [{ id: 's1', date: day(1), blocks: [] }] });
  await app.nav('#/settings');
  await app.chooseFile('text=Restore backup', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  await app.page.waitForTimeout(300);
  assert.match(app.dialogs.at(-1), /could not be restored/);
  assert.equal((await app.dump('cats')).length, 1);
  await app.done();
});

test('[R29] the storage meter shows how much space photos use', async () => {
  const app = await env.open();
  await app.seed({
    cats: [cat('a', 'Pixel')], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }],
    photos: [{ id: 'p1', catId: 'a', shiftId: 's1' }, { id: 'p2', catId: 'a', shiftId: 's1', noBlob: true }],
  });
  await app.nav('#/settings');
  assert.match(await app.page.textContent('.page'), /Photos: [\d.]+ (KB|MB|B) \(1 full-size, 2 total\)/);
  await app.done();
});

test('[R26] the Finish screen backs up the notes and shows when it was last done', async () => {
  const app = await env.open();
  await app.seed({ cats: [{ id: 'a', name: 'Pixel', acr: '', status: 'active' }], shifts: [{ id: 's1', date: '2020-01-01', blocks: [{ catId: 'a', text: 'ok' }] }] });
  await app.nav('#/review');
  assert.match(await app.page.textContent('.page'), /Never backed up/);
  await app.page.evaluate(() => { navigator.share = async () => { throw new DOMException('closed', 'AbortError'); }; });
  await app.page.click('text=Back up notes');
  await app.settle();
  assert.match(await app.page.textContent('.page'), /Never backed up/, 'closing the share sheet is not a backup');
  await app.page.evaluate(() => { navigator.share = async (d) => { window.__backup = d.files[0]; }; });
  await app.page.click('text=Back up notes');
  await app.page.waitForSelector('text=Last backup:');
  const json = await app.page.evaluate(() => window.__backup.text());
  assert.equal(JSON.parse(json).cats[0].name, 'Pixel');
  await app.done();
});
