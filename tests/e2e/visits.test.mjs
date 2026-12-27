import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const A = cat('a', 'Pixel'), B = cat('b', 'Dax');
const base = (blocks = [{ catId: 'a' }, { catId: 'b' }], extra = {}) => ({ cats: [A, B], shifts: [{ id: 's1', date: day(1), blocks }], ...extra });
const NOTES = 'textarea[data-field="text"]';

async function newVisit(app) {
  await app.nav('#/');
  await app.page.click('button:has-text("+ Visit")');
  await app.page.waitForSelector('h1:has-text("Adoption visit")');
}
const addViewed = (app, name, reaction) => app.page.click(`button.chip:has-text("+ ${name}")`).then(async () => {
  if (reaction) await app.page.fill(`.card:has-text("${name}") input`, reaction);
});
const outcome = (app, key) => app.page.click(`button[data-outcome="${key}"]`);

test('[R31] a visit can be logged with cats viewed, reactions, an outcome and notes, then edited and deleted', async () => {
  const app = await env.open();
  await app.seed(base());
  await newVisit(app);
  await addViewed(app, 'Pixel', 'loved her, she was shy');
  await addViewed(app, 'Dax', 'not a fit');
  await outcome(app, 'return');
  await app.page.fill(NOTES, 'Wants a quiet lap cat.');
  await app.page.fill('input[placeholder="Name"]', 'Jane Smith');
  await app.settle();

  await app.reload(); // everything is saved
  await app.nav('#/');
  const card = await app.page.textContent('.card.tap:has-text("Adoption visit")');
  assert.match(card, /Pixel \(loved her, she was shy\) and Dax \(not a fit\)/);
  await app.page.click('.card.tap:has-text("Adoption visit")');
  await app.page.waitForSelector('h1:has-text("Adoption visit")');
  assert.equal(await app.page.inputValue('input[placeholder="Name"]'), 'Jane Smith');
  assert.equal(await app.page.inputValue(NOTES), 'Wants a quiet lap cat.');

  // edit: remove Dax, change the reaction
  await app.page.click('.card:has-text("Dax") >> text=Remove');
  await app.page.fill('.card:has-text("Pixel") input', 'purred a lot');
  await app.settle();
  const [shift] = await app.dump('shifts');
  const visit = shift.blocks.find((b) => b.type === 'visit');
  assert.deepEqual(visit.viewed, [{ catId: 'a', reaction: 'purred a lot' }]);
  assert.equal(visit.outcome, 'return');

  // delete
  await app.page.click('text=Delete visit');
  await app.page.waitForSelector('input[type=search]');
  assert.equal((await app.dump('shifts'))[0].blocks.filter((b) => b.type === 'visit').length, 0);
  await app.done();
});

test('[R38] the visit paragraph is previewed live and sits in the report in order', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Pixel note' }, { catId: 'b', text: 'Dax note' }]));
  await newVisit(app);
  assert.match(await app.page.textContent('.last'), /A PA came in\./);
  await addViewed(app, 'Dax', 'sweet boy');
  await outcome(app, 'looking');
  await app.page.fill(NOTES, 'Left a number.');
  assert.match(await app.page.textContent('.last'), /A PA came in and looked at Dax \(sweet boy\)\. They were just looking\. Left a number\./);
  await app.settle();
  assert.equal(await app.report(),
    '[b]Pixel[/b]\nPixel note\n\n[b]Dax[/b]\nDax note');
  assert.equal(await app.adoptionReport(), '[b]Adoptions[/b]\nA PA came in and looked at Dax (sweet boy). They were just looking. Left a number.');
  // cats can be reordered among themselves; the visit is its own post
  assert.equal(await app.page.locator('.card.row >> nth=2 >> button:has-text("▲")').isDisabled(), true);
  await app.page.click('.card.row >> nth=1 >> button:has-text("▲")');
  await app.page.waitForFunction(() => document.querySelector('pre.out').textContent.startsWith('[b]Dax[/b]'));
  const reordered = await app.page.textContent('pre.out');
  assert.ok(!reordered.includes('A PA came in'), 'the visit is not in the shift report');
  await app.done();
});

test('[R38] an empty visit is not in the report', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Pixel note' }]));
  await newVisit(app);
  assert.equal(await app.report(), '[b]Pixel[/b]\nPixel note');
  await app.done();
});

test('[R39] visitor name, contact and household stay out of the report, previews and backups', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Pixel note' }]));
  await newVisit(app);
  await addViewed(app, 'Pixel', 'friendly');
  await outcome(app, 'looking');
  await app.page.fill('input[placeholder="Name"]', 'Jane Smith');
  await app.page.fill('input[placeholder="Contact"]', 'jane@example.com');
  await app.page.fill('textarea[data-field="household"]', 'two kids and a dog');
  await app.settle();
  const secrets = ['Jane', 'Smith', 'jane@example.com', 'two kids', 'dog'];

  const report = await app.report();
  for (const s of secrets) assert.ok(!report.includes(s), `report leaks ${s}`);
  const adoption = await app.adoptionReport();
  for (const s of secrets) assert.ok(!adoption.includes(s), `adoption report leaks ${s}`);
  assert.match(adoption, /A PA came in and looked at Pixel \(friendly\)/);
  await app.nav('#/');
  const home = await app.page.textContent('.page');
  for (const s of secrets) assert.ok(!home.includes(s), `shift list leaks ${s}`);
  await app.nav('#/settings');
  await app.page.click('text=Export backup');
  await app.page.waitForFunction(() => window.__sharedFiles);
  const json = await app.page.evaluate(() => window.__sharedFiles[0].text());
  for (const s of secrets) assert.ok(!json.includes(s), `backup leaks ${s}`);
  assert.match(json, /friendly/, 'the visit itself is still backed up');

  const stored = JSON.stringify(await app.dump('shifts'));
  assert.ok(stored.includes('Jane Smith'), 'details are kept on the phone for the volunteer');
  await app.done();
});

test('[R40] adopting a cat marks it gone, records the date, and changing the outcome brings it back', async () => {
  const app = await env.open();
  await app.seed(base());
  await newVisit(app);
  await addViewed(app, 'Pixel');
  await outcome(app, 'adopted'); // only one cat viewed, so it is chosen automatically
  await app.settle();
  let pixel = (await app.dump('cats')).find((c) => c.id === 'a');
  assert.equal(pixel.status, 'gone');
  assert.equal(pixel.adoptedOn, day(1));
  assert.match(await app.page.textContent('.last'), /Pixel was adopted\./);
  const roster = await app.rosterNames();
  assert.ok(roster.includes('Dax') && !roster.includes('Pixel'), 'Pixel leaves the roster (she had no note)');

  await app.page.click('.card.tap:has-text("Adoption visit")');
  await app.page.waitForSelector('h1:has-text("Adoption visit")');
  await outcome(app, 'return');
  await app.settle();
  pixel = (await app.dump('cats')).find((c) => c.id === 'a');
  assert.equal(pixel.status, 'active');
  assert.equal(pixel.adoptedOn, undefined);
  assert.ok((await app.rosterNames()).includes('Pixel'), 'back on the roster');
  await app.done();
});

test('[R40] an adopted cat that has a note stays in this shift\'s report; deleting the visit undoes the adoption', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Said goodbye to Pixel.' }, { catId: 'b' }]));
  await newVisit(app);
  await addViewed(app, 'Pixel');
  await addViewed(app, 'Dax');
  await outcome(app, 'adopted');
  await app.page.selectOption('select', { label: 'Pixel' }); // two cats viewed, so choose
  await app.settle();
  assert.equal((await app.dump('cats')).find((c) => c.id === 'a').status, 'gone');
  assert.match(await app.report(), /^\[b\]Pixel\[\/b\]\nSaid goodbye to Pixel\.$/);
  assert.match(await app.adoptionReport(), /^\[b\]Adoptions\[\/b\]\nA PA came in and looked at Pixel and Dax\. Pixel was adopted\.$/);

  await app.nav('#/');
  await app.page.click('.card.tap:has-text("Adoption visit")');
  await app.page.click('text=Delete visit');
  await app.page.waitForSelector('input[type=search]');
  assert.equal((await app.dump('cats')).find((c) => c.id === 'a').status, 'active');
  await app.nav('#/catinfo/a');
  assert.doesNotMatch(await app.page.textContent('.page'), /Adopted/);
  await app.done();
});

test('[R40] the cat\'s history shows when it was adopted', async () => {
  const app = await env.open();
  await app.seed(base());
  await newVisit(app);
  await addViewed(app, 'Dax');
  await outcome(app, 'adopted');
  await app.settle();
  await app.nav('#/catinfo/b');
  assert.match(await app.page.textContent('.page'), /Adopted .*2020/);
  await app.done();
});

test('[R41] old visitor details are cleared automatically but the paragraph stays', async () => {
  const app = await env.open();
  const visit = { type: 'visit', name: 'Jane Smith', contact: 'jane@example.com', household: 'a dog', viewed: [{ catId: 'a', reaction: 'sweet' }], outcome: 'return', text: '' };
  await app.seed(base([{ catId: 'a' }, visit], { settings: { clearVisitorDays: 30 } }));
  const [shift] = await app.dump('shifts');
  const v = shift.blocks.find((b) => b.type === 'visit');
  assert.deepEqual([v.name, v.contact, v.household], ['', '', '']);
  assert.match(await app.adoptionReport(), /A PA came in and looked at Pixel \(sweet\)\. They may come back\./);
  await app.done();

  const never = await env.open();
  await never.seed(base([{ catId: 'a' }, visit]));
  assert.equal((await never.dump('shifts'))[0].blocks.find((b) => b.type === 'visit').name, 'Jane Smith', 'default is never');
  await never.done();
});

test('[R41] the number of days is set in Settings', async () => {
  const app = await env.open();
  await app.seed(base());
  await app.nav('#/settings');
  const input = app.page.locator('label:has-text("Clear visitors") + input');
  await input.fill('14');
  await input.press('Tab');
  await app.settle();
  const [meta] = (await app.dump('meta')).filter((m) => m.key === 'settings');
  assert.equal(meta.value.clearVisitorDays, 14);
  await app.done();
});

test('[R31] the visit screen shows no stray "null" or "undefined", whatever the outcome', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Pixel note' }]));
  await newVisit(app);
  const clean = async () => assert.doesNotMatch(await app.page.textContent('.page'), /null|undefined/);
  await clean();
  for (const o of ['looking', 'adopted', 'looking']) {
    await outcome(app, o);
    await app.settle();
    await clean();
  }
  await app.done();
});

test('[R51] the adoption report is copied on its own, and only offered when there was a visit', async () => {
  const app = await env.open();
  await app.seed(base([{ catId: 'a', text: 'Pixel note' }]));
  await app.nav('#/review');
  assert.equal(await app.page.locator('text=Copy adoption report').count(), 0);
  await newVisit(app);
  await addViewed(app, 'Pixel');
  await app.settle();
  await app.nav('#/review');
  await app.page.click('text=Copy adoption report');
  assert.equal(await app.page.evaluate(() => navigator.clipboard.readText()), '[b]Adoptions[/b]\nA PA came in and looked at Pixel.');
  await app.page.click('text=Copy shift report');
  assert.equal(await app.page.evaluate(() => navigator.clipboard.readText()), '[b]Pixel[/b]\nPixel note');
  await app.done();
});
