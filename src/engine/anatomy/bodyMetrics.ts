import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { CharacterConfig } from '../../types/character';
import { clamp } from '../../core/math';
import { resolveHeadHeightScale } from '../../core/headProfiles';

export interface BodyMetrics {
  totalHeight: number;
  hipY: number;
  torsoHeight: number;
  neckHeight: number;
  neckRadius: number;
  headRadius: number;
  chestW: number;
  waistW: number;
  hipW: number;
  torsoDepth: number;
  shoulderX: number;
  shoulderY: number;
  upperArmLen: number;
  forearmLen: number;
  armRadius: number;
  hipOffsetX: number;
  thighLen: number;
  shinLen: number;
  legRadius: number;
  footHeight: number;
  handSize: number;
  fingerLength: number;
  palmWidth: number;
  fingerThickness: number;
  voxel: boolean;
  footSize: number;
}

export interface BodyLandmarks {
  pelvisCenter: THREE.Vector3;
  waistCenter: THREE.Vector3;
  chestCenter: THREE.Vector3;
  neckBase: THREE.Vector3;
  headBase: THREE.Vector3;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  elbowL: THREE.Vector3;
  elbowR: THREE.Vector3;
  wristL: THREE.Vector3;
  wristR: THREE.Vector3;
  hipL: THREE.Vector3;
  hipR: THREE.Vector3;
  kneeL: THREE.Vector3;
  kneeR: THREE.Vector3;
  ankleL: THREE.Vector3;
  ankleR: THREE.Vector3;
}

/**
 * Centralized anatomical proportion solver with correlated bounds so extreme parameter
 * combinations (e.g. slim weight + high musculature + wide hips) stay structurally coherent
 * across ages, genders, and body types.
 */
export function computeBodyMetrics(config: CharacterConfig): BodyMetrics {
  const { body, footwear, artStyle } = config;
  const isVoxel = getStyleRules(artStyle).blocky;
  const isFem = body.gender === 'feminine';
  const isMasc = body.gender === 'masculine';

  const ageScale =
    body.age === 'child'
      ? 0.76
      : body.age === 'teen'
      ? 0.92
      : body.age === 'elder'
      ? 0.96
      : 1.0;

  const h = clamp(body.height, 0.72, 1.28) * ageScale;
  const styleBlocky = isVoxel ? 1.04 : 1.0;

  const footSize = clamp(0.95 * body.footSize * Math.sqrt(h), 0.55, 1.45);
  const footHeight =
    footwear.style === 'barefoot' || (!isVoxel && config.rig.showBaseMesh)
      ? 0.056 * footSize
      : 0.068 * footSize + 0.036 * footwear.soleHeight;

  // Stylized indie proportions: balanced leg-to-torso ratio that adapts by age
  const legRatio = body.age === 'child' ? 0.73 : 0.8;
  const legTotal = legRatio * h * clamp(body.legLength, 0.78, 1.24);
  const thighLen = legTotal * 0.52;
  const shinLen = legTotal * 0.48;
  const hipY = thighLen + shinLen + footHeight - 0.005;

  const torsoHeight = (body.age === 'child' ? 0.52 : 0.575) * h;
  const neckHeight = (isVoxel ? 0.036 : (isFem ? 0.079 : 0.072) * clamp(body.neckLength, 0.75, 1.4)) * h;

  const ageHeadMul = body.age === 'child' ? 1.15 : body.age === 'teen' ? 1.03 : 1.0;
  const baseHeadR =
    (isVoxel ? 0.198 : 0.188) *
    clamp(body.headRatio, 0.78, 1.32) *
    ageHeadMul;

  const weightMul = clamp(body.weight, 0.7, 1.35);
  const fat = clamp(body.bodyFat ?? 0.25, 0, 1);
  const weightTorso = Math.pow(weightMul, 0.72) * (1 + fat * 0.22);
  const weightLimb = Math.pow(weightMul, 0.62) * (1 + fat * 0.16);
  const buildNorm = clamp(body.build, 0, 1);
  const buildMul = 0.9 + buildNorm * 0.2;
  const musc = clamp(body.musculature, 0, 1);

  const shapeMul =
    body.torsoShape === 'athletic'
      ? { chest: 1.04, waist: 0.92, hip: 0.96, depth: 1.02 }
      : body.torsoShape === 'broad'
      ? { chest: 1.06, waist: 1.03, hip: 1.02, depth: 1.05 }
      : body.torsoShape === 'pear'
      ? { chest: 0.94, waist: 0.92, hip: 1.06, depth: 0.98 }
      : body.torsoShape === 'compact'
      ? { chest: 1.01, waist: 1.03, hip: 1.02, depth: 1.03 }
      : { chest: 1.0, waist: 0.97, hip: 1.0, depth: 1.0 };

  const genderChest = isMasc ? 1.06 : isFem ? 0.91 : 0.99;
  const genderWaist = isFem ? 0.86 : isMasc ? 0.98 : 0.93;
  const genderHip = isFem ? 1.05 : isMasc ? 0.92 : 0.98;

  const chestW =
    0.19 *
    clamp(body.shoulderWidth, 0.78, 1.24) *
    weightTorso *
    buildMul *
    genderChest *
    shapeMul.chest *
    styleBlocky;

  // Correlated bounds: waist cannot exceed chest or collapse unrealistically thin
  const rawWaistW =
    0.146 *
    weightTorso *
    buildMul *
    genderWaist *
    shapeMul.waist *
    (1 - musc * 0.1) *
    (1 + fat * 0.42);
  // Lean+muscular gets a tight V-taper waist; only clearly plus-size builds may let
  // the belly exceed the chest (keeps slim bodies anatomically correlated).
  const waistW = clamp(rawWaistW, chestW * 0.62, chestW * (0.94 + Math.max(0, fat - 0.45) * 0.6));

  const rawHipW =
    0.174 *
    clamp(body.hipWidth, 0.8, 1.24) *
    weightTorso *
    buildMul *
    genderHip *
    shapeMul.hip *
    styleBlocky;
  const hipW = clamp(rawHipW, waistW * 1.04, Math.max(chestW * 1.24, waistW * 1.38));

  const torsoDepth = clamp(
    0.118 * weightTorso * buildMul * shapeMul.depth * (isFem ? 0.96 : 1.0) * (1 + fat * 0.3),
    0.075,
    chestW * (0.88 + fat * 0.3)
  );

  // Gracefully proportioned neck tied to both head radius and shoulder width
  const neckRadius = clamp(
    baseHeadR * (isFem ? 0.275 : isMasc ? 0.325 : 0.3) * Math.sqrt(weightMul) * (isVoxel ? 1 : clamp(body.neckWidth, 0.75, 1.3)),
    chestW * 0.22,
    chestW * 0.44
  );

  const armTotal = 0.545 * h * clamp(body.armLength, 0.8, 1.24);
  const upperArmLen = armTotal * 0.52;
  const forearmLen = armTotal * 0.48;

  const genderArm = isFem ? 0.86 : isMasc ? 1.02 : 0.94;
  const armRadius = clamp(
    (0.045 + musc * 0.016 + fat * 0.012) * weightLimb * buildMul * genderArm,
    0.028,
    torsoDepth * 0.6
  );

  const genderLeg = isFem ? 0.95 : isMasc ? 0.99 : 0.96;
  const legRadius = clamp(
    (0.064 + musc * 0.015 + fat * 0.016) * weightLimb * buildMul * genderLeg,
    0.042,
    hipW * 0.5
  );

  // Seat upper-arm pivot cleanly inside the sloping deltoid yoke (avoids boxy shelf)
  const shoulderX = isVoxel
    ? chestW * 0.98 + armRadius * 0.92
    : chestW * 0.81 + armRadius * 0.14;

  // Match rigSystem shoulder height: spine(0.26) + chest(0.50) + armAttach(0.065) = 0.825 * torsoHeight
  const shoulderY = hipY + torsoHeight * 0.825;

  // Guarantee non-interpenetrating thighs & natural stance spacing in HQ mode
  const minHipOffsetX = isVoxel ? legRadius * 0.98 : legRadius * 1.13;
  const hipOffsetX = Math.max(minHipOffsetX, hipW * 0.5);

  return {
    voxel: isVoxel,
    palmWidth: body.palmWidth,
    fingerThickness: body.fingerThickness,
    fingerLength: clamp(body.fingerLength, 0.78, 1.28),
    totalHeight: hipY + torsoHeight + neckHeight + baseHeadR * (isVoxel ? 2 : 2 * resolveHeadHeightScale(config.head) - 0.04),
    hipY,
    torsoHeight,
    neckHeight,
    neckRadius,
    headRadius: baseHeadR,
    chestW,
    waistW,
    hipW,
    torsoDepth,
    shoulderX,
    shoulderY,
    upperArmLen,
    forearmLen,
    armRadius,
    hipOffsetX,
    thighLen,
    shinLen,
    legRadius,
    footHeight,
    handSize: clamp(
      0.078 * body.handSize * Math.sqrt(h) * (isFem ? 0.9 : 1.0),
      0.048,
      0.12
    ),
    footSize,
  };
}

/**
 * Computes canonical rest-pose 3D anatomical landmarks in `rig.root` local space.
 * All procedural body, garment, and rig modules read from this shared source of truth.
 */
export function computeBodyLandmarks(m: BodyMetrics): BodyLandmarks {
  const hipSocketY = m.hipY - 0.01;
  const kneeY = hipSocketY - m.thighLen;
  const ankleY = kneeY - m.shinLen;
  const elbowY = m.shoulderY - m.upperArmLen;
  const wristY = elbowY - m.forearmLen;

  return {
    pelvisCenter: new THREE.Vector3(0, m.hipY, 0),
    waistCenter: new THREE.Vector3(0, m.hipY + m.torsoHeight * 0.4, 0),
    chestCenter: new THREE.Vector3(0, m.hipY + m.torsoHeight * 0.72, 0),
    neckBase: new THREE.Vector3(0, m.hipY + m.torsoHeight, 0),
    headBase: new THREE.Vector3(0, m.hipY + m.torsoHeight + m.neckHeight, 0),
    shoulderL: new THREE.Vector3(m.shoulderX, m.shoulderY, 0),
    shoulderR: new THREE.Vector3(-m.shoulderX, m.shoulderY, 0),
    elbowL: new THREE.Vector3(m.shoulderX, elbowY, 0),
    elbowR: new THREE.Vector3(-m.shoulderX, elbowY, 0),
    wristL: new THREE.Vector3(m.shoulderX, wristY, 0),
    wristR: new THREE.Vector3(-m.shoulderX, wristY, 0),
    hipL: new THREE.Vector3(m.hipOffsetX, hipSocketY, 0),
    hipR: new THREE.Vector3(-m.hipOffsetX, hipSocketY, 0),
    kneeL: new THREE.Vector3(m.hipOffsetX, kneeY, 0),
    kneeR: new THREE.Vector3(-m.hipOffsetX, kneeY, 0),
    ankleL: new THREE.Vector3(m.hipOffsetX, ankleY, 0),
    ankleR: new THREE.Vector3(-m.hipOffsetX, ankleY, 0),
  };
}
