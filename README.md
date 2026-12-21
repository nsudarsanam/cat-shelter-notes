# Cat Shelter Notes

A phone-first app for volunteer shift notes: write each cat's note once, then paste the finished report into the shelter portal and send the photos in the same order.

- Scan a kennel sheet (ACR number + name read on the phone, works offline) to find or create the cat
- One note box per cat, last week's note shown above it, quick-insert phrases and people names
- Photos are taken inside the app and stored there (not in the iPhone Photos library), shrunk to keep the app small
- **Finish shift** screen: copy the report (`Name - note` paragraphs), send numbered photos via the share sheet to Files, then clear them
- **Handwriting (optional):** photograph the notes you wrote on the kennel sheet; with your own Gemini key (Settings) the newest entry is transcribed into the cat's "From the sheet" box, and you can add extra notes after it. Photos wait offline and are read when signal returns. Only notes photos are sent to Google, and only if you switch it on.
- Kennel-paper "Sheet view" in large type, cat history, backup/restore
- All data stays on the phone (IndexedDB). No server, no account. The only exception is the optional handwriting feature above.

## Put it on your iPhone
1. Merge to `main` and in the GitHub repo go to Settings → Pages → Source: **GitHub Actions**. (Private repos need a paid GitHub plan for Pages; otherwise make the repo public, which exposes only the app code, never your notes.)
2. Open the Pages URL in **Safari** → Share → **Add to Home Screen**.
3. Open it once with signal so it can download everything (about 7 MB); after that it works offline.

## Develop and test
No build step. `npm start` serves the app at http://localhost:8000.

- `npm test` (also `npm run build`) runs the unit tests (report format, photo numbering, kennel-sheet number reading) and a browser end-to-end test (scan, notes, photo, reload).
- GitHub Actions runs the same tests on every push and pull request, and the Pages deploy only happens if they pass.
- First time: `npm install && npx playwright install chromium`.
The text reader is [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), vendored in `vendor/tesseract/`.
