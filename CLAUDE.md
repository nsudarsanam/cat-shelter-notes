# Cat Shelter Notes: working agreement

A phone-first web app (no build step, vanilla JS modules) used by one shelter volunteer. See README.md.

## Every requirement gets a test
- `REQUIREMENTS.md` lists every behaviour the owner has asked for, as `R1`, `R2`, ...
- When the owner adds or changes a requirement: edit `REQUIREMENTS.md` first (new ID = next number, never reuse), then add/update tests whose titles start with the tag, e.g. `test('[R12] ...')`, then change the code.
- Not built yet? Mark the requirement `(not built yet)` and add `test.todo('[Rxx] ...')`; swap in real tests (and drop the marker) when it ships.
- `tests/unit/requirements.test.mjs` fails if a requirement has no test, a test cites an unknown ID, or a todo is left behind.
- Pure logic goes in `js/logic.js` (unit-tested in `tests/unit`). UI behaviour is covered in `tests/e2e` with Playwright, using helpers in `tests/e2e/helpers.mjs` (fresh phone per test, seed/dump IndexedDB, stubbed share sheet).

## Commands
- `npm test` runs unit then browser tests (this is also what CI and the Pages deploy run). `npm run test:unit` is quick.
- In the Claude cloud sandbox use `CHROMIUM_PATH=/opt/pw-browsers/chromium npm test`.

## Rules of the app
- All data stays on the device; the app must not call any other website (R28).
- Photos stay inside the app, never the iPhone Photos library, and are shrunk on capture (R21, R22).
- If you add a file under `js/` or a vendor file, add it to `sw.js` so it works offline (R27); a test enforces this.
