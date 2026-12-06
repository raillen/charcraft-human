import * as THREE from 'three';
import { ArtStyleId } from '../../types/character';
import { LoftRing, createLoftGeometry, getRadialSegments } from '../geometryHelpers';

/**
 * Bone index order matching HumanoidRig.allBones in src/engine/rigSystem.ts.
 */
export const BONE_INDEX = {
  hips: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  shoulderL: 5,
  upperArmL: 6,
  forearmL: 7,
  handL: 8,
  shoulderR: 9,
  upperArmR: 10,
  forearmR: 11,
  handR: 12,
  thighL: 13,
  shinL: 14,
  footL: 15,
  thighR: 16,
  shinR: 17,
  footR: 18,
} as const;

export interface SkinWeightSample {
  indices: [number, number, number, number];
  weights: [number, number, number, number];
}

/**
 * Computes normalized linear-blend skinning weights for a single 2-segment limb (e.g. UpperArm/Forearm
 * or Thigh/Shin) with an optional gentle proximal socket blend (e.g. Hips at the top of a thigh).
 *
 * `y` is in rig.root rest-pose space, running downward from proximal socket (`socketY`)
 * through the mid-limb joint (`jointY`) to the distal end.
 */
export function computeLimbSkinWeight(params: {
  y: number;
  jointY: number;
  jointBlendHalf: number;
  upperBoneIdx: number;
  lowerBoneIdx: number;
  socketBoneIdx?: number;
  socketY?: number;
  socketBlendSpan?: number;
  socketMaxWeight?: number;
}): SkinWeightSample {
  const {
    y,
    jointY,
    jointBlendHalf,
    upperBoneIdx,
    lowerBoneIdx,
    socketBoneIdx,
    socketY,
    socketBlendSpan = 0.05,
    socketMaxWeight = 0.0,
  } = params;

  // Lower segment weight increases smoothly as y descends past jointY (from top of joint to bottom)
  const lowerT = THREE.MathUtils.smoothstep(
    jointY - y,
    -jointBlendHalf,
    jointBlendHalf
  );
  let wLower = lowerT;
  let wUpper = 1 - lowerT;
  let wSocket = 0;

  if (
    socketBoneIdx !== undefined &&
    socketY !== undefined &&
    socketMaxWeight > 0 &&
    socketBlendSpan > 0 &&
    y > jointY + jointBlendHalf
  ) {
    const sT = THREE.MathUtils.smoothstep(
      y,
      socketY - socketBlendSpan,
      socketY + socketBlendSpan * 0.45
    );
    wSocket = sT * socketMaxWeight;
    const rem = 1 - wSocket;
    wUpper *= rem;
    wLower *= rem;
  }

  // Strictly normalize so sum === 1.0
  const sum = wUpper + wLower + wSocket || 1;
  wUpper /= sum;
  wLower /= sum;
  wSocket /= sum;

  if (wSocket > 1e-4 && socketBoneIdx !== undefined) {
    return {
      indices: [upperBoneIdx, lowerBoneIdx, socketBoneIdx, 0],
      weights: [wUpper, wLower, wSocket, 0],
    };
  }
  return {
    indices: [upperBoneIdx, lowerBoneIdx, 0, 0],
    weights: [wUpper, wLower, 0, 0],
  };
}

/**
 * Attaches normalized `skinIndex` and `skinWeight` BufferAttributes to a limb BufferGeometry
 * built in `rig.root` rest-pose coordinates.
 */
export function applyLimbSkinWeights(
  geo: THREE.BufferGeometry,
  params: {
    jointY: number;
    jointBlendHalf: number;
    upperBoneIdx: number;
    lowerBoneIdx: number;
    socketBoneIdx?: number;
    socketY?: number;
    socketBlendSpan?: number;
    socketMaxWeight?: number;
  }
): void {
  const pos = geo.attributes.position;
  const skinIndices = new Uint16Array(pos.count * 4);
  const skinWeights = new Float32Array(pos.count * 4);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const sample = computeLimbSkinWeight({
      ...params,
      y,
    });
    const base = i * 4;
    skinIndices[base] = sample.indices[0];
    skinIndices[base + 1] = sample.indices[1];
    skinIndices[base + 2] = sample.indices[2];
    skinIndices[base + 3] = sample.indices[3];
    skinWeights[base] = sample.weights[0];
    skinWeights[base + 1] = sample.weights[1];
    skinWeights[base + 2] = sample.weights[2];
    skinWeights[base + 3] = sample.weights[3];
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/**
 * Builds a single continuous sculpted anatomical arm (shoulder deltoid -> biceps ->
 * articulated 3-loop elbow -> sculpted forearm -> elliptical wrist) in `rig.root` rest-pose space,
 * pre-weighted for `UpperArm` and `Forearm` bones. Zero elbow seam cut!
 */
export function createContinuousArmGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  side: -1 | 1;
  shoulderX: number;
  shoulderY: number;
  upperArmLen: number;
  forearmLen: number;
  armRadius: number;
  musculature: number;
  bodyFat?: number;
  isSleeve?: boolean;
  sleevePad?: number;
  forearmFraction?: number;
  surfaceSegments?: number;
}): THREE.BufferGeometry {
  const {
    style,
    polyDensity,
    side,
    shoulderX,
    shoulderY,
    upperArmLen,
    forearmLen,
    armRadius,
    musculature,
    bodyFat = 0.25,
    isSleeve = false,
    sleevePad = 0,
    forearmFraction = 1.0,
    surfaceSegments,
  } = params;

  const pad = isSleeve ? sleevePad : 0;
  const fat = THREE.MathUtils.clamp(bodyFat, 0, 1);
  const fatSoft = fat * armRadius * 0.18;
  const xOff = side * shoulderX;
  const elbowY = shoulderY - upperArmLen;
  const endY = elbowY - forearmLen * forearmFraction;

  // Muscular arms get a pronounced deltoid/biceps peak; plus-size arms are uniformly
  // soft with a reduced peak-to-wrist contrast (no tube look).
  const deltoidR = armRadius * (1.06 + musculature * 0.2) + pad + fatSoft;
  const bicepR = armRadius * (0.98 + musculature * 0.18) + pad + fatSoft;
  const elbowR = armRadius * (isSleeve ? 0.9 : 0.82) + pad * 0.92 + fatSoft * 0.8;
  const foreTopR = armRadius * (isSleeve ? 0.87 : 0.82) + pad * 0.86 + fatSoft * 0.7;
  const foreMidR = armRadius * (isSleeve ? 0.82 : 0.76) + pad * 0.78 + fatSoft * 0.6;
  const wristR = armRadius * (isSleeve ? 0.74 : 0.62) + pad * 0.64 + fatSoft * 0.35;

  const capH = deltoidR * 0.76;
  const elbowBand = Math.min(upperArmLen, forearmLen) * 0.12;
  const rings: LoftRing[] = [];

  // Distal end (wrist or sleeve cuff)
  if (!isSleeve && surfaceSegments === undefined) {
    // Soft tucked wrist end inside the palm socket
    rings.push(
      { y: endY - wristR * 0.42, rx: wristR * 0.48, rz: wristR * 0.44, xOffset: xOff, squareness: 0.05 },
      { y: endY - wristR * 0.12, rx: wristR * 0.92, rz: wristR * 0.84, xOffset: xOff, squareness: 0.1 }
    );
  }
  rings.push({
    y: endY,
    rx: wristR,
    rz: wristR * (isSleeve ? 0.96 : 0.88),
    xOffset: xOff,
    squareness: 0.1,
  });

  // Forearm taper (anatomical brachioradialis fullness toward upper forearm)
  const foreLenActual = elbowY - endY;
  if (foreLenActual > elbowBand * 1.4) {
    rings.push(
      {
        y: endY + foreLenActual * 0.34,
        rx: THREE.MathUtils.lerp(wristR, foreMidR, 0.48),
        rz: THREE.MathUtils.lerp(wristR * 0.9, foreMidR * 0.96, 0.48),
        xOffset: xOff,
        zOffset: armRadius * 0.02,
        squareness: 0.1,
      },
      {
        y: endY + foreLenActual * 0.64,
        rx: foreTopR,
        rz: foreTopR * 0.98,
        xOffset: xOff,
        zOffset: armRadius * 0.09,
        squareness: 0.1,
      }
    );
  }

  // Dedicated 3-loop elbow articulation zone (prevents volume collapse during 80°–110° flex)
  if (foreLenActual > elbowBand * 0.75) {
    rings.push({
      y: elbowY - elbowBand,
      rx: elbowR * 0.99,
      rz: elbowR * 0.99,
      xOffset: xOff,
      zOffset: 0.001,
      squareness: 0.08,
    });
  }
  rings.push(
    {
      y: elbowY,
      rx: elbowR * 0.97,
      rz: elbowR * 1.02,
      xOffset: xOff,
      zOffset: -armRadius * 0.075,
      squareness: 0.06,
    },
    {
      y: elbowY + elbowBand,
      rx: elbowR * 1.02,
      rz: elbowR * 1.03,
      xOffset: xOff,
      zOffset: 0.001,
      squareness: 0.08,
    }
  );

  // Upper arm biceps (anterior) / triceps (posterior) shaft with muscle definition.
  rings.push(
    {
      y: elbowY + upperArmLen * 0.46,
      rx: bicepR,
      rz: bicepR * (1.04 + musculature * (1 - fat) * 0.1),
      xOffset: xOff,
      zOffset: armRadius * 0.03,
      frontBulge: musculature * (1 - fat) * armRadius * 0.12,
      backIndent: -musculature * (1 - fat) * armRadius * 0.08,
      squareness: 0.1,
    },
    {
      y: shoulderY - upperArmLen * 0.16,
      rx: deltoidR * 0.95,
      rz: deltoidR * 0.98,
      xOffset: xOff - side * deltoidR * 0.04,
      zOffset: 0.001,
      squareness: 0.08,
    },
    // Rounded deltoid shoulder dome (tucks smoothly inward toward the trapezius!)
    {
      y: shoulderY + capH * 0.06,
      rx: deltoidR * 0.91,
      rz: deltoidR * 0.93,
      xOffset: xOff - side * deltoidR * 0.12,
      squareness: 0.04,
    },
    {
      y: shoulderY + capH * 0.4,
      rx: deltoidR * 0.72,
      rz: deltoidR * 0.74,
      xOffset: xOff - side * deltoidR * 0.24,
      squareness: 0.02,
    },
    {
      y: shoulderY + capH * 0.72,
      rx: deltoidR * 0.36,
      rz: deltoidR * 0.38,
      xOffset: xOff - side * deltoidR * 0.32,
      squareness: 0.0,
    }
  );

  if (surfaceSegments !== undefined) rings.splice(-3);
  const segs = surfaceSegments ?? getRadialSegments(style, polyDensity, 14);
  const geo = createLoftGeometry(rings, segs, surfaceSegments === undefined && !isSleeve, surfaceSegments === undefined, {
    axialSubdivisions: 1,
    smoothProfile: true,
    smoothUvSeam: true,
  });

  applyLimbSkinWeights(geo, {
    jointY: elbowY,
    jointBlendHalf: surfaceSegments === undefined
      ? Math.max(0.032, elbowBand * 1.35)
      : Math.max(0.042, elbowBand * 1.67, armRadius * 1.22),
    upperBoneIdx: side > 0 ? BONE_INDEX.upperArmL : BONE_INDEX.upperArmR,
    lowerBoneIdx: side > 0 ? BONE_INDEX.forearmL : BONE_INDEX.forearmR,
  });

  return geo;
}

/**
 * Builds a single continuous sculpted anatomical leg (hip socket -> quadriceps/hamstring ->
 * articulated 3-loop knee -> gastrocnemius calf -> slender ankle) in `rig.root` rest-pose space,
 * pre-weighted for `Thigh` and `Shin` (with subtle proximal `Hips` socket blend). Zero knee seam cut!
 */
export function createContinuousLegGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  side: -1 | 1;
  hipOffsetX: number;
  hipY: number;
  thighLen: number;
  shinLen: number;
  legRadius: number;
  musculature?: number;
  bodyFat?: number;
  isTrouser?: boolean;
  trouserPad?: number;
  isBaggy?: boolean;
  isJoggers?: boolean;
  shinFraction?: number;
  surfaceSegments?: number;
}): THREE.BufferGeometry {
  const {
    style,
    polyDensity,
    side,
    hipOffsetX,
    hipY,
    thighLen,
    shinLen,
    legRadius,
    musculature = 0.4,
    bodyFat = 0.25,
    isTrouser = false,
    trouserPad = 0,
    isBaggy = false,
    isJoggers = false,
    shinFraction = 1.0,
    surfaceSegments,
  } = params;

  const pad = isTrouser ? trouserPad : 0;
  const fat = THREE.MathUtils.clamp(bodyFat, 0, 1);
  const musc = THREE.MathUtils.clamp(musculature, 0, 1);
  const fatSoft = fat * legRadius * 0.16;
  const xOff = side * hipOffsetX;
  const socketY = hipY - 0.01;
  const kneeY = socketY - thighLen;
  const endY = kneeY - shinLen * shinFraction;

  const upperThighR = legRadius * (isTrouser ? 1.08 : 1.09) + pad + fatSoft;
  const midThighR = legRadius * (isBaggy ? 1.04 : isTrouser ? 0.97 : 0.96) + pad * 0.96 + fatSoft * 0.9;
  const kneeR = legRadius * (isBaggy ? 0.95 : isTrouser ? 0.87 : 0.78) + pad * 0.9 + fatSoft * 0.6;
  const calfR = legRadius * (isBaggy ? 0.94 : isTrouser ? 0.86 : 0.81 + musc * (1 - fat) * 0.08) + pad * 0.84 + fatSoft * 0.6;
  const ankleR =
    legRadius *
      (isTrouser ? (isJoggers ? 0.7 : 0.78) : 0.56) +
    pad * (isJoggers ? 0.6 : 0.68);

  const kneeBand = Math.min(thighLen, shinLen) * 0.125;
  const capH = upperThighR * 0.68;
  const rings: LoftRing[] = [];

  // Distal ankle / trouser hem
  if (!isTrouser && surfaceSegments === undefined) {
    rings.push(
      { y: endY - ankleR * 0.35, rx: ankleR * 0.62, rz: ankleR * 0.64, xOffset: xOff, squareness: 0.04 }
    );
  }
  rings.push({
    y: endY,
    rx: ankleR,
    rz: ankleR * 1.04,
    xOffset: xOff,
    squareness: 0.08,
  });

  const shinActual = kneeY - endY;
  if (shinActual > kneeBand * 1.5) {
    // Lower shin slim taper above ankle
    rings.push({
      y: endY + shinActual * 0.24,
      rx: THREE.MathUtils.lerp(ankleR, calfR, 0.36),
      rz: THREE.MathUtils.lerp(ankleR, calfR * 1.04, 0.38),
      xOffset: xOff,
      zOffset: -legRadius * 0.03,
      squareness: 0.08,
    });
    // Sculpted gastrocnemius calf belly (posterior swell grows with musculature).
    rings.push({
      y: endY + shinActual * 0.58,
      rx: calfR,
      rz: calfR * (isTrouser ? 1.04 : 1.08 + musc * (1 - fat) * 0.1),
      xOffset: xOff,
      zOffset: isTrouser ? -legRadius * 0.04 : -legRadius * (0.09 + musc * (1 - fat) * 0.06),
      squareness: 0.1,
    });
  }

  // Dedicated 3-loop knee articulation zone (clean flexion up to 110° without pinching)
  if (shinActual > kneeBand * 0.8) {
    rings.push({
      y: kneeY - kneeBand,
      rx: kneeR * 0.99,
      rz: kneeR * 1.01,
      xOffset: xOff,
      zOffset: 0.002,
      squareness: 0.08,
    });
  }
  rings.push(
    {
      y: kneeY,
      rx: kneeR * 0.97,
      rz: kneeR * 1.03,
      xOffset: xOff,
      zOffset: legRadius * 0.12,
      frontBulge: isTrouser ? 0 : legRadius * 0.075,
      squareness: 0.07,
    },
    {
      y: kneeY + kneeBand,
      rx: kneeR * 1.02,
      rz: kneeR * 1.04,
      xOffset: xOff,
      zOffset: 0.004,
      squareness: 0.09,
    }
  );

  // Thigh shaft with quadriceps anterior fullness (muscle) and soft fat volume.
  rings.push(
    {
      y: kneeY + thighLen * 0.44,
      rx: midThighR,
      rz: midThighR * (1.05 + musc * (1 - fat) * 0.08),
      xOffset: xOff,
      zOffset: legRadius * 0.04,
      frontBulge: musc * (1 - fat) * legRadius * 0.12,
      squareness: 0.11,
    },
    {
      y: socketY - thighLen * 0.14,
      rx: upperThighR,
      rz: upperThighR * 1.04,
      xOffset: xOff,
      zOffset: 0.002,
      squareness: 0.1,
    },
    // Rounded hip-socket dome blending seamlessly into pelvis
    {
      y: socketY + capH * 0.15,
      rx: upperThighR * 0.96,
      rz: upperThighR * 0.98,
      xOffset: xOff - side * upperThighR * 0.06,
      squareness: 0.06,
    },
    {
      y: socketY + capH * 0.56,
      rx: upperThighR * 0.72,
      rz: upperThighR * 0.74,
      xOffset: xOff - side * upperThighR * 0.16,
      squareness: 0.02,
    },
    {
      y: socketY + capH * 0.88,
      rx: upperThighR * 0.36,
      rz: upperThighR * 0.38,
      xOffset: xOff - side * upperThighR * 0.24,
      squareness: 0.0,
    }
  );

  if (surfaceSegments !== undefined) rings.splice(-3);
  const segs = surfaceSegments ?? getRadialSegments(style, polyDensity, 14);
  const geo = createLoftGeometry(rings, segs, surfaceSegments === undefined && !isTrouser, surfaceSegments === undefined, {
    axialSubdivisions: 1,
    smoothProfile: true,
    smoothUvSeam: true,
  });

  applyLimbSkinWeights(geo, {
    jointY: kneeY,
    jointBlendHalf: Math.max(0.04, kneeBand * 1.4),
    upperBoneIdx: side > 0 ? BONE_INDEX.thighL : BONE_INDEX.thighR,
    lowerBoneIdx: side > 0 ? BONE_INDEX.shinL : BONE_INDEX.shinR,
    socketBoneIdx: BONE_INDEX.hips,
    socketY,
    socketBlendSpan: capH * 1.1,
    socketMaxWeight: 0.82,
  });

  return geo;
}

/**
 * Validates that a skinned BufferGeometry has well-formed, finite, non-negative,
 * normalized skin weights and in-bounds bone indices.
 */
export function validateSkinAttributes(
  geo: THREE.BufferGeometry,
  boneCount: number
): { valid: boolean; reason?: string } {
  const pos = geo.attributes.position;
  const sIdx = geo.attributes.skinIndex;
  const sWgt = geo.attributes.skinWeight;
  if (!pos || !sIdx || !sWgt) {
    return { valid: false, reason: 'Missing position, skinIndex, or skinWeight attribute' };
  }
  if (sIdx.count !== pos.count || sWgt.count !== pos.count) {
    return { valid: false, reason: 'Skin attribute vertex count mismatch' };
  }
  for (let i = 0; i < pos.count; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const idx = sIdx.getComponent(i, k);
      const w = sWgt.getComponent(i, k);
      if (!Number.isFinite(w) || w < -1e-6) {
        return { valid: false, reason: `Invalid skinWeight ${w} at vertex ${i}` };
      }
      if (w > 1e-6 && (!Number.isInteger(idx) || idx < 0 || idx >= boneCount)) {
        return { valid: false, reason: `Out-of-bounds skinIndex ${idx} at vertex ${i}` };
      }
      sum += w;
    }
    if (Math.abs(sum - 1.0) > 1e-3) {
      return { valid: false, reason: `Unnormalized skinWeight sum ${sum} at vertex ${i}` };
    }
  }
  return { valid: true };
}
