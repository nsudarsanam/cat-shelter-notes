import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '.git']);
const SKIP_EXT = new Set(['.png', '.gz', '.jpg']);

// Patterns only, never a real key. Google API keys look like "AIza" + 35 URL-safe characters.
const SECRET_PATTERNS = [
  ['Google API key', new RegExp('AI' + 'za[0-9A-Za-z_\\-]{35}')],
  ['private key block', new RegExp('-----BEGIN [A-Z ]*PRIVATE' + ' KEY-----')],
  ['GitHub token', new RegExp('gh[pousr]_[A-Za-z0-9]{36,}')],
  ['OpenAI-style key', new RegExp('sk-[A-Za-z0-9]{32,}')],
];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (!SKIP_EXT.has(extname(name))) yield p;
  }
}

test('[R36] no API key or other secret is stored anywhere in the project files', () => {
  const hits = [];
  for (const f of files(root)) {
    const text = readFileSync(f, 'utf8');
    for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) hits.push(`${f.slice(root.length)}: ${label}`);
  }
  assert.deepEqual(hits, [], 'Remove the secret and rotate it; enter keys only in the app\'s Settings on the phone');
});

test('[R36] .gitignore keeps local key and environment files out of the repository', () => {
  const ignore = readFileSync(join(root, '.gitignore'), 'utf8');
  for (const pattern of ['.env', '*.key', '*.pem', 'secrets*']) assert.ok(ignore.split('\n').includes(pattern), `${pattern} is ignored`);
});

test('[R36] the app source never contains a built-in key and only reads it from the saved settings', () => {
  const src = readFileSync(join(root, 'js/transcribe.js'), 'utf8') + readFileSync(join(root, 'js/app.js'), 'utf8');
  assert.doesNotMatch(src, /x-goog-api-key'?:\s*['"`]/, 'header value must come from a variable');
  assert.match(src, /S\.settings\.geminiKey/);
});
