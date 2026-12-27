import { stripHeader } from './logic.js';
// Optional handwriting transcription with the person's own Gemini key.
// Only photos of handwritten notes are sent, and only when this is switched on in Settings.
export const DEFAULT_MODEL = 'gemini-flash-latest';
const HOST = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const endpoint = (model) => `${HOST}${encodeURIComponent(model || DEFAULT_MODEL)}:generateContent`;

export function buildPrompt(today) {
  return [
    'This is a photo of a paper kennel sheet at a cat shelter. It has several handwritten entries by different volunteers on different dates.',
    `Today's date is ${today}.`,
    'Transcribe ONLY the newest handwritten entry: the one lowest on the page or with the latest date. Ignore every older entry and all printed text.',
    'Leave out the date and the volunteer’s name that head the entry: give only what they wrote about the cat.',
    'Copy the words exactly as written. Do not summarise, correct or add anything. Join lines that are only wrapping of the same sentence into one paragraph.',
    'Write [?] for a word you cannot read.',
    'Reply with the transcription only, no preface. If there is no handwriting, reply with exactly NONE.',
  ].join('\n');
}

export function buildRequest(base64, today) {
  return {
    contents: [{ parts: [{ text: buildPrompt(today) }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }] }],
    generationConfig: { temperature: 0 },
  };
}

export function extractText(json) {
  const parts = json?.candidates?.[0]?.content?.parts;
  if (!parts) {
    const why = json?.promptFeedback?.blockReason || json?.candidates?.[0]?.finishReason || 'no answer';
    throw new Error(`Gemini returned no text (${why})`);
  }
  const text = parts.map((p) => p.text || '').join('').trim();
  return /^NONE\.?$/i.test(text) ? '' : stripHeader(text);
}

export function describeHttpError(status, body) {
  const detail = body?.error?.message ? ` ${body.error.message}` : '';
  if (status === 400 || status === 401 || status === 403) return `Gemini did not accept the key or request (${status}). Check the key in Settings.${detail}`.slice(0, 240);
  if (status === 429) return 'Gemini says the usage limit was reached. Try again later.';
  if (status === 404) return 'Gemini does not know that model name. Check the model in Settings.';
  return `Gemini had a problem (${status}). Try again later.`;
}

// Read through arrayBuffer rather than FileReader, which can stall on iPhone.
async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function call({ key, model, body, onStep = () => {} }) {
  let res, json;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 150_000); // covers the upload and the whole answer
  try {
    onStep('waiting for Gemini');
    res = await fetch(endpoint(model), {
      signal: stop.signal,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, // key in a header, never in the URL
      body: JSON.stringify(body),
    });
    onStep('receiving the answer');
    json = await res.json().catch((err) => {
      if (stop.signal.aborted) throw err;
      return null;
    });
  } catch {
    const e = new Error(stop.signal.aborted ? 'Gemini did not answer in time' : 'No connection');
    e.offline = true;
    e.slow = stop.signal.aborted;
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(describeHttpError(res.status, json));
  return json;
}

export async function transcribe({ blob, key, model, today, onStep = () => {} }) {
  onStep('preparing the photo');
  const body = buildRequest(await toBase64(blob), today);
  // Copying out handwriting needs little reasoning, and reasoning is what makes the answer slow.
  const quick = { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } };
  let json;
  try {
    json = await call({ key, model, onStep, body: quick });
  } catch (e) {
    if (!/thinking/i.test(e.message)) throw e;
    json = await call({ key, model, onStep, body }); // a model that doesn't take that setting
  }
  return extractText(json);
}

export async function testKey({ key, model }) {
  await call({ key, model, body: { contents: [{ parts: [{ text: 'Reply with the single word OK.' }] }] } });
}

// ---------- fleshing out bullet points for the report ----------
export function buildPolishRequest(entries, sample = '') {
  const voice = sample.trim().slice(0, 4000);
  const prompt = [
    'You help a cat shelter volunteer turn rough notes into their post for the other volunteers, who know and love these cats.',
    'Write each entry the way a volunteer would happily tell it to a friend: warm, relaxed, first person, one connected story. It must not read like a list or a row of short statements.',
    '- Combine related points into longer sentences and group them by theme (mood, play and food, handling, health) so that one leads into the next.',
    '- Start with how the cat was overall, if the notes say. Regrouping points is fine as long as you do not claim one thing happened before or after another.',
    '- Vary how sentences begin; do not start one after another with "He", "She" or "They".',
    '- Light, natural phrasing such as "such a sweetheart" or "it was lovely to see" is welcome when the notes clearly support it.',
    '- Never use stiff report language such as "It was said that" or "There was an attempt to". Say who did or said it when the notes say who.',
    'Flesh out the wording, not the facts. Use ONLY what is in the notes. Never add, guess or embellish behaviour, health, the cat’s feelings, causes, sequence or outcomes. A very short note stays short.',
    'Example notes: "- shy at first - ate churu - liked chin scratches - sneezed twice - litter changed".',
    'Too abrupt: "Shy at first. Ate churu. Liked chin scratches. Sneezed twice. I changed the litter."',
    'Right: "Although a bit shy at first, this one was happy to have some churu, and chin scratches went down really well too. I did notice a couple of sneezes, and I changed the litter while I was there."',
    'Where the notes give a reason, a reaction or a photo, keep it and tie it in with "because", "since" or "which", or say it can be seen in the pictures.',
    'This volunteer’s own style: plain, friendly and conversational, like talking to fellow volunteers. Mostly medium-length sentences joined with "and", "but" or "so". Everyday words such as "sweet as usual", "gobbled up" or "hung out with". No flowery or formal language.',
    'Where an entry gives a cat’s sex, use he or she to match, correcting a wrong pronoun. Where it does not, keep the pronoun the notes use, or use the name or "they". Never guess a sex.',
    'If the same fact is written twice, say it once.',
    ...(voice ? [
      'Below is an earlier post by this volunteer. Write in the same voice: the same sentence length, warmth and turns of phrase. It is ONLY a style example: never take any fact, name or event from it.',
      `<style_example>\n${voice}\n</style_example>`,
    ] : []),
    'Keep every fact, name, number and time. Keep [?] as it is.',
    'Do not start a paragraph with the cat label; it is added separately.',
    'Reply with only a JSON array of {"id": string, "text": string}, one per entry, using the same ids.',
    JSON.stringify(entries),
  ].join('\n');
  return { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, responseMimeType: 'application/json' } };
}

/** Map of id -> paragraph, ignoring anything that wasn't asked for. */
export function parsePolish(text, ids) {
  let list;
  try {
    list = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error('Gemini’s answer could not be read. Try again.');
  }
  const wanted = new Set(ids);
  return new Map((Array.isArray(list) ? list : []).filter((x) => wanted.has(x?.id) && typeof x.text === 'string' && x.text.trim()).map((x) => [x.id, x.text.trim()]));
}

export async function polishNotes({ entries, key, model, sample }) {
  const json = await call({ key, model, body: buildPolishRequest(entries, sample) });
  return parsePolish(extractText(json), entries.map((e) => e.id));
}
