import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { getOrCreateTexture } from '../../textures/textureCache';
import { getMpfb2BaseMesh, getMpfb2SkinMasks } from './data';

interface UvAtlasLut {
  size: number;
  coords: Float32Array;
  mask: Uint8Array;
}

const LUT_SIZE = 256;
let cachedLut: UvAtlasLut | null = null;

function getUvAtlasLut(): UvAtlasLut {
  if (cachedLut) return cachedLut;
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

  cachedLut = { size: S, coords, mask };
  return cachedLut;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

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

  const key = [
    'mpfb2skin',
    masks ? `m${masks.size}` : 'nomask',
    body.skinColor,
    body.gender,
    body.basewear,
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
          const x = lut.coords[lutIdx * 3];
          const y = lut.coords[lutIdx * 3 + 1];
          const z = lut.coords[lutIdx * 3 + 2];
          const absX = Math.abs(x);

          const mIdx = maskSize > 0 ? my * maskSize + Math.min(maskSize - 1, Math.floor((px / size) * maskSize)) : 0;
          const sssMap = masks ? masks.sss[mIdx] / 255 : 0.35;
          const lipMap = masks ? masks.lips[mIdx] / 255 : (v < 0.095 ? gauss(u, 0.81, 0.065) : 0);
          const fNailMap = masks ? masks.fingernails[mIdx] / 255 : 0;
          const tNailMap = masks ? masks.toenails[mIdx] / 255 : 0;
          const lidMap = masks ? masks.eyelids[mIdx] / 255 : 0;
          const earMap = masks ? masks.ears[mIdx] / 255 : 0;
          const aureolaMap = masks ? masks.aureolae[mIdx] / 255 : 0;

          // 1. Subtle skin pore & micro-variation
          const grain =
            Math.sin(px * 1.15 + py * 1.45) * Math.cos(px * 1.75 - py * 1.05) * 0.45 +
            Math.sin(x * 420 + y * 440) * 0.55;
          const microMul = 1 + grain * 0.015;
          r *= microMul;
          g *= microMul;
          b *= microMul;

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

          // 7. Lips (pixel-accurate MPFB2 lip mask)
          if (lipMap > 0.04) {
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
          if (body.basewear !== 'none') {
            const inShortsBand = y >= 0.445 && y <= 0.568 && absX < 0.145;
            const inShortsTrim = inShortsBand && (y > 0.558 || y < 0.453);
            const inTopBand =
              body.basewear === 'athletic' &&
              ((y >= 0.665 && y <= 0.745 && absX < 0.115) ||
                (y > 0.745 && y <= 0.82 && Math.abs(absX - 0.058) < 0.018));
            const inTopTrim = body.basewear === 'athletic' && y >= 0.665 && y <= 0.674 && absX < 0.115;
            if (inShortsTrim || inTopTrim) {
              r = bwTrimR;
              g = bwTrimG;
              b = bwTrimB;
            } else if (inShortsBand || inTopBand) {
              r = bwR;
              g = bwG;
              b = bwB;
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
