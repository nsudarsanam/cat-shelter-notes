// Photos are shrunk on capture so the app stays small, and live only inside the app
// (never written to the iPhone Photos library).
function loadImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ img, url });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image'));
    };
    img.src = url;
  });
}

function draw(img, max) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

const toBlob = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));

export async function processImage(file, max = 1600) {
  const { img, url } = await loadImg(file);
  try {
    const full = await toBlob(draw(img, max), 0.8);
    const thumb = await toBlob(draw(img, 240), 0.7);
    return { full, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Greyscale + contrast-stretched canvas for text recognition.
export async function ocrCanvas(file, max = 1800) {
  const { img, url } = await loadImg(file);
  try {
    const c = draw(img, max);
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const px = d.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < px.length; i += 4) {
      const g = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      px[i] = px[i + 1] = px[i + 2] = g;
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < px.length; i += 4) {
      const v = ((px[i] - lo) * 255) / span;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
