// In-browser image processing. Canvas re-encoding drops all EXIF/GPS metadata.
export const WIDTHS = [480, 960, 1600];

export async function decode(blob) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch { /* fall through (e.g. HEIC in Chrome) */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('This browser cannot read that image format. On iPhone, upload from Safari, or export the photo as JPEG first.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const dims = (src) => ({ w: src.naturalWidth || src.width, h: src.naturalHeight || src.height });

/** rotation in quarter turns (0-3); crop in rotated-image pixel coords. */
export function render(src, rotation = 0, crop = null) {
  const { w, h } = dims(src);
  const turns = ((rotation % 4) + 4) % 4;
  const rw = turns % 2 ? h : w;
  const rh = turns % 2 ? w : h;
  const rot = document.createElement('canvas');
  rot.width = rw;
  rot.height = rh;
  const ctx = rot.getContext('2d');
  ctx.translate(rw / 2, rh / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(src, -w / 2, -h / 2);
  if (!crop) return rot;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(crop.w));
  c.height = Math.max(1, Math.round(crop.h));
  c.getContext('2d').drawImage(rot, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  return c;
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function scaled(canvas, width) {
  if (canvas.width <= width) return canvas;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((canvas.height * width) / canvas.width);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

/** Returns { files: [{suffix, blob}], meta: {widths, formats, w, h} } */
export async function variants(canvas) {
  const widths = [];
  for (const w of WIDTHS) {
    if (w > canvas.width && widths.length) break;
    widths.push(w);
  }
  const probe = await toBlob(scaled(canvas, 16), 'image/webp', 0.8);
  const webp = probe && probe.type === 'image/webp';
  const files = [];
  for (const w of widths) {
    const c = scaled(canvas, w);
    files.push({ suffix: `-${w}.jpg`, blob: await toBlob(c, 'image/jpeg', 0.84) });
    if (webp) files.push({ suffix: `-${w}.webp`, blob: await toBlob(c, 'image/webp', 0.8) });
  }
  return { files, meta: { widths, formats: webp ? ['webp', 'jpg'] : ['jpg'], w: canvas.width, h: canvas.height } };
}

/** 1200x630 social-share image, whole image letterboxed (never cropped). */
export async function ogImage(src) {
  const { w, h } = dims(src);
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 630;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f4ef';
  ctx.fillRect(0, 0, 1200, 630);
  const s = Math.min(1120 / w, 570 / h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (1200 - w * s) / 2, (630 - h * s) / 2, w * s, h * s);
  return toBlob(c, 'image/jpeg', 0.85);
}
