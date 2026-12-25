// Offline cache: the app (and the text reader) works with no signal at the shelter.
const VERSION = 'catnotes-v1'; // the deploy replaces this with the commit, so phones pick up new versions
const SHELL = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/logic.js', 'js/transcribe.js', 'js/util.js', 'js/usage.js', 'js/images.js', 'js/ocr.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
const VENDOR = [
  'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js',
  'vendor/tesseract/tesseract-core-lstm.wasm.js', 'vendor/tesseract/eng.traineddata.gz',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(VERSION);
      // 'reload' skips the browser's own cache, so an update never re-saves stale files.
      await c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
      // The large text-reader files rarely change: reuse the copies already on the phone.
      await Promise.all(VENDOR.map(async (u) => {
        const saved = await caches.match(u);
        return saved ? c.put(u, saved) : c.add(u).catch(() => {});
      }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    (async () => {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch {
        if (req.mode === 'navigate') return (await caches.match('index.html')) || Response.error();
        return Response.error();
      }
    })(),
  );
});
