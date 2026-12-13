import * as THREE from 'three';

/**
 * Recolors a MakeHuman hair card texture to a target hair color while keeping
 * its strand detail: each texel's luminance (relative to the texture's average
 * opaque luminance) modulates the target color. Fully transparent texels get the
 * darkened target color so mip-mapped / filtered card edges never fringe with
 * the source texture's background color.
 *
 * Runs once per (texture, color) pair on a canvas and is cached; returns null
 * outside the browser (unit tests) or when the image cannot be read.
 */
const tintCache = new Map<string, THREE.Texture>();
const MAX_TINT_CACHE = 24;

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  // THREE.Color stores linear values once color management is on; convert back to sRGB 0..255.
  const s = c.clone().convertLinearToSRGB();
  return [s.r * 255, s.g * 255, s.b * 255];
}

export function getTintedHairTexture(source: THREE.Texture, hairColor: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const image = source.image as CanvasImageSource & { width?: number; height?: number } | undefined;
  if (!image || !image.width || !image.height) return null;
  const key = `${source.uuid}|${hairColor}`;
  const cached = tintCache.get(key);
  if (cached) return cached;

  // Hair cards rarely benefit from more than 1024px; cap to keep recolor cheap.
  const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, w, h);
  } catch {
    return null;
  }
  let data: ImageData;
  try {
    data = ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
  const px = data.data;

  let lumSum = 0;
  let wSum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255;
    if (a < 0.5) continue;
    lumSum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) * a;
    wSum += a;
  }
  const meanLum = wSum > 0 ? Math.max(8, lumSum / wSum) : 128;

  const [tr, tg, tb] = hexToRgb(hairColor);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a < 8) {
      px[i] = tr * 0.55;
      px[i + 1] = tg * 0.55;
      px[i + 2] = tb * 0.55;
      continue;
    }
    const lum = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    // Soft-compressed relative luminance keeps strand contrast without blowing out.
    const rel = lum / meanLum;
    const k = rel < 1 ? 0.35 + 0.65 * rel : 1 + 0.55 * Math.tanh((rel - 1) * 1.4);
    px[i] = Math.min(255, tr * k);
    px[i + 1] = Math.min(255, tg * k);
    px[i + 2] = Math.min(255, tb * k);
  }
  ctx.putImageData(data, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = source.flipY;
  tex.wrapS = source.wrapS;
  tex.wrapT = source.wrapT;
  tex.anisotropy = Math.max(4, source.anisotropy);
  tex.needsUpdate = true;

  tintCache.set(key, tex);
  while (tintCache.size > MAX_TINT_CACHE) {
    const oldest = tintCache.keys().next().value as string | undefined;
    if (!oldest) break;
    tintCache.get(oldest)?.dispose();
    tintCache.delete(oldest);
  }
  return tex;
}
