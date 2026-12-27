# Requirements

Every requirement has an ID. Every ID must be covered by at least one test whose title starts with that ID in
brackets, for example `test('[R4] copies the report', ...)`. `tests/unit/requirements.test.mjs` fails if a
requirement has no test, or a test refers to an ID that isn't listed here.

**When you add or change behaviour:** add or edit the requirement here first, then add or update the tests, then run `npm test`.
A requirement that isn't built yet is marked `(not built yet)` and must have a `test.todo('[Rxx] ...')`.

## Notes and report
- **R1** Each cat has its own note box. Notes save automatically and survive closing/reloading the app.
- **R2** The shift report uses the forum's BBCode, like other volunteers' posts: each cat's name in bold (`[b]Pixel[/b]`, or `[b]ACR 123[/b]` with no name) with the note on the next line, then an **Other** section for general notes (adoption visits are a separate post, R51), with a blank line between entries. Cats with no note are left out.
- **R3** The order of items in the report can be changed, and exported photos follow the same order.
- **R4** "Copy shift report" puts exactly the report text on the clipboard; it is disabled when there is nothing to copy.
- **R5** The cat's note from the most recent earlier shift is shown above the note box.
- **R6** A progress count shows how many cats have notes.
- **R7** Quick-insert phrases and people-name shortcuts add text to a note, and both lists can be customised in Settings.
- **R8** A cat can be flagged for staff; flags show on the shift list and on the Finish screen.
- **R9** The app has no view or box for copying notes back onto the kennel paper: notes are written there first.
- **R10** Other notes (not about one cat) can be added, edited and deleted. One left empty is not kept.

## Cats and scanning
- **R11** A cat has a name, an ACR number, or both; where there is no name, the ACR number is shown instead everywhere. Name and ACR can be edited, and edits show in the report.
- **R12** Scanning a kennel sheet reads the ACR number and name on the phone; the person confirms or edits them before the cat is used. If the ACR number can't be read, the box is left blank rather than filled with the microchip number or a date.
- **R13** A scan recognises a known cat (by ACR, then by name), creates a new cat otherwise, asks when the name matches but the ACR differs, and reactivates a cat that was marked gone.
- **R14** A new cat needs a name or an ACR number before it can be added.
- **R15** The kennel-sheet photo is kept with the cat (shown under History) and not mixed in with the cat's regular photos.
- **R16** Cats can be added by hand (from the search bar) with a name and/or ACR; adding an existing name does not create a duplicate.

## Shifts and roster
- **R17** A new shift starts with every active cat from the previous shift, in the same order; cats marked gone are not carried over.
- **R18** A cat can be marked gone (adopted or transferred) or removed from just today's shift ("Not here today"). A cat marked gone that stays in the shift (because it has a note) is badged "gone" (or "adopted") on the shift list.
- **R19** Starting today's shift twice does not create two shifts; an older shift can be reopened by tapping the date at the top.
- **R46** The shift page is quick to use mid-shift: a search bar that stays on screen finds any cat by name or part of its ACR number and opens it (adding it to the shift), or offers to add a new one. Cats seen today (note, photo, flag, scanned or picked) are listed first, the rest under "Other cats". The action buttons are small.
- **R47** A cat can be marked as a priority cat (kept until removed). Priority cats are grouped in their own **Priority Cats** section of the report, before Other, and are badged on the shift list.
- **R48** The app keeps a compact, size-limited log of screens, button taps, search use and handwriting-read results with timings, to guide redesigns. It never holds note text, cat names, ACR numbers, search text or visitor details, is not sent anywhere, and can be shared as a file from Settings.
- **R49** A cat's history shows its three latest notes with older ones behind a button, and past notes are cut to three lines until tapped.
- **R50** On a cat's page, "Take photo" (and photographing notes) stay at the bottom of the screen however far it scrolls; today's photos show at the top; quick phrases are folded away until tapped; the priority star is beside the name.
- **R51** Adoption visits make their own post, headed **Adoptions**, with its own preview and copy button; they are not in the shift report.
- **R52** In the photo viewer, Delete is on the left and Close on the right, where a thumb lands.
- **R53** Time with each cat is worked out from the first sheet scan or photo to the photo of the notes taken on leaving, or else the last photo (a notes photo taken after moving on to another cat does not count, nor do library photos). It shows on the cat's page and history, can be typed over, and is mentioned in the report only when 30 minutes or more.
- **R54** In the photo viewer, swiping left or right (or the arrows) moves through all that cat's photos, showing which one and its date; Delete and "Use as cat's picture" act on the one shown.
- **R55** A cat's sex is read from the kennel sheet on the phone when it is printed there (nothing if unclear), can be set or corrected on the scan screen and the cat's page, and is given to "Flesh out my notes" so it says he or she correctly. Sheets saved earlier are read once for cats whose sex isn't recorded.
- **R20** Cat history shows all earlier notes and photos; cats can be searched by name or ACR; a cat missing from the shift can be added to it.

## Photos
- **R21** Photos are taken inside the app with the camera (never saved to the iPhone Photos library); a separate "From library" choice also exists.
- **R22** Photos are shrunk and get a small thumbnail: cat and sheet photos to at most 1600 px and under 500 KB; photos of handwritten notes to at most 2000 px so the writing stays readable.
- **R23** Each photo is tagged with its cat and its shift; photos can be viewed and deleted.
- **R24** Sending photos opens the share sheet with files named `NN_Name.jpg` in report order; they are marked sent only after the person confirms.
- **R25** "Clear sent photos" removes the full-size copies of sent photos and keeps the thumbnails; photos older than a chosen number of weeks are cleared automatically.

## Data, privacy and offline
- **R26** Backup exports cats, shifts, settings and photo thumbnails, and restoring brings them back. The Gemini key is never put in a backup, and restoring keeps the key already on the phone. The Finish screen has a "Back up" step showing when the last backup was saved.
- **R27** After the first load the whole app, including reading kennel sheets, works with no internet.
- **R42** A newly published version replaces the one installed on the phone (by the next time or two the app is opened with signal), without losing notes or offline use. The app reloads into a new version by itself, and shows its version in Settings and in transcription errors.
- **R28** No data leaves the phone: the app makes no requests to any other site, except photos of handwritten notes sent to Gemini (and notes the person asks to have fleshed out, R43) when the person has switched that on and added their own key (R36).
- **R29** A storage meter in Settings shows how much space photos use.
- **R30** Notes and cats stay local to the device and the app code makes it possible to install on the iPhone home screen (web app manifest, icons).

## Handwritten notes
- **R32** A cat has a "Photo of my notes" button that opens the camera. The photo is saved in the app with the cat and shift, shown apart from the cat's portrait photos, and never included when sending photos to the portal.
- **R33** When transcription is switched on and a key is set, a notes photo is read by Gemini and only the newest handwritten entry is transcribed into the "From the sheet" box, which can be edited. The photo stays so the text can be checked against it. A second photo adds to the text; a photo with no handwriting adds nothing and says so.
- **R34** With no signal a notes photo waits and is transcribed automatically when the connection returns, or when "Transcribe now" is tapped. If Gemini refuses (bad key, limit reached) the reason is shown and the photo can be retried. No photo is skipped or left stuck: every read gives up after a time limit and says which step failed, photos taken while another is being read are picked up, and waiting ones are retried when the app is reopened. A successful "Test key" offers to switch Gemini on. Stored photos stay readable on iPhone Safari; one that can't be opened says to take it again. A photo waiting its turn behind another is labelled "queued".
- **R35** A cat's note is the "From the sheet" text followed by the "Extra notes" the person types or dictates. The report, previews and history use both, and the Finish screen warns about notes still waiting to be transcribed.
- **R36** Transcription is off until the person turns it on and adds their own Gemini key in Settings (with a Test key button). The key stays on the phone, is sent only in a request header to Google, and never in a web address. No key is ever stored in the project files or its history (a test scans for Google API keys). The only photos sent are notes photos: never kennel-sheet scans or cat photos.
- **R37** "Clear sent photos" also removes the full-size copy of notes photos that have been transcribed, keeping their thumbnails; notes photos still waiting are kept.
- **R45** The date and volunteer name that head a kennel-sheet entry are left out of the transcription and the report.
- **R43** On the Finish screen, "Flesh out my notes" turns rough bullet points into flowing, conversational paragraphs (not list-like) with Gemini, using only facts in the notes and saying repeated facts once. The person can edit each one or go back to their own words; their notes are never overwritten, and a paragraph is dropped if the note changes afterwards. Visitors' private details are never sent. The writing is plain and conversational, in the volunteer's usual style, without any setting up. The person can also paste a past post in Settings as a style example; its voice is copied, never its facts, and it is kept on the phone, not in the project.
- **R44** Each cat shows a picture in the lists: the sharpest of its photos, or the one the person picks. Its thumbnail survives the automatic photo clean-up. Tapping any small photo (in a list or on a cat’s page) shows it larger.

## Adoption visits
- **R31** An adoption visit can be logged from the shift list: the visitor's details (private), the cats they looked at each with a short reaction, an outcome (just looking, may come back, application started, adopted) and notes for the report. Visits can be edited and deleted. One left completely empty is not kept.
- **R38** A visit becomes one paragraph in the adoption report, built from the cats viewed, their reactions, the outcome and the notes. The visit screen previews it.
- **R39** The visitor's name, contact and household notes are private: never in the report or previews, and not in backup files.
- **R40** Choosing "Adopted" for a cat marks that cat gone and records the adoption date. Changing the outcome, or deleting the visit, brings the cat back.
- **R41** Visitors' private details can be cleared automatically after a chosen number of days; the visit paragraph for the report is kept.
