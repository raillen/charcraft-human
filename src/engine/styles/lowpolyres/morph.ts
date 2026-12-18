import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { getLoadedMhPackTarget, getMhPacksAssetVersion } from '../../mhpacks/assetLoader';
import { AgeKey, GenderKey, getBaseMesh, getFullPositions, getSkeletonJoints, getTarget, getWeights, MuscleKey, WeightKey } from './data';
import { mhNamesFor } from './skinWeights';
import { applyAnatomicalSculpting, BoneWeightMaps, buildBoneWeightMaps, syncHm08HelpersFromCompactDelta } from './sculpt';
import { computeCreatureHm08MorphSignature, hasCustomCreatureHm08Deform, isLevel2ContinuousBody } from '../../creature/creatureConfig';
import { applyCreatureHm08Sculpting, type CreatureSculptResult } from '../../creature/creatureFaceSculpt';

export interface EyeHelperFit {
  center: [number, number, number];
  radius: number;
}

export interface BakedFacePoints {
  noseBridge: [number, number, number];
  noseTip: [number, number, number];
  mouthCenter: [number, number, number];
  mouthCornerL: [number, number, number];
  mouthCornerR: [number, number, number];
  browL: [number, number, number];
  browR: [number, number, number];
  earL: [number, number, number];
  earR: [number, number, number];
  earLobeL: [number, number, number];
  earLobeR: [number, number, number];
  chinTip: [number, number, number];
  forehead: [number, number, number];
  crown: [number, number, number];
  nape: [number, number, number];
  templeL: [number, number, number];
  templeR: [number, number, number];
  jawL: [number, number, number];
  jawR: [number, number, number];
}

/**
 * Baked MakeHuman body in character world space (feet at y=0, centered over pelvis/ankles),
 * plus seamless normals, UVs, eye socket globes, real facial points, and anatomical bands.
 */
export interface BakedBody {
  /** UV-split render vertex positions (matching `normals`, `uvs`, `indices`). */
  positions: Float32Array;
  /** Seamless welded vertex normals expanded to match `positions`. */
  normals: Float32Array;
  /** Official MakeHuman UV coordinates matching `positions`. */
  uvs: Float32Array;
  /** Render triangle indices referencing `positions`/`normals`/`uvs`. */
  indices: Uint32Array;
  /** Welded compact vertex positions (13,380 verts), useful for spatial queries/rasterization. */
  compactPositions: Float32Array;
  /** Morphed & meter-normalized all 19,158 base.obj vertices (body + helpers) for `.mhclo`/`.proxy`. */
  fullPositions: Float32Array;
  height: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  shoulderY: number;
  elbowY: number;
  wristY: number;
  neckY: number;
  headBaseY: number;
  headCenterY: number;
  headCenterZ: number;
  headRadius: number;
  headWidth: number;
  headHeight: number;
  headDepth: number;
  shoulderX: number;
  hipOffsetX: number;
  chestW: number;
  waistW: number;
  hipW: number;
  torsoDepth: number;
  armRadius: number;
  legRadius: number;
  upperArmLen: number;
  forearmLen: number;
  thighLen: number;
  shinLen: number;
  /** Official joint cube centroids, in baked world space (mhskel joint names). */
  joints: Record<string, [number, number, number]>;
  /** Exact MakeHuman eyeball socket spheres in baked world space. */
  eyeHelpers: {
    L: EyeHelperFit;
    R: EyeHelperFit;
  };
  /** Exact morphed MakeHuman facial surface points in baked world space. */
  facePoints: BakedFacePoints;
  /** Neurocranium ellipsoid fit in rig.head local space (relative to head____head) for hair fitting. */
  cranium: {
    center: [number, number, number];
    radii: [number, number, number];
  };
  waistRim?: CreatureSculptResult;
}

const MH_FACE_OBJ_INDICES = {
  noseBridge: 136,
  noseTip: 5054,
  mouthCenter: 468,
  mouthCornerL: 10406,
  mouthCornerR: 3738,
  browL: 6996,
  browR: 222,
  earL: 12018,
  earR: 5419,
  earLobeL: 12030,
  earLobeR: 5431,
  chinTip: 5225,
  forehead: 251,
  crown: 879,
  nape: 941,
  templeL: 7040,
  templeR: 271,
  jawL: 7459,
  jawR: 739,
} as const;

let cachedWeightMaps: BoneWeightMaps | null = null;
let cachedWeightsRef: Record<string, Array<[number, number]>> | null = null;
let cachedCompactLen = 0;

function getBoneWeightMaps(): BoneWeightMaps {
  const base = getBaseMesh();
  const weights = getWeights();
  const count = base.positions.length / 3;
  if (cachedWeightMaps && cachedWeightsRef === weights && cachedCompactLen === count) {
    return cachedWeightMaps;
  }
  cachedWeightMaps = buildBoneWeightMaps(count, base.map, weights);
  cachedWeightsRef = weights;
  cachedCompactLen = count;
  return cachedWeightMaps;
}

function ageBlend(age: CharacterConfig['body']['age']): Array<[AgeKey, AgeKey, number]> {
  if (age === 'baby' || age === 'child') return [['child', 'child', 0]];
  if (age === 'teen') return [['child', 'young', 0.4]];
  if (age === 'elder') return [['old', 'old', 0]];
  return [['young', 'young', 0]];
}

function cornerWeight(t: number, key: 'min' | 'max'): number {
  return key === 'min' ? 1 - t : t;
}

/** Realistic MakeHuman target stature (before independent regional length/head sculpting). */
export function computeMakeHumanBaseStature(config: CharacterConfig): number {
  const { age, height } = config.body;
  const ageScale =
    age === 'baby' ? 0.54 : age === 'child' ? 0.74 : age === 'teen' ? 0.91 : age === 'elder' ? 0.97 : 1.0;
  return 1.72 * clamp(height, 0.72, 1.25) * ageScale;
}

function computeSeamlessNormals(compactPositions: Float32Array, compactIndices: Uint32Array): Float32Array {
  const normals = new Float32Array(compactPositions.length);
  for (let i = 0; i < compactIndices.length; i += 3) {
    const ia = compactIndices[i] * 3;
    const ib = compactIndices[i + 1] * 3;
    const ic = compactIndices[i + 2] * 3;
    const ax = compactPositions[ia], ay = compactPositions[ia + 1], az = compactPositions[ia + 2];
    const ux = compactPositions[ib] - ax, uy = compactPositions[ib + 1] - ay, uz = compactPositions[ib + 2] - az;
    const vx = compactPositions[ic] - ax, vy = compactPositions[ic + 1] - ay, vz = compactPositions[ic + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
    normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
    normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 1e-8) {
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    } else {
      normals[i + 1] = 1;
    }
  }
  return normals;
}

/** Bilinear macro phenotype blend + anatomical regional sculpting + seamless UV/normal baking. */
export function bakeBody(config: CharacterConfig, statureOverride?: number): BakedBody {
  const base = getBaseMesh();
  const body = config.body;
  const g = body.gender === 'feminine' ? 0 : body.gender === 'masculine' ? 1 : 0.5;
  const muscle = clamp(body.musculature, 0, 1);
  const weight = clamp(((body.weight - 0.7) / 0.65) * 0.45 + clamp(body.bodyFat, 0, 1) * 0.55, 0, 1);
  const ages = ageBlend(body.age);

  const full = new Float32Array(getFullPositions());
  const genders: Array<[GenderKey, number]> = [
    ['female', 1 - g],
    ['male', g],
  ];
  for (const [gender, gw] of genders) {
    if (gw <= 0) continue;
    for (const [a0, a1, ta] of ages) {
      const agePairs: Array<[AgeKey, number]> = [
        [a0, 1 - ta],
        [a1, ta],
      ];
      for (const [age, aw] of agePairs) {
        if (aw <= 0) continue;
        for (const mk of ['minmuscle', 'maxmuscle'] as MuscleKey[]) {
          for (const wk of ['minweight', 'maxweight'] as WeightKey[]) {
            const w =
              gw * aw * cornerWeight(muscle, mk === 'minmuscle' ? 'min' : 'max') *
              cornerWeight(weight, wk === 'minweight' ? 'min' : 'max');
            if (w <= 0.0001) continue;
            const deltas = getTarget(`${gender}-${age}-${mk}-${wk}`);
            for (const [idx, d] of deltas) {
              const o = idx * 3;
              full[o] += d[0] * w;
              full[o + 1] += d[1] * w;
              full[o + 2] += d[2] * w;
            }
          }
        }
      }
    }
  }

  if (config.mhpacks.enabled) {
    for (const [targetId, targetWeight] of Object.entries(config.mhpacks.morphTargets)) {
      if (Math.abs(targetWeight) <= 1e-4) continue;
      const deltas = getLoadedMhPackTarget(targetId);
      for (const [idx, d] of deltas) {
        const o = idx * 3;
        if (o + 2 >= full.length) continue;
        full[o] += d[0] * targetWeight;
        full[o + 1] += d[1] * targetWeight;
        full[o + 2] += d[2] * targetWeight;
      }
    }
  }

  const compactPositions = new Float32Array(base.positions.length);
  for (let gi = 0; gi < base.map.length; gi++) {
    const li = base.map[gi];
    if (li < 0) continue;
    compactPositions[li * 3] = full[gi * 3];
    compactPositions[li * 3 + 1] = full[gi * 3 + 1];
    compactPositions[li * 3 + 2] = full[gi * 3 + 2];
  }

  // Normalize: feet on ground, X centered at 0, Z centered on standing pelvis/ankle axis
  // (never skewed backward by extended hands/wrists or toes!).
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < compactPositions.length; i += 3) {
    minX = Math.min(minX, compactPositions[i]); maxX = Math.max(maxX, compactPositions[i]);
    minY = Math.min(minY, compactPositions[i + 1]); maxY = Math.max(maxY, compactPositions[i + 1]);
  }
  const baseStature = statureOverride ?? computeMakeHumanBaseStature(config);
  const scale = baseStature / Math.max(1e-4, maxY - minY);
  const cx = (minX + maxX) / 2;

  const skelJoints = getSkeletonJoints();
  const rawCentroidZ = (name: string): number | null => {
    const idxs = skelJoints?.[name];
    if (!idxs || !idxs.length) return null;
    let z = 0;
    for (const gi of idxs) z += full[gi * 3 + 2];
    return z / idxs.length;
  };
  const pelvZ = rawCentroidZ('spine05____head');
  const ankLZ = rawCentroidZ('foot.L____head');
  const ankRZ = rawCentroidZ('foot.R____head');
  const cz = pelvZ !== null && ankLZ !== null && ankRZ !== null
    ? pelvZ * 0.65 + ((ankLZ + ankRZ) * 0.5) * 0.35
    : 0.08;

  const normalizePoint = (p: Float32Array, i: number) => {
    p[i] = (p[i] - cx) * scale;
    p[i + 1] = (p[i + 1] - minY) * scale;
    p[i + 2] = (p[i + 2] - cz) * scale;
  };
  for (let i = 0; i < compactPositions.length; i += 3) normalizePoint(compactPositions, i);
  for (let i = 0; i < full.length; i += 3) normalizePoint(full, i);

  const computeJoints = (): Record<string, [number, number, number]> => {
    const out: Record<string, [number, number, number]> = {};
    if (skelJoints) {
      for (const [name, idxs] of Object.entries(skelJoints)) {
        if (!idxs.length) continue;
        let x = 0, y = 0, z = 0;
        for (const gi of idxs) { x += full[gi * 3]; y += full[gi * 3 + 1]; z += full[gi * 3 + 2]; }
        out[name] = [x / idxs.length, y / idxs.length, z / idxs.length];
      }
    }
    return out;
  };

  // Apply Layer 2 & Layer 3 anatomical regional & facial sculpting
  const preSculptJoints = computeJoints();
  const weightMaps = getBoneWeightMaps();
  applyAnatomicalSculpting(
    compactPositions,
    full,
    base.compactToGlobal,
    preSculptJoints,
    weightMaps,
    config,
    getFullPositions(),
    base.map,
    base.compactIndices
  );

  // Apply Level 1/2 creature morphology sculpting identically to mpfb2
  let waistRim: CreatureSculptResult | undefined;
  const doCreatureSculpt =
    hasCustomCreatureHm08Deform(config.creature) || isLevel2ContinuousBody(config.creature);
  if (doCreatureSculpt && config.creature) {
    const preCreatureCompact = new Float32Array(compactPositions);
    const postSculptJoints = computeJoints();
    const eyeCenterRaw = (idxs: number[], fbX: number): [number, number, number] => {
      if (!idxs.length) return [fbX, baseStature * 0.9, 0.08];
      let sx = 0, sy = 0, sz = 0;
      for (const gi of idxs) {
        sx += full[gi * 3];
        sy += full[gi * 3 + 1];
        sz += full[gi * 3 + 2];
      }
      return [sx / idxs.length, sy / idxs.length, sz / idxs.length];
    };
    const sumPair = (a: Float32Array, b: Float32Array): Float32Array => {
      const out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = Math.min(1, a[i] + b[i]);
      return out;
    };
    const armCombined = new Float32Array(compactPositions.length / 3);
    for (let i = 0; i < armCombined.length; i++) {
      armCombined[i] = Math.min(
        1,
        weightMaps.upperArmL[i] + weightMaps.upperArmR[i] +
        weightMaps.forearmL[i] + weightMaps.forearmR[i] +
        weightMaps.handL[i] + weightMaps.handR[i]
      );
    }

    waistRim = applyCreatureHm08Sculpting({
      compactPositions,
      fullPositions: full,
      headInfluence: weightMaps.head,
      thighInfluence: sumPair(weightMaps.thighL, weightMaps.thighR),
      shinInfluence: sumPair(weightMaps.shinL, weightMaps.shinR),
      footInfluence: sumPair(weightMaps.footL, weightMaps.footR),
      armInfluence: armCombined,
      eyeL: eyeCenterRaw(base.eyeHelpers.L, 0.032),
      eyeR: eyeCenterRaw(base.eyeHelpers.R, -0.032),
      hipY: postSculptJoints['upperleg01.L____head']?.[1] ?? 0.51 * baseStature,
      kneeY: postSculptJoints['lowerleg01.L____head']?.[1] ?? 0.28 * baseStature,
      ankleY: postSculptJoints['foot.L____head']?.[1] ?? 0.05 * baseStature,
      neckY: postSculptJoints['neck01____head']?.[1] ?? 0.84 * baseStature,
      creature: config.creature,
    });

    syncHm08HelpersFromCompactDelta(
      compactPositions,
      preCreatureCompact,
      full,
      base.compactToGlobal,
      getFullPositions(),
      base.map
    );

    let cMinY = Infinity;
    for (let i = 1; i < compactPositions.length; i += 3) {
      if (compactPositions[i] < cMinY) cMinY = compactPositions[i];
    }
    if (Number.isFinite(cMinY) && Math.abs(cMinY) > 1e-6) {
      for (let i = 1; i < compactPositions.length; i += 3) compactPositions[i] -= cMinY;
      for (let i = 1; i < full.length; i += 3) full[i] -= cMinY;
      waistRim = {
        ...waistRim,
        waistCutY: waistRim.waistCutY - cMinY,
        ankleCutY: waistRim.ankleCutY !== undefined ? waistRim.ankleCutY - cMinY : undefined,
        ankleRingL: waistRim.ankleRingL
          ? { ...waistRim.ankleRingL, cy: waistRim.ankleRingL.cy - cMinY }
          : undefined,
        ankleRingR: waistRim.ankleRingR
          ? { ...waistRim.ankleRingR, cy: waistRim.ankleRingR.cy - cMinY }
          : undefined,
      };
    }
  }

  // Measure final actual stature after segment/head sculpting
  let finalMinY = Infinity, finalMaxY = -Infinity;
  for (let i = 1; i < compactPositions.length; i += 3) {
    finalMinY = Math.min(finalMinY, compactPositions[i]);
    finalMaxY = Math.max(finalMaxY, compactPositions[i]);
  }
  const H = Math.max(0.4, finalMaxY - finalMinY);
  const joints = computeJoints();

  // Seamless welded normals -> expanded render positions, normals, uvs
  const compactNormals = computeSeamlessNormals(compactPositions, base.compactIndices);
  const renderCount = base.renderToCompact.length;
  const positions = new Float32Array(renderCount * 3);
  const normals = new Float32Array(renderCount * 3);
  for (let ri = 0; ri < renderCount; ri++) {
    const ci = base.renderToCompact[ri];
    const ro = ri * 3, co = ci * 3;
    positions[ro] = compactPositions[co];
    positions[ro + 1] = compactPositions[co + 1];
    positions[ro + 2] = compactPositions[co + 2];
    normals[ro] = compactNormals[co];
    normals[ro + 1] = compactNormals[co + 1];
    normals[ro + 2] = compactNormals[co + 2];
  }

  // Helper eye sphere centroids & radii
  const computeEyeHelper = (idxs: number[], fbX: number): EyeHelperFit => {
    if (!idxs.length) return { center: [fbX, H * 0.9, 0.08], radius: 0.012 };
    let sx = 0, sy = 0, sz = 0;
    for (const gi of idxs) {
      sx += full[gi * 3]; sy += full[gi * 3 + 1]; sz += full[gi * 3 + 2];
    }
    const cxE = sx / idxs.length, cyE = sy / idxs.length, czE = sz / idxs.length;
    let rMax = 0;
    for (const gi of idxs) {
      rMax = Math.max(rMax, Math.hypot(full[gi * 3] - cxE, full[gi * 3 + 1] - cyE, full[gi * 3 + 2] - czE));
    }
    return { center: [cxE, cyE, czE], radius: Math.max(0.008, rMax) };
  };
  const eyeHelpers = {
    L: computeEyeHelper(base.eyeHelpers.L, 0.032),
    R: computeEyeHelper(base.eyeHelpers.R, -0.032),
  };

  // Exact morphed MakeHuman facial points
  const fp = (gi: number): [number, number, number] => [full[gi * 3], full[gi * 3 + 1], full[gi * 3 + 2]];
  const facePoints: BakedFacePoints = {
    noseBridge: fp(MH_FACE_OBJ_INDICES.noseBridge),
    noseTip: fp(MH_FACE_OBJ_INDICES.noseTip),
    mouthCenter: fp(MH_FACE_OBJ_INDICES.mouthCenter),
    mouthCornerL: fp(MH_FACE_OBJ_INDICES.mouthCornerL),
    mouthCornerR: fp(MH_FACE_OBJ_INDICES.mouthCornerR),
    browL: fp(MH_FACE_OBJ_INDICES.browL),
    browR: fp(MH_FACE_OBJ_INDICES.browR),
    earL: fp(MH_FACE_OBJ_INDICES.earL),
    earR: fp(MH_FACE_OBJ_INDICES.earR),
    earLobeL: fp(MH_FACE_OBJ_INDICES.earLobeL),
    earLobeR: fp(MH_FACE_OBJ_INDICES.earLobeR),
    chinTip: fp(MH_FACE_OBJ_INDICES.chinTip),
    forehead: fp(MH_FACE_OBJ_INDICES.forehead),
    crown: fp(MH_FACE_OBJ_INDICES.crown),
    nape: fp(MH_FACE_OBJ_INDICES.nape),
    templeL: fp(MH_FACE_OBJ_INDICES.templeL),
    templeR: fp(MH_FACE_OBJ_INDICES.templeR),
    jawL: fp(MH_FACE_OBJ_INDICES.jawL),
    jawR: fp(MH_FACE_OBJ_INDICES.jawR),
  };

  // Torso anatomical bands measured cleanly around each slice's own Z-centroid
  const weights = getWeights();
  const influence = (canonicals: string[]): Float32Array => {
    const out = new Float32Array(compactPositions.length / 3);
    if (!weights) return out;
    const names = new Set(canonicals.flatMap(mhNamesFor));
    for (const [bone, pairs] of Object.entries(weights)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const li = base.map[gi];
        if (li >= 0 && li < out.length) out[li] += w;
      }
    }
    return out;
  };
  const torsoInfluence = influence(['Hips', 'Spine', 'Chest']);
  const armInfluence = influence(['UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Hand_L', 'Hand_R']);
  const headInfluence = influence(['Head']);
  const hasTorsoWeights = torsoInfluence.some((w) => w > 0);

  const jY = (k: string, fb: number) => (joints[k] ? joints[k][1] : fb);
  const jX = (k: string, fb: number) => (joints[k] ? Math.abs(joints[k][0]) : fb);

  const neckY = jY('neck01____head', 0.84 * H);
  const shoulderY = jY('upperarm01.L____head', 0.81 * H);
  const elbowY = jY('lowerarm01.L____head', 0.62 * H);
  const wristY = jY('wrist.L____head', 0.49 * H);
  const hipY = jY('upperleg01.L____head', 0.51 * H);
  const kneeY = jY('lowerleg01.L____head', 0.28 * H);
  const ankleY = jY('foot.L____head', 0.05 * H);

  const bandByY = (yLo: number, yHi: number) => {
    let hx = 0, zMin = Infinity, zMax = -Infinity;
    for (let v = 0; v < compactPositions.length / 3; v++) {
      const i = v * 3;
      const y = compactPositions[i + 1];
      if (y < yLo || y > yHi) continue;
      const torso = hasTorsoWeights
        ? torsoInfluence[v] > 0.35 && armInfluence[v] < 0.2
        : Math.abs(compactPositions[i]) < 0.14 * H;
      if (!torso) continue;
      hx = Math.max(hx, Math.abs(compactPositions[i]));
      zMin = Math.min(zMin, compactPositions[i + 2]);
      zMax = Math.max(zMax, compactPositions[i + 2]);
    }
    const hz = Number.isFinite(zMin) ? (zMax - zMin) * 0.5 : 0.1 * H;
    return { hx, hz, torsoX: hx };
  };

  const torsoSpan = Math.max(0.2, neckY - hipY);
  const chest = bandByY(hipY + torsoSpan * 0.62, hipY + torsoSpan * 0.84);
  const waist = bandByY(hipY + torsoSpan * 0.24, hipY + torsoSpan * 0.46);
  const hip = bandByY(hipY - 0.04, hipY + torsoSpan * 0.16);

  // Skull bounds from real head vertices
  let headMinX = Infinity, headMaxX = -Infinity;
  let headMinY = Infinity, headMaxY = -Infinity;
  let headMinZ = Infinity, headMaxZ = -Infinity;
  for (let v = 0; v < compactPositions.length / 3; v++) {
    if (headInfluence[v] <= 0.25) continue;
    const i = v * 3;
    headMinX = Math.min(headMinX, compactPositions[i]); headMaxX = Math.max(headMaxX, compactPositions[i]);
    headMinY = Math.min(headMinY, compactPositions[i + 1]); headMaxY = Math.max(headMaxY, compactPositions[i + 1]);
    headMinZ = Math.min(headMinZ, compactPositions[i + 2]); headMaxZ = Math.max(headMaxZ, compactPositions[i + 2]);
  }
  const headWidth = Number.isFinite(headMinX) ? (headMaxX - headMinX) / 2 : 0.048 * H;
  const headHeight = Number.isFinite(headMinY) ? (headMaxY - headMinY) / 2 : 0.072 * H;
  const headDepth = Number.isFinite(headMinZ) ? (headMaxZ - headMinZ) / 2 : 0.058 * H;
  const headCenterY = Number.isFinite(headMinY) ? (headMinY + headMaxY) / 2 : 0.92 * H;
  const headCenterZ = Number.isFinite(headMinZ) ? (headMinZ + headMaxZ) / 2 : 0.01;
  const headRadius = Math.max(headWidth, headDepth, 0.04 * H);
  const headBaseY = jY('head____head', headCenterY - headHeight * 0.62);
  const headJoint = joints['head____head'] ?? [0, headBaseY, 0];

  // Fit upper neurocranium ellipsoid in rig.head local space so hair caps & strands conform tightly.
  const cranYLo = Math.min(facePoints.forehead[1] * 0.48 + facePoints.earL[1] * 0.52, facePoints.browL[1] - 0.015);
  let cranMaxX = 0;
  for (let v = 0; v < compactPositions.length / 3; v++) {
    if (headInfluence[v] <= 0.35) continue;
    const i = v * 3;
    if (compactPositions[i + 1] < cranYLo) continue;
    cranMaxX = Math.max(cranMaxX, Math.abs(compactPositions[i]));
  }
  const cranWorldZ = (facePoints.forehead[2] + facePoints.nape[2]) * 0.5;
  const cranRz = Math.max(0.055, (facePoints.forehead[2] - facePoints.nape[2]) * 0.5);
  const cranRx = Math.max(0.055, Math.min(headWidth, cranMaxX > 0 ? cranMaxX : headWidth * 0.94));
  const cranRy = Math.max(0.055, cranRz * 0.96);
  const cranWorldY = facePoints.crown[1] - cranRy;
  const cranium = {
    center: [0, cranWorldY - headJoint[1], cranWorldZ - headJoint[2]] as [number, number, number],
    radii: [cranRx, cranRy, cranRz] as [number, number, number],
  };

  // Collider radii measured perpendicular to morphed limb bones
  const segmentRadius = (
    aKey: string,
    bKey: string,
    limbInfluence: Float32Array,
    t0: number,
    t1: number
  ): number => {
    const a = joints[aKey];
    const b = joints[bKey];
    if (!a || !b) return 0;
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const len2 = abx * abx + aby * aby + abz * abz;
    if (len2 < 1e-8) return 0;
    const side = a[0] >= 0 ? 1 : -1;
    let radius = 0;
    for (let v = 0; v < compactPositions.length / 3; v++) {
      const i = v * 3;
      if (limbInfluence[v] <= 0.25 || compactPositions[i] * side < 0) continue;
      const px = compactPositions[i] - a[0], py = compactPositions[i + 1] - a[1], pz = compactPositions[i + 2] - a[2];
      const t = (px * abx + py * aby + pz * abz) / len2;
      if (t < t0 || t > t1) continue;
      const dx = px - abx * t, dy = py - aby * t, dz = pz - abz * t;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.14 * H) radius = Math.max(radius, d);
    }
    return radius;
  };
  const armInfluences = {
    L: { upper: influence(['UpperArm_L']), fore: influence(['Forearm_L']) },
    R: { upper: influence(['UpperArm_R']), fore: influence(['Forearm_R']) },
  };
  const legInfluences = {
    L: { thigh: influence(['Thigh_L']), shin: influence(['Shin_L']) },
    R: { thigh: influence(['Thigh_R']), shin: influence(['Shin_R']) },
  };
  const armR = Math.max(
    segmentRadius('upperarm01.L____head', 'lowerarm01.L____head', armInfluences.L.upper, 0.28, 0.78),
    segmentRadius('lowerarm01.L____head', 'wrist.L____head', armInfluences.L.fore, 0.2, 0.82),
    segmentRadius('upperarm01.R____head', 'lowerarm01.R____head', armInfluences.R.upper, 0.28, 0.78),
    segmentRadius('lowerarm01.R____head', 'wrist.R____head', armInfluences.R.fore, 0.2, 0.82),
  );
  const legR = Math.max(
    segmentRadius('upperleg01.L____head', 'lowerleg01.L____head', legInfluences.L.thigh, 0.18, 0.78),
    segmentRadius('lowerleg01.L____head', 'foot.L____head', legInfluences.L.shin, 0.18, 0.82),
    segmentRadius('upperleg01.R____head', 'lowerleg01.R____head', legInfluences.R.thigh, 0.18, 0.78),
    segmentRadius('lowerleg01.R____head', 'foot.R____head', legInfluences.R.shin, 0.18, 0.82),
  );

  const jointDistance = (aKey: string, bKey: string, fb: [number, number, number]) => {
    const a = joints[aKey];
    const b = joints[bKey];
    if (!a || !b) return fb[0];
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  };
  const limbLength = (aL: string, bL: string, aR: string, bR: string, fb: number) =>
    (jointDistance(aL, bL, [fb, 0, 0]) + jointDistance(aR, bR, [fb, 0, 0])) / 2;

  return {
    positions,
    normals,
    uvs: base.uvs,
    indices: base.indices,
    compactPositions,
    fullPositions: full,
    height: H,
    hipY,
    kneeY,
    ankleY,
    shoulderY,
    elbowY,
    wristY,
    neckY,
    headBaseY,
    headCenterY,
    headCenterZ,
    headRadius,
    headWidth,
    headHeight,
    headDepth,
    shoulderX: Math.max(chest.torsoX * 1.04, jX('upperarm01.L____head', 0)),
    hipOffsetX: Math.max(hip.torsoX * 0.45, jX('upperleg01.L____head', 0)),
    chestW: chest.torsoX,
    waistW: waist.torsoX,
    hipW: hip.torsoX,
    torsoDepth: chest.hz,
    armRadius: Math.max(armR, 0.02 * H),
    legRadius: Math.max(legR, 0.03 * H),
    upperArmLen: limbLength('upperarm01.L____head', 'lowerarm01.L____head', 'upperarm01.R____head', 'lowerarm01.R____head', 0.16 * H),
    forearmLen: limbLength('lowerarm01.L____head', 'wrist.L____head', 'lowerarm01.R____head', 'wrist.R____head', 0.14 * H),
    thighLen: limbLength('upperleg01.L____head', 'lowerleg01.L____head', 'upperleg01.R____head', 'lowerleg01.R____head', 0.24 * H),
    shinLen: limbLength('lowerleg01.L____head', 'foot.L____head', 'lowerleg01.R____head', 'foot.R____head', 0.23 * H),
    joints,
    eyeHelpers,
    facePoints,
    cranium,
    waistRim,
  };
}

const bakeCache = new Map<string, BakedBody>();

export function getBakedBody(config: CharacterConfig, statureOverride?: number): BakedBody {
  const b = config.body;
  const h = config.head;
  const e = config.eyes;
  const statureKey = statureOverride !== undefined ? statureOverride.toFixed(4) : 'auto';
  const mhPackMorphKey = config.mhpacks.enabled
    ? Object.entries(config.mhpacks.morphTargets)
        .filter(([, w]) => Math.abs(w) > 1e-4)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, w]) => `${k}:${w.toFixed(3)}`)
        .join(',')
    : 'off';
  const key = [
    b.gender, b.age, b.height, b.weight, b.musculature, b.muscleDefinition,
    b.bodyFat, b.build, b.headRatio, b.torsoLength, b.armLength, b.legLength,
    b.shoulderWidth, b.shoulderSlope, b.chestDepth, b.bustVolume,
    b.waistWidth, b.abdomenVolume, b.hipWidth, b.gluteVolume,
    b.thighThickness, b.calfThickness, b.armThickness,
    b.neckLength, b.neckWidth, b.neckDefinition,
    b.fingerLength, b.palmWidth, b.fingerThickness, b.handSize, b.footSize,
    b.torsoShape,
    h.faceWidth, h.faceHeight, h.faceDepth, h.foreheadWidth,
    h.jawWidth, h.jawAngle, h.chinWidth, h.chinLength, h.chinProjection,
    h.cheekbone, h.cheekFullness, h.browProminence, h.eyeSocketDepth,
    h.noseSize, h.noseWidth, h.noseProjection, h.noseBridge,
    h.earSize, h.earTilt, h.earForward,
    e.eyeSpacing, e.eyeHeight, e.mouthWidth, e.mouthHeight, e.lipFullness,
    mhPackMorphKey,
    computeCreatureHm08MorphSignature(config.creature),
    String(getMhPacksAssetVersion()),
    statureKey,
  ].join('|');

  const cached = bakeCache.get(key);
  if (cached) return cached;
  if (bakeCache.size > 24) {
    const first = bakeCache.keys().next().value;
    if (first !== undefined) bakeCache.delete(first);
  }
  const baked = bakeBody(config, statureOverride);
  bakeCache.set(key, baked);
  return baked;
}

/** Smooth proximity skinning onto the canonical bone segments (rest pose). */
export function computeSkinWeights(
  positions: Float32Array,
  segments: Array<[THREE.Vector3, THREE.Vector3]>
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const n = positions.length / 3;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const p = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ap = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const dists: Array<[number, number]> = [];
  for (let v = 0; v < n; v++) {
    p.set(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    dists.length = 0;
    for (let s = 0; s < segments.length; s++) {
      const [a, b] = segments[s];
      ab.subVectors(b, a);
      ap.subVectors(p, a);
      const t = clamp(ap.dot(ab) / Math.max(ab.lengthSq(), 1e-8), 0, 1);
      closest.copy(a).addScaledVector(ab, t);
      const d = closest.distanceTo(p);
      dists.push([1 / Math.pow(d * d + 1e-4, 2), s]);
    }
    dists.sort((x, y) => y[0] - x[0]);
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += dists[k]?.[0] ?? 0;
    for (let k = 0; k < 4; k++) {
      const entry = dists[k];
      skinIndex[v * 4 + k] = entry ? entry[1] : 0;
      skinWeight[v * 4 + k] = entry && sum > 0 ? entry[0] / sum : 0;
    }
  }
  return { skinIndex, skinWeight };
}
