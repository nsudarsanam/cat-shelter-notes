// Pure logic (no DOM, no storage) so it can be unit-tested with `npm test`.

export const normAcr = (a) => (a || '').toUpperCase().replace(/^ACR/, '').replace(/[^A-Z0-9]/g, '');
/** A cat's note: the text read from the sheet, then the extra notes typed or dictated. */
export const noteText = (b) => [b.sheetText, b.text].map((t) => (t || '').trim()).filter(Boolean).join(' ');
export const hasText = (b) => noteText(b).length > 0;
export const catBlocks = (s) => s.blocks.filter((b) => b.type === 'cat');
export const safeName = (s) => s.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'cat';

/** The report pasted into the portal: "Name - note" paragraphs plus other notes, in order. */
export function buildPost(shift, cats) {
  return shift.blocks
    .filter(hasText)
    .map((b) => (b.type === 'cat' ? `${cats.get(b.catId)?.name || 'Unknown cat'} - ${noteText(b)}` : noteText(b)))
    .join('\n\n');
}

/** Most recent earlier note for a cat, or null. `shifts` may be in any order. */
export function previousNote(shifts, shift, catId) {
  const older = shifts.filter((s) => s.date < shift.date).sort((a, b) => b.date.localeCompare(a.date));
  for (const s of older) {
    const b = s.blocks.find((x) => x.type === 'cat' && x.catId === catId && hasText(x));
    if (b) return { date: s.date, text: noteText(b) };
  }
  return null;
}

/** Cat ids for a new shift: last shift's order first, then any other active cats by name. */
export function newShiftCatOrder(prevShift, cats) {
  const active = [...cats.values()].filter((c) => c.status !== 'gone');
  const order = prevShift ? catBlocks(prevShift).map((b) => b.catId) : [];
  return [
    ...order.filter((id) => active.some((c) => c.id === id)),
    ...active.filter((c) => !order.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.id),
  ];
}

/**
 * File names for the photo hand-off, numbered in report order so the portal gallery
 * matches the post. Photos of cats without a note follow at the end.
 * Returns [{ photo, filename }].
 */
export function planPhotoExport(shift, photos, cats) {
  const out = [];
  const used = new Set();
  let n = 0;
  const pad = () => String(n).padStart(2, '0');
  const nameFor = (catId) => safeName(cats.get(catId)?.name || 'cat');
  for (const b of shift.blocks.filter((x) => x.type === 'cat' && hasText(x))) {
    const ps = photos.filter((p) => p.catId === b.catId).sort((a, c) => a.createdAt - c.createdAt);
    if (!ps.length) continue;
    n++;
    ps.forEach((photo, k) => {
      out.push({ photo, filename: `${pad()}_${nameFor(b.catId)}${k ? '_' + (k + 1) : ''}.jpg` });
      used.add(photo);
    });
  }
  for (const photo of photos.filter((p) => !used.has(p))) {
    n++;
    out.push({ photo, filename: `${pad()}_${nameFor(photo.catId)}.jpg` });
  }
  return out;
}
