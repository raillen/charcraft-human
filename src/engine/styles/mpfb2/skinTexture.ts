import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { getOrCreateTexture } from '../../textures/textureCache';
import { computeCreatureTextureSignature } from '../../creature/creatureConfig';
import { applyCreatureSkinPattern } from '../../creature/creatureSkinOverlay';
import { hasSculptedBeastSnout } from '../../creature/creatureSnout';
import {
  getMpfb2AssetVersion,
  getMpfb2BaseMesh,
  getMpfb2FullPositions,
  getMpfb2SkinMasks,
  getMpfb2VertexGroups,
} from './data';

interface UvAtlasLut {
  size: number;
  coords: Float32Array;
  mask: Uint8Array;
  /** Coherent low/mid-frequency tone variation sampled in 3D body space (≈ −1..1). */
  mottle: Float32Array;
  /** Joint flush weight (knees, elbows, knuckles, toes, heels), 0..1. */
  flush: Float32Array;
}

const LUT_SIZE = 256;
let cachedLut: UvAtlasLut | null = null;
let cachedLutVersion = -1;

// ---------------------------------------------------------------------------
// Coherent noise helpers. Everything here is deterministic so the cache key
// fully describes the output.
// ---------------------------------------------------------------------------

function hash3(ix: number, iy: number, iz: number): number {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const fade = (t: number) => t * t * (3 - 2 * t);

/** Trilinear value noise in [0,1]. */
function valueNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  const c000 = hash3(ix, iy, iz), c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz), c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1), c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1), c111 = hash3(ix + 1, iy + 1, iz + 1);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

function fbm3(x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise3(x * f, y * f, z * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

const PORE_TILE = 128;
let cachedPoreTile: Float32Array | null = null;

/**
 * Tileable micro-detail height field (pores + fine wrinkles), −1..1. It lives in
 * texture space because pore scale should follow texel density, and tiling hides
 * the UV seams that a 3D lookup would otherwise need the full-resolution LUT for.
 */
function getPoreTile(): Float32Array {
  if (cachedPoreTile) return cachedPoreTile;
  const T = PORE_TILE;
  const out = new Float32Array(T * T);
  const tileNoise = (x: number, y: number, period: number, seed: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = fade(x - ix), fy = fade(y - iy);
    const w = (v: number) => ((v % period) + period) % period;
    const a = hash3(w(ix), w(iy), seed), b = hash3(w(ix + 1), w(iy), seed);
    const c = hash3(w(ix), w(iy + 1), seed), d = hash3(w(ix + 1), w(iy + 1), seed);
    const top = a + (b - a) * fx;
    const bot = c + (d - c) * fx;
    return top + (bot - top) * fy;
  };
  let mean = 0;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      // Pores: sharpened high-frequency cells pulled down (pits), plus a softer
      // mid layer so the field is not uniform speckle.
      const fine = tileNoise(x / 2, y / 2, T / 2, 11);
      const pore = -Math.pow(Math.max(0, 1 - fine * 1.9), 3);
      const mid = tileNoise(x / 6, y / 6, Math.round(T / 6) || 1, 23) - 0.5;
      const v = pore * 0.7 + mid * 0.6;
      out[y * T + x] = v;
      mean += v;
    }
  }
  mean /= T * T;
  let maxAbs = 1e-6;
  for (let i = 0; i < out.length; i++) {
    out[i] -= mean;
    maxAbs = Math.max(maxAbs, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] /= maxAbs;
  cachedPoreTile = out;
  return out;
}

function sampleBilinear(field: Float32Array, size: number, fx: number, fy: number): number {
  const x = Math.max(0, Math.min(size - 1.001, fx - 0.5));
  const y = Math.max(0, Math.min(size - 1.001, fy - 0.5));
  const ix = Math.floor(x), iy = Math.floor(y);
  const tx = x - ix, ty = y - iy;
  const i = iy * size + ix;
  const a = field[i], b = field[i + 1], c = field[i + size], d = field[i + size + 1];
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

/** Joint centroids (normalized body space) that receive a subtle flush. */
const FLUSH_JOINTS: Array<{ groups: string[]; radius: number; weight: number }> = [
  { groups: ['joint-l-knee', 'joint-r-knee'], radius: 0.028, weight: 1 },
  { groups: ['joint-l-elbow', 'joint-r-elbow'], radius: 0.022, weight: 0.8 },
  { groups: ['joint-l-ankle', 'joint-r-ankle'], radius: 0.022, weight: 0.55 },
  {
    groups: [1, 2, 3, 4, 5].flatMap((f) => [`joint-l-finger-${f}-2`, `joint-r-finger-${f}-2`]),
    radius: 0.0075,
    weight: 0.85,
  },
  {
    groups: [1, 2, 3, 4, 5].flatMap((f) => [`joint-l-toe-${f}-2`, `joint-r-toe-${f}-2`]),
    radius: 0.008,
    weight: 0.6,
  },
];

/** UV→body-space atlas shared by the skin generators (exported for tests). */
export function getUvAtlasLut(): UvAtlasLut {
  const version = getMpfb2AssetVersion();
  if (cachedLut && cachedLutVersion === version) return cachedLut;
  const base = getMpfb2BaseMesh();
  const S = LUT_SIZE;
  const coords = new Float32Array(S * S * 3);
  const mask = new Uint8Array(S * S);

  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < base.positions.length; i += 3) {
    minY = Math.min(minY, base.positions[i]);
    maxY = Math.max(maxY, base.positions[i]);
  }
  const h = Math.max(1e-4, maxY - minY);
  let sumX = 0, sumZ = 0, cnt = 0;
  for (let i = 0; i < base.positions.length; i += 3) {
    sumX += base.positions[i];
    sumZ += base.positions[i + 2];
    cnt++;
  }
  const cx = sumX / Math.max(1, cnt);
  const cz = sumZ / Math.max(1, cnt);

  const edgeFn = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    (px - ax) * (by - ay) - (py - ay) * (bx - ax);

  const tris = base.indices;
  const uvs = base.uvs;
  const rtc = base.renderToCompact;
  const pos = base.positions;

  for (let t = 0; t < tris.length; t += 3) {
    const r0 = tris[t], r1 = tris[t + 1], r2 = tris[t + 2];
    const u0 = uvs[r0 * 2] * (S - 1), v0 = (1 - uvs[r0 * 2 + 1]) * (S - 1);
    const u1 = uvs[r1 * 2] * (S - 1), v1 = (1 - uvs[r1 * 2 + 1]) * (S - 1);
    const u2 = uvs[r2 * 2] * (S - 1), v2 = (1 - uvs[r2 * 2 + 1]) * (S - 1);

    const area = edgeFn(u0, v0, u1, v1, u2, v2);
    if (Math.abs(area) < 1e-4) continue;
    const invArea = 1 / area;

    const c0 = rtc[r0] * 3, c1 = rtc[r1] * 3, c2 = rtc[r2] * 3;
    const x0 = (pos[c0] - cx) / h, y0 = (pos[c0 + 1] - minY) / h, z0 = (pos[c0 + 2] - cz) / h;
    const x1 = (pos[c1] - cx) / h, y1 = (pos[c1 + 1] - minY) / h, z1 = (pos[c1 + 2] - cz) / h;
    const x2 = (pos[c2] - cx) / h, y2 = (pos[c2 + 1] - minY) / h, z2 = (pos[c2 + 2] - cz) / h;

    const xMin = Math.max(0, Math.floor(Math.min(u0, u1, u2)));
    const xMax = Math.min(S - 1, Math.ceil(Math.max(u0, u1, u2)));
    const yMin = Math.max(0, Math.floor(Math.min(v0, v1, v2)));
    const yMax = Math.min(S - 1, Math.ceil(Math.max(v0, v1, v2)));

    for (let py = yMin; py <= yMax; py++) {
      for (let px = xMin; px <= xMax; px++) {
        const w0 = edgeFn(u1, v1, u2, v2, px + 0.5, py + 0.5) * invArea;
        const w1 = edgeFn(u2, v2, u0, v0, px + 0.5, py + 0.5) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
        const idx = py * S + px;
        mask[idx] = 1;
        coords[idx * 3] = x0 * w0 + x1 * w1 + x2 * w2;
        coords[idx * 3 + 1] = y0 * w0 + y1 * w1 + y2 * w2;
        coords[idx * 3 + 2] = z0 * w0 + z1 * w1 + z2 * w2;
      }
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    const prevMask = new Uint8Array(mask);
    const prevCoords = new Float32Array(coords);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const idx = y * S + x;
        if (prevMask[idx]) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= S) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= S) continue;
            const ni = yy * S + xx;
            if (!prevMask[ni]) continue;
            sx += prevCoords[ni * 3];
            sy += prevCoords[ni * 3 + 1];
            sz += prevCoords[ni * 3 + 2];
            n++;
          }
        }
        if (n > 0) {
          mask[idx] = 1;
          coords[idx * 3] = sx / n;
          coords[idx * 3 + 1] = sy / n;
          coords[idx * 3 + 2] = sz / n;
        }
      }
    }
  }

  // Joint centroids in the same normalized frame as `coords`.
  const centers: Array<{ x: number; y: number; z: number; r: number; w: number }> = [];
  try {
    const groups = getMpfb2VertexGroups();
    const full = getMpfb2FullPositions();
    for (const spec of FLUSH_JOINTS) {
      for (const name of spec.groups) {
        const idx = groups[name];
        if (!idx || idx.length === 0) continue;
        let gx = 0, gy = 0, gz = 0;
        for (const vi of idx) {
          gx += full[vi * 3];
          gy += full[vi * 3 + 1];
          gz += full[vi * 3 + 2];
        }
        const n = idx.length;
        centers.push({
          x: (gx / n - cx) / h,
          y: (gy / n - minY) / h,
          z: (gz / n - cz) / h,
          r: spec.radius,
          w: spec.weight,
        });
      }
    }
  } catch {
    // Vertex groups are optional for the texture; without them there is no flush.
  }

  const mottle = new Float32Array(S * S);
  const flush = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    if (!mask[i]) continue;
    const x = coords[i * 3], y = coords[i * 3 + 1], z = coords[i * 3 + 2];
    // Broad blotches (~10 cm) + mid mottling (~2.5 cm), in body space so they
    // flow continuously across UV islands.
    const broad = fbm3(x * 9 + 3.1, y * 9 - 1.7, z * 9 + 5.3, 2) - 0.5;
    const midN = fbm3(x * 38 - 7.2, y * 38 + 2.4, z * 38 - 0.6, 3) - 0.5;
    mottle[i] = broad * 1.4 + midN * 0.9;

    let f = 0;
    for (const c of centers) {
      const dx = x - c.x, dy = y - c.y, dz = z - c.z;
      const d2 = (dx * dx + dy * dy + dz * dz) / (c.r * c.r);
      if (d2 < 9) f = Math.max(f, Math.exp(-0.5 * d2) * c.w);
    }
    flush[i] = f;
  }

  cachedLut = { size: S, coords, mask, mottle, flush };
  cachedLutVersion = version;
  return cachedLut;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

/** Half-width (normalized body units, ≈1.7 mm) of the anti-aliased region edges. */
const EDGE_W = 0.001;
/** 0 below `at`, 1 above, with a smooth EDGE_W ramp. */
const edge = (at: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - (at - EDGE_W)) / (2 * EDGE_W)));
  return t * t * (3 - 2 * t);
};
const bandCov = (v: number, lo: number, hi: number) => edge(lo, v) * (1 - edge(hi, v));

const gauss = (x: number, center: number, sigma: number) => {
  const d = (x - center) / Math.max(sigma, 1e-5);
  return Math.exp(-0.5 * d * d);
};

/**
 * Generates high-resolution MPFB2 UV skin textures driven by MPFB2's official
 * 2048x2048 region/SSS masks (`sss.png`, `mpfb_lips`, `mpfb_fingernails`, `mpfb_toenails`,
 * `mpfb_eyelids`, `mpfb_ears`, `mpfb_face`, `mpfb_aureolae`), plus optional basewear.
 */
export function createMpfb2SkinTexture(config: CharacterConfig): THREE.Texture {
  const { body, face, eyes, materials } = config;
  const res = clamp(materials.textureResolution, 256, 2048);
  const masks = getMpfb2SkinMasks();
  const defStrength = clamp(
    (body.muscleDefinition ?? 0.48) * (0.45 + body.musculature * 0.55) * (1 - body.bodyFat * 0.72),
    0,
    1
  );

  const hasRealBottom = Boolean(
    config.mhpacks.enabled &&
      !config.rig.showBaseMesh &&
      (config.mhpacks.bottomId || config.mhpacks.suitId || config.mhpacks.dressId)
  );
  const hasRealTop = Boolean(
    config.mhpacks.enabled &&
      !config.rig.showBaseMesh &&
      (config.mhpacks.topId || config.mhpacks.suitId || config.mhpacks.dressId)
  );
  const isSculptedBeast = hasSculptedBeastSnout(config.creature);

  const key = [
    'mpfb2skin',
    masks ? `m${masks.size}` : 'nomask',
    body.skinColor,
    body.gender,
    body.basewear,
    hasRealBottom ? 'hb1' : 'hb0',
    hasRealTop ? 'ht1' : 'ht0',
    isSculptedBeast ? 'sb1' : 'sb0',
    body.basewearColor,
    body.basewearTrimColor,
    defStrength.toFixed(2),
    face.freckles.toFixed(2),
    face.freckleDensity.toFixed(2),
    face.scar,
    face.scarIntensity.toFixed(2),
    face.makeup,
    face.makeupIntensity.toFixed(2),
    face.makeupColor,
    face.facialHair,
    face.facialHairColor,
    eyes.lipColor,
    eyes.lipFullness.toFixed(2),
    computeCreatureTextureSignature(config.creature),
  ].join('|');

  return getOrCreateTexture(key, res, materials.textureFilter, true, (ctx, size) => {
    const lut = getUvAtlasLut();
    const L = lut.size;
    const [baseR, baseG, baseB] = hexToRgb(body.skinColor);
    const [lipR, lipG, lipB] = hexToRgb(
      face.makeup === 'lipstick' ? face.makeupColor : eyes.lipColor
    );
    const [makeupR, makeupG, makeupB] = hexToRgb(face.makeupColor);
    const [fhR, fhG, fhB] = hexToRgb(face.facialHairColor);
    const [bwR, bwG, bwB] = hexToRgb(body.basewearColor);
    const [bwTrimR, bwTrimG, bwTrimB] = hexToRgb(body.basewearTrimColor);

    const img = ctx.createImageData(size, size);
    const data = img.data;
    const makeupInt = clamp(face.makeupIntensity, 0, 1);
    const isFem = body.gender === 'feminine';
    const maskSize = masks?.size ?? 0;
    const poreTile = getPoreTile();
    const poreMask = PORE_TILE - 1;
    // Keep pore cells at roughly the same physical size whatever the resolution.
    const poreScale = size >= 1536 ? 1 : size >= 768 ? 2 : 4;

    for (let py = 0; py < size; py++) {
      const v = 1 - (py + 0.5) / size;
      const ly = Math.min(L - 1, Math.floor((py / size) * L));
      const my = maskSize > 0 ? Math.min(maskSize - 1, Math.floor((py / size) * maskSize)) : 0;

      for (let px = 0; px < size; px++) {
        const u = (px + 0.5) / size;
        const lx = Math.min(L - 1, Math.floor((px / size) * L));
        const lutIdx = ly * L + lx;
        const outIdx = (py * size + px) * 4;

        let r = baseR;
        let g = baseG;
        let b = baseB;

        if (lut.mask[lutIdx]) {
          // Bilinear body-space coordinates when the 2x2 footprint is inside one
          // island; nearest LUT texel otherwise. Without this every hard region
          // test (basewear edges, scars) stair-steps at 256-texel resolution.
          let x = lut.coords[lutIdx * 3];
          let y = lut.coords[lutIdx * 3 + 1];
          let z = lut.coords[lutIdx * 3 + 2];
          {
            const fx = Math.max(0, Math.min(L - 1.001, ((px + 0.5) / size) * L - 0.5));
            const fy = Math.max(0, Math.min(L - 1.001, ((py + 0.5) / size) * L - 0.5));
            const ix = Math.floor(fx), iy = Math.floor(fy);
            const i00 = iy * L + ix, i10 = i00 + 1, i01 = i00 + L, i11 = i01 + 1;
            if (lut.mask[i00] && lut.mask[i10] && lut.mask[i01] && lut.mask[i11]) {
              const c = lut.coords;
              const tx = fx - ix, ty = fy - iy;
              // Reject footprints that straddle a UV seam (body-space jump).
              const jump = Math.abs(c[i00 * 3 + 1] - c[i11 * 3 + 1]) + Math.abs(c[i10 * 3 + 1] - c[i01 * 3 + 1]) +
                Math.abs(c[i00 * 3] - c[i11 * 3]) + Math.abs(c[i10 * 3] - c[i01 * 3]);
              if (jump < 0.03) {
                const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
                x = c[i00 * 3] * w00 + c[i10 * 3] * w10 + c[i01 * 3] * w01 + c[i11 * 3] * w11;
                y = c[i00 * 3 + 1] * w00 + c[i10 * 3 + 1] * w10 + c[i01 * 3 + 1] * w01 + c[i11 * 3 + 1] * w11;
                z = c[i00 * 3 + 2] * w00 + c[i10 * 3 + 2] * w10 + c[i01 * 3 + 2] * w01 + c[i11 * 3 + 2] * w11;
              }
            }
          }
          const absX = Math.abs(x);

          const mIdx = maskSize > 0 ? my * maskSize + Math.min(maskSize - 1, Math.floor((px / size) * maskSize)) : 0;
          const sssMap = masks ? masks.sss[mIdx] / 255 : 0.35;
          const lipMap = masks ? masks.lips[mIdx] / 255 : (v < 0.095 ? gauss(u, 0.81, 0.065) : 0);
          const fNailMap = masks ? masks.fingernails[mIdx] / 255 : 0;
          const tNailMap = masks ? masks.toenails[mIdx] / 255 : 0;
          const lidMap = masks ? masks.eyelids[mIdx] / 255 : 0;
          const earMap = masks ? masks.ears[mIdx] / 255 : 0;
          const aureolaMap = masks ? masks.aureolae[mIdx] / 255 : 0;

          // 1. Coherent tone variation: body-space mottling (slightly redder in
          // the darker blotches, like real capillary unevenness) + pore detail.
          const lfx = ((px + 0.5) / size) * L;
          const lfy = ((py + 0.5) / size) * L;
          const mot = sampleBilinear(lut.mottle, L, lfx, lfy);
          const pore = poreTile[((py * poreScale) & poreMask) * PORE_TILE + ((px * poreScale) & poreMask)];
          const toneMul = 1 + mot * 0.06 + pore * 0.022;
          r *= toneMul + Math.max(0, -mot) * 0.025;
          g *= toneMul;
          b *= toneMul - Math.max(0, -mot) * 0.01;

          // 1b. Joint flush: knees, elbows, knuckles, ankles and toes are a touch
          // redder/darker, the cue that makes procedural skin stop reading as vinyl.
          const flushW = sampleBilinear(lut.flush, L, lfx, lfy) * 0.2;
          if (flushW > 0.002) {
            r = r * (1 - flushW) + Math.min(255, baseR * 0.98 + 10) * flushW;
            g = g * (1 - flushW) + baseG * 0.8 * flushW;
            b = b * (1 - flushW) + baseB * 0.8 * flushW;
          }

          // 2. SSS subsurface warmth modulated by real MPFB2 sss.png + ear/cheek/nose zones
          const cheekWarmth = gauss(y, 0.903, 0.014) * gauss(absX, 0.022, 0.016) * (z > 0.045 ? 1 : 0);
          const noseWarmth = gauss(y, 0.906, 0.012) * gauss(absX, 0, 0.01) * (z > 0.06 ? 1 : 0);
          const sssGain = clamp(
            sssMap * 0.22 + earMap * 0.14 + cheekWarmth * 0.16 + noseWarmth * 0.12,
            0,
            0.32
          );
          r = r * (1 - sssGain) + Math.min(255, baseR * 1.09 + 24) * sssGain;
          g = g * (1 - sssGain) + Math.max(0, baseG * 0.89) * sssGain;
          b = b * (1 - sssGain) + Math.max(0, baseB * 0.87) * sssGain;

          // 3. Soft anatomical contour shading
          const aoNeckHollow = gauss(y, 0.835, 0.014) * gauss(absX, 0.016, 0.024) * (z > 0.015 ? 1 : 0);
          const pecShadow = gauss(y, 0.708, 0.018) * gauss(absX, 0.045, 0.035) * (z > 0.04 ? 1 : 0);
          const lineaAlba = gauss(y, 0.61, 0.07) * gauss(absX, 0, 0.008) * (z > 0.04 ? 1 : 0);
          const spineFurrow = gauss(y, 0.66, 0.11) * gauss(absX, 0, 0.014) * (z < -0.02 ? 1 : 0);
          const abGrid = (
            gauss(y, 0.65, 0.012) + gauss(y, 0.60, 0.012) + gauss(y, 0.55, 0.012)
          ) * gauss(absX, 0.018, 0.014) * (z > 0.04 ? 1 : 0);

          const contourDark = clamp(
            aoNeckHollow * (0.06 + defStrength * 0.08) +
            pecShadow * (0.05 + defStrength * 0.09) +
            lineaAlba * defStrength * 0.07 +
            spineFurrow * (0.05 + defStrength * 0.07) +
            abGrid * defStrength * 0.045,
            0,
            0.22
          );
          r *= 1 - contourDark;
          g *= 1 - contourDark * 1.04;
          b *= 1 - contourDark * 1.06;

          // 3b. Procedural creature skin pattern (scales, fur, stripes, spots, chitin)
          if (config.creature && config.creature.skinPattern !== 'none' && config.creature.skinPatternIntensity > 0.01) {
            [r, g, b] = applyCreatureSkinPattern(r, g, b, x, y, z, config.creature);
          }

          // 4. Fingernails & Toenails (MPFB2 masks)
          const nailMask = Math.max(fNailMap, tNailMap);
          if (nailMask > 0.05) {
            const nailR = Math.min(255, baseR * 0.88 + 48);
            const nailG = Math.min(255, baseG * 0.86 + 38);
            const nailB = Math.min(255, baseB * 0.85 + 36);
            const nt = nailMask * 0.72;
            r = r * (1 - nt) + nailR * nt;
            g = g * (1 - nt) + nailG * nt;
            b = b * (1 - nt) + nailB * nt;
          }

          // 5. Subtle natural aureolae tint when uncovered
          if (aureolaMap > 0.08 && body.basewear !== 'athletic') {
            const at = aureolaMap * 0.34;
            r = r * (1 - at) + baseR * 0.76 * at;
            g = g * (1 - at) + baseG * 0.62 * at;
            b = b * (1 - at) + baseB * 0.60 * at;
          }

          // 6. Eyelids subtle crease shading
          if (lidMap > 0.06) {
            const lt = lidMap * 0.14;
            r *= 1 - lt * 0.85;
            g *= 1 - lt;
            b *= 1 - lt;
          }

          // 7. Lips (pixel-accurate MPFB2 lip mask — suppressed on full sculpted beast muzzles)
          if (lipMap > 0.04 && !isSculptedBeast) {
            const lipStrength = face.makeup === 'lipstick'
              ? clamp(0.4 + makeupInt * 0.52, 0.4, 0.92)
              : clamp((isFem ? 0.44 : 0.3) + eyes.lipFullness * 0.12, 0.28, 0.58);
            const t = lipMap * lipStrength;
            r = r * (1 - t) + lipR * t;
            g = g * (1 - t) + lipG * t;
            b = b * (1 - t) + lipB * t;
          }

          // 8. Face Details (only outside lip mask)
          const isHeadRegion = y > 0.85 && lipMap < 0.15;
          if (isHeadRegion) {
            if (face.makeup === 'blush' && z > 0.04) {
              const blushM = gauss(y, 0.902, 0.01) * gauss(absX, 0.024, 0.012) * makeupInt * 0.52;
              r = r * (1 - blushM) + makeupR * blushM;
              g = g * (1 - blushM) + makeupG * blushM;
              b = b * (1 - blushM) + makeupB * blushM;
            }
            if (face.makeup === 'eyeliner' && (lidMap > 0.15 || (z > 0.045 && gauss(y, 0.928, 0.0032) * gauss(absX, 0.020, 0.009) > 0.1))) {
              const linerM = Math.max(
                lidMap * 0.65,
                gauss(y, 0.928, 0.0032) * gauss(absX, 0.020, 0.009)
              ) * makeupInt * 0.78;
              r = r * (1 - linerM) + 22 * linerM;
              g = g * (1 - linerM) + 20 * linerM;
              b = b * (1 - linerM) + 26 * linerM;
            } else if (face.makeup === 'warrior_paint' && z > 0.04) {
              const bandM = gauss(y, 0.909, 0.0045) * gauss(absX, 0.022, 0.014) * makeupInt * 0.82;
              r = r * (1 - bandM) + makeupR * bandM;
              g = g * (1 - bandM) + makeupG * bandM;
              b = b * (1 - bandM) + makeupB * bandM;
            } else if (face.makeup === 'cyber_lines' && z > 0.03) {
              const lineA = gauss(y, 0.908 - absX * 0.25, 0.0018) * (absX > 0.014 && absX < 0.042 ? 1 : 0);
              const cm = lineA * makeupInt * 0.85;
              r = r * (1 - cm) + makeupR * cm;
              g = g * (1 - cm) + makeupG * cm;
              b = b * (1 - cm) + makeupB * cm;
            }

            if (face.freckles > 0.02 && z > 0.048) {
              const fZone = (gauss(y, 0.909, 0.012) * gauss(absX, 0, 0.014) +
                gauss(y, 0.904, 0.010) * gauss(absX, 0.020, 0.012)) * clamp(face.freckles, 0, 1);
              if (fZone > 0.08) {
                const freq = 260 * clamp(face.freckleDensity, 0.5, 1.5);
                const dotVal = Math.sin(x * freq * 1.3 + 0.5) * Math.sin(y * freq * 1.7 + 1.1) * Math.cos(u * 140);
                if (dotVal > 0.52) {
                  const fm = clamp(fZone * 0.55, 0, 0.55);
                  r = r * (1 - fm) + baseR * 0.62 * fm;
                  g = g * (1 - fm) + baseG * 0.48 * fm;
                  b = b * (1 - fm) + baseB * 0.40 * fm;
                }
              }
            }

            if (face.scar !== 'none' && face.scarIntensity > 0.02 && z > 0.038) {
              const sInt = clamp(face.scarIntensity, 0, 1);
              let scarDist = 1;
              if (face.scar === 'eye_slash' || face.scar === 'vertical') {
                scarDist = Math.abs(x - 0.018 - (y - 0.925) * 0.18) + Math.max(0, Math.abs(y - 0.922) - 0.022);
              } else if (face.scar === 'nose_bridge') {
                scarDist = Math.abs(y - 0.924 - x * 0.12) + Math.max(0, absX - 0.014);
              } else if (face.scar === 'diagonal') {
                scarDist = Math.abs((y - 0.906) - (x - 0.01) * 0.65) + Math.max(0, Math.abs(y - 0.906) - 0.022);
              } else if (face.scar === 'cheek_cross') {
                const d1 = Math.abs((y - 0.904) - (x - 0.022) * 0.8);
                const d2 = Math.abs((y - 0.904) + (x - 0.022) * 0.8);
                scarDist = Math.min(d1, d2) + Math.max(0, Math.hypot(x - 0.022, y - 0.904) - 0.014);
              } else if (face.scar === 'chin_nick' || face.scar === 'cleft') {
                scarDist = Math.abs(x) + Math.max(0, Math.abs(y - 0.868) - 0.009);
              } else if (face.scar === 'lip_cut') {
                scarDist = Math.abs(x - 0.008) + Math.max(0, Math.abs(y - 0.888) - 0.010);
              } else if (face.scar === 'temple') {
                scarDist = Math.abs(y - 0.932) + Math.max(0, Math.abs(x - 0.036) - 0.012);
              }
              const sm = clamp(1 - scarDist / 0.0032, 0, 1) * sInt * 0.65;
              if (sm > 0.01) {
                r = r * (1 - sm) + Math.min(255, baseR * 0.72 + 46) * sm;
                g = g * (1 - sm) + baseG * 0.56 * sm;
                b = b * (1 - sm) + baseB * 0.56 * sm;
              }
            }

            if (face.facialHair !== 'none' && z > 0.01) {
              let beardMask = 0;
              if (face.facialHair === 'mustache' || face.facialHair === 'handlebar') {
                beardMask = gauss(y, 0.896, 0.0045) * gauss(absX, 0, 0.016) * (z > 0.055 ? 1 : 0);
              } else if (face.facialHair === 'goatee' || face.facialHair === 'van_dyke') {
                beardMask = (gauss(y, 0.872, 0.012) * gauss(absX, 0, 0.016) + gauss(y, 0.896, 0.004) * gauss(absX, 0, 0.014)) * (z > 0.048 ? 1 : 0);
              } else if (face.facialHair === 'soul_patch') {
                beardMask = gauss(y, 0.878, 0.006) * gauss(absX, 0, 0.007) * (z > 0.055 ? 1 : 0);
              } else {
                const lowerJaw = gauss(y, 0.878, 0.019) * gauss(absX, 0, 0.036) * (z > 0.02 ? 1 : 0);
                const lipTop = gauss(y, 0.896, 0.0042) * gauss(absX, 0, 0.016) * (z > 0.055 ? 1 : 0);
                beardMask = clamp(lowerJaw + lipTop * 0.9, 0, 1);
              }
              const stubbleGain = face.facialHair === 'stubble' ? 0.34 : 0.62;
              const stipple = 0.75 + 0.25 * Math.sin(x * 520 + y * 480);
              const bm = clamp(beardMask * stubbleGain * stipple, 0, 0.68);
              r = r * (1 - bm) + fhR * bm;
              g = g * (1 - bm) + fhG * bm;
              b = b * (1 - bm) + fhB * bm;
            }
          }

          // 9. Optional athletic / shorts basewear painted cleanly onto torso/pelvis
          // Auto-suppressed underneath real 3D mhpacks bottoms/tops so painted shorts never peek out!
          if (body.basewear !== 'none' && (!hasRealBottom || (!hasRealTop && body.basewear === 'athletic'))) {
            const shortsCov = hasRealBottom ? 0 : bandCov(y, 0.445, 0.568) * (1 - edge(0.145, absX));
            let topCov = 0;
            let topTrimCov = 0;
            if (body.basewear === 'athletic' && !hasRealTop) {
              const torsoBand = bandCov(y, 0.665, 0.745) * (1 - edge(0.115, absX));
              const strap = bandCov(y, 0.745, 0.82) * (1 - edge(0.018, Math.abs(absX - 0.058)));
              topCov = Math.max(torsoBand, strap);
              topTrimCov = bandCov(y, 0.665, 0.674) * (1 - edge(0.115, absX));
            }
            const shortsTrimCov = shortsCov * Math.max(1 - edge(0.453, y), edge(0.558, y));
            const fillCov = Math.max(shortsCov, topCov);
            const trimCov = Math.max(shortsTrimCov, topTrimCov);
            if (fillCov > 0.001) {
              r = r * (1 - fillCov) + bwR * fillCov;
              g = g * (1 - fillCov) + bwG * fillCov;
              b = b * (1 - fillCov) + bwB * fillCov;
            }
            if (trimCov > 0.001) {
              r = r * (1 - trimCov) + bwTrimR * trimCov;
              g = g * (1 - trimCov) + bwTrimG * trimCov;
              b = b * (1 - trimCov) + bwTrimB * trimCov;
            }
          }
        }

        data[outIdx] = clamp(Math.round(r), 0, 255);
        data[outIdx + 1] = clamp(Math.round(g), 0, 255);
        data[outIdx + 2] = clamp(Math.round(b), 0, 255);
        data[outIdx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  });
}

const SKIN_NORMAL_TILE = 256;
/** How many times the pore tile repeats across the 0..1 UV atlas (~12 cm per tile on the body). */
export const SKIN_NORMAL_REPEAT = 14;

/**
 * Tileable tangent-space pore/fine-wrinkle normal map. It is used with
 * `texture.repeat`, so it is tiny (256²), built once, and adds the specular
 * breakup that keeps procedural skin from reading as smooth vinyl.
 */
export function createMpfb2SkinNormalTexture(): THREE.Texture {
  const T = SKIN_NORMAL_TILE;
  const tex = getOrCreateTexture('mpfb2skin-normal-v2', T, 'linear', false, (ctx, size) => {
    const height = new Float32Array(size * size);
    const period = (p: number) => Math.max(1, Math.round(size / p));
    const tileNoise = (x: number, y: number, cells: number, seed: number) => {
      const fx0 = (x / size) * cells, fy0 = (y / size) * cells;
      const ix = Math.floor(fx0), iy = Math.floor(fy0);
      const fx = fade(fx0 - ix), fy = fade(fy0 - iy);
      const w = (v: number) => ((v % cells) + cells) % cells;
      const a = hash3(w(ix), w(iy), seed), b = hash3(w(ix + 1), w(iy), seed);
      const c = hash3(w(ix), w(iy + 1), seed), d = hash3(w(ix + 1), w(iy + 1), seed);
      const top = a + (b - a) * fx;
      const bot = c + (d - c) * fx;
      return top + (bot - top) * fy;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fine = tileNoise(x, y, period(1.6), 31);
        const pore = -Math.pow(Math.max(0, 1 - fine * 1.85), 3);
        const crease = Math.abs(tileNoise(x, y, period(9), 47) - 0.5) * 2; // ridged fine lines
        const mid = tileNoise(x, y, period(5), 53) - 0.5;
        height[y * size + x] = pore * 0.8 + (1 - crease) * -0.18 + mid * 0.35;
      }
    }
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const strength = 1.4;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const xl = (x - 1 + size) % size, xr = (x + 1) % size;
        const yu = (y - 1 + size) % size, yd = (y + 1) % size;
        const dx = (height[y * size + xr] - height[y * size + xl]) * strength;
        const dy = (height[yd * size + x] - height[yu * size + x]) * strength;
        // Canvas rows go top→bottom while UV v goes bottom→top, hence +dy.
        let nx = -dx, ny = dy, nz = 1;
        const inv = 1 / Math.hypot(nx, ny, nz);
        nx *= inv; ny *= inv; nz *= inv;
        const o = (y * size + x) * 4;
        data[o] = Math.round((nx * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(SKIN_NORMAL_REPEAT, SKIN_NORMAL_REPEAT);
  return tex;
}
