import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const listed = [...sw.matchAll(/'([^']+\.(?:js|css|html|png|gz|webmanifest))'/g)].map((m) => m[1]);

test('[R27] every script in js/ is in the offline cache list (otherwise the app breaks offline)', () => {
  for (const f of readdirSync(new URL('js/', root))) {
    assert.ok(listed.includes(`js/${f}`), `sw.js does not cache js/${f}`);
  }
});

test('[R27] every file in the offline cache list exists', () => {
  for (const f of listed) assert.ok(existsSync(new URL(f, root)), `sw.js lists missing file ${f}`);
});

test('[R42] each deploy gives the offline cache a new version, so installed phones update', () => {
  const workflow = readFileSync(new URL('.github/workflows/pages.yml', root), 'utf8');
  assert.match(sw, /const VERSION = 'catnotes-v1';/);
  assert.match(workflow, /sed -i "s\/BUILD_ID\/\$\{GITHUB_SHA::7\}\/" js\/app\.js/);
  const app = readFileSync(new URL('js/app.js', root), 'utf8');
  assert.equal(app.split('BUILD_ID').length, 2, 'exactly one place to stamp');
  assert.match(app, /controllerchange/, 'reloads into a new version');
  assert.match(workflow, /sed -i "s\/catnotes-v1\/catnotes-\$\{GITHUB_SHA::12\}\/" sw\.js/);
  assert.match(sw, /cache: 'reload'/);
});
