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
  return /^NONE\.?$/i.test(text) ? '' : text;
}

export function describeHttpError(status, body) {
  const detail = body?.error?.message ? ` ${body.error.message}` : '';
  if (status === 400 || status === 401 || status === 403) return `Gemini did not accept the key or request (${status}). Check the key in Settings.${detail}`.slice(0, 240);
  if (status === 429) return 'Gemini says the usage limit was reached. Try again later.';
  if (status === 404) return 'Gemini does not know that model name. Check the model in Settings.';
  return `Gemini had a problem (${status}). Try again later.`;
}

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

async function call({ key, model, body }) {
  let res;
  try {
    res = await fetch(endpoint(model), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, // key in a header, never in the URL
      body: JSON.stringify(body),
    });
  } catch {
    const e = new Error('No connection');
    e.offline = true;
    throw e;
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(describeHttpError(res.status, json));
  return json;
}

export async function transcribe({ blob, key, model, today }) {
  const json = await call({ key, model, body: buildRequest(await toBase64(blob), today) });
  return extractText(json);
}

export async function testKey({ key, model }) {
  await call({ key, model, body: { contents: [{ parts: [{ text: 'Reply with the single word OK.' }] }] } });
}
