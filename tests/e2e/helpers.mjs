// Shared helpers for the browser tests. Each `env.open()` gives a fresh, empty "phone" (new IndexedDB).
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

export async function setup() {
  const server = await serve(0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const apps = [];
  return {
    base,
    async open({ sw = false } = {}) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: sw ? 'allow' : 'block',
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      // Record file pickers and stub the iOS share sheet so tests can see what would be shared.
      await ctx.addInitScript(() => {
        window.__inputs = [];
        const click = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function () {
          if (this.type === 'file') window.__inputs.push({ capture: this.getAttribute('capture'), multiple: this.multiple });
          return click.call(this);
        };
        navigator.canShare = () => true;
        navigator.share = async (d) => {
          window.__shared = (d.files || []).map((f) => ({ name: f.name, type: f.type, size: f.size }));
          window.__sharedFiles = d.files;
        };
      });
      const page = await ctx.newPage();
      const app = new App(base, ctx, page);
      apps.push(app);
      return app;
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}

export class App {
  constructor(base, ctx, page) {
    Object.assign(this, { base, ctx, page, errors: [], requests: [], dialogs: [], answers: [] });
    page.on('pageerror', (e) => this.errors.push(e.message));
    page.on('request', (r) => this.requests.push(r.url()));
    // answers: queue of strings (prompt text) or false (dismiss/cancel); default is OK / empty text.
    page.on('dialog', (d) => {
      this.dialogs.push(d.message());
      const a = this.answers.length ? this.answers.shift() : undefined;
      if (a === false) d.dismiss();
      else d.accept(typeof a === 'string' ? a : d.type() === 'prompt' ? '' : undefined);
    });
  }

  async goto(hash = '') {
    await this.page.goto(this.base + 'index.html' + hash);
    await this.page.waitForSelector('.page');
  }
  async reload() {
    await this.page.reload();
    await this.page.waitForSelector('.page');
  }
  async nav(hash) {
    await this.page.evaluate((h) => (location.hash = h), hash);
    await this.page.waitForFunction(() => document.body.dataset.rendered === location.hash && document.querySelector('.page'));
  }
  async clickStart() {
    await this.page.click('text=Start today');
    await this.page.waitForSelector('text=Start today', { state: 'detached' }); // new shift is created and shown
    await this.page.waitForSelector('input[type=search]');
  }
  settle = () => this.page.waitForTimeout(450); // lets debounced saves land

  async startShift() {
    await this.goto();
    await this.clickStart();
  }

  // IndexedDB access (reads blobs as sizes/dimensions so results are JSON-friendly)
  async seed({ cats = [], shifts = [], photos = [], settings = null }) {
    if (!this.page.url().startsWith(this.base)) await this.goto(); // opening the app creates the database
    await this.page.evaluate(async ({ cats, shifts, photos, settings }) => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('catnotes', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const blob = (w, h, color) => new Promise((res) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h); c.toBlob(res, 'image/jpeg', 0.8);
      });
      const put = (store, v) => new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(v); t.oncomplete = res; t.onerror = () => rej(t.error); });
      for (const c of cats) await put('cats', { status: 'active', acr: '', createdAt: 1, ...c });
      for (const s of shifts) await put('shifts', { createdAt: 1, ...s, blocks: s.blocks.map((b, i) => ({ id: `${s.id}-b${i}`, type: 'cat', text: '', flag: false, ...b })) });
      for (const p of photos) await put('photos', { kind: 'cat', exported: false, createdAt: Date.now(), ...p, blob: p.noBlob ? null : await blob(800, 600, '#789'), thumb: await blob(120, 90, '#789') });
      if (settings) await put('meta', { key: 'settings', value: settings });
      db.close();
    }, { cats, shifts, photos, settings });
    await this.reload();
  }

  dump(store) {
    return this.page.evaluate(async (store) => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('catnotes', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const rows = await new Promise((res) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); });
      db.close();
      const dims = async (b) => { if (!b) return null; const bm = await createImageBitmap(b); return { w: bm.width, h: bm.height, size: b.size }; };
      if (store !== 'photos') return rows;
      return Promise.all(rows.map(async (p) => ({ ...p, blob: await dims(p.blob), thumb: await dims(p.thumb) })));
    }, store);
  }

  async wipe() {
    await this.page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('catnotes', 1); r.onsuccess = () => res(r.result); });
      for (const s of ['cats', 'shifts', 'photos', 'meta']) await new Promise((res) => { const t = db.transaction(s, 'readwrite'); t.objectStore(s).clear(); t.oncomplete = res; });
      db.close();
    });
  }

  // Draws a JPEG with the given text lines (like a kennel sheet) or a plain picture.
  async image(lines = ['photo'], { w = 1200, h = 700, color = '#f4f1e8' } = {}) {
    const b64 = await this.page.evaluate(([lines, w, h, color]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, color); grad.addColorStop(1, '#ccd');
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      g.fillStyle = '#000'; g.font = `${Math.round(h / 11)}px sans-serif`;
      lines.forEach((t, i) => g.fillText(t, 60, h / 6 + i * (h / 5.4)));
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    }, [lines, w, h, color]);
    return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
  }

  async chooseFile(clickSelector, file) {
    const [fc] = await Promise.all([this.page.waitForEvent('filechooser'), this.page.click(clickSelector)]);
    await fc.setFiles(file);
  }

  // Scan screen helpers
  async scanTyped({ name = '', acr = '', expectCat = true }) {
    await this.nav('#/scan');
    await this.page.click('text=Type it instead');
    if (acr) await this.page.fill('input[placeholder="ACR number"]', acr);
    if (name) await this.page.fill('input[placeholder="Cat’s name"]', name);
    await this.page.click('text=Use this cat');
    if (expectCat) await this.page.waitForSelector('textarea'); // the cat's page has opened
  }
  async scanSheet(lines) {
    await this.nav('#/scan');
    await this.chooseFile('text=Take photo of sheet', await this.image(lines));
    await this.page.waitForSelector('text=ACR number (check', { timeout: 120_000 });
  }

  // Type in the search bar, then take the "add new cat" offer.
  async addByHand(query = 'zz') {
    await this.page.fill('input[type=search]', query);
    await this.page.click('text=Add new cat');
  }

  async openCat(name) {
    await this.nav('#/');
    await this.page.click(`.card.tap:has-text("${name}")`);
    await this.page.waitForSelector('textarea');
  }
  async writeNote(text) {
    await this.page.fill('textarea >> nth=0', text);
    await this.settle();
  }
  async report() {
    await this.nav('#/review');
    const pre = this.page.locator('pre.out.shift');
    return (await pre.count()) ? pre.textContent() : '';
  }
  async adoptionReport() {
    await this.nav('#/review');
    const pre = this.page.locator('pre.out.adoption');
    return (await pre.count()) ? pre.textContent() : '';
  }
  async rosterNames() {
    await this.nav('#/');
    return this.page.locator('.card.tap .name').allTextContents();
  }
  // End of a test: fail on any uncaught page error, then throw the phone away.
  async done() {
    const errs = this.errors;
    await this.ctx.close();
    assert.deepEqual(errs, [], 'uncaught errors in the page');
  }
}

export const day = (n) => `2020-01-${String(n).padStart(2, '0')}`; // fixed past dates for seeded shifts
export const cat = (id, name, extra = {}) => ({ id, name, ...extra });
