import * as THREE from 'three';
import { clamp } from '../../core/math';

export interface ProceduralPbrTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [120, 100, 82];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2Periodic(ix: number, iy: number, px: number, py: number, seed: number): number {
  const wx = ((ix % px) + px) % px;
  const wy = ((iy % py) + py) % py;
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function smoothNoisePeriodic(
  u: number,
  v: number,
  freqX: number,
  freqY: number,
  seed: number
): number {
  const x = u * freqX;
  const y = v * freqY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2Periodic(ix, iy, freqX, freqY, seed);
  const b = hash2Periodic(ix + 1, iy, freqX, freqY, seed);
  const c = hash2Periodic(ix, iy + 1, freqX, freqY, seed);
  const d = hash2Periodic(ix + 1, iy + 1, freqX, freqY, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

function fbmPeriodic(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += smoothNoisePeriodic(u, v, fx, fy, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/**
 * Tileable Voronoi cellular distance field `[0..1]` inspired by `boytchev/tsl-textures`
 * cellular/voronoi nodes — used for pebbled beast paw pads, reptile dermis, and horn cracking.
 */
export function generateVoronoiField(
  size: number,
  cellsX: number,
  cellsY: number,
  seed = 7
): Float32Array {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * cellsY;
    const cy = Math.floor(v);
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cellsX;
      const cx = Math.floor(u);
      let d1 = 9;
      let d2 = 9;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const jx = hash2Periodic(cx + dx, cy + dy, cellsX, cellsY, seed) * 0.72 + 0.14;
          const jy = hash2Periodic(cx + dx, cy + dy, cellsX, cellsY, seed + 53) * 0.72 + 0.14;
          const px = cx + dx + jx;
          const py = cy + dy + jy;
          const d = Math.hypot(u - px, v - py);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      // Edge-beveled rounded pebble height `[0..1]`
      const edge = clamp((d2 - d1) * 1.45, 0, 1);
      const dome = clamp(1 - d1 * 1.05, 0, 1);
      out[y * size + x] = clamp(dome * 0.48 + edge * 0.52, 0, 1);
    }
  }
  return out;
}

/**
 * Generates a keratin horn heightfield (`[0..1]`) with annulated transverse growth rings,
 * longitudinal fibrous flutes, and domain-warped organic irregularity.
 */
export function generateKeratinHeightField(size: number, seed = 13): Float32Array {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size; // 0 = skull root, 1 = polished horn tip
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = (fbmPeriodic(u, v, 4, 4, 3, seed) - 0.5) * 0.12;
      // Transverse growth annuli strongest near root, smoothing toward tip
      const rootWeight = clamp(1 - v * 0.78, 0.18, 1);
      const ringPhase = (v * 20 + warp * 11) * Math.PI * 2;
      const ring = (Math.sin(ringPhase) * 0.5 + 0.5) * 0.65 + (Math.sin(ringPhase * 2.0 + 0.6) * 0.5 + 0.5) * 0.35;
      // Longitudinal striated keratin fibers
      const fiber = fbmPeriodic(u, v, 24, 3, 3, seed + 29);
      const fine = smoothNoisePeriodic(u, v, 48, 8, seed + 71);
      const h = ring * 0.48 * rootWeight + fiber * 0.36 + fine * 0.16;
      out[y * size + x] = clamp(h, 0, 1);
    }
  }
  return out;
}

/**
 * Generates a fine, high-frequency directional fur strand field (`[0..1]`) for WebGL2
 * shell-texturing (`piellardj/fur-threejs`). Avoids low-frequency blotchy clumps so coats
 * read as dense, silky, velvety animal hair wrapping muscle anatomy cleanly.
 */
export function generateFurStrandField(size: number, seed = 41): Float32Array {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // High-frequency anisotropic directional bristles (vertical sleek coat flow)
      const streakA = smoothNoisePeriodic(u, v, 56, 14, seed);
      const streakB = smoothNoisePeriodic(u, v, 96, 20, seed + 23);
      const fine = hash2Periodic(x, y, size, size, seed + 67);
      const density = clamp(streakA * 0.44 + streakB * 0.34 + fine * 0.28, 0, 1);
      // Slight contrast lift while preserving dense inner velvet coverage
      out[y * size + x] = Math.pow(density, 0.85);
    }
  }
  return out;
}

function buildNormalDataFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);
      let nx = (hL - hR) * strength;
      let ny = (hD - hU) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255);
      rgba[i + 1] = Math.round(clamp(ny * 0.5 + 0.5, 0, 1) * 255);
      rgba[i + 2] = Math.round(clamp(nz * 0.5 + 0.5, 0, 1) * 255);
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function makeTexture(
  data: Uint8Array,
  size: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const hornTexCache = new Map<string, ProceduralPbrTextureSet>();
const hoofTexCache = new Map<string, ProceduralPbrTextureSet>();
const pawPadCache = new Map<string, ProceduralPbrTextureSet>();
let cachedFurTex: THREE.DataTexture | null = null;
let cachedHairCardTex: THREE.DataTexture | null = null;

/**
 * Procedural PBR keratin horn texture set (albedo + normal + roughness) inspired by
 * `boytchev/tsl-textures`, with root-to-tip melanin gradient and growth annulations.
 */
export function getKeratinHornTextures(baseHex: string, size = 128): ProceduralPbrTextureSet {
  const key = `${baseHex}|${size}`;
  const hit = hornTexCache.get(key);
  if (hit) return hit;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const height = generateKeratinHeightField(size, 13);
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Darker porous keratin at skull root, slightly lighter weathered mid, glossy dark tip
    const rootDark = 0.56 + 0.44 * clamp(v / 0.24, 0, 1);
    const tipPolish = v > 0.72 ? clamp((v - 0.72) / 0.28, 0, 1) : 0;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const h = height[idx];
      const streak = fbmPeriodic(u, v, 18, 2, 2, 101);
      const shade = rootDark * (0.76 + h * 0.34) * (0.9 + streak * 0.16);
      const tipMix = tipPolish * 0.42;
      const i = idx * 4;
      albedo[i] = Math.round(clamp(br * shade * (1 - tipMix) + 32 * tipMix, 0, 255));
      albedo[i + 1] = Math.round(clamp(bg * shade * (1 - tipMix) + 27 * tipMix, 0, 255));
      albedo[i + 2] = Math.round(clamp(bb * shade * (1 - tipMix) + 24 * tipMix, 0, 255));
      albedo[i + 3] = 255;

      // Rougher in ring grooves & root, shinier on worn ridges & tips
      const rVal = clamp(0.76 - h * 0.26 - tipPolish * 0.28 + (1 - rootDark) * 0.24, 0.24, 0.9);
      const rByte = Math.round(rVal * 255);
      rough[i] = rByte;
      rough[i + 1] = rByte;
      rough[i + 2] = rByte;
      rough[i + 3] = 255;
    }
  }

  const normal = buildNormalDataFromHeight(height, size, 3.6);
  const set: ProceduralPbrTextureSet = {
    map: makeTexture(albedo, size, true, 1, 1),
    normalMap: makeTexture(normal, size, false, 1, 1),
    roughnessMap: makeTexture(rough, size, false, 1, 1),
  };
  hornTexCache.set(key, set);
  return set;
}

/**
 * Procedural cloven hoof keratin PBR texture set with dense vertical horn tubules
 * and wear gradient near the ground rim.
 */
export function getClovenHoofTextures(baseHex: string, size = 128): ProceduralPbrTextureSet {
  const key = `${baseHex}|${size}`;
  const hit = hoofTexCache.get(key);
  if (hit) return hit;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const tubule = fbmPeriodic(u, v, 34, 4, 3, 211);
      const growthBand = Math.sin(v * Math.PI * 16 + tubule * 1.4) * 0.5 + 0.5;
      const h = clamp(tubule * 0.62 + growthBand * 0.38, 0, 1);
      height[idx] = h;

      const shade = 0.72 + h * 0.36;
      const i = idx * 4;
      albedo[i] = Math.round(clamp(br * shade, 0, 255));
      albedo[i + 1] = Math.round(clamp(bg * shade, 0, 255));
      albedo[i + 2] = Math.round(clamp(bb * shade, 0, 255));
      albedo[i + 3] = 255;

      const rByte = Math.round(clamp(0.58 - h * 0.22, 0.25, 0.85) * 255);
      rough[i] = rByte;
      rough[i + 1] = rByte;
      rough[i + 2] = rByte;
      rough[i + 3] = 255;
    }
  }

  const normal = buildNormalDataFromHeight(height, size, 3.0);
  const set: ProceduralPbrTextureSet = {
    map: makeTexture(albedo, size, true, 1, 1),
    normalMap: makeTexture(normal, size, false, 1, 1),
    roughnessMap: makeTexture(rough, size, false, 1, 1),
  };
  hoofTexCache.set(key, set);
  return set;
}

/**
 * Procedural pebbled beast paw pad PBR texture set using Voronoi cellular dermis bump.
 */
export function getPawPadTextures(baseHex = '#1F1B1D', size = 128): ProceduralPbrTextureSet {
  const key = `${baseHex}|${size}`;
  const hit = pawPadCache.get(key);
  if (hit) return hit;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const height = generateVoronoiField(size, 10, 10, 31);
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);

  for (let i = 0; i < size * size; i++) {
    const h = height[i];
    const shade = 0.65 + h * 0.45;
    const o = i * 4;
    albedo[o] = Math.round(clamp(br * shade, 0, 255));
    albedo[o + 1] = Math.round(clamp(bg * shade, 0, 255));
    albedo[o + 2] = Math.round(clamp(bb * shade, 0, 255));
    albedo[o + 3] = 255;
    const rByte = Math.round(clamp(0.88 - h * 0.18, 0.55, 0.96) * 255);
    rough[o] = rByte;
    rough[o + 1] = rByte;
    rough[o + 2] = rByte;
    rough[o + 3] = 255;
  }

  const normal = buildNormalDataFromHeight(height, size, 4.2);
  const set: ProceduralPbrTextureSet = {
    map: makeTexture(albedo, size, true, 1, 1),
    normalMap: makeTexture(normal, size, false, 1, 1),
    roughnessMap: makeTexture(rough, size, false, 1, 1),
  };
  pawPadCache.set(key, set);
  return set;
}

/**
 * Shared tileable fur strand density texture for WebGL2 shell-texturing (`shellFurSystem.ts`).
 */
export function getFurStrandAlphaTexture(size = 256): THREE.DataTexture {
  if (cachedFurTex) return cachedFurTex;
  const field = generateFurStrandField(size, 41);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const byte = Math.round(field[i] * 255);
    const o = i * 4;
    data[o] = byte;
    data[o + 1] = byte;
    data[o + 2] = byte;
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedFurTex = tex;
  return tex;
}

/**
 * Directional tapered hair-card strand texture inspired by `AEspinosaDev/Three-Hair`.
 * R = strand luminance variation, G = strand width/height profile, A = crisp tapered cutout mask.
 */
export function getHairCardStrandTexture(size = 128): THREE.DataTexture {
  if (cachedHairCardTex) return cachedHairCardTex;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1); // 0 = root embedded inside skin, 1 = feathered tapered tip
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1); // 0..1 across hair card width
      const edgeFade = Math.pow(Math.sin(u * Math.PI), 0.78);
      const streak = fbmPeriodic(u, v * 0.18, 28, 3, 3, 89);
      const fine = smoothNoisePeriodic(u, v * 0.24, 56, 5, 131);
      const strand = clamp(streak * 0.62 + fine * 0.38, 0, 1);

      // Softly feathered jagged lock tips (delicate tapered fur silhouette)
      const tipThreshold = Math.pow(v, 1.18) * (1.05 - edgeFade * 0.32);
      const density = strand * (0.48 + 0.52 * edgeFade);
      const alpha =
        v < 0.10
          ? clamp(edgeFade * 1.4, 0, 1)
          : clamp((density - tipThreshold * 0.78) * 3.4, 0, 1) * clamp(edgeFade * 1.25, 0, 1);

      const lum = Math.round(clamp(0.62 + strand * 0.38, 0, 1) * 255);
      const o = (y * size + x) * 4;
      data[o] = lum;
      data[o + 1] = Math.round(v * 255);
      data[o + 2] = Math.round(clamp(edgeFade, 0, 1) * 255);
      data[o + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedHairCardTex = tex;
  return tex;
}
