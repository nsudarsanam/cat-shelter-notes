// On-device text reading (Tesseract). Works offline once the app is installed.
let workerP;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load text reader'));
    document.head.append(s);
  });
}

let onProgress = () => {};

async function getWorker() {
  workerP ||= (async () => {
    await loadScript('vendor/tesseract/tesseract.min.js');
    const abs = (p) => new URL(p, location.href).href;
    return window.Tesseract.createWorker('eng', 1, {
      workerPath: abs('vendor/tesseract/worker.min.js'),
      corePath: abs('vendor/tesseract/tesseract-core-lstm.wasm.js'),
      langPath: abs('vendor/tesseract/'),
      workerBlobURL: false,
      logger: (m) => onProgress(m),
    });
  })();
  try {
    return await workerP;
  } catch (e) {
    workerP = null;
    throw e;
  }
}

export async function readText(canvas, progress) {
  onProgress = progress || (() => {});
  const w = await getWorker();
  const { data } = await w.recognize(canvas);
  return data.text || '';
}

// Look-alike characters the reader often confuses inside a number.
const FIX = { O: '0', o: '0', l: '1', I: '1', '|': '1', S: '5', B: '8', Z: '2' };
const fixDigits = (s) => s.replace(/[OolI|SBZ]/g, (c) => FIX[c]);

// 'female', 'male', or '' when the sheet doesn't say or could be read either way.
function parseSex(text) {
  const t = text.replace(/spay(ed)?\s*(\/|or)\s*neuter(ed)?/gi, ' ');
  const found = new Set();
  if (/\b(female|spayed)\b/i.test(t)) found.add('female');
  if (/\b(male|neutered)\b/i.test(t)) found.add('male');
  // "Sex: F", "Sex: M/N", "Sex: SF" (not a printed "M F" pair of tick boxes)
  const m = t.match(/\b(?:sex|gender)\b\s*[:.\-]?\s*(?:([MF])(?:\s*\/\s*[SNIU])?|[SNU]\s*\/?\s*([MF])|([MF])[SN])\b(?!\s*\/?\s*[MF]\b)/i);
  if (m) found.add((m[1] || m[2] || m[3]).toUpperCase() === 'F' ? 'female' : 'male');
  return found.size === 1 ? [...found][0] : '';
}

// ACR numbers look like "ACR" followed by a long number.
export function parseSheet(text) {
  const out = { acr: '', name: '', sex: parseSex(text), candidates: [] };
  const re = /A\s*C\s*R[ \t:#.\-_]*([A-Z]?\d[\dOolI|SBZ]{3,}\d)/gi;
  let m;
  while ((m = re.exec(text))) {
    const letter = /^[A-Za-z]/.test(m[1]) ? m[1][0].toUpperCase() : '';
    const body = fixDigits(letter ? m[1].slice(1) : m[1]).replace(/\D/g, '');
    if (body.length >= 5) out.candidates.push(letter + body);
  }
  if (!out.candidates.length) {
    // A blank box is better than the wrong number: skip the microchip and dates.
    const rest = text.split('\n').filter((l) => !/micro|chip|date|intake|printed/i.test(l)).join('\n');
    const runs = rest.match(/\d[\d ]{6,}\d/g) || [];
    for (const r of runs) {
      const d = r.replace(/\D/g, '');
      if (d.length >= 7 && d.length !== 15) out.candidates.push(d); // 15 digits is a microchip
    }
  }
  out.acr = out.candidates[0] || '';
  const nm = text.match(/(?:[Aa]nimal\s*)?(?:[Nn]ame|NAME)\s*[:\-]\s*([A-Z][A-Za-z'’\-]{1,24})/); // names are capitalised; lower case is noise
  if (nm) out.name = nm[1];
  return out;
}
