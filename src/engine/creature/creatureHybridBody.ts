import * as THREE from 'three';
import { CharacterConfig, CreatureParams } from '../../types/character';
import { clamp } from '../../core/math';
import { shiftHex } from '../colorUtils';
import { ModuleBuildContext } from '../builders/context';
import { HumanoidRig } from '../rigSystem';
import { isLevel2ContinuousBody, isLevel2Mermaid, isLevel2Serpent } from './creatureConfig';
import { computeLevel2WaistCutY } from './creatureFaceSculpt';
import { applyCreatureSkinPattern, parseHexColorRgb } from './creatureSkinOverlay';
import {
  AnkleCutRing,
  buildAnatomicalBeastPawGeometry,
  buildAnatomicalClovenHoofGeometry,
} from './creatureMeshWeld';
import { getClovenHoofTextures } from './proceduralTextures';

export interface WaistRimInfo {
  waistCutY: number;
  waistRimRx: number;
  waistRimRz: number;
  waistRimCenterX: number;
  waistRimCenterZ: number;
}

export interface CreatureAnkleStumps {
  L?: { x: number; y: number; z: number; rx?: number; rz?: number };
  R?: { x: number; y: number; z: number; rx?: number; rz?: number };
}

/**
 * Measures the sculpted lower-shin cut centroids (`L` for `x > 0`, `R` for `x < 0`)
 * in `source` mesh space so hooves/paws weld flush onto regularized digitigrade ankles.
 */
export function computeCreatureAnkleStumps(
  compactPositions: Float32Array,
  legFootWeights: Float32Array,
  ankleY: number,
  creature: CreatureParams | undefined,
  ankleCutYOverride?: number
): CreatureAnkleStumps | undefined {
  if (!creature || isLevel2ContinuousBody(creature)) return undefined;
  if (creature.legType !== 'hoofed' && creature.legType !== 'pawed') return undefined;

  const isHeavyBull = creature.morphology === 'minotaur';
  const hideAnkleY = ankleCutYOverride ?? Math.max(isHeavyBull ? 0.175 : 0.155, ankleY + 0.068);
  const yMin = hideAnkleY - 0.02;
  const yMax = hideAnkleY + 0.04;
  const count = compactPositions.length / 3;

  const acc = {
    L: { x: 0, y: 0, z: 0, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, n: 0 },
    R: { x: 0, y: 0, z: 0, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, n: 0 },
  };
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const y = compactPositions[o + 1];
    if (y < yMin || y > yMax) continue;
    if (legFootWeights[i] < 0.08 && y > hideAnkleY + 0.03) continue;
    const x = compactPositions[o];
    const z = compactPositions[o + 2];
    const bucket = x >= 0 ? acc.L : acc.R;
    bucket.x += x;
    bucket.y += y;
    bucket.z += z;
    bucket.minX = Math.min(bucket.minX, x);
    bucket.maxX = Math.max(bucket.maxX, x);
    bucket.minZ = Math.min(bucket.minZ, z);
    bucket.maxZ = Math.max(bucket.maxZ, z);
    bucket.n++;
  }

  const out: CreatureAnkleStumps = {};
  if (acc.L.n >= 4) {
    out.L = {
      x: acc.L.x / acc.L.n,
      y: hideAnkleY,
      z: acc.L.z / acc.L.n,
      rx: Math.max(0.036, (acc.L.maxX - acc.L.minX) * 0.5),
      rz: Math.max(0.036, (acc.L.maxZ - acc.L.minZ) * 0.5),
    };
  }
  if (acc.R.n >= 4) {
    out.R = {
      x: acc.R.x / acc.R.n,
      y: hideAnkleY,
      z: acc.R.z / acc.R.n,
      rx: Math.max(0.036, (acc.R.maxX - acc.R.minX) * 0.5),
      rz: Math.max(0.036, (acc.R.maxZ - acc.R.minZ) * 0.5),
    };
  }
  return out.L || out.R ? out : undefined;
}

/**
 * Computes global `hm08` vertex occlusion mask for creature lower-body replacements:
 * - Level 2 (`naga`, `mermaid`): hides pelvis & legs below `waistCutY` (preserving arms/hands!).
 * - Level 1 (`hoofed`, `pawed`): hides human lower-shin/ankle/feet strictly below `ankleCutY`.
 */
export function computeCreatureDeletedGlobalVerts(
  compactPositions: Float32Array,
  compactToGlobal: Int32Array,
  totalGlobalVerts: number,
  legFootWeights: Float32Array,
  armWeights: Float32Array | null,
  waistCutY: number,
  ankleY: number,
  creature: CreatureParams | undefined,
  ankleCutYOverride?: number
): Uint8Array | null {
  if (!creature) return null;
  const level2 = isLevel2ContinuousBody(creature);
  const hideFeet = !level2 && (creature.legType === 'hoofed' || creature.legType === 'pawed');
  if (!level2 && !hideFeet) return null;

  const mask = new Uint8Array(totalGlobalVerts);
  const count = compactToGlobal.length;
  const isHeavyBull = creature.morphology === 'minotaur';
  const hideAnkleY = ankleCutYOverride ?? Math.max(isHeavyBull ? 0.175 : 0.155, ankleY + 0.068);

  for (let ci = 0; ci < count; ci++) {
    const o = ci * 3;
    const y = compactPositions[o + 1];
    const wArm = armWeights ? armWeights[ci] : 0;
    if (wArm > 0.25) continue;

    if (level2) {
      if (y < waistCutY - 0.008) {
        mask[compactToGlobal[ci]] = 1;
      }
    } else if (hideFeet) {
      if (y < hideAnkleY - 0.004 || (y < hideAnkleY + 0.01 && legFootWeights[ci] > 0.5)) {
        mask[compactToGlobal[ci]] = 1;
      }
    }
  }
  return mask;
}

/**
 * Merges two optional global-vertex occlusion masks without mutating either input.
 */
export function mergeDeletedGlobalVerts(
  a: Uint8Array | null | undefined,
  b: Uint8Array | null | undefined
): Uint8Array | null {
  if (!a && !b) return null;
  if (!a) return b ? new Uint8Array(b) : null;
  if (!b) return new Uint8Array(a);
  const len = Math.max(a.length, b.length);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = (a[i] || b[i]) ? 1 : 0;
  }
  return out;
}

/**
 * Computes canonical rest curve points (`segments + 1`) for Level 1 & Level 2 tails
 * in rig root space. Used by BOTH geometry generation and `setupCreatureTailBones` so
 * skeletal bind poses stay 100% locked to the tail surface.
 */
export function computeCreatureTailSpinePoints(
  hipsPos: THREE.Vector3,
  waistRim: WaistRimInfo,
  creature: CreatureParams,
  numBones = 7
): { points: THREE.Vector3[]; radiiX: number[]; radiiY: number[] } {
  const lenScale = clamp(creature.tailLength, 0.6, 1.6);
  const thickScale = clamp(creature.tailThickness, 0.6, 1.5);
  const coil = clamp(creature.tailCoil, 0, 1);

  const points: THREE.Vector3[] = [];
  const radiiX: number[] = [];
  const radiiY: number[] = [];

  if (isLevel2Serpent(creature)) {
    const startY = waistRim.waistCutY + 0.032;
    const rx0 = Math.max(0.11, waistRim.waistRimRx * 1.03) * (0.94 + 0.06 * thickScale);
    const rz0 = Math.max(0.095, waistRim.waistRimRz * 1.05) * (0.94 + 0.06 * thickScale);
    const cx = waistRim.waistRimCenterX;
    const cz = waistRim.waistRimCenterZ;

    // 7 control knots descending smoothly from waist collar into a plump, round floor coil (`y >= r`)
    const sweep = 0.85 + 0.35 * lenScale;
    const coilTight = 0.55 + coil * 0.55;
    const ctrlPts: THREE.Vector3[] = [
      new THREE.Vector3(cx, startY, cz),
      new THREE.Vector3(cx, Math.max(0.56, startY * 0.67), cz - 0.12),
      new THREE.Vector3(cx + 0.04 * coil, Math.max(0.28, startY * 0.32), cz - 0.34 * sweep),
      new THREE.Vector3(cx + 0.24 * coilTight, 0.125 * thickScale, cz - 0.64 * sweep),
      new THREE.Vector3(cx + 0.52 * coilTight, 0.095 * thickScale, cz - 0.36 * sweep),
      new THREE.Vector3(cx + 0.44 * coilTight, 0.072 * thickScale, cz + 0.14 * sweep),
      new THREE.Vector3(cx - 0.14 * coilTight, 0.052 * thickScale, cz + 0.36 * sweep),
      new THREE.Vector3(cx - 0.56 * coilTight, 0.036 * thickScale, cz + 0.12 * sweep),
    ];
    const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal');

    for (let i = 0; i <= numBones; i++) {
      const t = i / numBones;
      const p = curve.getPointAt(t);
      const rFactor = t < 0.22 ? 1 - t * 0.14 : Math.pow(Math.max(0.08, 1 - (t - 0.22) / 0.86), 0.66);
      const rx = Math.max(0.018, rx0 * rFactor);
      const ry = Math.max(0.015, rz0 * rFactor);
      // Keep resting coil cleanly grounded above y=0
      if (t >= 0.32) {
        p.y = Math.max(ry, p.y);
      }
      points.push(p);
      radiiX.push(rx);
      radiiY.push(ry);
    }
    return { points, radiiX, radiiY };
  }

  if (isLevel2Mermaid(creature)) {
    const startY = waistRim.waistCutY + 0.032;
    const rx0 = Math.max(0.11, waistRim.waistRimRx * 1.03) * (0.94 + 0.06 * thickScale);
    const rz0 = Math.max(0.095, waistRim.waistRimRz * 1.05) * (0.94 + 0.06 * thickScale);
    const cx = waistRim.waistRimCenterX;
    const cz = waistRim.waistRimCenterZ;

    // Graceful standing-to-sweeping mermaid arch resting cleanly near floor plane
    const ctrlPts: THREE.Vector3[] = [
      new THREE.Vector3(cx, startY, cz),
      new THREE.Vector3(cx, startY * 0.68, cz - 0.04),
      new THREE.Vector3(cx, startY * 0.36, cz - 0.16),
      new THREE.Vector3(cx + 0.04, 0.14 * thickScale, cz - 0.38 * lenScale),
      new THREE.Vector3(cx + 0.09, 0.075 * thickScale, cz - 0.74 * lenScale),
      new THREE.Vector3(cx + 0.11, 0.05 * thickScale, cz - 1.04 * lenScale),
    ];
    const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal');

    for (let i = 0; i <= numBones; i++) {
      const t = i / numBones;
      const p = curve.getPointAt(t);
      const hipFlare = t < 0.16 ? 1 + Math.sin((t / 0.16) * Math.PI) * 0.07 : 1;
      const rFactor = hipFlare * Math.pow(Math.max(0.14, 1 - t * 0.84), 0.78);
      const rx = Math.max(0.022, rx0 * rFactor);
      const ry = Math.max(0.018, rz0 * rFactor * (t > 0.72 ? 0.76 : 1));
      if (t >= 0.45) {
        p.y = Math.max(ry + 0.008, p.y);
      }
      points.push(p);
      radiiX.push(rx);
      radiiY.push(ry);
    }
    return { points, radiiX, radiiY };
  }

  // Level 1 Bestial Bipeds (`bovine` / `lupine`) — seat root solidly inside pelvis/sacrum so ZERO gap shows from side!
  const isWolf = creature.tailType === 'lupine';
  const root = new THREE.Vector3(hipsPos.x, hipsPos.y + (isWolf ? 0.012 : 0.028), hipsPos.z - (isWolf ? 0.010 : 0.038));
  const length = (isWolf ? 0.58 : 0.62) * lenScale;
  const ctrlPts = isWolf
    ? [
        root.clone(),
        root.clone().add(new THREE.Vector3(0, -0.075, -length * 0.28)),
        root.clone().add(new THREE.Vector3(0, -0.20, -length * 0.58)),
        root.clone().add(new THREE.Vector3(0, -0.28, -length * 0.86)),
        root.clone().add(new THREE.Vector3(0, -0.18, -length * 1.02)),
      ]
    : [
        root.clone(),
        root.clone().add(new THREE.Vector3(0, -0.06, -length * 0.18)),
        root.clone().add(new THREE.Vector3(0, -0.26, -length * 0.26)),
        root.clone().add(new THREE.Vector3(0, -0.50, -length * 0.22)),
        root.clone().add(new THREE.Vector3(0, -0.62, -length * 0.30)),
      ];
  const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal');

  for (let i = 0; i <= numBones; i++) {
    const t = i / numBones;
    const p = curve.getPointAt(t);
    let r: number;
    if (isWolf) {
      // Bushy lupine plume swells mid-tail then tapers to fluffy tip
      r = (0.036 + Math.sin(t * Math.PI * 0.9) * 0.034) * thickScale * (1 - t * 0.35);
    } else {
      // Bovine whip tail with tufted brush near t > 0.82
      r = t > 0.78
        ? (0.015 + Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.032) * thickScale
        : (0.024 - t * 0.011) * thickScale;
    }
    p.y = Math.max(r + 0.03, p.y);
    points.push(p);
    radiiX.push(Math.max(0.008, r));
    radiiY.push(Math.max(0.008, r));
  }
  return { points, radiiX, radiiY };
}

/**
 * Helper to loft an elliptical cross-section along `points`, assigning smooth
 * vertex colors matched to `skinColor` + `skinPatternColor` and normalized
 * skeletal weights over `[hipsIndex, spineIndex, ...tailBoneIndices]`.
 */
function buildLoftedTailGeometry(
  spine: { points: THREE.Vector3[]; radiiX: number[]; radiiY: number[] },
  config: CharacterConfig,
  boneIndices: { hips: number; spine: number; tail: number[] },
  mode: 'serpent' | 'mermaid' | 'bovine' | 'lupine',
  axialSegs = 44,
  radialSegs = 18
): THREE.BufferGeometry {
  const { points, radiiX, radiiY } = spine;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const numTail = boneIndices.tail.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const indices: number[] = [];

  const [baseR, baseG, baseB] = parseHexColorRgb(config.body.skinColor);
  const [patR, patG, patB] = parseHexColorRgb(config.creature.skinPatternColor);
  const isSerpent = mode === 'serpent';
  const isMermaid = mode === 'mermaid';
  const isLevel2 = isSerpent || isMermaid;

  // Belly scute slightly warmer/lighter hue for serpent/mermaid ventral underside
  const bellyR = Math.min(255, baseR * 0.74 + 48);
  const bellyG = Math.min(255, baseG * 0.74 + 46);
  const bellyB = Math.min(255, baseB * 0.68 + 38);

  const worldUp = new THREE.Vector3(0, 1, 0);
  const prevRight = new THREE.Vector3(1, 0, 0);
  const tmpColor = new THREE.Color();

  const sampleRadius = (t: number, arr: number[]): number => {
    const f = t * (arr.length - 1);
    const i0 = Math.min(arr.length - 1, Math.floor(f));
    const i1 = Math.min(arr.length - 1, i0 + 1);
    return arr[i0] + (arr[i1] - arr[i0]) * (f - i0);
  };

  for (let i = 0; i <= axialSegs; i++) {
    const t = i / axialSegs;
    const center = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();

    // Parallel transport frame near vertical waist, smoothly locking belly-down to world +Y along floor coil
    let right = prevRight.clone().sub(tan.clone().multiplyScalar(prevRight.dot(tan)));
    if (right.lengthSq() < 1e-6) {
      right.crossVectors(tan, worldUp);
    }
    right.normalize();
    if (isLevel2 && t > 0.2 && Math.abs(tan.y) < 0.78) {
      const floorRight = new THREE.Vector3().crossVectors(worldUp, tan);
      if (floorRight.lengthSq() > 1e-4) {
        floorRight.normalize();
        if (floorRight.dot(right) < 0) floorRight.negate();
        const lockW = clamp((t - 0.2) / 0.25, 0, 1) * clamp((0.78 - Math.abs(tan.y)) / 0.4, 0, 1);
        right.lerp(floorRight, lockW * 0.75).normalize();
      }
    }
    prevRight.copy(right);
    const upNorm = new THREE.Vector3().crossVectors(right, tan).normalize();

    const rx = sampleRadius(t, radiiX);
    const ry = sampleRadius(t, radiiY);

    // Smooth skin weight blend across [hips, spine, tail0..tailN-1]
    const bWeights: Array<[number, number]> = [];
    if (isLevel2 && t < 0.14) {
      const wSpine = (1 - t / 0.14) * 0.62;
      const wHips = (1 - t / 0.14) * 0.38;
      const wT0 = t / 0.14;
      bWeights.push([boneIndices.spine, wSpine], [boneIndices.hips, wHips], [boneIndices.tail[0], wT0]);
    } else if (!isLevel2 && t < 0.12) {
      const wHips = 1 - t / 0.12;
      bWeights.push([boneIndices.hips, wHips], [boneIndices.tail[0], t / 0.12]);
    } else {
      const tf = t * (numTail - 1);
      const j0 = Math.min(numTail - 1, Math.floor(tf));
      const j1 = Math.min(numTail - 1, j0 + 1);
      const frac = tf - j0;
      if (j0 === j1) {
        bWeights.push([boneIndices.tail[j0], 1]);
      } else {
        bWeights.push([boneIndices.tail[j0], 1 - frac], [boneIndices.tail[j1], frac]);
      }
    }
    // Normalize & pad to 4 influences
    let wSum = 0;
    for (const [, w] of bWeights) wSum += w;
    const normInv = wSum > 1e-6 ? 1 / wSum : 1;
    const slotIdx = [boneIndices.hips, boneIndices.hips, boneIndices.hips, boneIndices.hips];
    const slotW = [0, 0, 0, 0];
    bWeights.slice(0, 4).forEach(([bi, w], k) => {
      slotIdx[k] = bi;
      slotW[k] = w * normInv;
    });

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      // Slightly flatten ventral belly on serpent coils
      const bellyFlat = isSerpent && sa < -0.25 && t > 0.2 ? 0.82 : 1.0;
      const px = center.x + right.x * (ca * rx) + upNorm.x * (sa * ry * bellyFlat);
      const pyRaw = center.y + right.y * (ca * rx) + upNorm.y * (sa * ry * bellyFlat);
      const py = isLevel2 && t > 0.22 ? Math.max(0.002, pyRaw) : pyRaw;
      const pz = center.z + right.z * (ca * rx) + upNorm.z * (sa * ry * bellyFlat);

      positions.push(px, py, pz);
      uvs.push(u * 2, t * 5);
      skinIndex.push(slotIdx[0], slotIdx[1], slotIdx[2], slotIdx[3]);
      skinWeight.push(slotW[0], slotW[1], slotW[2], slotW[3]);

      // Rich organic coloration: upper waist smoothly matches skinColor, fading into patterned tail
      let cr = baseR;
      let cg = baseG;
      let cb = baseB;

      if (isLevel2) {
        const blendZone = clamp(t / 0.14, 0, 1);
        const [pr, pg, pb] = applyCreatureSkinPattern(
          baseR,
          baseG,
          baseB,
          ca * 0.22,
          0.55 - t * 0.85,
          sa * 0.22,
          config.creature
        );
        // Stronger rich scale/mermaid pigment down the body while preserving waist seam match
        const patBoost = blendZone * (isSerpent ? 0.72 : 0.65);
        cr = pr * (1 - patBoost) + patR * patBoost;
        cg = pg * (1 - patBoost) + patG * patBoost;
        cb = pb * (1 - patBoost) + patB * patBoost;

        if (isSerpent && sa < -0.2) {
          const bellyMask = clamp((-sa - 0.2) / 0.55, 0, 1) * clamp(t / 0.18, 0, 1);
          const scuteRib = 0.88 + 0.12 * Math.cos(t * 140);
          cr = cr * (1 - bellyMask) + bellyR * scuteRib * bellyMask;
          cg = cg * (1 - bellyMask) + bellyG * scuteRib * bellyMask;
          cb = cb * (1 - bellyMask) + bellyB * scuteRib * bellyMask;
        }
        // Subtle diamond scale modulation along length & circumference
        const scaleStag = (i & 1) * 0.5;
        const scaleCell = Math.sin((j + scaleStag) * Math.PI) * Math.sin(t * 145);
        const scaleRipple = 0.88 + 0.16 * scaleCell;
        cr *= scaleRipple;
        cg *= scaleRipple;
        cb *= scaleRipple;
      } else if (mode === 'bovine' && t > 0.76) {
        // Darkened brush tuft at tip of bovine tail
        const tuft = clamp((t - 0.76) / 0.12, 0, 1);
        cr = baseR * (1 - tuft) + patR * 0.65 * tuft;
        cg = baseG * (1 - tuft) + patG * 0.65 * tuft;
        cb = baseB * (1 - tuft) + patB * 0.65 * tuft;
      } else {
        const [pr, pg, pb] = applyCreatureSkinPattern(
          baseR,
          baseG,
          baseB,
          ca * 0.14,
          0.4 - t * 0.3,
          sa * 0.14,
          config.creature
        );
        cr = pr;
        cg = pg;
        cb = pb;
      }

      tmpColor.setRGB(
        clamp(cr, 0, 255) / 255,
        clamp(cg, 0, 255) / 255,
        clamp(cb, 0, 255) / 255,
        THREE.SRGBColorSpace
      );
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < axialSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + j + 1;
      const d = i * stride + j + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Close tail tip cleanly
  const tipCenterIdx = positions.length / 3;
  const endPt = points[points.length - 1];
  const endTan = curve.getTangentAt(1);
  positions.push(
    endPt.x + endTan.x * 0.014,
    Math.max(0.004, endPt.y + endTan.y * 0.014),
    endPt.z + endTan.z * 0.014
  );
  uvs.push(0.5, 5);
  tmpColor.setRGB(
    clamp(patR, 0, 255) / 255,
    clamp(patG, 0, 255) / 255,
    clamp(patB, 0, 255) / 255,
    THREE.SRGBColorSpace
  );
  colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
  skinIndex.push(boneIndices.tail[numTail - 1], 0, 0, 0);
  skinWeight.push(1, 0, 0, 0);
  const lastRing = axialSegs * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastRing + j, tipCenterIdx, lastRing + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds sweeping translucent-styled mermaid caudal tail fluke & dorsal ridge fins
 * skinned directly onto the distal `tailBones` so they whip organically with swimming waves.
 */
function buildMermaidFinsGeometry(
  spine: { points: THREE.Vector3[]; radiiX: number[]; radiiY: number[] },
  finScale: number,
  lastTailBoneIdx: number,
  prevTailBoneIdx: number
): THREE.BufferGeometry {
  const fs = clamp(finScale, 0.3, 1.5);
  const tip = spine.points[spine.points.length - 1];
  const prev = spine.points[spine.points.length - 2];
  const dir = tip.clone().sub(prev).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up).normalize();
  if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
  const finUp = new THREE.Vector3().crossVectors(right, dir).normalize();

  const positions: number[] = [];
  const uvs: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const indices: number[] = [];

  const rows = 8;
  const cols = 12;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows; // 0 = base peduncle, 1 = outer forked fluke edge
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1; // -1..+1 left to right wing lobe
      const absU = Math.abs(u);
      // Graceful twin-lobe crescent fork
      const spread = (0.045 + v * 0.34 * fs) * Math.sign(u || 1) * absU;
      const notch = Math.exp(-Math.pow(absU / 0.28, 2)) * 0.14 * v * fs;
      const forwardSweep = v * 0.30 * fs - notch + Math.sin(absU * Math.PI * 0.85) * 0.05 * v * fs;
      const lift = Math.sin(absU * Math.PI) * 0.045 * v * fs;

      const p = tip
        .clone()
        .addScaledVector(dir, forwardSweep)
        .addScaledVector(right, spread)
        .addScaledVector(finUp, lift);
      p.y = Math.max(0.004, p.y);

      positions.push(p.x, p.y, p.z);
      uvs.push(c / cols, v);
      const wLast = clamp(0.4 + v * 0.6, 0, 1);
      skinIndex.push(lastTailBoneIdx, prevTailBoneIdx, 0, 0);
      skinWeight.push(wLast, 1 - wLast, 0, 0);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const cIdx = (r + 1) * stride + c + 1;
      const d = r * stride + c + 1;
      indices.push(a, b, d);
      indices.push(b, cIdx, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds continuous, watertight, multi-ring welded Level 1 split cloven hooves (`hoofed`)
 * or digitigrade clawed beast paws (`pawed`) bound directly onto `rig.skeleton` (`shinL/R` -> `footL/R`).
 */
function buildCreatureFootReplacements(
  ctx: ModuleBuildContext,
  parentGroup: THREE.Group,
  config: CharacterConfig,
  wireframe: boolean,
  ankleStumps?: CreatureAnkleStumps
): void {
  const c = config.creature;
  const isHoof = c.legType === 'hoofed';
  const boneIndex = new Map<THREE.Bone, number>(ctx.rig.skeleton.bones.map((b, i) => [b, i]));

  const hoofTex = isHoof ? getClovenHoofTextures(c.hornColor, 128) : null;
  const footMat = ctx.makeMat(
    {
      color: '#ffffff',
      vertexColors: true,
      normalMap: hoofTex?.normalMap ?? null,
      normalScale: hoofTex ? 0.26 : undefined,
      roughness: isHoof ? 0.48 : 0.72,
      metalness: isHoof ? 0.05 : 0.02,
    },
    config,
    wireframe
  );

  for (const side of [-1, 1] as const) {
    const footBone = side > 0 ? ctx.rig.footL : ctx.rig.footR;
    const shinBone = side > 0 ? ctx.rig.shinL : ctx.rig.shinR;
    const footIdx = boneIndex.get(footBone) ?? 0;
    const shinIdx = boneIndex.get(shinBone) ?? footIdx;

    // Place vertices in the rig's SOURCE bind space (`inverse(boneInverses[footIdx])`),
    // NOT canonical space — otherwise splayed A-pose legs shift hooves/paws inward!
    const bindMatInv = ctx.rig.skeleton.boneInverses[footIdx];
    const footSourcePos = bindMatInv
      ? new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(bindMatInv).invert())
      : footBone.getWorldPosition(new THREE.Vector3());

    const stump = side > 0 ? ankleStumps?.L : ankleStumps?.R;
    const ring: AnkleCutRing = {
      cx: stump ? stump.x : footSourcePos.x,
      cy: stump ? stump.y : Math.max(c.morphology === 'minotaur' ? 0.175 : 0.155, footSourcePos.y + 0.055),
      cz: stump ? stump.z : footSourcePos.z - 0.025,
      rx: stump?.rx ?? 0.044,
      rz: stump?.rz ?? 0.044,
      side,
    };

    const geo = isHoof
      ? buildAnatomicalClovenHoofGeometry(ring, config, footIdx, shinIdx)
      : buildAnatomicalBeastPawGeometry(ring, config, footIdx, shinIdx);

    const mesh = new THREE.SkinnedMesh(geo, footMat);
    mesh.name = isHoof
      ? `CreatureHoof_${side > 0 ? 'L' : 'R'}`
      : `CreaturePaw_${side > 0 ? 'L' : 'R'}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
    parentGroup.add(mesh);
  }
}

/**
 * Sets up `rig.tailMount` and positions `rig.tailBones` along the canonical rest curve
 * so skeletal bind matrices match the generated tail mesh cleanly with zero jump.
 */
export function setupCreatureTailBones(
  rig: HumanoidRig,
  waistRim: WaistRimInfo,
  creature: CreatureParams
): { points: THREE.Vector3[]; radiiX: number[]; radiiY: number[] } {
  rig.root.updateMatrixWorld(true);
  const hipsPos = rig.hips.getWorldPosition(new THREE.Vector3());
  const numBones = rig.tailBones.length;
  const spine = computeCreatureTailSpinePoints(hipsPos, waistRim, creature, numBones);

  // Place tailMount at identity relative to hips, then each Tail_0k relative to its parent in rest pose
  rig.tailMount.position.set(0, 0, 0);
  rig.tailMount.quaternion.identity();

  const parentWorld = hipsPos.clone();
  for (let i = 0; i < numBones; i++) {
    const bone = rig.tailBones[i];
    const pt = spine.points[i];
    bone.quaternion.identity();
    bone.position.copy(pt).sub(parentWorld);
    parentWorld.copy(pt);
    rig.tailRestPositions.set(bone, bone.position.clone());
  }
  rig.root.updateMatrixWorld(true);
  return spine;
}

/**
 * Builds a sculpted barbarian leather war-belt, forged centerpiece shield buckle, studs,
 * and layered front/back draped pelt loincloth panels skinned cleanly to `rig.hips`,
 * `rig.spine`, and `rig.thighL/R` so Minotaur & Werewolf read as mythic warriors rather
 * than wearing modern denim shorts.
 */
function buildCreatureLoincloth(
  ctx: ModuleBuildContext,
  parentGroup: THREE.Group,
  waistRim: WaistRimInfo,
  hipsPos: THREE.Vector3,
  config: CharacterConfig,
  wireframe: boolean
): void {
  const isWolf = config.creature.morphology === 'werewolf';
  const boneIndex = new Map<THREE.Bone, number>(ctx.rig.skeleton.bones.map((b, i) => [b, i]));
  const hipsIdx = boneIndex.get(ctx.rig.hips) ?? 0;
  const spineIdx = boneIndex.get(ctx.rig.spine) ?? hipsIdx;
  const thighLIdx = boneIndex.get(ctx.rig.thighL) ?? hipsIdx;
  const thighRIdx = boneIndex.get(ctx.rig.thighR) ?? hipsIdx;

  // Resolve belt center in rig source space directly from inverse bind matrix of hips
  const hipsBindInv = ctx.rig.skeleton.boneInverses[hipsIdx];
  const hipSrc = hipsBindInv
    ? new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(hipsBindInv).invert())
    : hipsPos.clone();

  const beltY = Math.max(hipSrc.y + 0.042, waistRim.waistCutY - 0.014);
  const cx = waistRim.waistRimCenterX || hipSrc.x;
  const cz = waistRim.waistRimCenterZ || hipSrc.z;
  const rx = clamp(waistRim.waistRimRx * 1.09 + 0.016, isWolf ? 0.158 : 0.184, isWolf ? 0.228 : 0.258);
  const rz = clamp(waistRim.waistRimRz * 1.08 + 0.018, isWolf ? 0.120 : 0.138, isWolf ? 0.168 : 0.188);

  const leatherMat = ctx.makeMat(
    {
      color: isWolf ? '#282C34' : '#3C2518',
      roughness: 0.78,
      metalness: 0.06,
      side: THREE.DoubleSide,
    },
    config,
    wireframe
  );
  const peltMat = ctx.makeMat(
    {
      color: isWolf ? '#3D4452' : '#5E3824',
      roughness: 0.90,
      metalness: 0.02,
      side: THREE.DoubleSide,
    },
    config,
    wireframe
  );
  const metalMat = ctx.makeMat(
    {
      color: isWolf ? '#9CA3AF' : '#B58B4B',
      roughness: 0.34,
      metalness: 0.78,
    },
    config,
    wireframe
  );

  const assignBeltSkin = (geo: THREE.BufferGeometry): void => {
    const n = geo.attributes.position.count;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      si[i * 4] = hipsIdx;
      si[i * 4 + 1] = spineIdx;
      sw[i * 4] = 0.72;
      sw[i * 4 + 1] = 0.28;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  };

  // 1. Thick wrap-around elliptical leather war-belt band
  const segs = 36;
  const beltH = 0.095;
  const bPos: number[] = [];
  const bUv: number[] = [];
  const bIdx: number[] = [];
  for (let row = 0; row <= 2; row++) {
    const v = row / 2;
    const y = beltY + beltH * (0.5 - v) - (row === 1 ? 0 : 0.004);
    const bulge = row === 1 ? 1.04 : 1.0;
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const a = u * Math.PI * 2;
      const sag = -Math.cos(a) * 0.012; // subtle V dip at front buckle
      bPos.push(cx + Math.sin(a) * rx * bulge, y + sag, cz + Math.cos(a) * rz * bulge);
      bUv.push(u * 4, v);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < 2; r++) {
    for (let j = 0; j < segs; j++) {
      const a = r * stride + j;
      const b = (r + 1) * stride + j;
      const c = (r + 1) * stride + j + 1;
      const d = r * stride + j + 1;
      bIdx.push(a, b, d, b, c, d);
    }
  }
  const beltGeo = new THREE.BufferGeometry();
  beltGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
  beltGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
  beltGeo.setIndex(bIdx);
  beltGeo.computeVertexNormals();
  assignBeltSkin(beltGeo);
  const beltMesh = new THREE.SkinnedMesh(beltGeo, leatherMat);
  beltMesh.name = 'CreatureWarBelt';
  beltMesh.castShadow = true;
  beltMesh.receiveShadow = true;
  beltMesh.frustumCulled = false;
  beltMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  parentGroup.add(beltMesh);

  // 2. Forged metal shield centerpiece buckle + flanking rivets
  const buckleGeo = new THREE.BoxGeometry(0.115, 0.112, 0.028);
  buckleGeo.translate(cx, beltY - 0.012, cz + rz * 1.055);
  assignBeltSkin(buckleGeo);
  const buckleMesh = new THREE.SkinnedMesh(buckleGeo, metalMat);
  buckleMesh.name = 'CreatureBeltBuckle';
  buckleMesh.castShadow = true;
  buckleMesh.frustumCulled = false;
  buckleMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  parentGroup.add(buckleMesh);

  for (const angDeg of [-78, -50, -28, 28, 50, 78]) {
    const a = (angDeg * Math.PI) / 180;
    const rivetGeo = new THREE.SphereGeometry(0.011, 8, 6);
    rivetGeo.translate(
      cx + Math.sin(a) * rx * 1.05,
      beltY - Math.cos(a) * 0.012,
      cz + Math.cos(a) * rz * 1.05
    );
    assignBeltSkin(rivetGeo);
    const rivetMesh = new THREE.SkinnedMesh(rivetGeo, metalMat);
    rivetMesh.frustumCulled = false;
    rivetMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
    parentGroup.add(rivetMesh);
  }

  // 3. Layered front & back draped loincloth panels (plus shorter hip tassets covering sides cleanly)
  const buildPanel = (
    name: string,
    centerAngle: number,
    arcSpan: number,
    length: number,
    mat: THREE.Material,
    radialBias: number,
    raggedSeed: number
  ): void => {
    const rows = 9;
    const cols = 12;
    const pos: number[] = [];
    const uv: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const idx: number[] = [];

    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const lat = (u - 0.5) * 2; // -1..+1
        const a = centerAngle + lat * arcSpan * 0.5;
        const ragged =
          v > 0.65
            ? Math.sin(u * Math.PI * 5 + raggedSeed) * 0.032 * ((v - 0.65) / 0.35)
            : 0;
        // Gently drape & hug thighs/glutes cleanly outside skin without clipping or hoop-skirt stick-out!
        const flare = 1.0 + v * 0.065 + Math.sin(v * Math.PI * 0.85) * 0.02;
        const backTuck = centerAngle === Math.PI ? -0.006 * v : 0;
        const px = cx + Math.sin(a) * (rx + radialBias) * flare;
        const py = beltY - 0.022 - v * (length + ragged);
        const pz = cz + Math.cos(a) * (rz + radialBias) * flare - backTuck;
        pos.push(px, py, pz);
        uv.push(u, v);

        // Smooth blend from hips at top waist to nearest thigh at bottom hem
        const thighW = clamp((v - 0.22) / 0.78, 0, 0.55);
        const nearThigh = px >= cx ? thighLIdx : thighRIdx;
        si.push(hipsIdx, nearThigh, 0, 0);
        sw.push(1 - thighW, thighW, 0, 0);
      }
    }

    const ps = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * ps + c;
        const b = (r + 1) * ps + c;
        const cIdx = (r + 1) * ps + c + 1;
        const d = r * ps + c + 1;
        idx.push(a, b, d, b, cIdx, d);
      }
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    pGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    pGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    pGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    pGeo.setIndex(idx);
    pGeo.computeVertexNormals();
    const pMesh = new THREE.SkinnedMesh(pGeo, mat);
    pMesh.name = name;
    pMesh.castShadow = true;
    pMesh.receiveShadow = true;
    pMesh.frustumCulled = false;
    pMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
    parentGroup.add(pMesh);
  };

  // Front warrior sash + back armor drape + outer shaggy fur hip tassets
  buildPanel('CreatureLoincloth_Front', 0, 1.05, isWolf ? 0.31 : 0.37, leatherMat, 0.012, 0.4);
  buildPanel('CreatureLoincloth_FrontFur', 0, 1.24, isWolf ? 0.21 : 0.23, peltMat, 0.022, 1.9);
  buildPanel('CreatureLoincloth_Back', Math.PI, 1.18, isWolf ? 0.30 : 0.35, leatherMat, 0.012, 2.7);
  buildPanel('CreatureLoincloth_SideL', Math.PI * 0.5, 0.96, 0.23, peltMat, 0.018, 0.8);
  buildPanel('CreatureLoincloth_SideR', -Math.PI * 0.5, 0.96, 0.23, peltMat, 0.018, 3.1);
}

/**
 * Builds and registers ALL active Level 1 & Level 2 procedural lower-body parts
 * (`hoofed`/`pawed` feet, `bovine`/`lupine` tails, `serpent` Naga body, `mermaid` tail & fins)
 * onto the body slot group so outlines, shadows, lighting, and GLB/GLTF export work seamlessly.
 */
export function buildCreatureLowerBodyAndTail(
  ctx: ModuleBuildContext,
  parentGroup: THREE.Group,
  waistCutY: number,
  waistRimRx: number,
  waistRimRz: number,
  waistRimCenterX: number,
  waistRimCenterZ: number,
  ankleStumps?: CreatureAnkleStumps
): void {
  const { config, wireframe } = ctx;
  const c = config.creature;
  const level2 = isLevel2ContinuousBody(c);
  const hasTail = c.tailType !== 'none';
  const hasCustomFeet = !level2 && (c.legType === 'hoofed' || c.legType === 'pawed');
  if (!level2 && !hasTail && !hasCustomFeet) return;

  ctx.rig.root.updateMatrixWorld(true);
  const hipsPos = ctx.rig.hips.getWorldPosition(new THREE.Vector3());
  const waistRim: WaistRimInfo = {
    waistCutY: waistCutY || computeLevel2WaistCutY(hipsPos.y, hipsPos.y + 0.55),
    waistRimRx: waistRimRx || 0.14,
    waistRimRz: waistRimRz || 0.105,
    waistRimCenterX: waistRimCenterX || 0,
    waistRimCenterZ: waistRimCenterZ || 0,
  };

  if (hasCustomFeet) {
    buildCreatureFootReplacements(ctx, parentGroup, config, wireframe, ankleStumps);
  }

  // Epic sculpted leather war-belt & tattered pelt loincloth for Minotaur / Werewolf when unequipped
  if (
    !level2 &&
    (c.morphology === 'minotaur' || c.morphology === 'werewolf') &&
    !config.mhpacks.bottomId
  ) {
    buildCreatureLoincloth(ctx, parentGroup, waistRim, hipsPos, config, wireframe);
  }

  if (hasTail || level2) {
    const mode = isLevel2Serpent(c)
      ? 'serpent'
      : isLevel2Mermaid(c)
        ? 'mermaid'
        : c.tailType === 'lupine'
          ? 'lupine'
          : 'bovine';

    const spine = setupCreatureTailBones(ctx.rig, waistRim, c);
    const tailBonesList = [ctx.rig.hips, ctx.rig.spine, ...ctx.rig.tailBones];
    const tailSkeleton = new THREE.Skeleton(tailBonesList);

    const poly = config.materials.polyDensity;
    const axialSegs = level2
      ? poly > 1.2 ? 68 : poly < 0.8 ? 36 : 56
      : 24;
    const radSegs = level2
      ? poly > 1.2 ? 28 : poly < 0.8 ? 16 : 22
      : 14;

    const tailGeo = buildLoftedTailGeometry(
      spine,
      config,
      {
        hips: 0,
        spine: 1,
        tail: ctx.rig.tailBones.map((_, idx) => idx + 2),
      },
      mode,
      axialSegs,
      radSegs
    );

    const tailMat = ctx.makeMat(
      {
        color: mode === 'bovine' ? '#8c7264' : mode === 'lupine' ? '#8e9298' : '#ffffff',
        vertexColors: true,
        roughness: mode === 'serpent' || mode === 'mermaid' ? 0.42 : 0.72,
        metalness: mode === 'mermaid' ? 0.12 : mode === 'serpent' ? 0.06 : 0.02,
      },
      config,
      wireframe
    );

    const tailMesh = new THREE.SkinnedMesh(tailGeo, tailMat);
    tailMesh.name = level2 ? `CreatureBody_${mode}` : `CreatureTail_${mode}`;
    tailMesh.castShadow = true;
    tailMesh.receiveShadow = true;
    tailMesh.frustumCulled = false;
    tailMesh.bind(tailSkeleton, new THREE.Matrix4());
    parentGroup.add(tailMesh);

    if (mode === 'mermaid') {
      // Wide twin-lobe caudal fluke fin
      const finGeo = buildMermaidFinsGeometry(
        spine,
        c.finScale,
        tailBonesList.length - 1,
        tailBonesList.length - 2
      );
      const finMat = ctx.makeMat(
        {
          color: shiftHex(c.skinPatternColor, 0.12),
          roughness: 0.24,
          metalness: 0.12,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88,
        },
        config,
        wireframe
      );
      const finMesh = new THREE.SkinnedMesh(finGeo, finMat);
      finMesh.name = 'CreatureMermaidFluke';
      finMesh.castShadow = true;
      finMesh.receiveShadow = true;
      finMesh.frustumCulled = false;
      finMesh.bind(tailSkeleton, new THREE.Matrix4());
      parentGroup.add(finMesh);

      // Decorative waist hip collar belt fins sealing the human-to-mermaid seam cleanly
      const hipCollarGeo = new THREE.TorusGeometry(waistRim.waistRimRx * 0.99, 0.018 * clamp(c.finScale, 0.4, 1.4), 10, 28);
      hipCollarGeo.rotateX(Math.PI / 2);
      hipCollarGeo.scale(1.0, 1.35, waistRim.waistRimRz / Math.max(0.05, waistRim.waistRimRx));
      hipCollarGeo.translate(waistRim.waistRimCenterX, waistRim.waistCutY + 0.024, waistRim.waistRimCenterZ);
      const hcCount = hipCollarGeo.attributes.position.count;
      const hcIdx = new Uint16Array(hcCount * 4);
      const hcW = new Float32Array(hcCount * 4);
      for (let i = 0; i < hcCount; i++) {
        hcIdx[i * 4] = 1; // rig.spine
        hcIdx[i * 4 + 1] = 0; // rig.hips
        hcW[i * 4] = 0.6;
        hcW[i * 4 + 1] = 0.4;
      }
      hipCollarGeo.setAttribute('skinIndex', new THREE.BufferAttribute(hcIdx, 4));
      hipCollarGeo.setAttribute('skinWeight', new THREE.BufferAttribute(hcW, 4));
      const collarMesh = new THREE.SkinnedMesh(hipCollarGeo, finMat);
      collarMesh.name = 'CreatureMermaidWaistCollar';
      collarMesh.castShadow = true;
      collarMesh.frustumCulled = false;
      collarMesh.bind(tailSkeleton, new THREE.Matrix4());
      parentGroup.add(collarMesh);
    } else if (mode === 'serpent') {
      // Sculpted layered waist collar cuff blending human skin into serpentine scales seamlessly
      const collarGeo = new THREE.TorusGeometry(waistRim.waistRimRx * 0.99, 0.014, 8, 28);
      collarGeo.rotateX(Math.PI / 2);
      collarGeo.scale(1.0, 1.5, waistRim.waistRimRz / Math.max(0.05, waistRim.waistRimRx));
      collarGeo.translate(waistRim.waistRimCenterX, waistRim.waistCutY + 0.025, waistRim.waistRimCenterZ);
      const scCount = collarGeo.attributes.position.count;
      const scIdx = new Uint16Array(scCount * 4);
      const scW = new Float32Array(scCount * 4);
      for (let i = 0; i < scCount; i++) {
        scIdx[i * 4] = 1;
        scIdx[i * 4 + 1] = 0;
        scW[i * 4] = 0.6;
        scW[i * 4 + 1] = 0.4;
      }
      collarGeo.setAttribute('skinIndex', new THREE.BufferAttribute(scIdx, 4));
      collarGeo.setAttribute('skinWeight', new THREE.BufferAttribute(scW, 4));
      const collarMat = ctx.makeMat(
        {
          color: shiftHex(c.skinPatternColor, 0.04),
          roughness: 0.42,
          metalness: 0.08,
        },
        config,
        wireframe
      );
      const collarMesh = new THREE.SkinnedMesh(collarGeo, collarMat);
      collarMesh.name = 'CreatureSerpentWaistCollar';
      collarMesh.castShadow = true;
      collarMesh.frustumCulled = false;
      collarMesh.bind(tailSkeleton, new THREE.Matrix4());
      parentGroup.add(collarMesh);
    }
  }
}
