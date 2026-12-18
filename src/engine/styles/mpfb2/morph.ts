import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { getLoadedMhPackTarget, getMhPacksAssetVersion } from '../../mhpacks/assetLoader';
import {
  getMpfb2AssetVersion,
  getMpfb2BaseMesh,
  getMpfb2FullPositions,
  getMpfb2MacroConfig,
  getMpfb2RigDefinition,
  getMpfb2RigWeights,
  getMpfb2TargetDeltas,
  getMpfb2VertexGroups,
} from './data';
import { getRigRoleNames, resolveMpfb2RigBones, resolveMpfb2SingleBoneHead } from './rigAdapter';
import { mpfb2BoneNamesForCanonical } from './skinWeights';
import { evaluateCatmullClarkPositions, getMpfb2SubdivisionData } from './subdivision';
import { computeMpfb2TargetStack } from './targetMapping';
import { Mpfb2BakedBody, Mpfb2EyeHelperFit, Mpfb2FacePoints, Mpfb2ResolvedBoneSegment } from './types';
import { computeCreatureHm08MorphSignature, hasCustomCreatureHm08Deform, isLevel2ContinuousBody } from '../../creature/creatureConfig';
import { applyCreatureHm08Sculpting, type CreatureSculptResult } from '../../creature/creatureFaceSculpt';
import { syncHm08HelpersFromCompactDelta } from '../lowpolyres/sculpt';

export interface Mpfb2BakeOptions {
  forceSubdivisionLevel?: 0 | 1;
  precomputedSubdivision?: {
    compactPositions: Float32Array;
    renderPositions: Float32Array;
    renderNormals: Float32Array;
  };
}

export interface Mpfb2FastPositions {
  compactPositions: Float32Array;
  fullPositions: Float32Array;
  rigBones: Record<string, Mpfb2ResolvedBoneSegment>;
  height: number;
  waistRim?: CreatureSculptResult;
}

const HM08_FACE_VERTEX_INDICES = {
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

export function computeMpfb2BaseStature(config: CharacterConfig): number {
  const { age, height } = config.body;
  const ageScale =
    age === 'baby' ? 0.44 : age === 'child' ? 0.74 : age === 'teen' ? 0.91 : age === 'elder' ? 0.97 : 1.0;
  return 1.72 * clamp(height, 0.72, 1.25) * ageScale;
}

export function computeSeamlessNormals(
  compactPositions: Float32Array,
  compactIndices: Uint32Array
): Float32Array {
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

function applyHeadRatioScale(
  compactPositions: Float32Array,
  full: Float32Array,
  compactToGlobal: Int32Array,
  globalToCompact: Int32Array,
  headInfluence: Float32Array,
  headPivot: [number, number, number],
  headScale: number
): void {
  const compactCount = compactPositions.length / 3;
  const isBodyGlobal = new Uint8Array(full.length / 3);
  for (let ci = 0; ci < compactCount; ci++) {
    const gi = compactToGlobal[ci];
    isBodyGlobal[gi] = 1;
    const w = headInfluence[ci];
    if (w <= 0.02) continue;
    const s = 1 + (headScale - 1) * w;
    const co = ci * 3;
    const go = gi * 3;
    compactPositions[co] = headPivot[0] + (compactPositions[co] - headPivot[0]) * s;
    compactPositions[co + 1] = headPivot[1] + (compactPositions[co + 1] - headPivot[1]) * s;
    compactPositions[co + 2] = headPivot[2] + (compactPositions[co + 2] - headPivot[2]) * s;
    full[go] = compactPositions[co];
    full[go + 1] = compactPositions[co + 1];
    full[go + 2] = compactPositions[co + 2];
  }

  // Also scale head-zone helper vertices (eyes, eyelashes, teeth, joint cubes)
  for (let gi = 0; gi < full.length / 3; gi++) {
    if (isBodyGlobal[gi] || globalToCompact[gi] >= 0) continue;
    const go = gi * 3;
    const py = full[go + 1];
    if (py < headPivot[1] - 0.02) continue;
    const blend = clamp((py - (headPivot[1] - 0.02)) / 0.05, 0, 1);
    const s = 1 + (headScale - 1) * blend;
    full[go] = headPivot[0] + (full[go] - headPivot[0]) * s;
    full[go + 1] = headPivot[1] + (full[go + 1] - headPivot[1]) * s;
    full[go + 2] = headPivot[2] + (full[go + 2] - headPivot[2]) * s;
  }

  let minY = Infinity;
  for (let i = 1; i < compactPositions.length; i += 3) {
    minY = Math.min(minY, compactPositions[i]);
  }
  if (Number.isFinite(minY) && Math.abs(minY) > 1e-6) {
    for (let i = 1; i < compactPositions.length; i += 3) compactPositions[i] -= minY;
    for (let i = 1; i < full.length; i += 3) full[i] -= minY;
  }
}

/**
 * Fast morph-only evaluator: applies MPFB2 macro + category targets + MH pack
 * targets, normalizes to meters, and resolves head ratio + rig bones without
 * computing anatomical torso bands, limb radii, normals, or Catmull-Clark.
 */
export function evaluateMpfb2CompactAndFullPositions(
  config: CharacterConfig,
  statureOverride?: number,
  options?: { skipRigBones?: boolean }
): Mpfb2FastPositions {
  const base = getMpfb2BaseMesh();
  const vertexGroups = getMpfb2VertexGroups();
  const macroConfig = getMpfb2MacroConfig();
  const preset = config.mpfb2.rigPreset;
  const rigDef = getMpfb2RigDefinition(preset);
  const weights = getMpfb2RigWeights(preset);
  const roles = getRigRoleNames(preset);

  const full = new Float32Array(getMpfb2FullPositions());
  const stack = computeMpfb2TargetStack(config, macroConfig);
  for (const { path, weight } of stack) {
    const deltas = getMpfb2TargetDeltas(path);
    for (const [gi, d] of deltas) {
      const o = gi * 3;
      if (o + 2 >= full.length) continue;
      full[o] += d[0] * weight;
      full[o + 1] += d[1] * weight;
      full[o + 2] += d[2] * weight;
    }
  }
  if (config.mhpacks.enabled) {
    for (const [targetId, weight] of Object.entries(config.mhpacks.morphTargets)) {
      if (Math.abs(weight) <= 1e-4) continue;
      const deltas = getLoadedMhPackTarget(targetId);
      for (const [gi, d] of deltas) {
        const o = gi * 3;
        if (o + 2 >= full.length) continue;
        full[o] += d[0] * weight;
        full[o + 1] += d[1] * weight;
        full[o + 2] += d[2] * weight;
      }
    }
  }

  const compactPositions = new Float32Array(base.positions.length);
  const g2c = base.globalToCompact;
  for (let gi = 0; gi < g2c.length; gi++) {
    const ci = g2c[gi];
    if (ci < 0) continue;
    const co = ci * 3;
    const go = gi * 3;
    compactPositions[co] = full[go];
    compactPositions[co + 1] = full[go + 1];
    compactPositions[co + 2] = full[go + 2];
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < compactPositions.length; i += 3) {
    const x = compactPositions[i];
    const y = compactPositions[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const baseStature = statureOverride ?? computeMpfb2BaseStature(config);
  const scale = baseStature / Math.max(1e-4, maxY - minY);
  const cx = (minX + maxX) * 0.5;

  const hipLZ = resolveMpfb2SingleBoneHead(rigDef, roles.thighL, full, vertexGroups)?.[2];
  const hipRZ = resolveMpfb2SingleBoneHead(rigDef, roles.thighR, full, vertexGroups)?.[2];
  const ankLZ = resolveMpfb2SingleBoneHead(rigDef, roles.footL, full, vertexGroups)?.[2];
  const ankRZ = resolveMpfb2SingleBoneHead(rigDef, roles.footR, full, vertexGroups)?.[2];
  const cz =
    hipLZ !== undefined && hipRZ !== undefined && ankLZ !== undefined && ankRZ !== undefined
      ? ((hipLZ + hipRZ) * 0.5) * 0.65 + ((ankLZ + ankRZ) * 0.5) * 0.35
      : 0.08;

  for (let i = 0; i < compactPositions.length; i += 3) {
    compactPositions[i] = (compactPositions[i] - cx) * scale;
    compactPositions[i + 1] = (compactPositions[i + 1] - minY) * scale;
    compactPositions[i + 2] = (compactPositions[i + 2] - cz) * scale;
  }
  for (let i = 0; i < full.length; i += 3) {
    full[i] = (full[i] - cx) * scale;
    full[i + 1] = (full[i + 1] - minY) * scale;
    full[i + 2] = (full[i + 2] - cz) * scale;
  }

  const headRatio = clamp(config.body.headRatio, 0.75, 1.45);
  if (Math.abs(headRatio - 1) > 1e-4) {
    const headInfluence = new Float32Array(compactPositions.length / 3);
    const names = new Set(mpfb2BoneNamesForCanonical(preset, 'Head'));
    for (const [bone, pairs] of Object.entries(weights)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const ci = g2c[gi];
        if (ci >= 0 && ci < headInfluence.length) headInfluence[ci] += w;
      }
    }
    const headPivot =
      resolveMpfb2SingleBoneHead(rigDef, roles.head, full, vertexGroups) ?? [0, baseStature * 0.88, 0];
    applyHeadRatioScale(
      compactPositions,
      full,
      base.compactToGlobal,
      g2c,
      headInfluence,
      headPivot,
      headRatio
    );
  }

  let waistRim: CreatureSculptResult | undefined;
  const doCreatureSculpt =
    hasCustomCreatureHm08Deform(config.creature) || isLevel2ContinuousBody(config.creature);
  if (doCreatureSculpt && config.creature) {
    const preSculptCompact = new Float32Array(compactPositions);
    const buildInf = (canonicals: string[]): Float32Array => {
      const out = new Float32Array(compactPositions.length / 3);
      const names = new Set(canonicals.flatMap((c) => mpfb2BoneNamesForCanonical(preset, c)));
      for (const [bone, pairs] of Object.entries(weights)) {
        if (!names.has(bone)) continue;
        for (const [gi, w] of pairs) {
          const ci = g2c[gi];
          if (ci >= 0 && ci < out.length) out[ci] += w;
        }
      }
      return out;
    };
    const eyeCenter = (idxs: number[], fbX: number): [number, number, number] => {
      if (!idxs.length) return [fbX, baseStature * 0.9, 0.08];
      let sx = 0, sy = 0, sz = 0;
      for (const gi of idxs) {
        sx += full[gi * 3];
        sy += full[gi * 3 + 1];
        sz += full[gi * 3 + 2];
      }
      return [sx / idxs.length, sy / idxs.length, sz / idxs.length];
    };
    const tmpHipY = resolveMpfb2SingleBoneHead(rigDef, roles.thighL, full, vertexGroups)?.[1] ?? 0.51 * baseStature;
    const tmpKneeY = resolveMpfb2SingleBoneHead(rigDef, roles.shinL, full, vertexGroups)?.[1] ?? 0.28 * baseStature;
    const tmpAnkleY = resolveMpfb2SingleBoneHead(rigDef, roles.footL, full, vertexGroups)?.[1] ?? 0.05 * baseStature;
    const tmpNeckY = resolveMpfb2SingleBoneHead(rigDef, roles.neck, full, vertexGroups)?.[1] ?? 0.84 * baseStature;

    waistRim = applyCreatureHm08Sculpting({
      compactPositions,
      fullPositions: full,
      headInfluence: buildInf(['Head']),
      thighInfluence: buildInf(['Thigh_L', 'Thigh_R']),
      shinInfluence: buildInf(['Shin_L', 'Shin_R']),
      footInfluence: buildInf(['Foot_L', 'Foot_R']),
      armInfluence: buildInf(['UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Hand_L', 'Hand_R']),
      eyeL: eyeCenter(base.eyeHelpers.left, 0.032),
      eyeR: eyeCenter(base.eyeHelpers.right, -0.032),
      hipY: tmpHipY,
      kneeY: tmpKneeY,
      ankleY: tmpAnkleY,
      neckY: tmpNeckY,
      creature: config.creature,
    });

    syncHm08HelpersFromCompactDelta(
      compactPositions,
      preSculptCompact,
      full,
      base.compactToGlobal,
      getMpfb2FullPositions(),
      g2c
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

  let finalMinY = Infinity, finalMaxY = -Infinity;
  for (let i = 1; i < compactPositions.length; i += 3) {
    const y = compactPositions[i];
    if (y < finalMinY) finalMinY = y;
    if (y > finalMaxY) finalMaxY = y;
  }
  const height = Math.max(0.3, finalMaxY - finalMinY);
  const rigBones = options?.skipRigBones
    ? {}
    : resolveMpfb2RigBones(rigDef, full, vertexGroups);
  return { compactPositions, fullPositions: full, rigBones, height, waistRim };
}

/**
 * Evaluates MPFB2 macrodetails + category `.target.gz` morphs, normalizes to meters,
 * resolves rig joints via MPFB2 strategies, measures anatomical colliders/landmarks,
 * and applies Catmull-Clark level-1 subdivision when requested.
 */
export function bakeMpfb2Body(
  config: CharacterConfig,
  statureOverride?: number,
  options?: Mpfb2BakeOptions
): Mpfb2BakedBody {
  const base = getMpfb2BaseMesh();
  const preset = config.mpfb2.rigPreset;
  const weights = getMpfb2RigWeights(preset);
  const roles = getRigRoleNames(preset);

  const fast = evaluateMpfb2CompactAndFullPositions(config, statureOverride);
  const compactPositions = fast.compactPositions;
  const full = fast.fullPositions;
  const H = fast.height;
  const rigBones = fast.rigBones;

  const influence = (canonicals: string[]): Float32Array => {
    const out = new Float32Array(compactPositions.length / 3);
    const names = new Set(canonicals.flatMap((c) => mpfb2BoneNamesForCanonical(preset, c)));
    for (const [bone, pairs] of Object.entries(weights)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const ci = base.globalToCompact[gi];
        if (ci >= 0 && ci < out.length) out[ci] += w;
      }
    }
    return out;
  };
  const headInfluence = influence(['Head']);

  // Measure anatomical joints & bands on the morphed base mesh
  const bY = (name: string, fb: number) => rigBones[name]?.head[1] ?? fb;
  const bX = (name: string, fb: number) =>
    rigBones[name] ? Math.abs(rigBones[name].head[0]) : fb;

  const neckY = bY(roles.neck, 0.84 * H);
  const shoulderY = bY(roles.upperArmL, 0.81 * H);
  const elbowY = bY(roles.forearmL, 0.62 * H);
  const wristY = bY(roles.handL, 0.49 * H);
  const hipY = bY(roles.thighL, 0.51 * H);
  const kneeY = bY(roles.shinL, 0.28 * H);
  const ankleY = bY(roles.footL, 0.05 * H);

  const torsoInfluence = influence(['Hips', 'Spine', 'Chest']);
  const armInfluence = influence([
    'UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Hand_L', 'Hand_R',
  ]);
  const hasTorsoWeights = torsoInfluence.some((w) => w > 0);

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

  const torsoSpan = Math.max(0.15, neckY - hipY);
  const chest = bandByY(hipY + torsoSpan * 0.62, hipY + torsoSpan * 0.84);
  const waist = bandByY(hipY + torsoSpan * 0.24, hipY + torsoSpan * 0.46);
  const hip = bandByY(hipY - 0.04, hipY + torsoSpan * 0.16);

  const computeEyeHelper = (idxs: number[], fbX: number): Mpfb2EyeHelperFit => {
    if (!idxs.length) return { center: [fbX, H * 0.9, 0.08], radius: 0.012 };
    let sx = 0, sy = 0, sz = 0;
    for (const gi of idxs) {
      sx += full[gi * 3];
      sy += full[gi * 3 + 1];
      sz += full[gi * 3 + 2];
    }
    const cxE = sx / idxs.length, cyE = sy / idxs.length, czE = sz / idxs.length;
    let rMax = 0;
    for (const gi of idxs) {
      rMax = Math.max(
        rMax,
        Math.hypot(full[gi * 3] - cxE, full[gi * 3 + 1] - cyE, full[gi * 3 + 2] - czE)
      );
    }
    return { center: [cxE, cyE, czE], radius: Math.max(0.008, rMax) };
  };
  const eyeHelpers = {
    left: computeEyeHelper(base.eyeHelpers.left, 0.032),
    right: computeEyeHelper(base.eyeHelpers.right, -0.032),
  };

  const fp = (gi: number): [number, number, number] => [
    full[gi * 3],
    full[gi * 3 + 1],
    full[gi * 3 + 2],
  ];
  const facePoints: Mpfb2FacePoints = {
    noseBridge: fp(HM08_FACE_VERTEX_INDICES.noseBridge),
    noseTip: fp(HM08_FACE_VERTEX_INDICES.noseTip),
    mouthCenter: fp(HM08_FACE_VERTEX_INDICES.mouthCenter),
    mouthCornerL: fp(HM08_FACE_VERTEX_INDICES.mouthCornerL),
    mouthCornerR: fp(HM08_FACE_VERTEX_INDICES.mouthCornerR),
    browL: fp(HM08_FACE_VERTEX_INDICES.browL),
    browR: fp(HM08_FACE_VERTEX_INDICES.browR),
    earL: fp(HM08_FACE_VERTEX_INDICES.earL),
    earR: fp(HM08_FACE_VERTEX_INDICES.earR),
    earLobeL: fp(HM08_FACE_VERTEX_INDICES.earLobeL),
    earLobeR: fp(HM08_FACE_VERTEX_INDICES.earLobeR),
    chinTip: fp(HM08_FACE_VERTEX_INDICES.chinTip),
    forehead: fp(HM08_FACE_VERTEX_INDICES.forehead),
    crown: fp(HM08_FACE_VERTEX_INDICES.crown),
    nape: fp(HM08_FACE_VERTEX_INDICES.nape),
    templeL: fp(HM08_FACE_VERTEX_INDICES.templeL),
    templeR: fp(HM08_FACE_VERTEX_INDICES.templeR),
    jawL: fp(HM08_FACE_VERTEX_INDICES.jawL),
    jawR: fp(HM08_FACE_VERTEX_INDICES.jawR),
  };

  // Skull bounds & neurocranium fit
  let headMinX = Infinity, headMaxX = -Infinity;
  let headMinY = Infinity, headMaxY = -Infinity;
  let headMinZ = Infinity, headMaxZ = -Infinity;
  for (let v = 0; v < compactPositions.length / 3; v++) {
    if (headInfluence[v] <= 0.25) continue;
    const i = v * 3;
    headMinX = Math.min(headMinX, compactPositions[i]);
    headMaxX = Math.max(headMaxX, compactPositions[i]);
    headMinY = Math.min(headMinY, compactPositions[i + 1]);
    headMaxY = Math.max(headMaxY, compactPositions[i + 1]);
    headMinZ = Math.min(headMinZ, compactPositions[i + 2]);
    headMaxZ = Math.max(headMaxZ, compactPositions[i + 2]);
  }
  const headWidth = Number.isFinite(headMinX) ? (headMaxX - headMinX) / 2 : 0.048 * H;
  const headHeight = Number.isFinite(headMinY) ? (headMaxY - headMinY) / 2 : 0.072 * H;
  const headDepth = Number.isFinite(headMinZ) ? (headMaxZ - headMinZ) / 2 : 0.058 * H;
  const headCenterY = Number.isFinite(headMinY) ? (headMinY + headMaxY) / 2 : 0.92 * H;
  const headCenterZ = Number.isFinite(headMinZ) ? (headMinZ + headMaxZ) / 2 : 0.01;
  const headRadius = Math.max(headWidth, headDepth, 0.04 * H);
  const headBaseY = bY(roles.head, headCenterY - headHeight * 0.62);
  const headJoint = rigBones[roles.head]?.head ?? [0, headBaseY, 0];

  const cranYLo = Math.min(
    facePoints.forehead[1] * 0.48 + facePoints.earL[1] * 0.52,
    facePoints.browL[1] - 0.015
  );
  let cranMaxX = 0;
  for (let v = 0; v < compactPositions.length / 3; v++) {
    if (headInfluence[v] <= 0.35) continue;
    const i = v * 3;
    if (compactPositions[i + 1] < cranYLo) continue;
    cranMaxX = Math.max(cranMaxX, Math.abs(compactPositions[i]));
  }
  const cranWorldZ = (facePoints.forehead[2] + facePoints.nape[2]) * 0.5;
  const cranRz = Math.max(0.05, (facePoints.forehead[2] - facePoints.nape[2]) * 0.5);
  const cranRx = Math.max(0.05, Math.min(headWidth, cranMaxX > 0 ? cranMaxX : headWidth * 0.94));
  const cranRy = Math.max(0.05, cranRz * 0.96);
  const cranWorldY = facePoints.crown[1] - cranRy;
  const cranium = {
    center: [0, cranWorldY - headJoint[1], cranWorldZ - headJoint[2]] as [number, number, number],
    radii: [cranRx, cranRy, cranRz] as [number, number, number],
  };

  // Limb segment radii
  const segmentRadius = (
    aKey: string,
    bKey: string,
    limbInfluence: Float32Array,
    t0: number,
    t1: number
  ): number => {
    const a = rigBones[aKey]?.head;
    const b = rigBones[bKey]?.head;
    if (!a || !b) return 0;
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const len2 = abx * abx + aby * aby + abz * abz;
    if (len2 < 1e-8) return 0;
    const side = a[0] >= 0 ? 1 : -1;
    let radius = 0;
    for (let v = 0; v < compactPositions.length / 3; v++) {
      const i = v * 3;
      if (limbInfluence[v] <= 0.25 || compactPositions[i] * side < 0) continue;
      const px = compactPositions[i] - a[0];
      const py = compactPositions[i + 1] - a[1];
      const pz = compactPositions[i + 2] - a[2];
      const t = (px * abx + py * aby + pz * abz) / len2;
      if (t < t0 || t > t1) continue;
      const dx = px - abx * t, dy = py - aby * t, dz = pz - abz * t;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.14 * H) radius = Math.max(radius, d);
    }
    return radius;
  };
  const armInf = {
    L: { upper: influence(['UpperArm_L']), fore: influence(['Forearm_L']) },
    R: { upper: influence(['UpperArm_R']), fore: influence(['Forearm_R']) },
  };
  const legInf = {
    L: { thigh: influence(['Thigh_L']), shin: influence(['Shin_L']) },
    R: { thigh: influence(['Thigh_R']), shin: influence(['Shin_R']) },
  };
  const armR = Math.max(
    segmentRadius(roles.upperArmL, roles.forearmL, armInf.L.upper, 0.28, 0.78),
    segmentRadius(roles.forearmL, roles.handL, armInf.L.fore, 0.2, 0.82),
    segmentRadius(roles.upperArmR, roles.forearmR, armInf.R.upper, 0.28, 0.78),
    segmentRadius(roles.forearmR, roles.handR, armInf.R.fore, 0.2, 0.82)
  );
  const legR = Math.max(
    segmentRadius(roles.thighL, roles.shinL, legInf.L.thigh, 0.18, 0.78),
    segmentRadius(roles.shinL, roles.footL, legInf.L.shin, 0.18, 0.82),
    segmentRadius(roles.thighR, roles.shinR, legInf.R.thigh, 0.18, 0.78),
    segmentRadius(roles.shinR, roles.footR, legInf.R.shin, 0.18, 0.82)
  );

  const jointDistance = (aKey: string, bKey: string, fb: number) => {
    const a = rigBones[aKey]?.head;
    const b = rigBones[bKey]?.head;
    if (!a || !b) return fb;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  };
  const limbLength = (aL: string, bL: string, aR: string, bR: string, fb: number) =>
    (jointDistance(aL, bL, fb) + jointDistance(aR, bR, fb)) * 0.5;

  // Render buffers: base hm08 (level 0) or Catmull-Clark subdivided (level 1)
  const subdivisionLevel: 0 | 1 =
    options?.forceSubdivisionLevel !== undefined
      ? options.forceSubdivisionLevel
      : config.mpfb2.subdivisionLevel;
  let finalCompact: Float32Array = compactPositions;
  let renderPositions: Float32Array;
  let renderNormals: Float32Array;
  let renderUvs: Float32Array;
  let renderIndices: Uint32Array;
  let renderToCompact: Int32Array;

  if (subdivisionLevel === 1) {
    const subData = getMpfb2SubdivisionData(base);
    if (options?.precomputedSubdivision) {
      finalCompact = options.precomputedSubdivision.compactPositions;
      renderPositions = options.precomputedSubdivision.renderPositions;
      renderNormals = options.precomputedSubdivision.renderNormals;
    } else {
      const subCompact = evaluateCatmullClarkPositions(compactPositions, base.compactQuads, subData);
      const subNormals = computeSeamlessNormals(subCompact, subData.compactIndices);
      const rCount = subData.renderToCompact.length;
      renderPositions = new Float32Array(rCount * 3);
      renderNormals = new Float32Array(rCount * 3);
      for (let ri = 0; ri < rCount; ri++) {
        const ci = subData.renderToCompact[ri];
        const ro = ri * 3, co = ci * 3;
        renderPositions[ro] = subCompact[co];
        renderPositions[ro + 1] = subCompact[co + 1];
        renderPositions[ro + 2] = subCompact[co + 2];
        renderNormals[ro] = subNormals[co];
        renderNormals[ro + 1] = subNormals[co + 1];
        renderNormals[ro + 2] = subNormals[co + 2];
      }
      finalCompact = subCompact;
    }
    renderUvs = subData.uvs;
    renderIndices = subData.indices;
    renderToCompact = subData.renderToCompact;
  } else {
    const compactNormals = computeSeamlessNormals(compactPositions, base.compactIndices);
    const rCount = base.renderToCompact.length;
    renderPositions = new Float32Array(rCount * 3);
    renderNormals = new Float32Array(rCount * 3);
    for (let ri = 0; ri < rCount; ri++) {
      const ci = base.renderToCompact[ri];
      const ro = ri * 3, co = ci * 3;
      renderPositions[ro] = compactPositions[co];
      renderPositions[ro + 1] = compactPositions[co + 1];
      renderPositions[ro + 2] = compactPositions[co + 2];
      renderNormals[ro] = compactNormals[co];
      renderNormals[ro + 1] = compactNormals[co + 1];
      renderNormals[ro + 2] = compactNormals[co + 2];
    }
    renderUvs = base.uvs;
    renderIndices = base.indices;
    renderToCompact = base.renderToCompact;
  }

  return {
    positions: renderPositions,
    normals: renderNormals,
    uvs: renderUvs,
    indices: renderIndices,
    compactPositions: finalCompact,
    fullPositions: full,
    renderToCompact,
    subdivisionLevel,
    rigPreset: preset,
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
    shoulderX: Math.max(chest.torsoX * 1.04, bX(roles.upperArmL, 0)),
    hipOffsetX: Math.max(hip.torsoX * 0.45, bX(roles.thighL, 0)),
    chestW: chest.torsoX,
    waistW: waist.torsoX,
    hipW: hip.torsoX,
    torsoDepth: chest.hz,
    armRadius: Math.max(armR, 0.02 * H),
    legRadius: Math.max(legR, 0.03 * H),
    upperArmLen: limbLength(roles.upperArmL, roles.forearmL, roles.upperArmR, roles.forearmR, 0.16 * H),
    forearmLen: limbLength(roles.forearmL, roles.handL, roles.forearmR, roles.handR, 0.14 * H),
    thighLen: limbLength(roles.thighL, roles.shinL, roles.thighR, roles.shinR, 0.24 * H),
    shinLen: limbLength(roles.shinL, roles.footL, roles.shinR, roles.footR, 0.23 * H),
    rigBones,
    eyeHelpers,
    facePoints,
    cranium,
    waistRim: fast.waistRim,
  };
}

const bakeCache = new Map<string, Mpfb2BakedBody>();

export function computeMpfb2BakeCacheKey(
  config: CharacterConfig,
  statureOverride?: number,
  forceSubdivisionLevel?: 0 | 1
): string {
  const b = config.body;
  const h = config.head;
  const e = config.eyes;
  const m = config.mpfb2;
  const effectiveSub =
    forceSubdivisionLevel !== undefined ? forceSubdivisionLevel : m.subdivisionLevel;
  const statureKey = statureOverride !== undefined ? statureOverride.toFixed(4) : 'auto';
  const mhTargetsKey = config.mhpacks.enabled
    ? Object.entries(config.mhpacks.morphTargets)
        .filter(([, w]) => Math.abs(w) > 1e-4)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, w]) => `${k}:${w.toFixed(3)}`)
        .join(',')
    : '';
  return [
    getMpfb2AssetVersion(),
    getMhPacksAssetVersion(),
    b.gender, b.age, b.height, b.weight, b.musculature, b.muscleDefinition,
    b.bodyFat, b.build, b.headRatio, b.torsoLength, b.armLength, b.legLength,
    b.shoulderWidth, b.shoulderSlope, b.chestDepth, b.bustVolume,
    b.waistWidth, b.abdomenVolume, b.hipWidth, b.gluteVolume,
    b.thighThickness, b.calfThickness, b.armThickness,
    b.neckLength, b.neckWidth, b.neckDefinition,
    b.fingerLength, b.palmWidth, b.fingerThickness, b.handSize, b.footSize,
    b.torsoShape,
    h.headShape, h.faceWidth, h.faceHeight, h.faceDepth, h.foreheadWidth,
    h.jawWidth, h.jawAngle, h.chinWidth, h.chinLength, h.chinProjection,
    h.cheekbone, h.cheekFullness, h.browProminence, h.eyeSocketDepth, h.philtrum,
    h.noseSize, h.noseWidth, h.noseProjection, h.noseBridge,
    h.earStyle, h.earSize, h.earTilt, h.earForward,
    e.eyeScale, e.eyeSpacing, e.eyeHeight, e.eyeRoundness,
    e.mouthScale, e.mouthWidth, e.mouthHeight, e.lipFullness,
    e.expression, e.mouthStyle,
    m.ancestryAfrican, m.ancestryAsian, m.ancestryCaucasian,
    m.proportions, m.breastCupSize, m.breastFirmness,
    effectiveSub, m.rigPreset, m.facialMorphExpressions, m.asymmetry,
    m.asymmetry > 0.02 ? config.seed : 'sym',
    mhTargetsKey,
    computeCreatureHm08MorphSignature(config.creature),
    statureKey,
  ].join('|');
}

export function putBakedMpfb2BodyCache(
  config: CharacterConfig,
  baked: Mpfb2BakedBody,
  statureOverride?: number
): void {
  const key = computeMpfb2BakeCacheKey(config, statureOverride, baked.subdivisionLevel);
  if (bakeCache.size > 16) {
    const oldest = bakeCache.keys().next().value;
    if (oldest !== undefined) bakeCache.delete(oldest);
  }
  bakeCache.set(key, baked);
}

export function getBakedMpfb2Body(
  config: CharacterConfig,
  statureOverride?: number,
  options?: Mpfb2BakeOptions
): Mpfb2BakedBody {
  const key = computeMpfb2BakeCacheKey(config, statureOverride, options?.forceSubdivisionLevel);

  const cached = bakeCache.get(key);
  if (cached && !options?.precomputedSubdivision) return cached;
  if (bakeCache.size > 16) {
    const oldest = bakeCache.keys().next().value;
    if (oldest !== undefined) bakeCache.delete(oldest);
  }
  const baked = bakeMpfb2Body(config, statureOverride, options);
  bakeCache.set(key, baked);
  return baked;
}
