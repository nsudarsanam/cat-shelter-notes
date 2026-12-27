import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, day, cat } from './helpers.mjs';

let env;
before(async () => (env = await setup()));
after(() => env.close());

const A = cat('a', 'Pixel');
const KEY = 'TEST-KEY-123';
const ON = { geminiOn: true, geminiKey: KEY };
const oneCat = (extra = {}) => ({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a' }] }], ...extra });
const SHEET = 'textarea[data-field="sheetText"]';
const EXTRA = 'textarea[data-field="text"]';

// Stands in for Google: records every call and answers with whatever `respond` returns.
async function mockGemini(app, respond) {
  const calls = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS' };
  await app.ctx.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls.push({ url: req.url(), headers: req.headers(), body: JSON.parse(req.postData() || '{}') });
    const r = await respond(calls.length);
    if (r.abort) return route.abort('internetdisconnected'); // looks like no signal to the app
    return route.fulfill({ status: r.status || 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(r.json) });
  });
  return calls;
}
const say = (text) => ({ json: { candidates: [{ content: { parts: [{ text }] } }] } });

async function takeNotesPhoto(app, size) {
  await app.chooseFile('button:has-text("✍️ Notes")', await app.image(['my handwriting'], size));
}
const sheetValue = (app) => app.page.inputValue(SHEET);
const waitSheet = (app, text) => app.page.waitForFunction(([sel, t]) => document.querySelector(sel)?.value.includes(t), [SHEET, text]);

test('[R32] Photo of my notes opens the camera and keeps the photo apart from the cat photos', async () => {
  const app = await env.open();
  await app.seed(oneCat());
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('.nphoto img');
  assert.equal((await app.page.evaluate(() => window.__inputs)).at(-1).capture, 'environment');
  const [p] = await app.dump('photos');
  assert.equal(p.kind, 'notes');
  assert.equal(p.catId, 'a');
  assert.equal(p.shiftId, 's1');
  assert.equal(await app.page.locator('.photos:not(:has(.nphoto)) img').count(), 0, 'not among the portrait photos');
  await app.nav('#/review');
  assert.equal(await app.page.isDisabled('button:has-text("Send 0 photos")'), true, 'notes photos are never sent to the portal');
  assert.match(await app.page.textContent('.page'), /0 photos/);
  await app.done();
});

test('[R22] notes photos are kept up to 2000 px so handwriting stays readable', async () => {
  const app = await env.open();
  await app.seed(oneCat());
  await app.openCat('Pixel');
  await takeNotesPhoto(app, { w: 4000, h: 3000 });
  await app.page.waitForSelector('.nphoto img');
  const [p] = await app.dump('photos');
  assert.ok(Math.max(p.blob.w, p.blob.h) <= 2000 && Math.max(p.blob.w, p.blob.h) > 1600, `${p.blob.w}x${p.blob.h}`);
  await app.done();
});

test('[R33] the notes photo is read by Gemini and the newest entry lands in the "From the sheet" box', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => say('Played with the noodle. Brushed him.'));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'Brushed him.');
  assert.equal(await sheetValue(app), 'Played with the noodle. Brushed him.');
  assert.equal(calls.length, 1);
  const parts = calls[0].body.contents[0].parts;
  assert.match(parts[0].text, /ONLY the newest handwritten entry/);
  assert.match(parts[0].text, /Today's date is \d{4}-\d\d-\d\d/);
  assert.equal(parts[1].inline_data.mime_type, 'image/jpeg');
  assert.ok(parts[1].inline_data.data.length > 1000, 'the photo is included');
  const [p] = await app.dump('photos');
  assert.equal(p.status, 'done');
  assert.ok(p.blob, 'photo kept so the text can be checked against it');
  // the text can be edited and is saved
  await app.page.fill(SHEET, 'Corrected text.');
  await app.settle();
  assert.equal(await app.report(), '[b]Pixel[/b]\nCorrected text.');
  await app.done();
});

test('[R33] a second photo adds to the text, and a photo with no handwriting adds nothing', async () => {
  const app = await env.open();
  const replies = ['First entry.', 'Second photo text.', 'NONE'];
  await mockGemini(app, (n) => say(replies[n - 1]));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'First entry.');
  await takeNotesPhoto(app);
  await waitSheet(app, 'Second photo text.');
  assert.equal(await sheetValue(app), 'First entry.\nSecond photo text.');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=No handwriting found');
  assert.equal(await sheetValue(app), 'First entry.\nSecond photo text.');
  await app.done();
});

test('[R34] with no connection the photo waits and is read when the connection returns', async () => {
  const app = await env.open();
  let online = false;
  const calls = await mockGemini(app, () => (online ? say('Read after reconnecting.') : { abort: true }));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=No connection');
  assert.equal((await app.dump('photos'))[0].status, 'waiting');
  assert.equal(calls.length, 1, 'tried once, then stopped');
  await app.nav('#/review');
  assert.match(await app.page.textContent('.page'), /1 handwritten note is not transcribed yet/);

  online = true;
  await app.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await app.page.waitForFunction(() => !document.body.textContent.includes('not transcribed yet'));
  assert.equal(await app.report(), '[b]Pixel[/b]\nRead after reconnecting.');
  assert.equal((await app.dump('photos'))[0].status, 'done');
  await app.done();
});

test('[R34] a refusal from Gemini shows the reason and Transcribe now retries', async () => {
  const app = await env.open();
  let bad = true;
  await mockGemini(app, () => (bad ? { status: 403, json: { error: { message: 'API key not valid.' } } } : say('Now it works.')));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=did not accept the key');
  assert.equal((await app.dump('photos'))[0].status, 'failed');
  bad = false;
  await app.page.click('text=Transcribe now');
  await waitSheet(app, 'Now it works.');
  assert.equal((await app.dump('photos'))[0].status, 'done');
  await app.done();
});

test('[R35] the note is the sheet text plus the extra notes, everywhere it is shown', async () => {
  const app = await env.open();
  await app.seed({
    cats: [A, cat('b', 'Dax')],
    shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', sheetText: 'Brushed him.', text: 'Also gave treats.' }, { catId: 'b', sheetText: 'Only from the sheet.' }] }],
  });
  assert.equal(await app.report(), '[b]Pixel[/b]\nBrushed him. Also gave treats.\n\n[b]Dax[/b]\nOnly from the sheet.');
  await app.nav('#/');
  assert.match(await app.page.textContent('.page'), /2 of 2 cats have notes/);
  assert.match(await app.page.textContent('.card.tap:has-text("Pixel")'), /Brushed him\. Also gave treats\./);
  await app.openCat('Pixel');
  assert.equal(await app.page.inputValue(SHEET), 'Brushed him.');
  assert.equal(await app.page.inputValue(EXTRA), 'Also gave treats.');
  await app.done();
});

test('[R35] typing extra notes after the sheet text keeps both', async () => {
  const app = await env.open();
  await mockGemini(app, () => say('From the paper.'));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'From the paper.');
  await app.page.fill(EXTRA, 'Added later on my phone.');
  await app.settle();
  assert.equal(await app.report(), '[b]Pixel[/b]\nFrom the paper. Added later on my phone.');
  await app.done();
});

test('[R36] transcription is off by default: a notes photo makes no request to Google', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => say('should never be used'));
  await app.seed(oneCat());
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('.nphoto img');
  assert.match(await app.page.textContent('.banner'), /off/i);
  assert.equal(await app.page.locator(SHEET).inputValue(), '');
  assert.equal(calls.length, 0);
  assert.deepEqual(app.requests.filter((u) => !u.startsWith(env.base) && !/^(blob|data):/.test(u)), []);
  await app.done();
});

test('[R36] switching it on in Settings stores the key only on the phone; the key goes in a header, not the address', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => say('Hello from the sheet.'));
  await app.seed(oneCat());
  await app.nav('#/settings');
  await app.page.fill('input[type=password]', KEY);
  await app.page.press('input[type=password]', 'Tab');
  await app.page.check('input[type=checkbox]');
  await app.settle();
  const [meta] = (await app.dump('meta')).filter((m) => m.key === 'settings');
  assert.equal(meta.value.geminiOn, true);
  assert.equal(meta.value.geminiKey, KEY);

  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'Hello from the sheet.');
  assert.equal(calls[0].headers['x-goog-api-key'], KEY);
  assert.ok(!calls[0].url.includes(KEY), 'key is not in the address');
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/.+:generateContent$/);
  const foreign = app.requests.filter((u) => !u.startsWith(env.base) && !/^(blob|data):/.test(u));
  assert.ok(foreign.every((u) => u.startsWith('https://generativelanguage.googleapis.com/')), foreign.join(', '));
  await app.done();
});

test('[R36] only notes photos are sent: not kennel-sheet scans and not cat photos', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => say('x'));
  await app.seed(oneCat({ settings: ON }));
  await app.scanSheet(['Name: Dax', 'ACR 5551234567890']);
  await app.page.click('text=Use this cat');
  await app.page.waitForSelector('textarea');
  await app.chooseFile('text=Take photo', await app.image(['portrait']));
  await app.page.waitForSelector('.photos img');
  await app.chooseFile('text=From library', await app.image(['portrait 2']));
  await app.page.waitForFunction(() => document.querySelectorAll('.photos img').length === 2);
  assert.equal(calls.length, 0);
  await app.done();
});

test('[R36] Test key reports success or the reason for failure', async () => {
  const app = await env.open();
  let good = true;
  await mockGemini(app, () => (good ? say('OK') : { status: 400, json: { error: { message: 'API key not valid.' } } }));
  await app.seed(oneCat());
  await app.nav('#/settings');
  await app.page.fill('input[type=password]', KEY);
  await app.page.click('text=Test key');
  await app.page.waitForSelector('text=Key works');
  good = false;
  await app.page.click('text=Test key');
  await app.page.waitForFunction(() => true);
  await app.page.waitForTimeout(500);
  assert.match(app.dialogs.at(-1), /key/i);
  await app.done();
});

test('[R26] the Gemini key is not in a backup, and restoring keeps the key already on the phone', async () => {
  const app = await env.open();
  await app.seed({ ...oneCat({ settings: { ...ON, phrases: ['Custom'] } }) });
  await app.nav('#/settings');
  await app.page.click('text=Export backup');
  await app.page.waitForFunction(() => window.__sharedFiles);
  const json = await app.page.evaluate(() => window.__sharedFiles[0].text());
  assert.ok(!json.includes(KEY), 'key is not in the backup file');
  assert.ok(json.includes('Custom'), 'other settings are');
  await app.chooseFile('text=Restore backup', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await app.page.waitForSelector('text=Restored');
  const [meta] = (await app.dump('meta')).filter((m) => m.key === 'settings');
  assert.equal(meta.value.geminiKey, KEY);
  await app.done();
});

test('[R37] Clear sent photos drops full-size copies of transcribed notes photos and keeps waiting ones', async () => {
  const app = await env.open();
  await app.seed({
    ...oneCat(),
    photos: [
      { id: 'done', catId: 'a', shiftId: 's1', kind: 'notes', status: 'done' },
      { id: 'wait', catId: 'a', shiftId: 's1', kind: 'notes', status: 'waiting' },
    ],
  });
  await app.nav('#/review');
  await app.page.click('text=Clear sent photos');
  await app.settle();
  const photos = await app.dump('photos');
  const byId = Object.fromEntries(photos.map((p) => [p.id, p]));
  assert.equal(byId.done.blob, null);
  assert.ok(byId.done.thumb);
  assert.ok(byId.wait.blob, 'a note still waiting to be read keeps its photo');
  await app.done();
});

// ---------- nothing left on "waiting" ----------
test('[R34] a photo taken while another is being read is not left waiting', async () => {
  const app = await env.open();
  let release;
  const slow = new Promise((r) => (release = r));
  await mockGemini(app, async (n) => {
    if (n === 1) await slow;
    return say(`entry ${n}`);
  });
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=reading…');
  await takeNotesPhoto(app);
  await app.page.waitForFunction(() => document.querySelectorAll('.nphoto').length === 2);
  release();
  await waitSheet(app, 'entry 2');
  assert.deepEqual((await app.dump('photos')).map((p) => p.status), ['done', 'done']);
  await app.done();
});

test('[R34] a waiting photo is retried when the app is brought back to the front', async () => {
  const app = await env.open();
  let online = false;
  await mockGemini(app, () => (online ? say('Back again.') : { abort: true }));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=No connection');
  online = true;
  await app.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitSheet(app, 'Back again.');
  await app.done();
});

test('[R34] a successful Test key offers to switch Gemini on, which reads the waiting photos', async () => {
  const app = await env.open();
  await mockGemini(app, () => say('OK'));
  await app.seed(oneCat({ settings: { geminiOn: false, geminiKey: '' } }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('.nphoto img');
  await app.nav('#/settings');
  await app.page.fill('input[type=password]', KEY);
  await app.page.click('text=Test key');
  await app.page.waitForFunction(() => document.querySelector('input[type=checkbox]').checked);
  assert.match(app.dialogs.at(-1), /Switch Gemini on/);
  await app.settle();
  assert.equal((await app.dump('photos'))[0].status, 'done');
  await app.done();
});

// ---------- fleshing out notes ----------
const polishReply = (map) => say(JSON.stringify(Object.entries(map).map(([id, text]) => ({ id, text }))));
const bullets = (settings) => ({
  cats: [A],
  shifts: [{ id: 's1', date: day(1), blocks: [
    { catId: 'a', text: '- ate well\n- played' },
    { type: 'visit', name: 'Jane Private', contact: 'jane@example.com', household: 'secret dog', viewed: [{ catId: 'a', reaction: 'liked' }], outcome: 'looking' },
  ] }],
  settings,
});

test('[R43] bullet points are fleshed out for the report, editable, and the original notes are kept', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => polishReply({ 's1-b0': 'Pixel ate well and we played.', nonsense: 'ignored' }));
  await app.seed(bullets(ON));
  await app.nav('#/review');
  await app.page.click('button:has-text("Flesh out my notes")');
  await app.page.waitForSelector('textarea[data-field="polished"]');
  assert.equal(await app.page.textContent('pre.out.shift'), '[b]Pixel[/b]\nPixel ate well and we played.');
  assert.match(await app.page.textContent('pre.out.adoption'), /^\[b\]Adoptions\[\/b\]\nA PA came in/);
  const sent = JSON.stringify(calls[0].body);
  for (const secret of ['Jane', 'example.com', 'secret dog']) assert.ok(!sent.includes(secret), `${secret} was sent`);
  assert.match(sent, /Never add, guess or embellish/);
  assert.match(sent, /must not read like a list/);
  assert.match(sent, /plain, friendly and conversational/);
  assert.match(sent, /written twice, say it once/);
  assert.equal((await app.dump('shifts'))[0].blocks[0].text, '- ate well\n- played', 'own notes untouched');

  await app.page.fill('textarea[data-field="polished"]', 'My edit.');
  await app.settle();
  await app.page.click('text=Copy shift report');
  assert.match(await app.page.evaluate(() => navigator.clipboard.readText()), /^\[b\]Pixel\[\/b\]\nMy edit\./);

  await app.page.click('text=Use my own words instead');
  await app.page.waitForFunction(() => document.querySelector('pre.out').textContent.startsWith('[b]Pixel[/b]\n- ate well'));
  await app.done();
});

test('[R43] changing a note drops the old fleshed-out version', async () => {
  const app = await env.open();
  await mockGemini(app, () => polishReply({ 's1-b0': 'Old paragraph.' }));
  await app.seed(bullets(ON));
  await app.nav('#/review');
  await app.page.click('button:has-text("Flesh out my notes")');
  await app.page.waitForSelector('textarea[data-field="polished"]');
  await app.openCat('Pixel');
  await app.writeNote('- hissed today');
  assert.match(await app.report(), /^\[b\]Pixel\[\/b\]\n- hissed today/);
  await app.done();
});

test('[R43] without a key nothing is sent and the button is not offered', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => say('[]'));
  await app.seed(bullets({}));
  await app.nav('#/review');
  assert.equal(await app.page.locator('button:has-text("Flesh out")').count(), 0);
  assert.equal(calls.length, 0);
  await app.done();
});

test('[R44] each cat shows a picture: the sharpest, or the one picked', async () => {
  const app = await env.open();
  await app.seed(oneCat());
  await app.openCat('Pixel');
  await app.chooseFile('text=Take photo', await app.image(['SHARP DETAIL', 'MORE DETAIL', 'EVEN MORE']));
  await app.page.waitForSelector('.photos img');
  await app.chooseFile('text=Take photo', await app.image([], { color: '#888888' }));
  await app.page.waitForFunction(() => document.querySelectorAll('.photos img').length === 2);
  const [first, second] = (await app.dump('photos')).sort((a, b) => a.createdAt - b.createdAt);
  assert.ok(first.score > second.score, 'detailed photo scores as sharper');
  await app.nav('#/');
  assert.equal(await app.page.locator('.card.tap img.avatar').count(), 1);
  await app.openCat('Pixel');
  await app.page.click('.photos img >> nth=1');
  await app.page.click('text=Use as cat’s picture');
  await app.settle();
  assert.equal((await app.dump('cats'))[0].photoId, second.id);
  await app.nav('#/cats');
  assert.equal(await app.page.locator('.card.tap img.avatar').count(), 1);
  await app.done();
});

test('[R44] [R25] the picture survives the automatic clean-up', async () => {
  const app = await env.open();
  await app.seed({ ...oneCat({ settings: { keepWeeks: 4 } }), photos: [{ id: 'p', catId: 'a', shiftId: 's1', createdAt: 1 }] });
  assert.equal((await app.dump('photos'))[0].blob, null);
  await app.nav('#/cats');
  assert.equal(await app.page.locator('img.avatar').count(), 1);
  await app.done();
});

// iPhone Safari can throw away a stored photo's data once its record is rewritten: a copy read
// earlier then fails with "The object can not be found here." Chromium doesn't, so imitate it.
function imitateSafariPhotoStorage() {
  const handedOut = new Map(); // photo id -> blobs read from storage
  const stale = new WeakSet();
  for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) {
    const getAll = proto.getAll;
    proto.getAll = function (...args) {
      const req = getAll.apply(this, args);
      req.addEventListener('success', () => {
        for (const r of req.result) if (r.blob) handedOut.set(r.id, [...(handedOut.get(r.id) || []), r.blob]);
      });
      return req;
    };
  }
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, ...rest) {
    const req = put.call(this, value, ...rest);
    for (const b of handedOut.get(value.id) || []) stale.add(b);
    return req;
  };
  const gone = () => new DOMException('The object can not be found here.', 'NotFoundError');
  const asDataURL = FileReader.prototype.readAsDataURL;
  FileReader.prototype.readAsDataURL = function (b) {
    if (stale.has(b)) throw gone();
    return asDataURL.call(this, b);
  };
  const buffer = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = function () {
    return stale.has(this) ? Promise.reject(gone()) : buffer.call(this);
  };
}

test('[R34] the photo is still readable on iPhone after its status is updated', async () => {
  const app = await env.open();
  await app.ctx.addInitScript(imitateSafariPhotoStorage);
  const calls = await mockGemini(app, () => say('Read on an iPhone.'));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'Read on an iPhone.');
  assert.ok(calls[0].body.contents[0].parts[1].inline_data.data.length > 1000);
  const [p] = await app.dump('photos');
  assert.equal(p.status, 'done');
  assert.ok(p.blob.size > 0, 'stored photo is intact');
  await app.done();
});

test('[R34] a photo whose data is lost asks to be taken again', async () => {
  const app = await env.open();
  await mockGemini(app, () => say('never'));
  await app.seed({ ...oneCat({ settings: ON }), photos: [{ id: 'lost', catId: 'a', shiftId: 's1', kind: 'notes', status: 'failed', noBlob: true }] });
  await app.openCat('Pixel');
  await app.page.click('text=Transcribe now');
  await app.page.waitForSelector('text=take it again');
  await app.done();
});

test('[R42] the version is shown in Settings and on a failed transcription, with the step that failed', async () => {
  const app = await env.open();
  await mockGemini(app, () => ({ status: 500, json: {} }));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=(while receiving the answer, ');
  await app.nav('#/settings');
  assert.match(await app.page.textContent('.page'), /App version: dev/);
  await app.done();
});

test('[R45] sheet text read earlier loses its date and name line from the box itself', async () => {
  const app = await env.open();
  await app.seed({ cats: [A], shifts: [{ id: 's1', date: day(1), blocks: [{ catId: 'a', sheetText: '12/24 Sam\nCuddled on lap.' }] }] });
  await app.openCat('Pixel');
  assert.equal(await app.page.inputValue('textarea[data-field="sheetText"]'), 'Cuddled on lap.');
  assert.equal((await app.dump('shifts'))[0].blocks[0].sheetText, 'Cuddled on lap.');
  await app.done();
});

test('[R34] a read that never finishes gives up, says so, and can be retried', async () => {
  const app = await env.open();
  let hang = true;
  await mockGemini(app, () => (hang ? new Promise(() => {}) : say('Second try worked.')));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await app.page.evaluate(() => (window.READ_LIMIT_MS = 500));
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=Took too long (while waiting for Gemini');
  hang = false;
  await app.page.click('text=Transcribe now');
  await waitSheet(app, 'Second try worked.');
  await app.done();
});

test('[R34] "Transcribe now" tapped while another photo is stuck is still carried out', async () => {
  const app = await env.open();
  let release;
  const slow = new Promise((r) => (release = r));
  await mockGemini(app, async (n) => {
    if (n === 1) { await slow; return say('first'); }
    return say('retried');
  });
  await app.seed({ ...oneCat({ settings: ON }), photos: [{ id: 'old', catId: 'a', shiftId: 's1', kind: 'notes', status: 'failed' }] });
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('text=reading…');
  await app.page.click('text=Transcribe now');
  release();
  await waitSheet(app, 'retried');
  assert.deepEqual((await app.dump('photos')).map((p) => p.status), ['done', 'done']);
  await app.done();
});

test('[R44] tapping a notes photo or a list picture shows it larger', async () => {
  const app = await env.open();
  await mockGemini(app, () => say('words'));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'words');
  await app.page.click('.nphoto img');
  await app.page.waitForSelector('.overlay img');
  await app.page.click('.overlay >> text=Close');
  await app.chooseFile('text=Take photo', await app.image(['CAT']));
  await app.page.waitForSelector('.photos:not(:has(.nphoto)) img');
  await app.nav('#/');
  await app.page.click('img.avatar');
  await app.page.waitForSelector('.overlay img');
  assert.match(app.page.url(), /#\/$/, 'the list did not open the cat');
  await app.done();
});

test('[R34] the read asks for little reasoning, and drops that setting if the model refuses it', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, (n) => (n === 1 ? { status: 400, json: { error: { message: 'Thinking level is not supported for this model.' } } } : say('Read anyway.')));
  await app.seed(oneCat({ settings: ON }));
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await waitSheet(app, 'Read anyway.');
  assert.equal(calls[0].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
  assert.equal(calls[1].body.generationConfig?.thinkingConfig, undefined);
  await app.done();
});

test('[R34] a photo waiting its turn behind another says queued', async () => {
  const app = await env.open();
  let release;
  const slow = new Promise((r) => (release = r));
  await mockGemini(app, async (n) => { if (n === 1) await slow; return say(`entry ${n}`); });
  await app.seed({ ...oneCat({ settings: ON }), photos: [{ id: 'old', catId: 'a', shiftId: 's1', kind: 'notes', status: 'failed', error: 'Took too long' }] });
  await app.openCat('Pixel');
  await takeNotesPhoto(app);
  await app.page.waitForSelector('.badge:text("reading…")');
  await app.page.click('text=Transcribe now');
  await app.page.waitForSelector('.badge:text("queued")');
  assert.equal(await app.page.locator('text=Took too long').count(), 0, 'old error hidden while queued');
  release();
  await waitSheet(app, 'entry 2');
  assert.equal(await app.page.locator('.badge:text("queued")').count(), 0);
  await app.done();
});

test('[R43] a pasted past post is sent as a style example only, and only when there is one', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => polishReply({ 's1-b0': 'Done.' }));
  await app.seed(bullets(ON));
  await app.nav('#/review');
  await app.page.click('button:has-text("Flesh out my notes")');
  await app.page.waitForSelector('textarea[data-field="polished"]');
  assert.doesNotMatch(JSON.stringify(calls[0].body), /style_example/);
  await app.nav('#/settings');
  await app.page.fill('textarea[data-field="writingSample"]', 'What a sweetie, she pawed me for more!');
  await app.page.press('textarea[data-field="writingSample"]', 'Tab');
  await app.settle();
  await app.nav('#/review');
  await app.page.click('button:has-text("Flesh out again")');
  await app.page.waitForFunction(() => !document.body.textContent.includes('Writing…'));
  await app.settle();
  const sent = calls[1].body.contents[0].parts[0].text;
  assert.match(sent, /<style_example>\nWhat a sweetie, she pawed me for more!\n<\/style_example>/);
  assert.match(sent, /ONLY a style example: never take any fact/);
  await app.done();
});

test('[R55] [R43] a known sex is sent with the notes to flesh out', async () => {
  const app = await env.open();
  const calls = await mockGemini(app, () => polishReply({ 's1-b0': 'Done.' }));
  const data = bullets(ON);
  await app.seed({ ...data, cats: [{ ...A, sex: 'female' }] });
  await app.nav('#/review');
  await app.page.click('button:has-text("Flesh out my notes")');
  await app.page.waitForSelector('textarea[data-field="polished"]');
  const sent = calls[0].body.contents[0].parts[0].text;
  assert.match(sent, /"sex":"female"/);
  assert.match(sent, /"catSexes":"Pixel: female"/);
  assert.match(sent, /Never guess a sex/);
  await app.done();
});
