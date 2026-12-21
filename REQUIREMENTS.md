# Requirements

Every requirement has an ID. Every ID must be covered by at least one test whose title starts with that ID in
brackets, for example `test('[R4] copies the report', ...)`. `tests/unit/requirements.test.mjs` fails if a
requirement has no test, or a test refers to an ID that isn't listed here.

**When you add or change behaviour:** add or edit the requirement here first, then add or update the tests, then run `npm test`.
A requirement that isn't built yet is marked `(not built yet)` and must have a `test.todo('[Rxx] ...')`.

## Notes and report
- **R1** Each cat has its own note box. Notes save automatically and survive closing/reloading the app.
- **R2** The shift report is `Name - note` paragraphs separated by blank lines, with other (general) notes in between. Cats with no note are left out.
- **R3** The order of items in the report can be changed, and exported photos follow the same order.
- **R4** "Copy report" puts exactly the report text on the clipboard; it is disabled when there is nothing to copy.
- **R5** The cat's note from the most recent earlier shift is shown above the note box.
- **R6** A progress count shows how many cats have notes.
- **R7** Quick-insert phrases and people-name shortcuts add text to a note, and both lists can be customised in Settings.
- **R8** A cat can be flagged for staff; flags show on the shift list and on the Finish screen.
- **R9** "Sheet view" shows the kennel-paper text in large type: the short version if there is one, otherwise the note.
- **R10** Other notes (not about one cat) can be added, edited and deleted.

## Cats and scanning
- **R11** Cats are identified by name; the ACR number is optional. Name and ACR can be edited, and edits show in the report.
- **R12** Scanning a kennel sheet reads the ACR number and name on the phone; the person confirms or edits them before the cat is used.
- **R13** A scan recognises a known cat (by ACR, then by name), creates a new cat otherwise, asks when the name matches but the ACR differs, and reactivates a cat that was marked gone.
- **R14** A new cat needs a name before it can be added.
- **R15** The kennel-sheet photo is kept with the cat (shown under History) and not mixed in with the cat's regular photos.
- **R16** Cats can be added by hand with a name and optional ACR; adding an existing name does not create a duplicate.

## Shifts and roster
- **R17** A new shift starts with every active cat from the previous shift, in the same order; cats marked gone are not carried over.
- **R18** A cat can be marked gone (adopted or transferred) or removed from just today's shift ("Not here today").
- **R19** Starting today's shift twice does not create two shifts; an older shift can be reopened from the shift picker.
- **R20** Cat history shows all earlier notes and photos; cats can be searched by name or ACR; a cat missing from the shift can be added to it.

## Photos
- **R21** Photos are taken inside the app with the camera (never saved to the iPhone Photos library); a separate "From library" choice also exists.
- **R22** Photos are shrunk (at most 1600 px on the long side, under 500 KB) and get a small thumbnail.
- **R23** Each photo is tagged with its cat and its shift; photos can be viewed and deleted.
- **R24** Sending photos opens the share sheet with files named `NN_Name.jpg` in report order; they are marked sent only after the person confirms.
- **R25** "Clear sent photos" removes the full-size copies of sent photos and keeps the thumbnails; photos older than a chosen number of weeks are cleared automatically.

## Data, privacy and offline
- **R26** Backup exports cats, shifts, settings and photo thumbnails, and restoring brings them back.
- **R27** After the first load the whole app, including reading kennel sheets, works with no internet.
- **R28** No data leaves the phone: the app makes no requests to any other site.
- **R29** A storage meter in Settings shows how much space photos use.
- **R30** Notes and cats stay local to the device and the app code makes it possible to install on the iPhone home screen (web app manifest, icons).

## Adoption visits
- **R31** Log an adoption visit: visitor, cats viewed with a reaction, and an outcome; choosing "adopted" marks that cat gone; private visitor details are not included in the copied report. (not built yet)
