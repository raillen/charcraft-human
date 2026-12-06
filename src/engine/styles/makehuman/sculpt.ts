import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

const gauss = (x: number, center: number, sigma: number): number => {
  const d = (x - center) / Math.max(sigma, 1e-5);
  return Math.exp(-0.5 * d * d);
};

export interface BoneWeightMaps {
  head: Float32Array;
  neck: Float32Array;
  chest: Float32Array;
  spineLow: Float32Array;
  pelvis: Float32Array;
  breastL: Float32Array;
  breastR: Float32Array;
  clavicleL: Float32Array;
  clavicleR: Float32Array;
  upperArmL: Float32Array;
  upperArmR: Float32Array;
  forearmL: Float32Array;
  forearmR: Float32Array;
  handL: Float32Array;
  handR: Float32Array;
  thighL: Float32Array;
  thighR: Float32Array;
  shinL: Float32Array;
  shinR: Float32Array;
  footL: Float32Array;
  footR: Float32Array;
}

export interface FingerBoneInfo {
  side: -1 | 1;
  digit: number; // 0..4
  seg: number; // 0..2
  head: [number, number, number];
  tail: [number, number, number];
  weights: Float32Array;
}

export function buildBoneWeightMaps(
  compactCount: number,
  map: Int32Array,
  weights: Record<string, Array<[number, number]>> | null
): BoneWeightMaps {
  const mk = () => new Float32Array(compactCount);
  const maps: BoneWeightMaps = {
    head: mk(),
    neck: mk(),
    chest: mk(),
    spineLow: mk(),
    pelvis: mk(),
    breastL: mk(),
    breastR: mk(),
    clavicleL: mk(),
    clavicleR: mk(),
    upperArmL: mk(),
    upperArmR: mk(),
    forearmL: mk(),
    forearmR: mk(),
    handL: mk(),
    handR: mk(),
    thighL: mk(),
    thighR: mk(),
    shinL: mk(),
    shinR: mk(),
    footL: mk(),
    footR: mk(),
  };
  if (!weights) return maps;

  const addTo = (dst: Float32Array, mhBone: string) => {
    const pairs = weights[mhBone];
    if (!pairs) return;
    for (const [gi, w] of pairs) {
      const ci = map[gi];
      if (ci >= 0 && ci < compactCount) dst[ci] += w;
    }
  };

  for (const b of [
    'head', 'jaw', 'eye.L', 'eye.R', 'oculi01.L', 'oculi01.R',
    'orbicularis03.L', 'orbicularis03.R', 'orbicularis04.L', 'orbicularis04.R',
    'oris01', 'oris03.L', 'oris03.R', 'oris05', 'oris07.L', 'oris07.R',
    'risorius03.L', 'risorius03.R', 'special05.L', 'special05.R',
    'levator05.L', 'levator05.R', 'levator06.L', 'levator06.R',
    'tongue00', 'tongue01', 'tongue02', 'tongue03', 'tongue04',
    'tongue05.L', 'tongue05.R', 'tongue06.L', 'tongue06.R', 'tongue07.L', 'tongue07.R',
  ]) addTo(maps.head, b);

  for (const b of ['neck01', 'neck02', 'neck03']) addTo(maps.neck, b);
  for (const b of ['spine01', 'spine02', 'special04']) addTo(maps.chest, b);
  for (const b of ['spine03', 'spine04', 'spine05']) addTo(maps.spineLow, b);
  for (const b of ['root', 'pelvis.L', 'pelvis.R']) addTo(maps.pelvis, b);
  addTo(maps.breastL, 'breast.L');
  addTo(maps.breastR, 'breast.R');

  for (const s of ['L', 'R'] as const) {
    addTo(maps[`clavicle${s}`], `clavicle.${s}`);
    addTo(maps[`clavicle${s}`], `shoulder01.${s}`);
    addTo(maps[`upperArm${s}`], `upperarm01.${s}`);
    addTo(maps[`upperArm${s}`], `upperarm02.${s}`);
    addTo(maps[`forearm${s}`], `lowerarm01.${s}`);
    addTo(maps[`forearm${s}`], `lowerarm02.${s}`);
    for (const hb of [`wrist.${s}`, `metacarpal1.${s}`, `metacarpal2.${s}`, `metacarpal3.${s}`, `metacarpal4.${s}`]) {
      addTo(maps[`hand${s}`], hb);
    }
    for (let f = 1; f <= 5; f++) {
      for (let k = 1; k <= 3; k++) {
        addTo(maps[`hand${s}`], `finger${f}-${k}.${s}`);
      }
    }
    addTo(maps[`thigh${s}`], `upperleg01.${s}`);
    addTo(maps[`thigh${s}`], `upperleg02.${s}`);
    addTo(maps[`shin${s}`], `lowerleg01.${s}`);
    addTo(maps[`shin${s}`], `lowerleg02.${s}`);
    addTo(maps[`foot${s}`], `foot.${s}`);
    for (let t = 1; t <= 5; t++) {
      for (let k = 1; k <= 3; k++) {
        addTo(maps[`foot${s}`], `toe${t}-${k}.${s}`);
      }
    }
  }
  return maps;
}

function resolveTorsoShapeOffsets(shape: CharacterConfig['body']['torsoShape']) {
  switch (shape) {
    case 'athletic':
      return { shoulder: 1.05, chest: 1.04, waist: 0.92, hip: 0.96, glute: 0.02 };
    case 'broad':
      return { shoulder: 1.07, chest: 1.06, waist: 1.05, hip: 1.03, glute: 0.04 };
    case 'pear':
      return { shoulder: 0.94, chest: 0.95, waist: 0.93, hip: 1.08, glute: 0.14 };
    case 'compact':
      return { shoulder: 1.0, chest: 1.02, waist: 1.05, hip: 1.03, glute: 0.05 };
    default:
      return { shoulder: 1.0, chest: 1.0, waist: 1.0, hip: 1.0, glute: 0.0 };
  }
}

/**
 * Applies anatomically coherent regional body & facial sculpting to MakeHuman
 * `compact` body vertices AND `full` (joint cube + eye helper) vertices simultaneously.
 *
 * Input coordinates are normalized meters (feet near y=0, pelvis/ankles centered near Z=0).
 */
export function applyAnatomicalSculpting(
  positions: Float32Array,
  full: Float32Array,
  compactToGlobal: Int32Array,
  joints: Record<string, [number, number, number]>,
  maps: BoneWeightMaps,
  config: CharacterConfig
): void {
  const { body, head, eyes } = config;
  const compactCount = positions.length / 3;
  const fullCount = full.length / 3;

  // Build spatial/weight-driven classification for helper vertices (joint cubes + eye helpers)
  // by copying or finding nearest bone influence via spatial zones matching joints.
  const j = (k: string, fb: [number, number, number]): [number, number, number] => joints[k] ?? fb;

  const pelvisC = j('spine05____head', [0, 0.92, 0]);
  const spineLowC = j('spine03____head', [0, 1.05, 0]);
  const chestC = j('spine01____head', [0, 1.29, 0]);
  const neckBaseC = j('neck01____head', [0, 1.44, 0]);
  const headBaseC = j('head____head', [0, 1.54, 0]);
  const headTopC = j('head____tail', [0, 1.71, 0]);
  const eyeLC = j('eye.L____head', [0.032, 1.58, 0.11]);
  const eyeRC = j('eye.R____head', [-0.032, 1.58, 0.11]);

  const clavL = j('clavicle.L____head', [0.028, 1.38, 0.05]);
  const upArmL = j('upperarm01.L____head', [0.17, 1.40, 0]);
  const upArmR = j('upperarm01.R____head', [-0.17, 1.40, 0]);
  const lowArmL = j('lowerarm01.L____head', [0.31, 1.21, 0]);
  const lowArmR = j('lowerarm01.R____head', [-0.31, 1.21, 0]);
  const wristL = j('wrist.L____head', [0.43, 1.09, 0.16]);
  const wristR = j('wrist.R____head', [-0.43, 1.09, 0.16]);

  const hipL = j('upperleg01.L____head', [0.11, 0.89, 0]);
  const hipR = j('upperleg01.R____head', [-0.11, 0.89, 0]);
  const kneeL = j('lowerleg01.L____head', [0.15, 0.48, 0.02]);
  const kneeR = j('lowerleg01.R____head', [-0.15, 0.48, 0.02]);
  const ankleL = j('foot.L____head', [0.21, 0.08, -0.01]);
  const ankleR = j('foot.R____head', [-0.21, 0.08, -0.01]);
  const breastTailL = j('breast.L____tail', [0.08, 1.24, 0.15]);
  const breastTailR = j('breast.R____tail', [-0.08, 1.24, 0.15]);

  const hipY = (hipL[1] + hipR[1]) * 0.5;
  const kneeY = (kneeL[1] + kneeR[1]) * 0.5;
  const ankleY = (ankleL[1] + ankleR[1]) * 0.5;
  const shoulderY = (upArmL[1] + upArmR[1]) * 0.5;
  const neckY = neckBaseC[1];
  const headY = headBaseC[1];
  const headH = Math.max(0.14, headTopC[1] - headBaseC[1]);
  const waistY = (pelvisC[1] * 0.45 + chestC[1] * 0.55);
  const chestY = chestC[1] * 0.72 + neckY * 0.28;

  // Spine Z centerline helper along Y
  const spineZAt = (y: number): number => {
    if (y <= pelvisC[1]) return pelvisC[2];
    if (y <= spineLowC[1]) {
      const t = (y - pelvisC[1]) / Math.max(1e-4, spineLowC[1] - pelvisC[1]);
      return pelvisC[2] * (1 - t) + spineLowC[2] * t;
    }
    if (y <= chestC[1]) {
      const t = (y - spineLowC[1]) / Math.max(1e-4, chestC[1] - spineLowC[1]);
      return spineLowC[2] * (1 - t) + chestC[2] * t;
    }
    if (y <= neckY) {
      const t = (y - chestC[1]) / Math.max(1e-4, neckY - chestC[1]);
      return chestC[2] * (1 - t) + neckBaseC[2] * t;
    }
    return neckBaseC[2];
  };

  // Precompute global->compact map for fast helper weight lookup fallback
  const shapeMul = resolveTorsoShapeOffsets(body.torsoShape);
  const isFem = body.gender === 'feminine';
  const isMasc = body.gender === 'masculine';

  const buildNorm = clamp(body.build, 0, 1);
  const musc = clamp(body.musculature, 0, 1);
  const muscDef = clamp(body.muscleDefinition ?? 0.48, 0, 1);
  const fat = clamp(body.bodyFat, 0, 1);

  const shoulderWidthScale = clamp(body.shoulderWidth, 0.75, 1.35) * shapeMul.shoulder;
  const shoulderSlopeDelta = (clamp(body.shoulderSlope ?? 0.45, 0, 1) - 0.5) * -0.042;
  const chestDepthScale = clamp(body.chestDepth ?? 1.0, 0.75, 1.35);
  const bustNeutral = isFem ? 0.46 : isMasc ? 0.30 : 0.36;
  const bustDelta = (clamp(body.bustVolume ?? bustNeutral, 0, 1) - bustNeutral);
  const waistScale = clamp(body.waistWidth ?? 1.0, 0.72, 1.35) * shapeMul.waist;
  const abdomenDelta = clamp(body.abdomenVolume ?? 0.22, 0, 1) - 0.25;
  const hipScale = clamp(body.hipWidth, 0.75, 1.35) * shapeMul.hip;
  const gluteDelta = (clamp(body.gluteVolume ?? 0.42, 0, 1) - 0.42) + shapeMul.glute;
  const thighScale = clamp(body.thighThickness ?? 1.0, 0.75, 1.35);
  const calfScale = clamp(body.calfThickness ?? 1.0, 0.75, 1.35);
  const armScale = clamp(body.armThickness ?? 1.0, 0.75, 1.35);
  const neckWScale = clamp(body.neckWidth, 0.75, 1.3);
  const neckDef = clamp(body.neckDefinition, 0, 1);
  const buildFrameScale = 1 + (buildNorm - 0.5) * 0.14;

  // Segment length factors
  const legLenMul = clamp(body.legLength, 0.8, 1.25);
  const torsoLenMul = clamp(body.torsoLength ?? 1.0, 0.82, 1.2);
  const neckLenMul = clamp(body.neckLength, 0.75, 1.4);
  const armLenMul = clamp(body.armLength, 0.8, 1.2);
  const headScale = clamp(body.headRatio, 0.75, 1.45);
  const handScale = clamp(body.handSize, 0.75, 1.35);
  const palmScale = clamp(body.palmWidth, 0.82, 1.23);
  const fingerLenScale = clamp(body.fingerLength, 0.78, 1.28);
  const fingerThickScale = clamp(body.fingerThickness, 0.76, 1.24);
  const footScale = clamp(body.footSize, 0.8, 1.3);

  // Measure real head center & face plane in baked space for facial sculpting
  let hSumX = 0, hSumY = 0, hSumZ = 0, hW = 0;
  let hMaxZ = -Infinity, hMaxX = 0;
  for (let v = 0; v < compactCount; v++) {
    const hw = maps.head[v];
    if (hw < 0.5) continue;
    const o = v * 3;
    hSumX += positions[o] * hw;
    hSumY += positions[o + 1] * hw;
    hSumZ += positions[o + 2] * hw;
    hW += hw;
    hMaxZ = Math.max(hMaxZ, positions[o + 2]);
    hMaxX = Math.max(hMaxX, Math.abs(positions[o]));
  }
  const hCenter: [number, number, number] = hW > 0
    ? [hSumX / hW, hSumY / hW, hSumZ / hW]
    : [0, headY + headH * 0.45, headBaseC[2]];
  const hRadiusX = Math.max(0.06, hMaxX);
  const hFrontSpan = Math.max(0.07, hMaxZ - hCenter[2]);

  // Estimate per-vertex regional weights for any point (handles both compact body verts
  // via real .mhw maps AND helper/joint vertices via clean spatial weights).
  const evalPointSculpt = (
    px: number, py: number, pz: number,
    ci: number // >= 0 for compact body vertex, -1 for helper/joint vertex
  ): [number, number, number] => {
    let x = px, y = py, z = pz;

    const hasMap = ci >= 0;
    const side = x >= 0 ? 1 : -1;
    const absX = Math.abs(x);

    // Limb & region weights
    const wHead = hasMap ? maps.head[ci] : smoothstep(headY - 0.02, headY + 0.03, py);
    const wNeck = hasMap
      ? maps.neck[ci]
      : smoothstep(neckY - 0.03, neckY + 0.02, py) * (1 - smoothstep(headY - 0.01, headY + 0.03, py));
    const wArmTotal = hasMap
      ? clamp(maps.upperArmL[ci] + maps.upperArmR[ci] + maps.forearmL[ci] + maps.forearmR[ci] + maps.handL[ci] + maps.handR[ci], 0, 1)
      : (absX > Math.abs(upArmL[0]) * 0.92 && py > wristL[1] - 0.2 && py < shoulderY + 0.14 ? 1 : 0);
    const wClav = hasMap
      ? clamp(maps.clavicleL[ci] + maps.clavicleR[ci], 0, 1)
      : (absX > 0.03 && absX <= Math.abs(upArmL[0]) * 0.95 && py > chestC[1] - 0.05 && py < neckY + 0.04 ? 0.6 : 0);
    const wHand = hasMap
      ? clamp(maps.handL[ci] + maps.handR[ci], 0, 1)
      : (Math.hypot(absX - Math.abs(wristL[0]), py - wristL[1], pz - wristL[2]) < 0.09 ? 1 : 0);
    const wUpperArm = hasMap
      ? clamp(maps.upperArmL[ci] + maps.upperArmR[ci], 0, 1)
      : (wArmTotal > 0.5 && py > (upArmL[1] + lowArmL[1]) * 0.5 - 0.08 ? 1 : 0);
    const wForearm = hasMap
      ? clamp(maps.forearmL[ci] + maps.forearmR[ci], 0, 1)
      : (wArmTotal > 0.5 && wUpperArm < 0.5 && wHand < 0.5 ? 1 : 0);

    const wFoot = hasMap
      ? clamp(maps.footL[ci] + maps.footR[ci], 0, 1)
      : (py <= ankleY + 0.03 ? 1 : 0);
    const wShin = hasMap
      ? clamp(maps.shinL[ci] + maps.shinR[ci], 0, 1)
      : (py > ankleY && py <= kneeY + 0.03 ? 1 : 0);
    const wThigh = hasMap
      ? clamp(maps.thighL[ci] + maps.thighR[ci], 0, 1)
      : (py > kneeY && py <= hipY + 0.04 && absX > 0.01 ? 1 : 0);
    const wBreast = hasMap
      ? clamp(maps.breastL[ci] + maps.breastR[ci], 0, 1)
      : 0;

    const wTorsoCore = hasMap
      ? clamp((maps.pelvis[ci] + maps.spineLow[ci] + maps.chest[ci] + wBreast) * (1 - wArmTotal * 0.85), 0, 1)
      : (wArmTotal < 0.2 && py >= hipY - 0.06 && py <= neckY + 0.02 ? 1 : 0);

    const sz = spineZAt(py);

    // --- 1. Torso Frame, Chest, Waist, Abdomen, Pelvis, Glutes, Bust ---
    if (wTorsoCore > 0.01 || wClav > 0.01) {
      const torsoWeight = clamp(wTorsoCore + wClav * 0.5, 0, 1);
      const waistEnv = gauss(py, waistY, 0.14);
      const chestEnv = gauss(py, chestY, 0.14) * smoothstep(waistY - 0.08, chestY, py);
      const hipEnv = gauss(py, hipY + 0.01, 0.13) * (1 - smoothstep(waistY, chestY, py));

      // Lateral silhouette: skeletal build + chest/waist/hip controls
      const latMul =
        1 +
        torsoWeight * (
          (buildFrameScale - 1) * 0.85 +
          (waistScale - 1) * waistEnv +
          (hipScale - 1) * hipEnv +
          ((shapeMul.chest - 1) + (shoulderWidthScale - 1) * 0.35) * chestEnv
        );
      x *= latMul;

      // Depth: chestDepth + waist thickness + abdomen + glutes + bust
      const frontMask = smoothstep(sz - 0.01, sz + 0.06, pz);
      const backMask = smoothstep(sz + 0.01, sz - 0.06, pz);

      let dz = 0;
      const relZ = pz - sz;
      dz += relZ * torsoWeight * (
        (chestDepthScale - 1) * chestEnv * 0.85 +
        (waistScale - 1) * 0.45 * waistEnv +
        (hipScale - 1) * 0.25 * hipEnv +
        (buildFrameScale - 1) * 0.5
      );

      // Abdomen / Belly (anterior midline between pubis and lower ribs)
      const bellyEnv =
        gauss(py, pelvisC[1] * 0.42 + waistY * 0.58, 0.115) *
        gauss(absX, 0, 0.11) *
        frontMask *
        wTorsoCore;
      dz += abdomenDelta * 0.075 * bellyEnv;
      x += side * Math.max(0, abdomenDelta) * 0.022 * bellyEnv * smoothstep(0.02, 0.09, absX);

      // Glutes (posterior pelvis & upper thigh fold)
      const gluteEnv =
        gauss(py, hipY - 0.015, 0.11) *
        gauss(absX, hipL[0] * 0.72, 0.075) *
        backMask *
        clamp(wTorsoCore + wThigh * 0.6, 0, 1);
      dz -= gluteDelta * 0.048 * gluteEnv;
      x += side * gluteDelta * 0.012 * gluteEnv;

      // Bust / Pectorals
      const bCenter = side > 0 ? breastTailL : breastTailR;
      const bSpatial =
        gauss(py, bCenter[1], 0.072) *
        gauss(absX, Math.abs(bCenter[0]), 0.065) *
        frontMask;
      const bEnv = Math.max(wBreast, bSpatial * 0.85) * (1 - wArmTotal * 0.75);
      dz += bustDelta * 0.046 * bEnv;
      y -= Math.max(0, bustDelta) * 0.008 * bEnv;

      // Subtle lean muscle contour (linea alba groove + pec separation) when lean & defined
      const defStrength = muscDef * clamp(0.4 + musc * 0.6, 0, 1) * (1 - fat * 0.75);
      if (defStrength > 0.05 && wTorsoCore > 0.2) {
        const lineaAlba = gauss(absX, 0, 0.012) * gauss(py, waistY + 0.04, 0.13) * frontMask;
        const rectusBellies = gauss(absX, 0.036, 0.024) * gauss(py, waistY + 0.03, 0.12) * frontMask;
        dz += defStrength * (rectusBellies * 0.0065 - lineaAlba * 0.0055) * wTorsoCore;
      }

      z += dz;
    }

    // --- 2. Shoulder Width & Slope (Clavicle blend + Rigid Arm Lateral Shift) ---
    const shDeltaX = (shoulderWidthScale - 1) * Math.abs(upArmL[0]) * 0.85;
    const shBlend =
      wArmTotal +
      wClav * smoothstep(clavL[0] * 0.6, upArmL[0], absX) +
      wTorsoCore * smoothstep(0.06, upArmL[0], absX) * smoothstep(waistY + 0.06, shoulderY, py) * 0.45;
    x += side * shDeltaX * clamp(shBlend, 0, 1);

    const slopeBlend =
      wArmTotal +
      wClav * smoothstep(clavL[0] * 0.5, upArmL[0], absX) +
      wNeck * 0.18 * (1 - smoothstep(neckY, neckY + 0.07, py));
    y += shoulderSlopeDelta * clamp(slopeBlend, 0, 1);

    // --- 3. Neck Width & Definition ---
    if (wNeck > 0.01) {
      const neckEnv = wNeck * (1 - wHead * 0.5) * (1 - wTorsoCore * 0.3);
      const nScale = neckWScale * (1 + (buildNorm - 0.5) * 0.08);
      x += (px) * (nScale - 1) * neckEnv;
      z += (pz - sz) * (nScale - 1) * neckEnv * 0.85;
      // Neck definition gently carves supra-clavicular hollow & SCM taper
      const scmHollow = gauss(py, neckY + 0.015, 0.032) * gauss(absX, 0.015, 0.025) * smoothstep(sz, sz + 0.04, pz);
      z -= (neckDef - 0.5) * 0.009 * scmHollow * wNeck;
    }

    // --- 4. Cylindrical Bone-Axis Limb Volume (Upper Arm, Forearm, Thigh, Calf) ---
    const scaleRadial = (
      a: [number, number, number],
      b: [number, number, number],
      weight: number,
      factor: number,
      tPeakCenter = 0.5,
      tPeakStrength = 0
    ) => {
      if (weight <= 0.01 || (Math.abs(factor - 1) < 1e-4 && tPeakStrength === 0)) return;
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const len2 = abx * abx + aby * aby + abz * abz;
      if (len2 < 1e-6) return;
      const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
      const t = (apx * abx + apy * aby + apz * abz) / len2;
      if (t < -0.15 || t > 1.15) return;
      const env = smoothstep(-0.1, 0.12, t) * (1 - smoothstep(0.88, 1.12, t)) * weight;
      const cx = a[0] + abx * t, cy = a[1] + aby * t, cz = a[2] + abz * t;
      const rx = px - cx, ry = py - cy, rz = pz - cz;
      const belly = tPeakStrength * gauss(t, tPeakCenter, 0.24);
      const mul = (factor - 1) + belly;
      x += rx * mul * env;
      y += ry * mul * env;
      z += rz * mul * env;
    };

    const upArmA = side > 0 ? upArmL : upArmR;
    const lowArmA = side > 0 ? lowArmL : lowArmR;
    const wrA = side > 0 ? wristL : wristR;
    const armDefPeak = muscDef * musc * 0.08 * (1 - fat * 0.6);
    scaleRadial(upArmA, lowArmA, wUpperArm, armScale * buildFrameScale, 0.48, armDefPeak);
    scaleRadial(lowArmA, wrA, wForearm, (1 + (armScale - 1) * 0.82) * buildFrameScale, 0.28, armDefPeak * 0.7);

    const hA = side > 0 ? hipL : hipR;
    const kA = side > 0 ? kneeL : kneeR;
    const aA = side > 0 ? ankleL : ankleR;
    const legDefPeak = muscDef * musc * 0.07 * (1 - fat * 0.6);
    scaleRadial(hA, kA, wThigh, thighScale * (1 + (buildNorm - 0.5) * 0.08), 0.45, legDefPeak);
    scaleRadial(kA, aA, wShin, calfScale * (1 + (buildNorm - 0.5) * 0.06), 0.34, legDefPeak * 1.1);

    // Prevent inner thighs from intersecting at extreme thigh thickness
    if (wThigh > 0.2 && thighScale > 1.05 && absX < 0.065) {
      const innerPush = (thighScale - 1.05) * 0.022 * smoothstep(0.065, 0.005, absX) * wThigh;
      x += side * innerPush;
    }

    // --- 5. Hands & Fingers ---
    if (wHand > 0.01) {
      const wr = side > 0 ? wristL : wristR;
      const armEnd = lowArmA;
      const ax = wr[0] - armEnd[0], ay = wr[1] - armEnd[1], az = wr[2] - armEnd[2];
      const alen = Math.hypot(ax, ay, az) || 1;
      const ux = ax / alen, uy = ay / alen, uz = az / alen;
      const dx = px - wr[0], dy = py - wr[1], dz = pz - wr[2];
      const along = dx * ux + dy * uy + dz * uz;
      const palmCut = 0.078;
      const isFinger = smoothstep(palmCut * 0.7, palmCut * 1.15, along);

      // Uniform hand size around wrist + palm width lateral + finger length/thickness
      const axialScale = handScale * (1 + (fingerLenScale - 1) * isFinger);
      const radialScale = handScale * (1 + (palmScale - 1) * (1 - isFinger * 0.75) + (fingerThickScale - 1) * isFinger);

      const pxAlong = along * axialScale;
      const rx = dx - ux * along;
      const ry = dy - uy * along;
      const rz = dz - uz * along;
      const targetX = wr[0] + ux * pxAlong + rx * radialScale;
      const targetY = wr[1] + uy * pxAlong + ry * radialScale;
      const targetZ = wr[2] + uz * pxAlong + rz * radialScale;
      x += (targetX - px) * wHand;
      y += (targetY - py) * wHand;
      z += (targetZ - pz) * wHand;
    }

    // --- 6. Feet (grounded at y=0) ---
    if (wFoot > 0.01 && Math.abs(footScale - 1) > 1e-4) {
      const fAnkle = side > 0 ? ankleL : ankleR;
      const footEnv = wFoot * smoothstep(ankleY + 0.04, ankleY - 0.02, py);
      x += (px - fAnkle[0]) * (footScale - 1) * footEnv;
      z += (pz - fAnkle[2]) * (footScale - 1) * footEnv;
      // Keep sole flush on floor (scale vertically from y=0)
      y += py * (footScale - 1) * 0.35 * footEnv;
    }

    // --- 7. Head & Facial Anatomical Sculpting ---
    if (wHead > 0.05) {
      const eyeMidY = (eyeLC[1] + eyeRC[1]) * 0.5;
      const eyeMidX = (Math.abs(eyeLC[0]) + Math.abs(eyeRC[0])) * 0.5;
      const submentalY = Math.min(eyeMidY - 0.145, neckY + 0.025);
      const hw = wHead * smoothstep(submentalY, submentalY + 0.045, py);
      const hx = px - hCenter[0];
      const hy = py - hCenter[1];
      const hz = pz - hCenter[2];
      // Vertical coordinate relative to real chin-to-eye facial span (0 = chin, 0.35 = jaw angle, 1 = eye line)
      const faceSpan = Math.max(0.095, eyeMidY - (eyeMidY - 0.115));
      const fy = (py - (eyeMidY - faceSpan)) / faceSpan;
      const ny = clamp(hy / (headH * 0.65), -1.1, 1.1);
      const nz = clamp(hz / hFrontSpan, -1.2, 1.2);
      const nxAbs = clamp(absX / hRadiusX, 0, 1.2);
      const frontFace = smoothstep(0.12, 0.55, nz);

      let dhx = 0, dhy = 0, dhz = 0;

      // Global head proportions around head center (height/width/depth)
      dhx += hx * (head.faceWidth - 1) * 0.75;
      dhy += (py - headBaseC[1]) * (head.faceHeight - 1) * 0.65;
      dhz += hz * (head.faceDepth - 1) * 0.8;

      // Forehead width
      const fhMask = smoothstep(0.18, 0.7, ny);
      dhx += hx * (head.foreheadWidth - 1) * 0.55 * fhMask;

      // Jaw width, angle, chin width, length & projection
      const jawMask = smoothstep(0.88, 0.52, fy) * smoothstep(-0.08, 0.22, fy);
      const chinMask = smoothstep(0.35, -0.05, fy) * smoothstep(0.55, 0.0, nxAbs) * frontFace;
      dhx += hx * (head.jawWidth - 1) * 0.75 * jawMask;
      dhy -= (head.jawAngle - 0.5) * 0.012 * jawMask * smoothstep(0.3, 0.85, nxAbs);
      dhx += hx * (head.chinWidth - 1) * 0.55 * chinMask;
      dhy -= (head.chinLength - 1) * 0.026 * smoothstep(0.42, -0.1, fy);
      dhz += (head.chinProjection - 0.5) * 0.022 * chinMask;

      // Cheekbones & Cheek fullness
      const malarMask = gauss(fy, 0.78, 0.24) * gauss(nxAbs, 0.58, 0.26) * frontFace;
      const buccalMask = gauss(fy, 0.48, 0.24) * gauss(nxAbs, 0.45, 0.28) * frontFace;
      dhz += (head.cheekbone - 0.45) * 0.016 * malarMask;
      dhx += side * (head.cheekbone - 0.45) * 0.01 * malarMask;
      dhz += (head.cheekFullness - 0.45) * 0.015 * buccalMask;
      dhx += side * (head.cheekFullness - 0.45) * 0.009 * buccalMask;

      // Brow prominence & Eye socket depth + Eye spacing
      const browMask = gauss(py, eyeMidY + 0.022, 0.018) * gauss(absX, eyeMidX, 0.032) * frontFace;
      const socketMask = gauss(py, eyeMidY, 0.017) * gauss(absX, eyeMidX, 0.022) * frontFace;
      dhz += (head.browProminence - 0.45) * 0.011 * browMask;
      dhz -= (head.eyeSocketDepth - 0.5) * 0.009 * socketMask;

      // Eye spacing & height (moves eye sockets + eye helpers smoothly together!)
      const eyeZone = gauss(py, eyeMidY, 0.025) * gauss(absX, eyeMidX, 0.024) * frontFace;
      dhx += side * (eyes.eyeSpacing - 1.0) * 0.012 * eyeZone;
      dhy += eyes.eyeHeight * 0.045 * eyeZone;

      // Nose size, width, projection & bridge (centered on real MakeHuman nose ~eyeMidY - 0.032m)
      const noseCenterY = eyeMidY - 0.032;
      const noseEnv = gauss(py, noseCenterY, 0.026) * gauss(absX, 0, 0.022) * smoothstep(0.62, 0.90, nz);
      const bridgeEnv = gauss(py, eyeMidY - 0.01, 0.018) * gauss(absX, 0, 0.014) * smoothstep(0.62, 0.90, nz);
      const tipEnv = gauss(py, noseCenterY - 0.004, 0.018) * gauss(absX, 0, 0.018) * smoothstep(0.68, 0.94, nz);
      dhx += hx * ((head.noseWidth - 1) * 0.42 + (head.noseSize - 1) * 0.3) * noseEnv;
      dhy -= (head.noseSize - 1) * 0.01 * tipEnv;
      dhz += (head.noseProjection - 1) * 0.022 * tipEnv + (head.noseBridge - 0.5) * 0.012 * bridgeEnv;

      // Mouth width, height & lip fullness
      const mouthCenterY = eyeMidY - 0.056;
      const mouthZone = gauss(py, mouthCenterY, 0.018) * gauss(absX, 0, 0.034) * smoothstep(0.62, 0.90, nz);
      dhx += hx * (eyes.mouthWidth - 1) * 0.35 * mouthZone;
      dhy += eyes.mouthHeight * 0.035 * mouthZone;
      dhz += (eyes.lipFullness - 0.45) * 0.008 * gauss(py, mouthCenterY, 0.011) * gauss(absX, 0, 0.024) * smoothstep(0.68, 0.94, nz);

      // Ears (lateral auricles behind facial coronal plane)
      const earEnv = smoothstep(hRadiusX * 0.72, hRadiusX * 0.95, absX) * gauss(py, eyeMidY - 0.014, 0.04) * smoothstep(0.4, -0.25, nz);
      if (earEnv > 0.01) {
        const earAnchorX = side * hRadiusX * 0.85;
        const earAnchorY = eyeMidY - 0.014;
        const earAnchorZ = hCenter[2] - 0.01;
        dhx += (px - earAnchorX) * (head.earSize - 1) * 0.65 * earEnv;
        dhy += (py - earAnchorY) * (head.earSize - 1) * 0.65 * earEnv;
        dhz += (pz - earAnchorZ) * (head.earSize - 1) * 0.65 * earEnv;
        dhz += head.earForward * 0.012 * earEnv;
        dhy += (px - earAnchorX) * side * (head.earTilt * Math.PI / 180) * 0.5 * earEnv;
      }

      x += dhx * hw;
      y += dhy * hw;
      z += dhz * hw;
    }

    return [x, y, z];
  };

  // --- Apply Pass 1 (Volume & Facial Sculpting) ---
  for (let ci = 0; ci < compactCount; ci++) {
    const o = ci * 3;
    const [nx, ny, nz] = evalPointSculpt(positions[o], positions[o + 1], positions[o + 2], ci);
    positions[o] = nx;
    positions[o + 1] = ny;
    positions[o + 2] = nz;
  }

  // Update `full` from `positions` for body verts, and sculpt helpers independently
  const bodyHelperCheck = new Int32Array(fullCount).fill(-1);
  for (let ci = 0; ci < compactCount; ci++) {
    const gi = compactToGlobal[ci];
    bodyHelperCheck[gi] = ci;
    const co = ci * 3, go = gi * 3;
    full[go] = positions[co];
    full[go + 1] = positions[co + 1];
    full[go + 2] = positions[co + 2];
  }
  for (let gi = 0; gi < fullCount; gi++) {
    if (bodyHelperCheck[gi] >= 0) continue;
    const go = gi * 3;
    const [nx, ny, nz] = evalPointSculpt(full[go], full[go + 1], full[go + 2], -1);
    full[go] = nx;
    full[go + 1] = ny;
    full[go + 2] = nz;
  }

  // --- Pass 2: Skeletal Length Proportions & Head Ratio (decoupled from total stature!) ---
  const legDeltaY = (legLenMul - 1) * (hipY - ankleY);
  const torsoDeltaY = (torsoLenMul - 1) * (neckY - hipY);
  const neckDeltaY = (neckLenMul - 1) * (headY - neckY);
  const hasLengths =
    Math.abs(legLenMul - 1) > 1e-4 ||
    Math.abs(torsoLenMul - 1) > 1e-4 ||
    Math.abs(neckLenMul - 1) > 1e-4 ||
    Math.abs(armLenMul - 1) > 1e-4 ||
    Math.abs(headScale - 1) > 1e-4;

  if (hasLengths) {
    // Re-read post-Pass1 arm joint endpoints so arm length scales along exact sculpted arm axes
    const getPosArm = (side: -1 | 1) => {
      const sh = side > 0 ? upArmL : upArmR;
      const el = side > 0 ? lowArmL : lowArmR;
      const wr = side > 0 ? wristL : wristR;
      // Apply lateral shoulder shift from Pass 1
      const shDeltaX = (shoulderWidthScale - 1) * Math.abs(upArmL[0]) * 0.85;
      return {
        sh: [sh[0] + side * shDeltaX, sh[1] + shoulderSlopeDelta, sh[2]] as [number, number, number],
        el: [el[0] + side * shDeltaX, el[1] + shoulderSlopeDelta, el[2]] as [number, number, number],
        wr: [wr[0] + side * shDeltaX, wr[1] + shoulderSlopeDelta, wr[2]] as [number, number, number],
      };
    };
    const armL = getPosArm(1);
    const armR = getPosArm(-1);

    const headPivot: [number, number, number] = [0, headBaseC[1], headBaseC[2]];

    const evalPass2 = (
      px: number, py: number, pz: number,
      ci: number
    ): [number, number, number] => {
      let x = px, y = py, z = pz;
      const hasMap = ci >= 0;
      const side = x >= 0 ? 1 : -1;
      const absX = Math.abs(x);

      const wHead = hasMap ? maps.head[ci] : smoothstep(headY - 0.02, headY + 0.03, py);
      const wArmTotal = hasMap
        ? clamp(maps.upperArmL[ci] + maps.upperArmR[ci] + maps.forearmL[ci] + maps.forearmR[ci] + maps.handL[ci] + maps.handR[ci], 0, 1)
        : (absX > Math.abs(upArmL[0]) * 0.9 && py > wristL[1] - 0.25 && py < shoulderY + 0.16 ? 1 : 0);

      // 1. Arm length scaling along upperarm & forearm vectors (hands shift rigidly!)
      if (Math.abs(armLenMul - 1) > 1e-4 && wArmTotal > 0.01) {
        const a = side > 0 ? armL : armR;
        const uVec: [number, number, number] = [a.el[0] - a.sh[0], a.el[1] - a.sh[1], a.el[2] - a.sh[2]];
        const fVec: [number, number, number] = [a.wr[0] - a.el[0], a.wr[1] - a.el[1], a.wr[2] - a.el[2]];
        const uLen2 = uVec[0] ** 2 + uVec[1] ** 2 + uVec[2] ** 2 || 1;
        const fLen2 = fVec[0] ** 2 + fVec[1] ** 2 + fVec[2] ** 2 || 1;
        const tU = clamp(((px - a.sh[0]) * uVec[0] + (py - a.sh[1]) * uVec[1] + (pz - a.sh[2]) * uVec[2]) / uLen2, 0, 1);
        const tF = clamp(((px - a.el[0]) * fVec[0] + (py - a.el[1]) * fVec[1] + (pz - a.el[2]) * fVec[2]) / fLen2, 0, 1);
        const shift: [number, number, number] = [
          (uVec[0] * tU + fVec[0] * tF) * (armLenMul - 1),
          (uVec[1] * tU + fVec[1] * tF) * (armLenMul - 1),
          (uVec[2] * tU + fVec[2] * tF) * (armLenMul - 1),
        ];
        x += shift[0] * wArmTotal;
        y += shift[1] * wArmTotal;
        z += shift[2] * wArmTotal;
      }

      // 2. Leg length (between ankleY and hipY; arms shift rigidly by full legDeltaY)
      const nonArmLegT = clamp((py - ankleY) / Math.max(0.1, hipY - ankleY), 0, 1);
      const legBlend = Math.max(nonArmLegT, wArmTotal);
      y += legDeltaY * legBlend;

      // 3. Torso length (between hipY and neckY; arms shift by shoulder attachment ratio)
      const rawTorsoT = clamp((py - hipY) / Math.max(0.1, neckY - hipY), 0, 1);
      const armAttachT = clamp((shoulderY - hipY) / Math.max(0.1, neckY - hipY), 0, 1);
      const torsoT = rawTorsoT * (1 - wArmTotal) + armAttachT * wArmTotal;
      y += torsoDeltaY * torsoT;

      // 4. Neck length (between neckY and headY)
      const neckT = (1 - wArmTotal) * clamp((py - neckY) / Math.max(0.05, headY - neckY), 0, 1);
      y += neckDeltaY * neckT;

      // 5. Head ratio (scaled around neck-head junction after shifting it!)
      if (Math.abs(headScale - 1) > 1e-4 && wHead > 0.05) {
        const pivY = headPivot[1] + legDeltaY + torsoDeltaY + neckDeltaY;
        const hs = 1 + (headScale - 1) * wHead;
        x = headPivot[0] + (x - headPivot[0]) * hs;
        y = pivY + (y - pivY) * hs;
        z = headPivot[2] + (z - headPivot[2]) * hs;
      }

      return [x, y, z];
    };

    for (let ci = 0; ci < compactCount; ci++) {
      const o = ci * 3;
      const [nx, ny, nz] = evalPass2(positions[o], positions[o + 1], positions[o + 2], ci);
      positions[o] = nx;
      positions[o + 1] = ny;
      positions[o + 2] = nz;
    }
    for (let gi = 0; gi < fullCount; gi++) {
      const ci = bodyHelperCheck[gi];
      if (ci >= 0) {
        const co = ci * 3, go = gi * 3;
        full[go] = positions[co];
        full[go + 1] = positions[co + 1];
        full[go + 2] = positions[co + 2];
      } else {
        const go = gi * 3;
        const [nx, ny, nz] = evalPass2(full[go], full[go + 1], full[go + 2], -1);
        full[go] = nx;
        full[go + 1] = ny;
        full[go + 2] = nz;
      }
    }
  }

  // Re-ground minY = 0 on body mesh cleanly
  let minY = Infinity;
  for (let i = 1; i < positions.length; i += 3) minY = Math.min(minY, positions[i]);
  if (Number.isFinite(minY) && Math.abs(minY) > 1e-6) {
    for (let i = 1; i < positions.length; i += 3) positions[i] -= minY;
    for (let i = 1; i < full.length; i += 3) full[i] -= minY;
  }
}
