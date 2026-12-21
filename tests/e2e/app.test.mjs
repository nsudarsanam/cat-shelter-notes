// End-to-end smoke test: real browser, real on-device text reading, offline storage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let server, browser, page, base;
const errors = [];

before(async () => {
  server = await serve(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Dax' : undefined));
});

after(async () => {
  await browser?.close();
  server?.close();
});

// Draws a fake kennel sheet and returns it as JPEG bytes.
async function fakeImage(lines, color = '#f4f1e8') {
  const b64 = await page.evaluate(([lines, color]) => {
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 700;
    const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 1200, 700);
    g.fillStyle = '#000'; g.font = '64px sans-serif';
    lines.forEach((t, i) => g.fillText(t, 60, 120 + i * 130));
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [lines, color]);
  return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

const chooseFile = async (clickText, file) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(clickText)]);
  await fc.setFiles(file);
};

test('scan a kennel sheet, write notes, take a photo, build the report', async () => {
  await page.goto(base);
  await page.click('text=Start today');
  await page.click('button:has-text("Scan kennel sheet")');

  await chooseFile('text=Take photo of sheet', await fakeImage(['Name: Pixel', 'ACR 1234567890123', 'Breed: Domestic Shorthair']));
  await page.waitForSelector('text=ACR number (check', { timeout: 120_000 });
  assert.equal(await page.inputValue('input[placeholder="ACR number"]'), '1234567890123');
  assert.equal(await page.inputValue('input[placeholder="Cat’s name"]'), 'Pixel');

  await page.click('text=Use this cat');
  await page.fill('textarea >> nth=0', 'Played with the noodle through the bars.');
  await page.click('button.chip:has-text("Gave dry treats")');
  await chooseFile('text=Take photo', await fakeImage(['cat'], '#8899aa'));
  await page.waitForSelector('.photos img');

  await page.click('text=‹ Back');
  await page.click('button:has-text("+ Cat")'); // prompt answers "Dax"
  await page.fill('textarea >> nth=0', 'Sat with Dax.');
  await page.waitForTimeout(500); // let the debounced save land

  await page.goto(base + '#/review');
  await page.waitForSelector('text=Copy report');
  assert.equal(await page.textContent('pre.out'), 'Pixel - Played with the noodle through the bars. Gave dry treats.\n\nDax - Sat with Dax.');
});

test('notes and photos survive a reload, and a rescanned cat is recognised', async () => {
  await page.reload();
  await page.waitForSelector('text=Copy report');
  assert.match(await page.textContent('pre.out'), /^Pixel - /);

  await page.goto(base + '#/scan');
  await chooseFile('text=Take photo of sheet', await fakeImage(['Name: Pixel', 'ACR 1234567890123']));
  await page.waitForSelector('text=ACR number (check', { timeout: 120_000 });
  assert.match(await page.textContent('body'), /Known cat: Pixel/);
});

test('no uncaught errors in the page', () => {
  assert.deepEqual(errors, []);
});
