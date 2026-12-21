import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
const html = readFileSync(new URL('index.html', root), 'utf8');

test('[R30] the web app manifest makes it installable on the iPhone home screen', () => {
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name && manifest.short_name);
  assert.equal(manifest.start_url, './', 'relative, so it works from a GitHub Pages sub-folder');
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), `${icon.src} exists`);
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));
});

test('[R30] the page has the iOS home-screen tags and a phone viewport', () => {
  assert.match(html, /rel="manifest"/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /viewport-fit=cover/);
  assert.ok(existsSync(new URL('icons/icon-180.png', root)));
});

test('[R28] no page or script references another website (except the optional Gemini address)', () => {
  const files = ['index.html', 'js/app.js', 'js/db.js', 'js/images.js', 'js/logic.js', 'js/ocr.js', 'js/util.js', 'js/transcribe.js', 'sw.js', 'style.css'];
  for (const f of files) {
    // The one allowed destination: Google's Gemini API, used only for the optional handwriting feature (R36).
    const text = readFileSync(new URL(f, root), 'utf8').replaceAll('https://generativelanguage.googleapis.com', '');
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org)/, `${f} mentions an external URL`);
    assert.doesNotMatch(text, /\bfetch\(\s*['"`]https?:/, `${f} fetches an external URL`);
  }
});

test('[R28] a content security policy stops the page sending data anywhere but itself and Gemini', () => {
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'index.html has a Content-Security-Policy');
  const csp = Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]));
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.deepEqual(csp['connect-src'].sort(), ["'self'", 'data:', 'https://generativelanguage.googleapis.com'].sort());
  assert.ok(!csp['script-src'].includes("'unsafe-inline'") && !csp['script-src'].includes("'unsafe-eval'"), 'no inline or eval scripts');
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
});
