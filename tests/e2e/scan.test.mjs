import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const empty = (id = 's1') => ({ id, date: day(1), blocks: [] });

test('[R11] name and ACR can be edited; ACR is optional; the report uses the new name', async () => {
  const app = await env.open();
  await app.seed({ cats: [cat('a', 'Pixl')], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', text: 'hi' }] }] });
  await app.openCat('Pixl');
  await app.page.fill('input[type=text]:not([placeholder])', 'Pixel');
  await app.page.press('input[type=text]:not([placeholder])', 'Tab');
  await app.page.fill('input[placeholder="ACR number"]', 'acr 123-45');
  await app.page.press('input[placeholder="ACR number"]', 'Tab');
  await app.settle();
  const [c] = await app.dump('cats');
  assert.equal(c.name, 'Pixel');
  assert.equal(c.acr, '12345');
  assert.equal(await app.report(), '[b]Pixel[/b]\nhi');

  // a cat with no ACR is fine
  await app.scanTyped({ name: 'Dax' });
  assert.equal((await app.dump('cats')).find((x) => x.name === 'Dax').acr, '');
  await app.done();
});

test('[R12] scanning reads the ACR number and name on the phone, and the person can correct them', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.scanSheet(['Name: Pixel', 'ACR 1234567890123', 'Breed: Domestic Shorthair']);
  assert.equal(await app.page.inputValue('input[placeholder="ACR number"]'), '1234567890123');
  assert.equal(await app.page.inputValue('input[placeholder="Cat’s name"]'), 'Pixel');
  await app.page.fill('input[placeholder="ACR number"]', '1234567890124'); // fix a misread
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  const cats = await app.dump('cats');
  assert.equal(cats.length, 1);
  assert.equal(cats[0].acr, '1234567890124');
  assert.equal(cats[0].name, 'Pixel');
  await app.done();
});

test('[R12] when the sheet cannot be read, the person can type the details instead', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.scanSheet(['nothing useful here']);
  assert.equal(await app.page.inputValue('input[placeholder="ACR number"]'), '');
  await app.page.fill('input[placeholder="Cat’s name"]', 'Olive');
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  assert.equal((await app.dump('cats'))[0].name, 'Olive');
  await app.done();
});

test('[R13] a scan recognises a known cat by ACR, even if the name is not read', async () => {
  const app = await env.open();
  await app.seed({ cats: [cat('a', 'Pixel', { acr: '1234567890123' })], shifts: [empty()] });
  await app.scanSheet(['ACR 1234567890123']);
  assert.match(await app.page.textContent('.page'), /Known cat: Pixel/);
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  assert.equal((await app.dump('cats')).length, 1, 'no duplicate created');
  assert.equal(await app.page.textContent('h1'), 'Pixel');
  await app.done();
});

test('[R13] a typed name matches a known cat; an unknown one is created', async () => {
  const app = await env.open();
  await app.seed({ cats: [cat('a', 'Pixel')], shifts: [empty()] });
  await app.scanTyped({ name: 'pixel' });
  assert.equal((await app.dump('cats')).length, 1);
  await app.scanTyped({ name: 'Dax', acr: '777888999000' });
  const cats = await app.dump('cats');
  assert.equal(cats.length, 2);
  assert.equal(cats.find((c) => c.name === 'Dax').acr, '777888999000');
  assert.deepEqual(await app.rosterNames(), ['Pixel', 'Dax']);
  await app.done();
});

test('[R13] same name with a different ACR asks: same cat updates the ACR, different cat creates a new one', async () => {
  const same = await env.open();
  await same.seed({ cats: [cat('a', 'Pixel', { acr: '111111111111' })], shifts: [empty()] });
  await same.answers.push(undefined); // OK = same cat
  await same.scanTyped({ name: 'Pixel', acr: '222222222222' });
  assert.match(same.dialogs.at(-1), /same cat/);
  let cats = await same.dump('cats');
  assert.equal(cats.length, 1);
  assert.equal(cats[0].acr, '222222222222');
  await same.done();

  const different = await env.open();
  await different.seed({ cats: [cat('a', 'Pixel', { acr: '111111111111' })], shifts: [empty()] });
  different.answers.push(false); // Cancel = different cat
  await different.scanTyped({ name: 'Pixel', acr: '222222222222' });
  cats = await different.dump('cats');
  assert.equal(cats.length, 2);
  assert.deepEqual(cats.map((c) => c.acr).sort(), ['111111111111', '222222222222']);
  await different.done();
});

test('[R13] scanning a cat that was marked gone brings it back', async () => {
  const app = await env.open();
  await app.seed({ cats: [cat('a', 'Pixel', { acr: '123456789012', status: 'gone' })], shifts: [empty()] });
  await app.scanTyped({ name: 'Pixel', acr: '123456789012' });
  assert.equal((await app.dump('cats'))[0].status, 'active');
  assert.deepEqual(await app.rosterNames(), ['Pixel']);
  await app.done();
});

test('[R14] a new cat needs a name or an ACR number; either one is enough', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.scanTyped({ expectCat: false });
  assert.match(app.dialogs.at(-1), /name or an ACR/i);
  assert.equal((await app.dump('cats')).length, 0);
  assert.match(app.page.url(), /#\/scan/);
  await app.page.fill('input[placeholder="ACR number"]', '555666777888'); // same form, now with a number
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  const [c] = await app.dump('cats');
  assert.equal(c.name, '');
  assert.equal(c.acr, '555666777888');
  assert.equal(await app.page.textContent('h1'), 'ACR 555666777888');
  await app.done();
});

test('[R11] [R2] a cat with only an ACR number shows as that number in the list and report', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.nav('#/');
  app.answers.push('', '1234567');
  await app.addByHand();
  await app.page.waitForSelector('textarea');
  await app.writeNote('ate well');
  assert.deepEqual(await app.rosterNames(), ['ACR 1234567']);
  assert.equal(await app.report(), '[b]ACR 1234567[/b]\nate well');
  // naming it later switches the report to the name; a blank name falls back again
  await app.openCat('ACR 1234567');
  const name = 'input[type=text]:not([placeholder])';
  await app.page.fill(name, 'Miso');
  await app.page.press(name, 'Tab');
  await app.settle();
  assert.equal(await app.report(), '[b]Miso[/b]\nate well');
  await app.openCat('Miso');
  await app.page.fill(name, '');
  await app.page.press(name, 'Tab');
  await app.settle();
  assert.equal(await app.report(), '[b]ACR 1234567[/b]\nate well');
  await app.done();
});

test('[R15] the sheet photo is kept with the cat but not shown with the cat photos', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.scanSheet(['Name: Pixel', 'ACR 1234567890123']);
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  const photos = await app.dump('photos');
  assert.equal(photos.length, 1);
  assert.equal(photos[0].kind, 'sheet');
  assert.equal(photos[0].catId, (await app.dump('cats'))[0].id);
  assert.equal(await app.page.locator('.photos img').count(), 0, 'not in the cat photo strip');
  await app.page.click('text=History');
  await app.page.waitForSelector('text=Kennel sheet');
  assert.equal(await app.page.locator('.photos img').count(), 1);
  await app.done();
});

test('[R16] cats can be added by hand, and the same name is not added twice', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.nav('#/');
  app.answers.push('Dax', '555');
  await app.addByHand();
  await app.page.waitForSelector('textarea');
  await app.nav('#/');
  app.answers.push('dax', '');
  await app.addByHand();
  await app.page.waitForSelector('textarea');
  const cats = await app.dump('cats');
  assert.equal(cats.length, 1);
  assert.equal(cats[0].name, 'Dax');
  assert.equal(cats[0].acr, '555');
  assert.equal((await app.dump('shifts'))[0].blocks.length, 1);
  await app.done();
});

test('[R55] the sex can be set when adding a cat and changed on its page', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.nav('#/scan');
  await app.page.click('text=Type it instead');
  await app.page.fill('input[placeholder="Cat’s name"]', 'Pixel');
  await app.page.selectOption('select[data-field="sex"]', 'female');
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  assert.equal((await app.dump('cats'))[0].sex, 'female');
  assert.equal(await app.page.inputValue('select[data-field="sex"]'), 'female');
  await app.page.selectOption('select[data-field="sex"]', 'male');
  await app.settle();
  assert.equal((await app.dump('cats'))[0].sex, 'male');
  await app.done();
});

test('[R55] the sex is filled in from a sheet saved earlier, once, without overriding a choice', async () => {
  const app = await env.open();
  await app.seed({ shifts: [empty()] });
  await app.scanSheet(['ACR 1234567', 'Sex: Female']);
  await app.page.fill('input[placeholder="Cat’s name"]', 'Pixel');
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  const forget = () => app.page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('catnotes', 1); r.onsuccess = () => res(r.result); });
    const store = () => db.transaction('cats', 'readwrite').objectStore('cats');
    const cat = await new Promise((res) => { const r = store().getAll(); r.onsuccess = () => res(r.result[0]); });
    delete cat.sex;
    await new Promise((res) => { store().put(cat).onsuccess = res; });
  });
  await forget();
  await app.reload();
  for (let i = 0; i < 300 && (await app.dump('cats'))[0].sex !== 'female'; i++) await app.page.waitForTimeout(200);
  assert.equal((await app.dump('cats'))[0].sex, 'female');
  await app.done();
});
