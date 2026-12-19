import * as THREE from 'three';
import { CharacterConfig } from '../../types/character';
import { clamp } from '../../core/math';
import { parseHexColorRgb } from './creatureSkinOverlay';
import { shiftHex } from '../colorUtils';

export interface AnkleCutRing {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  side: 1 | -1;
}

/**
 * Strictly removes ANY triangle touching a deleted vertex for clean anatomical cuts
 * (ankles for hooves/paws, waist for Naga/Mermaid). Unlike garment occlusion's 1-ring
 * erosion border, this leaves ZERO ragged skin spikes poking through welded joints.
 */
export function filterCreatureCleanCutIndices(
  indices: Uint32Array,
  renderToCompact: Int32Array,
  compactToGlobal: Int32Array,
  creatureDeletedGlobal: Uint8Array | null | undefined,
  subdivisionLevel: 0 | 1 = 0,
  compactQuads?: Uint32Array
): Uint32Array {
  if (!creatureDeletedGlobal) return indices;
  const maxG = creatureDeletedGlobal.length;

  // On L1 Catmull-Clark subdivision, edge/face midpoints are NOT in `compactToGlobal`,
  // so filtering individual triangles leaves orphan `(e, fc, e)` shards below the cut line!
  // Dropping every original quad touching ANY deleted vertex removes 100% of sub-triangles cleanly.
  if (subdivisionLevel === 1 && compactQuads) {
    const quadCount = compactQuads.length / 4;
    if (indices.length === quadCount * 24) {
      const kept: number[] = [];
      for (let q = 0; q < quadCount; q++) {
        const qb = q * 4;
        let hit = false;
        for (let k = 0; k < 4; k++) {
          const ci = compactQuads[qb + k];
          const gi = ci >= 0 && ci < compactToGlobal.length ? compactToGlobal[ci] : -1;
          if (gi >= 0 && gi < maxG && creatureDeletedGlobal[gi] === 1) {
            hit = true;
            break;
          }
        }
        if (hit) continue;
        const ib = q * 24;
        for (let k = 0; k < 24; k++) {
          kept.push(indices[ib + k]);
        }
      }
      return new Uint32Array(kept);
    }
  }

  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const r0 = indices[i];
    const r1 = indices[i + 1];
    const r2 = indices[i + 2];
    const c0 = renderToCompact[r0];
    const c1 = renderToCompact[r1];
    const c2 = renderToCompact[r2];
    const g0 = c0 >= 0 && c0 < compactToGlobal.length ? compactToGlobal[c0] : -1;
    const g1 = c1 >= 0 && c1 < compactToGlobal.length ? compactToGlobal[c1] : -1;
    const g2 = c2 >= 0 && c2 < compactToGlobal.length ? compactToGlobal[c2] : -1;
    const del0 = g0 >= 0 && g0 < maxG && creatureDeletedGlobal[g0] === 1;
    const del1 = g1 >= 0 && g1 < maxG && creatureDeletedGlobal[g1] === 1;
    const del2 = g2 >= 0 && g2 < maxG && creatureDeletedGlobal[g2] === 1;
    if (del0 || del1 || del2) continue;
    kept.push(r0, r1, r2);
  }
  return new Uint32Array(kept);
}

/**
 * Safely merges multiple indexed BufferGeometries with matching skinned attributes
 * (`position`, `normal`, `uv`, `color`, `skinIndex`, `skinWeight`) into ONE watertight
 * SkinnedMesh geometry. Missing colors default to white; skin weights are normalized to 1.0.
 */
export function mergeSkinnedGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 0) return new THREE.BufferGeometry();
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const skinIndex = new Uint16Array(totalVerts * 4);
  const skinWeight = new Float32Array(totalVerts * 4);
  const indices = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    const col = g.attributes.color as THREE.BufferAttribute | undefined;
    const si = g.attributes.skinIndex as THREE.BufferAttribute | undefined;
    const sw = g.attributes.skinWeight as THREE.BufferAttribute | undefined;
    const n = pos.count;

    for (let i = 0; i < n; i++) {
      const vi = vOff + i;
      positions[vi * 3] = pos.getX(i);
      positions[vi * 3 + 1] = pos.getY(i);
      positions[vi * 3 + 2] = pos.getZ(i);

      normals[vi * 3] = nor.getX(i);
      normals[vi * 3 + 1] = nor.getY(i);
      normals[vi * 3 + 2] = nor.getZ(i);

      uvs[vi * 2] = uv ? uv.getX(i) : 0.5;
      uvs[vi * 2 + 1] = uv ? uv.getY(i) : 0.5;

      colors[vi * 3] = col ? col.getX(i) : 1;
      colors[vi * 3 + 1] = col ? col.getY(i) : 1;
      colors[vi * 3 + 2] = col ? col.getZ(i) : 1;

      if (si && sw) {
        const w0 = sw.getX(i);
        const w1 = sw.getY(i);
        const w2 = sw.getZ(i);
        const w3 = sw.getW(i);
        const sum = w0 + w1 + w2 + w3;
        const inv = sum > 1e-6 ? 1 / sum : 1;
        skinIndex[vi * 4] = si.getX(i);
        skinIndex[vi * 4 + 1] = si.getY(i);
        skinIndex[vi * 4 + 2] = si.getZ(i);
        skinIndex[vi * 4 + 3] = si.getW(i);
        skinWeight[vi * 4] = sum > 1e-6 ? w0 * inv : 1;
        skinWeight[vi * 4 + 1] = sum > 1e-6 ? w1 * inv : 0;
        skinWeight[vi * 4 + 2] = sum > 1e-6 ? w2 * inv : 0;
        skinWeight[vi * 4 + 3] = sum > 1e-6 ? w3 * inv : 0;
      } else {
        skinWeight[vi * 4] = 1;
      }
    }

    if (g.index) {
      const idx = g.index;
      for (let k = 0; k < idx.count; k++) {
        indices[iOff + k] = idx.getX(k) + vOff;
      }
      iOff += idx.count;
    } else {
      for (let k = 0; k < n; k++) {
        indices[iOff + k] = vOff + k;
      }
      iOff += n;
    }

    vOff += n;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  return out;
}

function pushLinearRgb(out: number[], r255: number, g255: number, b255: number): void {
  const c = new THREE.Color().setRGB(
    clamp(r255, 0, 255) / 255,
    clamp(g255, 0, 255) / 255,
    clamp(b255, 0, 255) / 255,
    THREE.SRGBColorSpace
  );
  out.push(c.r, c.g, c.b);
}

function assignUniformSkin(
  geo: THREE.BufferGeometry,
  footIdx: number,
  shinIdx: number,
  shinWeightFn: (y: number) => number
): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const ws = clamp(shinWeightFn(pos.getY(i)), 0, 1);
    si[i * 4] = footIdx;
    si[i * 4 + 1] = shinIdx;
    sw[i * 4] = 1 - ws;
    sw[i * 4 + 1] = ws;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return geo;
}

function paintVertexColor(geo: THREE.BufferGeometry, hex: string): void {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

/**
 * Builds a continuous curved tube mesh with matched attributes for dewclaws & curved scythe claws.
 */
function buildCurvedClawGeo(
  pts: THREE.Vector3[],
  radiusFn: (t: number) => number,
  segs: number,
  radSegs: number,
  colorHex: string,
  footIdx: number,
  shinIdx: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(segs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const baseCol = new THREE.Color(colorHex);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = Math.max(0.0008, radiusFn(t));
    for (let j = 0; j <= radSegs; j++) {
      const a = (j / radSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(
        p.x + (N.x * ca + B.x * sa) * r,
        Math.max(0.002, p.y + (N.y * ca + B.y * sa) * r),
        p.z + (N.z * ca + B.z * sa) * r
      );
      uvs.push(j / radSegs, t);
      const shade = 0.72 + t * 0.28;
      colors.push(baseCol.r * shade, baseCol.g * shade, baseCol.b * shade);
    }
  }
  const stride = radSegs + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + j + 1;
      const d = i * stride + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  // Tip cap
  const tipIdx = positions.length / 3;
  const endPt = pts[pts.length - 1];
  positions.push(endPt.x, Math.max(0.002, endPt.y), endPt.z);
  uvs.push(0.5, 1);
  colors.push(baseCol.r * 0.65, baseCol.g * 0.65, baseCol.b * 0.65);
  const last = segs * stride;
  for (let j = 0; j < radSegs; j++) {
    indices.push(last + j, tipIdx, last + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return assignUniformSkin(geo, footIdx, shinIdx, () => 0);
}

/**
 * Builds a single continuous, watertight, multi-ring anatomical ungulate lower limb & split
 * cloven keratin hoof starting EXACTLY at the regularized ankle boundary ring (`ring.cy`).
 * Includes: tendon cannon -> bulbous fetlock + rear twin dewclaws -> forward-sloping pastern
 * -> flared coronet fur collar -> TWO distinct angled wedge cloven toes resting flat on y = 0.
 */
export function buildAnatomicalClovenHoofGeometry(
  ring: AnkleCutRing,
  config: CharacterConfig,
  footIdx: number,
  shinIdx: number
): THREE.BufferGeometry {
  const c = config.creature;
  const isHeavy = c.morphology === 'minotaur';
  const parts: THREE.BufferGeometry[] = [];

  // Tuck top cleanly UP inside intact `hm08` calf (quad-level clean cut ends slightly above `ring.cy`)
  // so ZERO white see-through slit can appear from any camera angle!
  const topY = Math.max(0.172, ring.cy + 0.064);
  const coronetY = isHeavy ? 0.082 : 0.068;
  const pasternZShift = isHeavy ? 0.026 : 0.020;
  const rxTop = Math.max(0.032, ring.rx * 0.90);
  const rzTop = Math.max(0.032, ring.rz * 0.90);

  const [skinR, skinG, skinB] = parseHexColorRgb(config.body.skinColor);
  const [furR, furG, furB] = parseHexColorRgb(c.skinPatternColor);
  const hoofColorHex = c.hornColor;

  // --- 1. Continuous Lofted Lower Cannon -> Fetlock -> Pastern -> Coronet Band ---
  const shaftRows = 14;
  const radSegs = 22;
  const sPos: number[] = [];
  const sUv: number[] = [];
  const sCol: number[] = [];
  const sIdx: number[] = [];

  for (let i = 0; i <= shaftRows; i++) {
    const t = i / shaftRows; // 0 = welded ankle ring buried inside calf, 1 = coronet hoof crown
    const y = topY + (coronetY - topY) * t;
    const zCenter = ring.cz + pasternZShift * Math.pow(clamp((t - 0.16) / 0.84, 0, 1), 1.35);

    // Smooth flush transition: tucked tightly inside calf at t=0 -> fetlock bulb -> pastern -> tapered coronet
    const tuckU = clamp(t / 0.34, 0, 1);
    const topTuck = 0.78 + (tuckU * tuckU * (3 - 2 * tuckU)) * 0.22;
    const fetlockBulge = Math.exp(-Math.pow((t - 0.56) / 0.16, 2)) * (isHeavy ? 0.13 : 0.09);
    const pasternPinch = Math.exp(-Math.pow((t - 0.78) / 0.12, 2)) * 0.05;
    const coronetFlare = Math.pow(clamp((t - 0.72) / 0.28, 0, 1), 1.25) * (isHeavy ? 0.22 : 0.16);
    const scale = topTuck * (1.0 + (fetlockBulge - pasternPinch + coronetFlare) * Math.min(1, t * 2.2));

    const rx = rxTop * scale * (isHeavy ? 1.05 : 0.99);
    const rz = rzTop * scale * (isHeavy ? 1.09 : 1.04);

    // Smooth color transition matching the lower leg fur seamlessly (avoiding pale unshaded ring)
    const furBlend = isHeavy ? clamp(0.55 + t * 0.45, 0, 1) : clamp(0.68 + t * 0.32, 0, 1);
    const coronetDark = 0.74 - Math.pow(clamp((t - 0.72) / 0.28, 0, 1), 1.2) * 0.26;
    const cr = (skinR * (1 - furBlend) + furR * furBlend) * coronetDark;
    const cg = (skinG * (1 - furBlend) + furG * furBlend) * coronetDark;
    const cb = (skinB * (1 - furBlend) + furB * furBlend) * coronetDark;

    for (let j = 0; j <= radSegs; j++) {
      const u = j / radSegs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slightly flatten posterior heel & sharpen anterior tendon ridge subtly
      const backBulge = sa < -0.2 ? 1.0 + Math.exp(-Math.pow((t - 0.38) / 0.15, 2)) * 0.16 : 1.0;
      // Add subtle bristled fetlock tuft wave on rear near coronet
      const tuft = sa < -0.35 && t > 0.3 && t < 0.88 ? 1.0 + 0.055 * Math.sin(a * 9) : 1.0;

      sPos.push(
        ring.cx + ca * rx * tuft,
        y,
        zCenter + sa * rz * backBulge * tuft
      );
      sUv.push(u * 2, t);
      pushLinearRgb(sCol, cr, cg, cb);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < shaftRows; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const cIdx = (i + 1) * stride + j + 1;
      const d = i * stride + j + 1;
      // Outward CCW winding: i goes top->bottom (-Y), j goes +angle around +Y
      sIdx.push(a, d, b, b, d, cIdx);
    }
  }

  // Cap bottom of coronet softly inside keratin hoof cores (watertight, outward -Y normal!)
  const botCenter = sPos.length / 3;
  sPos.push(ring.cx, coronetY - 0.012, ring.cz + pasternZShift);
  sUv.push(0.5, 1);
  pushLinearRgb(sCol, furR * 0.45, furG * 0.45, furB * 0.45);
  const lastRow = shaftRows * stride;
  for (let j = 0; j < radSegs; j++) {
    sIdx.push(lastRow + j, lastRow + j + 1, botCenter);
  }

  const shaftGeo = new THREE.BufferGeometry();
  shaftGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  shaftGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
  shaftGeo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
  shaftGeo.setIndex(sIdx);
  shaftGeo.computeVertexNormals();
  assignUniformSkin(shaftGeo, footIdx, shinIdx, (y) =>
    clamp((y - coronetY) / Math.max(0.02, topY - coronetY), 0, 1) * 0.92
  );
  parts.push(shaftGeo);

  // --- 2. Posterior Twin Dewclaws (authentic ungulate fetlock anatomy) ---
  const dewY = topY + (coronetY - topY) * 0.44;
  const dewZ = ring.cz + pasternZShift * 0.34 - rzTop * 0.92;
  const dewLen = isHeavy ? 0.032 : 0.024;
  for (const dSide of [-1, 1] as const) {
    const root = new THREE.Vector3(ring.cx + dSide * rxTop * 0.44, dewY, dewZ);
    const dew = buildCurvedClawGeo(
      [
        root,
        root.clone().add(new THREE.Vector3(dSide * 0.008, -dewLen * 0.45, -dewLen * 0.45)),
        root.clone().add(new THREE.Vector3(dSide * 0.011, -dewLen, -dewLen * 0.58)),
      ],
      (t) => (isHeavy ? 0.010 : 0.0075) * (1 - t * 0.85),
      6,
      8,
      shiftHex(hoofColorHex, -0.18),
      footIdx,
      shinIdx
    );
    parts.push(dew);
  }

  // --- 2b. Layered Feathered Fetlock Fur Tufts (seals shin-to-cannon seam seamlessly!) ---
  const tuftColorHex = shiftHex(c.skinPatternColor || config.body.skinColor, -0.06);
  const tuftCount = 12;
  for (let k = 0; k < tuftCount; k++) {
    const a = (k / tuftCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const isRear = sa < -0.15;
    const tuftLen = (isHeavy ? 0.056 : 0.046) * (isRear ? 1.28 : 0.92);
    const tuftY = ring.cy + 0.022;
    const root = new THREE.Vector3(
      ring.cx + ca * rxTop * 0.96,
      tuftY,
      ring.cz + sa * rzTop * 0.96
    );
    const tuftGeo = buildCurvedClawGeo(
      [
        root,
        root.clone().add(new THREE.Vector3(ca * 0.008, -tuftLen * 0.52, sa * 0.010)),
        root.clone().add(new THREE.Vector3(ca * 0.011, -tuftLen, sa * 0.014 - (isRear ? 0.008 : 0))),
      ],
      (t) => (isHeavy ? 0.015 : 0.012) * Math.pow(1 - t * 0.88, 0.72),
      5,
      6,
      tuftColorHex,
      footIdx,
      shinIdx
    );
    parts.push(tuftGeo);
  }

  // --- 3. Split Cloven Keratin Hooves (tight teardrop paired claws, ZERO see-through rectangular slot) ---
  const hoofTopY = coronetY + 0.032; // Deeply buried inside the tapered coronet band!
  const toeWidth = isHeavy ? 0.048 : 0.038;
  const toeLen = isHeavy ? 0.096 : 0.078;
  const centerZ = ring.cz + pasternZShift + (isHeavy ? 0.018 : 0.014);

  const [hkR, hkG, hkB] = parseHexColorRgb(hoofColorHex);

  // Subtle dark central heel/bridge wedge sealing the rear interdigital cleft seamlessly
  const bridge = new THREE.CylinderGeometry(toeWidth * 0.44, toeWidth * 0.56, hoofTopY * 0.92, 12);
  bridge.scale(0.85, 1, 1.32);
  bridge.translate(ring.cx, hoofTopY * 0.46, centerZ - toeLen * 0.06);
  paintVertexColor(bridge, shiftHex(hoofColorHex, -0.34));
  assignUniformSkin(bridge, footIdx, shinIdx, () => 0);
  parts.push(bridge);

  for (const toeSide of [-1, 1] as const) {
    const hRows = 9;
    const hSegs = 18;
    const hPos: number[] = [];
    const hUv: number[] = [];
    const hCol: number[] = [];
    const hIdx: number[] = [];

    // Seat inner flat faces side-by-side so there is ONLY a tight anatomical front V-cleft (no window!)
    const toeBaseX = ring.cx + toeSide * (toeWidth * 0.46);

    for (let i = 0; i <= hRows; i++) {
      const t = i / hRows; // 0 = coronet seam (top), 1 = ground sole (y = 0)
      const y = hoofTopY * (1 - t);
      // Natural rounded forward sloping dorsal wall pushing the toe gracefully onto y = 0
      const fwdShift = Math.pow(t, 1.12) * (isHeavy ? 0.024 : 0.019);
      const scaleW = 0.88 + Math.pow(t, 0.82) * 0.28;
      const scaleL = 0.86 + Math.pow(t, 0.9) * 0.30;
      const halfW = toeWidth * 0.5 * scaleW;
      const halfL = toeLen * 0.5 * scaleL;

      // Subtle darker horizontal growth banding near coronet & ground wear rim
      const band = 0.86 + 0.12 * Math.sin(t * Math.PI * 5);
      const topDark = t < 0.24 ? 0.66 + (t / 0.24) * 0.34 : 1.0;
      const bottomWear = t > 0.86 ? 0.78 : 1.0;
      const shade = band * topDark * bottomWear;

      for (let j = 0; j <= hSegs; j++) {
        const u = j / hSegs;
        const a = u * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);

        // Inner wall reaches right up to the midline at heel & top, opening into a crisp narrow V-cleft in front!
        const isInner = ca * toeSide < 0;
        const frontPart = sa > -0.1 ? clamp((sa + 0.1) / 1.1, 0, 1) * t * 0.22 : 0;
        let lx = ca * halfW * (isInner ? (1.06 - frontPart) : 1.10);
        let lz = sa * halfL;
        // Taper front toe tip organically into rounded cloven point
        if (sa > 0.15) {
          lx *= 1.0 - (sa - 0.15) * 0.30;
          lz *= 1.10;
        }
        // Subtle weight-bearing outward flare near sole
        const splay = toeSide * Math.pow(t, 1.2) * 0.0025;

        hPos.push(
          toeBaseX + splay + lx,
          y,
          centerZ + fwdShift + lz
        );
        hUv.push(u, t);
        pushLinearRgb(hCol, hkR * shade, hkG * shade, hkB * shade);
      }
    }

    const hs = hSegs + 1;
    for (let i = 0; i < hRows; i++) {
      for (let j = 0; j < hSegs; j++) {
        const a = i * hs + j;
        const b = (i + 1) * hs + j;
        const cIdx = (i + 1) * hs + j + 1;
        const d = i * hs + j + 1;
        // Outward CCW winding
        hIdx.push(a, d, b, b, d, cIdx);
      }
    }

    // Flat solid sole cap at y = 0 (outward -Y normal!)
    const soleCenter = hPos.length / 3;
    hPos.push(toeBaseX + toeSide * 0.004, 0, centerZ + (isHeavy ? 0.024 : 0.020));
    hUv.push(0.5, 1);
    pushLinearRgb(hCol, hkR * 0.42, hkG * 0.42, hkB * 0.42);
    const botRow = hRows * hs;
    for (let j = 0; j < hSegs; j++) {
      hIdx.push(botRow + j, botRow + j + 1, soleCenter);
    }

    // Top seal cap hidden inside coronet band (outward +Y normal!)
    const topCap = hPos.length / 3;
    hPos.push(toeBaseX, hoofTopY, centerZ);
    hUv.push(0.5, 0);
    pushLinearRgb(hCol, hkR * 0.55, hkG * 0.55, hkB * 0.55);
    for (let j = 0; j < hSegs; j++) {
      hIdx.push(j, topCap, j + 1);
    }

    const toeGeo = new THREE.BufferGeometry();
    toeGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
    toeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hUv, 2));
    toeGeo.setAttribute('color', new THREE.Float32BufferAttribute(hCol, 3));
    toeGeo.setIndex(hIdx);
    toeGeo.computeVertexNormals();
    assignUniformSkin(toeGeo, footIdx, shinIdx, () => 0);
    parts.push(toeGeo);
  }

  return mergeSkinnedGeometries(parts);
}

/**
 * Builds a single continuous, watertight, multi-ring anatomical digitigrade canine/lupine paw
 * starting EXACTLY at the regularized ankle boundary ring (`ring.cy`).
 * Includes: continuous tarsus/metatarsus shaft -> fused muscular arched forefoot ->
 * 4 sculpted curved articulated toes -> ventral pebbled leather pads flat on y = 0 ->
 * 4 curved dark scythe claws emerging from dorsal sheaths.
 */
export function buildAnatomicalBeastPawGeometry(
  ring: AnkleCutRing,
  config: CharacterConfig,
  footIdx: number,
  shinIdx: number
): THREE.BufferGeometry {
  const c = config.creature;
  const parts: THREE.BufferGeometry[] = [];

  // Tuck top cleanly UP inside intact `hm08` calf (quad-level clean cut ends slightly above `ring.cy`)
  const topY = Math.max(0.178, ring.cy + 0.072);
  const rxTop = Math.max(0.032, ring.rx * 0.88);
  const rzTop = Math.max(0.032, ring.rz * 0.88);
  const fwdBridgeZ = 0.056;
  const footCenterZ = ring.cz + fwdBridgeZ;

  const [skinR, skinG, skinB] = parseHexColorRgb(config.body.skinColor);
  const [furR, furG, furB] = parseHexColorRgb(c.skinPatternColor);
  const padHex = '#1A181B';
  const clawHex = '#161316';

  // --- 1. Continuous Lofted Metatarsus -> Arched Muscular Forefoot Dome ---
  const shaftRows = 16;
  const radSegs = 22;
  const pPos: number[] = [];
  const pUv: number[] = [];
  const pCol: number[] = [];
  const pIdx: number[] = [];

  for (let i = 0; i <= shaftRows; i++) {
    const t = i / shaftRows; // 0 = buried inside calf, 1 = grounded paw sole (y = 0.006)
    const y = topY * (1 - Math.pow(t, 1.04)) + 0.006 * Math.pow(t, 1.04);

    // Smooth flush transition: tucked deeply inside shin so ZERO protruding circular boot-cuff rim!
    const sweepT = clamp((t - 0.24) / 0.76, 0, 1);
    const tuckU = clamp(t / 0.36, 0, 1);
    const topTuck = 0.72 + (tuckU * tuckU * (3 - 2 * tuckU)) * 0.28;
    const zCurve = Math.pow(sweepT, 1.18) * fwdBridgeZ;
    const widthExpand = 1.0 + Math.pow(clamp((t - 0.44) / 0.56, 0, 1), 1.15) * 0.68;
    const depthExpand = 1.0 + Math.pow(clamp((t - 0.40) / 0.60, 0, 1), 1.08) * 0.85;
    // Slight plantar bottom tuck near y = 0 for cushioned paw contour
    const soleTuck = t > 0.84 ? 1.0 - Math.pow((t - 0.84) / 0.16, 1.4) * 0.18 : 1.0;

    const rx = rxTop * topTuck * widthExpand * soleTuck;
    const rz = rzTop * topTuck * depthExpand * soleTuck;

    // Color matches the shaded dark charcoal/skin tone cleanly (avoiding pale blue-grey paw shift)
    const furBlend = clamp(0.45 + t * 0.55, 0, 1);
    const shadeDark = 0.62;
    const cr = (skinR * (1 - furBlend) + furR * furBlend) * shadeDark;
    const cg = (skinG * (1 - furBlend) + furG * furBlend) * shadeDark;
    const cb = (skinB * (1 - furBlend) + furB * furBlend) * shadeDark;

    for (let j = 0; j <= radSegs; j++) {
      const u = j / radSegs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Add subtle muscle tendon contour & rear hock heel pad fullness
      const foreArch = sa > 0 ? 1.0 + Math.pow(t, 1.4) * 0.14 : 1.0;
      const rearHeel = sa < -0.35 ? 1.0 - clamp((t - 0.65) / 0.35, 0, 1) * 0.16 : 1.0;
      pPos.push(
        ring.cx + ca * rx,
        y,
        ring.cz + zCurve + sa * rz * foreArch * rearHeel
      );
      pUv.push(u * 2, t);
      pushLinearRgb(pCol, cr, cg, cb);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < shaftRows; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const cIdx = (i + 1) * stride + j + 1;
      const d = i * stride + j + 1;
      // Outward CCW winding
      pIdx.push(a, d, b, b, d, cIdx);
    }
  }
  const soleCtr = pPos.length / 3;
  pPos.push(ring.cx, 0.004, footCenterZ);
  pUv.push(0.5, 1);
  pushLinearRgb(pCol, furR * 0.5, furG * 0.5, furB * 0.5);
  const lastRow = shaftRows * stride;
  for (let j = 0; j < radSegs; j++) {
    pIdx.push(lastRow + j, lastRow + j + 1, soleCtr);
  }

  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  bodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
  bodyGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
  bodyGeo.setIndex(pIdx);
  bodyGeo.computeVertexNormals();
  assignUniformSkin(bodyGeo, footIdx, shinIdx, (y) =>
    clamp((y - 0.055) / Math.max(0.03, topY - 0.055), 0, 1) * 0.92
  );
  parts.push(bodyGeo);

  // --- 1b. Feathered Ankle Fur Tuft Cuff (for furred beasts only — keeps non-furred Orc ankles sleek!) ---
  if (c.skinPattern === 'fur') {
    const pawTuftHex = shiftHex(c.skinPatternColor || config.body.skinColor, -0.08);
    const pawTuftCount = 10;
    for (let k = 0; k < pawTuftCount; k++) {
      const a = (k / pawTuftCount) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isRear = sa < -0.15;
      const tuftLen = isRear ? 0.054 : 0.040;
      const root = new THREE.Vector3(
        ring.cx + ca * rxTop * 0.95,
        ring.cy + 0.026,
        ring.cz + sa * rzTop * 0.95
      );
      const tuftGeo = buildCurvedClawGeo(
        [
          root,
          root.clone().add(new THREE.Vector3(ca * 0.007, -tuftLen * 0.5, sa * 0.008)),
          root.clone().add(new THREE.Vector3(ca * 0.010, -tuftLen, sa * 0.012 - (isRear ? 0.008 : 0))),
        ],
        (t) => 0.013 * Math.pow(1 - t * 0.88, 0.74),
        5,
        6,
        pawTuftHex,
        footIdx,
        shinIdx
      );
      parts.push(tuftGeo);
    }
  }

  // --- 2. Central Grounded Metacarpal Leather Pad (flat on y = 0) ---
  const mainPad = new THREE.SphereGeometry(0.044, 14, 10);
  mainPad.scale(1.18, 0.28, 0.98);
  mainPad.translate(ring.cx, 0.0125, footCenterZ + 0.008);
  paintVertexColor(mainPad, padHex);
  assignUniformSkin(mainPad, footIdx, shinIdx, () => 0);
  parts.push(mainPad);

  // --- 3. Four Sculpted Articulated Toes (fused deep into paw dome) + Pads + Scythe Claws ---
  const toeSpecs = [
    { lat: -0.041, splay: -0.22, len: 0.068, radius: 0.019 },
    { lat: -0.015, splay: -0.07, len: 0.084, radius: 0.021 },
    { lat: 0.015, splay: 0.07, len: 0.084, radius: 0.021 },
    { lat: 0.041, splay: 0.22, len: 0.068, radius: 0.019 },
  ];

  const toeMatchHex = shiftHex(c.skinPatternColor, 0.02);
  const [tdR, tdG, tdB] = parseHexColorRgb(toeMatchHex);

  for (const spec of toeSpecs) {
    const startX = ring.cx + spec.lat * 0.85;
    const startZ = footCenterZ + 0.012;
    const dirX = Math.sin(spec.splay);
    const dirZ = Math.cos(spec.splay);

    const toeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(startX, 0.036, startZ), // Buried deep inside forefoot dome!
      new THREE.Vector3(startX + dirX * spec.len * 0.42, 0.038, startZ + dirZ * spec.len * 0.42),
      new THREE.Vector3(startX + dirX * spec.len * 0.78, 0.026, startZ + dirZ * spec.len * 0.78),
      new THREE.Vector3(startX + dirX * spec.len, 0.017, startZ + dirZ * spec.len),
    ]);
    const frames = toeCurve.computeFrenetFrames(7, false);
    const tPos: number[] = [];
    const tUv: number[] = [];
    const tCol: number[] = [];
    const tIdx: number[] = [];
    const tSegs = 7;
    const tRad = 12;

    for (let i = 0; i <= tSegs; i++) {
      const t = i / tSegs;
      const p = toeCurve.getPointAt(t);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      const rScale = 1.0 + Math.sin(t * Math.PI * 0.85) * 0.14 - Math.pow(t, 2.2) * 0.25;
      const r = spec.radius * rScale;

      for (let j = 0; j <= tRad; j++) {
        const a = (j / tRad) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = p.x + (N.x * ca + B.x * sa) * r * 0.92;
        const py = Math.max(0.004, p.y + (N.y * ca + B.y * sa) * r * 0.98);
        const pz = p.z + (N.z * ca + B.z * sa) * r;
        tPos.push(px, py, pz);
        tUv.push(j / tRad, t);
        const shade = 0.62 + 0.16 * (1 - t * 0.35);
        pushLinearRgb(tCol, tdR * shade, tdG * shade, tdB * shade);
      }
    }
    const ts = tRad + 1;
    for (let i = 0; i < tSegs; i++) {
      for (let j = 0; j < tRad; j++) {
        const a = i * ts + j;
        const b = (i + 1) * ts + j;
        const cIdx = (i + 1) * ts + j + 1;
        const d = i * ts + j + 1;
        tIdx.push(a, b, d, b, cIdx, d);
      }
    }
    const tCap = tPos.length / 3;
    const tipPt = toeCurve.getPointAt(1);
    tPos.push(tipPt.x + dirX * 0.006, 0.015, tipPt.z + dirZ * 0.006);
    tUv.push(0.5, 1);
    pushLinearRgb(tCol, tdR * 0.58, tdG * 0.58, tdB * 0.58);
    const tLast = tSegs * ts;
    for (let j = 0; j < tRad; j++) {
      tIdx.push(tLast + j, tCap, tLast + j + 1);
    }

    const toeGeo = new THREE.BufferGeometry();
    toeGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    toeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    toeGeo.setAttribute('color', new THREE.Float32BufferAttribute(tCol, 3));
    toeGeo.setIndex(tIdx);
    toeGeo.computeVertexNormals();
    assignUniformSkin(toeGeo, footIdx, shinIdx, () => 0);
    parts.push(toeGeo);

    // Ventral oval leather toe pad resting flat on y = 0
    const pad = new THREE.SphereGeometry(spec.radius * 0.74, 10, 8);
    pad.scale(0.86, 0.34, 1.18);
    pad.rotateY(spec.splay);
    pad.translate(
      startX + dirX * spec.len * 0.84,
      Math.max(0.006, spec.radius * 0.74 * 0.34),
      startZ + dirZ * spec.len * 0.84
    );
    paintVertexColor(pad, padHex);
    assignUniformSkin(pad, footIdx, shinIdx, () => 0);
    parts.push(pad);

    // Curved dark scythe claw rooted deep INSIDE dorsal toe sheath
    const clawRoot = new THREE.Vector3(
      startX + dirX * (spec.len * 0.82),
      0.022,
      startZ + dirZ * (spec.len * 0.82)
    );
    const clawLen = 0.036;
    const claw = buildCurvedClawGeo(
      [
        clawRoot,
        clawRoot.clone().add(new THREE.Vector3(dirX * clawLen * 0.48, 0.004, dirZ * clawLen * 0.48)),
        clawRoot.clone().add(new THREE.Vector3(dirX * clawLen * 0.88, -0.006, dirZ * clawLen * 0.88)),
        clawRoot.clone().add(new THREE.Vector3(dirX * clawLen * 1.02, -0.017, dirZ * clawLen * 1.02)),
      ],
      (t) => 0.0072 * Math.pow(1 - t * 0.88, 0.75),
      7,
      7,
      clawHex,
      footIdx,
      shinIdx
    );
    parts.push(claw);
  }

  return mergeSkinnedGeometries(parts);
}
