import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Keeps REQUIREMENTS.md and the tests in step, so every requirement stays covered as the app grows.
const root = new URL('../../', import.meta.url);
const doc = readFileSync(new URL('REQUIREMENTS.md', root), 'utf8');

const requirements = [...doc.matchAll(/^- \*\*(R\d+)\*\*\s+(.*)$/gm)].map((m) => ({ id: m[1], text: m[2], pending: /\(not built yet\)/.test(m[2]) }));

const testFiles = ['tests/unit', 'tests/e2e']
  .flatMap((d) => readdirSync(new URL(d + '/', root)).filter((f) => f.endsWith('.test.mjs')).map((f) => `${d}/${f}`))
  .filter((f) => !f.endsWith('requirements.test.mjs'));

const titles = []; // { id, todo }
for (const f of testFiles) {
  const src = readFileSync(new URL(f, root), 'utf8');
  for (const m of src.matchAll(/\btest(\.todo)?\(\s*(['"`])((?:\\.|(?!\2).)*)\2/g)) {
    for (const t of m[3].matchAll(/\[(R\d+)\]/g)) titles.push({ id: t[1], todo: !!m[1] });
  }
}

test('requirements are numbered without gaps or repeats', () => {
  assert.ok(requirements.length > 0);
  const ids = requirements.map((r) => Number(r.id.slice(1)));
  assert.deepEqual(ids, [...new Set(ids)].sort((a, b) => a - b), 'IDs are unique and in order');
  assert.equal(ids.at(-1), ids.length, 'IDs run R1..Rn with no gaps');
});

test('every built requirement has at least one real test tagged with its ID', () => {
  const missing = requirements.filter((r) => !r.pending && !titles.some((t) => t.id === r.id && !t.todo)).map((r) => r.id);
  assert.deepEqual(missing, [], `Add a test titled "[Rxx] ..." for: ${missing.join(', ')}`);
});

test('every not-yet-built requirement has a test.todo, and none has been forgotten once built', () => {
  for (const r of requirements.filter((r) => r.pending)) {
    assert.ok(titles.some((t) => t.id === r.id && t.todo), `${r.id} is marked "(not built yet)" but has no test.todo`);
    assert.ok(!titles.some((t) => t.id === r.id && !t.todo), `${r.id} has real tests now: remove "(not built yet)" from REQUIREMENTS.md`);
  }
});

test('tests only refer to requirements that exist in REQUIREMENTS.md', () => {
  const known = new Set(requirements.map((r) => r.id));
  const unknown = [...new Set(titles.map((t) => t.id))].filter((id) => !known.has(id));
  assert.deepEqual(unknown, [], `Add these to REQUIREMENTS.md: ${unknown.join(', ')}`);
});
