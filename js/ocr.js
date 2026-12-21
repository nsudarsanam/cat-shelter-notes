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

// ACR numbers look like "ACR" followed by a long number.
export function parseSheet(text) {
  const out = { acr: '', name: '', candidates: [] };
  const re = /A\s*C\s*R[ \t:#.\-_]*([A-Z]?\d[\dOolI|SBZ]{3,}\d)/gi;
  let m;
  while ((m = re.exec(text))) {
    const letter = /^[A-Za-z]/.test(m[1]) ? m[1][0].toUpperCase() : '';
    const body = fixDigits(letter ? m[1].slice(1) : m[1]).replace(/\D/g, '');
    if (body.length >= 5) out.candidates.push(letter + body);
  }
  if (!out.candidates.length) {
    const runs = text.match(/\d[\d\s]{6,}\d/g) || [];
    for (const r of runs) {
      const d = r.replace(/\D/g, '');
      if (d.length >= 7) out.candidates.push(d);
    }
  }
  out.acr = out.candidates[0] || '';
  const nm = text.match(/(?:animal\s*)?name\s*[:\-]\s*([A-Za-z][A-Za-z'’\-]{1,24})/i);
  if (nm) out.name = nm[1][0].toUpperCase() + nm[1].slice(1);
  return out;
}
