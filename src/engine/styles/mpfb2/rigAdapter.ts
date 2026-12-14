import * as THREE from 'three';
import { Mpfb2RigPreset } from '../../../types/character';
import { FINGERS } from '../../anatomy/fingers';
import { HumanoidRig, bindTwistBonesToParents } from '../../rigSystem';
import {
  Mpfb2BakedBody,
  Mpfb2ResolvedBoneSegment,
  Mpfb2RigDefinition,
  Mpfb2RigJointLocator,
  Mpfb2VertexGroups,
} from './types';

const WORLD_X = new THREE.Vector3(1, 0, 0);
const WORLD_Z = new THREE.Vector3(0, 0, 1);

interface CanonicalRoleBoneNames {
  spine: string;
  chest: string;
  neck: string;
  head: string;
  hipL: string;
  hipR: string;
  shoulderL: string;
  shoulderR: string;
  upperArmL: string;
  upperArmR: string;
  forearmL: string;
  forearmR: string;
  handL: string;
  handR: string;
  thighL: string;
  thighR: string;
  shinL: string;
  shinR: string;
  footL: string;
  footR: string;
  fingerBone: (digitIndex: number, segment: number, side: 'L' | 'R') => string;
}

const GAME_ENGINE_DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const MIXAMO_DIGITS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;

const RIG_ROLE_TABLE: Record<Mpfb2RigPreset, CanonicalRoleBoneNames> = {
  default: {
    spine: 'spine05',
    chest: 'spine01',
    neck: 'neck01',
    head: 'head',
    hipL: 'upperleg01.L',
    hipR: 'upperleg01.R',
    shoulderL: 'clavicle.L',
    shoulderR: 'clavicle.R',
    upperArmL: 'upperarm01.L',
    upperArmR: 'upperarm01.R',
    forearmL: 'lowerarm01.L',
    forearmR: 'lowerarm01.R',
    handL: 'wrist.L',
    handR: 'wrist.R',
    thighL: 'upperleg01.L',
    thighR: 'upperleg01.R',
    shinL: 'lowerleg01.L',
    shinR: 'lowerleg01.R',
    footL: 'foot.L',
    footR: 'foot.R',
    fingerBone: (d, s, side) => `finger${d + 1}-${s}.${side}`,
  },
  game_engine: {
    spine: 'spine_01',
    chest: 'spine_03',
    neck: 'neck_01',
    head: 'head',
    hipL: 'thigh_l',
    hipR: 'thigh_r',
    shoulderL: 'clavicle_l',
    shoulderR: 'clavicle_r',
    upperArmL: 'upperarm_l',
    upperArmR: 'upperarm_r',
    forearmL: 'lowerarm_l',
    forearmR: 'lowerarm_r',
    handL: 'hand_l',
    handR: 'hand_r',
    thighL: 'thigh_l',
    thighR: 'thigh_r',
    shinL: 'calf_l',
    shinR: 'calf_r',
    footL: 'foot_l',
    footR: 'foot_r',
    fingerBone: (d, s, side) => `${GAME_ENGINE_DIGITS[d]}_0${s}_${side.toLowerCase()}`,
  },
  game_engine_with_breast: {
    spine: 'spine_01',
    chest: 'spine_03',
    neck: 'neck_01',
    head: 'head',
    hipL: 'thigh_l',
    hipR: 'thigh_r',
    shoulderL: 'clavicle_l',
    shoulderR: 'clavicle_r',
    upperArmL: 'upperarm_l',
    upperArmR: 'upperarm_r',
    forearmL: 'lowerarm_l',
    forearmR: 'lowerarm_r',
    handL: 'hand_l',
    handR: 'hand_r',
    thighL: 'thigh_l',
    thighR: 'thigh_r',
    shinL: 'calf_l',
    shinR: 'calf_r',
    footL: 'foot_l',
    footR: 'foot_r',
    fingerBone: (d, s, side) => `${GAME_ENGINE_DIGITS[d]}_0${s}_${side.toLowerCase()}`,
  },
  mixamo: {
    spine: 'mixamorig:Spine',
    chest: 'mixamorig:Spine2',
    neck: 'mixamorig:Neck',
    head: 'mixamorig:Head',
    hipL: 'mixamorig:LeftUpLeg',
    hipR: 'mixamorig:RightUpLeg',
    shoulderL: 'mixamorig:LeftShoulder',
    shoulderR: 'mixamorig:RightShoulder',
    upperArmL: 'mixamorig:LeftArm',
    upperArmR: 'mixamorig:RightArm',
    forearmL: 'mixamorig:LeftForeArm',
    forearmR: 'mixamorig:RightForeArm',
    handL: 'mixamorig:LeftHand',
    handR: 'mixamorig:RightHand',
    thighL: 'mixamorig:LeftUpLeg',
    thighR: 'mixamorig:RightUpLeg',
    shinL: 'mixamorig:LeftLeg',
    shinR: 'mixamorig:RightLeg',
    footL: 'mixamorig:LeftFoot',
    footR: 'mixamorig:RightFoot',
    fingerBone: (d, s, side) =>
      `mixamorig:${side === 'L' ? 'Left' : 'Right'}Hand${MIXAMO_DIGITS[d]}${s}`,
  },
};

export function getRigRoleNames(preset: Mpfb2RigPreset): CanonicalRoleBoneNames {
  return RIG_ROLE_TABLE[preset];
}

function resolveJointLocator(
  locator: Mpfb2RigJointLocator,
  fullPositions: Float32Array,
  vertexGroups: Mpfb2VertexGroups
): [number, number, number] {
  if (locator.strategy === 'VERTEX' && locator.vertex_index !== undefined) {
    const o = locator.vertex_index * 3;
    if (o + 2 < fullPositions.length) {
      return [fullPositions[o], fullPositions[o + 1], fullPositions[o + 2]];
    }
  }
  const indices =
    locator.strategy === 'CUBE' && locator.cube_name
      ? vertexGroups[locator.cube_name]
      : locator.strategy === 'MEAN'
        ? locator.vertex_indices
        : undefined;
  if (indices && indices.length > 0) {
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const gi of indices) {
      const o = gi * 3;
      if (o + 2 >= fullPositions.length) continue;
      sx += fullPositions[o];
      sy += fullPositions[o + 1];
      sz += fullPositions[o + 2];
      count++;
    }
    if (count > 0) return [sx / count, sy / count, sz / count];
  }
  return [0, 0, 0];
}

/**
 * Evaluates every MPFB2 bone's [head, tail] positions directly on the morphed
 * `fullPositions` vertex buffer using MPFB2's CUBE, VERTEX, and MEAN strategies.
 */
export function resolveMpfb2RigBones(
  rigDef: Mpfb2RigDefinition,
  fullPositions: Float32Array,
  vertexGroups: Mpfb2VertexGroups
): Record<string, Mpfb2ResolvedBoneSegment> {
  const out: Record<string, Mpfb2ResolvedBoneSegment> = {};
  for (const [boneName, spec] of Object.entries(rigDef)) {
    out[boneName] = {
      head: resolveJointLocator(spec.head, fullPositions, vertexGroups),
      tail: resolveJointLocator(spec.tail, fullPositions, vertexGroups),
    };
  }
  return out;
}

function makeBoneBasisYDown(downDir: THREE.Vector3, xHint: THREE.Vector3 = WORLD_X): THREE.Quaternion {
  const yAxis = downDir.clone().normalize().negate();
  const zAxis = new THREE.Vector3().crossVectors(xHint, yAxis);
  if (zAxis.lengthSq() < 1e-6) {
    zAxis.crossVectors(WORLD_Z, yAxis);
  }
  zAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

function makeBoneBasisYUp(upDir: THREE.Vector3, zHint: THREE.Vector3 = WORLD_Z): THREE.Quaternion {
  const yAxis = upDir.clone().normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zHint);
  if (xAxis.lengthSq() < 1e-6) {
    xAxis.crossVectors(yAxis, WORLD_X);
  }
  xAxis.normalize();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

function makeHandBasis(downDir: THREE.Vector3, dorsalOut: THREE.Vector3): THREE.Quaternion {
  const yAxis = downDir.clone().normalize().negate();
  const zAxis = new THREE.Vector3().crossVectors(dorsalOut, yAxis);
  if (zAxis.lengthSq() < 1e-6) zAxis.crossVectors(WORLD_X, yAxis);
  zAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

/**
 * Places the canonical studio rig onto MPFB2's morphed joints for any supported
 * MPFB2 rig preset (`default`, `game_engine`, `game_engine_with_breast`, `mixamo`).
 */
export function placeMpfb2Rig(rig: HumanoidRig, baked: Mpfb2BakedBody): void {
  const roles = RIG_ROLE_TABLE[baked.rigPreset];
  const bones = baked.rigBones;
  const headVec = (name: string, fb: [number, number, number]): THREE.Vector3 => {
    const seg = bones[name];
    return seg ? new THREE.Vector3(...seg.head) : new THREE.Vector3(...fb);
  };
  const tailVec = (name: string, fb: [number, number, number]): THREE.Vector3 => {
    const seg = bones[name];
    return seg ? new THREE.Vector3(...seg.tail) : new THREE.Vector3(...fb);
  };

  const boneByName = new Map<string, THREE.Bone>(rig.skeleton.bones.map((b) => [b.name, b]));
  const source = new Map<THREE.Bone, THREE.Vector3>();
  const canonical = new Map<THREE.Bone, THREE.Vector3>();
  const sourceRotations = new Map<THREE.Bone, THREE.Quaternion>();
  rig.bindInverses.clear();
  rig.restPositions.clear();

  const leftHip = headVec(roles.hipL, [baked.hipOffsetX, baked.hipY, 0]);
  const rightHip = headVec(roles.hipR, [-baked.hipOffsetX, baked.hipY, 0]);
  const pelvis = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  const spinePos = headVec(roles.spine, [0, baked.hipY, pelvis.z]);
  const chestPos = headVec(roles.chest, [0, baked.shoulderY * 0.92, pelvis.z]);
  const neckPos = headVec(roles.neck, [0, baked.neckY, pelvis.z]);
  const headPos = headVec(roles.head, [0, baked.headBaseY, 0]);
  const headTip = tailVec(roles.head, [0, baked.height, 0]);

  source.set(rig.hips, pelvis);
  canonical.set(rig.hips, pelvis.clone());
  source.set(rig.spine, spinePos);
  canonical.set(rig.spine, spinePos.clone());
  source.set(rig.chest, chestPos);
  canonical.set(rig.chest, chestPos.clone());
  source.set(rig.neck, neckPos);
  canonical.set(rig.neck, neckPos.clone());
  source.set(rig.head, headPos);
  canonical.set(rig.head, headPos.clone());

  if (chestPos.distanceToSquared(spinePos) > 1e-8) {
    sourceRotations.set(rig.spine, makeBoneBasisYUp(chestPos.clone().sub(spinePos)));
  }
  if (neckPos.distanceToSquared(chestPos) > 1e-8) {
    sourceRotations.set(rig.chest, makeBoneBasisYUp(neckPos.clone().sub(chestPos)));
  }
  if (headPos.distanceToSquared(neckPos) > 1e-8) {
    sourceRotations.set(rig.neck, makeBoneBasisYUp(headPos.clone().sub(neckPos)));
  }
  if (headTip.distanceToSquared(headPos) > 1e-8) {
    sourceRotations.set(rig.head, makeBoneBasisYUp(headTip.clone().sub(headPos)));
  }

  const down = new THREE.Vector3(0, -1, 0);
  const fingerAxisStart = rig.allBones.length - rig.fingerAxes.length;

  for (const side of [-1, 1] as const) {
    const s = side > 0 ? 'L' : 'R';
    const shoulder = rig[`shoulder${s}` as 'shoulderL' | 'shoulderR'];
    const upper = rig[`upperArm${s}` as 'upperArmL' | 'upperArmR'];
    const fore = rig[`forearm${s}` as 'forearmL' | 'forearmR'];
    const hand = rig[`hand${s}` as 'handL' | 'handR'];
    const thigh = rig[`thigh${s}` as 'thighL' | 'thighR'];
    const shin = rig[`shin${s}` as 'shinL' | 'shinR'];
    const foot = rig[`foot${s}` as 'footL' | 'footR'];

    const shoulderSource = headVec(
      side > 0 ? roles.shoulderL : roles.shoulderR,
      [side * baked.shoulderX * 0.35, baked.shoulderY, 0]
    );
    const upperSource = headVec(
      side > 0 ? roles.upperArmL : roles.upperArmR,
      [side * baked.shoulderX, baked.shoulderY, 0]
    );
    const foreSource = headVec(
      side > 0 ? roles.forearmL : roles.forearmR,
      [side * baked.shoulderX, baked.elbowY, 0]
    );
    const handSource = headVec(
      side > 0 ? roles.handL : roles.handR,
      [side * baked.shoulderX, baked.wristY, 0]
    );
    const thighSource = headVec(
      side > 0 ? roles.thighL : roles.thighR,
      [side * baked.hipOffsetX, baked.hipY, 0]
    );
    const shinSource = headVec(
      side > 0 ? roles.shinL : roles.shinR,
      [side * baked.hipOffsetX, baked.kneeY, 0]
    );
    const footSource = headVec(
      side > 0 ? roles.footL : roles.footR,
      [side * baked.hipOffsetX, baked.ankleY, 0]
    );

    source.set(shoulder, shoulderSource);
    source.set(upper, upperSource);
    source.set(fore, foreSource);
    source.set(hand, handSource);
    source.set(thigh, thighSource);
    source.set(shin, shinSource);
    source.set(foot, footSource);

    const upperVec = foreSource.clone().sub(upperSource);
    const foreVec = handSource.clone().sub(foreSource);
    const thighVec = shinSource.clone().sub(thighSource);
    const shinVec = footSource.clone().sub(shinSource);

    const foreCanonical = upperSource.clone().addScaledVector(down, upperVec.length());
    const handCanonical = foreCanonical.clone().addScaledVector(down, foreVec.length());
    const shinCanonical = thighSource.clone().addScaledVector(down, thighVec.length());
    const footCanonical = shinCanonical.clone().addScaledVector(down, shinVec.length());

    canonical.set(shoulder, shoulderSource.clone());
    canonical.set(upper, upperSource.clone());
    canonical.set(fore, foreCanonical);
    canonical.set(hand, handCanonical);
    canonical.set(thigh, thighSource.clone());
    canonical.set(shin, shinCanonical);
    canonical.set(foot, footCanonical);

    const qUpper = makeBoneBasisYDown(upperVec, WORLD_X);
    const upperLocalX = WORLD_X.clone().applyQuaternion(qUpper);
    const qFore = makeBoneBasisYDown(foreVec, upperLocalX);
    sourceRotations.set(upper, qUpper);
    sourceRotations.set(fore, qFore);

    sourceRotations.set(thigh, makeBoneBasisYDown(thighVec, WORLD_X));
    sourceRotations.set(shin, makeBoneBasisYDown(shinVec, WORLD_X));
    sourceRotations.set(shoulder, new THREE.Quaternion());
    sourceRotations.set(foot, new THREE.Quaternion());

    const thumb01 = headVec(roles.fingerBone(0, 1, s), [handSource.x, handSource.y, handSource.z]);
    const index01 = headVec(roles.fingerBone(1, 1, s), [handSource.x, handSource.y, handSource.z]);
    const middle01 = headVec(roles.fingerBone(2, 1, s), [handSource.x, handSource.y - 0.05, handSource.z]);
    const pinky01 = headVec(roles.fingerBone(4, 1, s), [handSource.x, handSource.y - 0.05, handSource.z]);

    const handDown = middle01.clone().sub(handSource);
    const indexToPinky = pinky01.clone().sub(index01);
    const dorsalOut = new THREE.Vector3().crossVectors(handDown, indexToPinky);
    if (side < 0) dorsalOut.negate();
    const palmNormal = dorsalOut.clone().negate().normalize();

    const qHand =
      handDown.lengthSq() > 1e-8 && dorsalOut.lengthSq() > 1e-8
        ? makeHandBasis(handDown, dorsalOut.clone().multiplyScalar(side))
        : qFore.clone();
    const qHandInv = qHand.clone().invert();
    sourceRotations.set(hand, qHand);

    const palmCenter = index01.clone().add(pinky01).multiplyScalar(0.5).addScaledVector(palmNormal, 0.025);

    FINGERS.forEach((f, fi) => {
      for (let k = 1; k <= 3; k++) {
        const bone = boneByName.get(`${f.name}_0${k}_${s}`);
        if (!bone) continue;
        const mpfbFinger = roles.fingerBone(fi, k, s);
        const headPt = headVec(mpfbFinger, [handSource.x, handSource.y, handSource.z]);
        const nextPt =
          k < 3
            ? headVec(roles.fingerBone(fi, k + 1, s), [headPt.x, headPt.y - 0.02, headPt.z])
            : tailVec(mpfbFinger, [headPt.x, headPt.y - 0.02, headPt.z]);

        source.set(bone, headPt);
        const relCanonical = headPt.clone().sub(handSource).applyQuaternion(qHandInv);
        canonical.set(bone, handCanonical.clone().add(relCanonical));
        sourceRotations.set(bone, qHand.clone());

        const segDir = nextPt.clone().sub(headPt);
        let curlWorld: THREE.Vector3;
        if (fi === 0) {
          const thumbOppose = palmCenter.clone().sub(thumb01).normalize();
          curlWorld = new THREE.Vector3().crossVectors(segDir, thumbOppose);
        } else {
          curlWorld = new THREE.Vector3().crossVectors(segDir, palmNormal);
        }
        if (curlWorld.lengthSq() < 1e-8) {
          curlWorld.set(-1, 0, 0);
        } else {
          curlWorld.normalize();
        }
        const axisIndex = rig.allBones.indexOf(bone) - fingerAxisStart;
        if (axisIndex >= 0 && axisIndex < rig.fingerAxes.length) {
          rig.fingerAxes[axisIndex].copy(curlWorld.applyQuaternion(qHandInv).normalize());
        }
      }
    });
  }

  const footLSource = source.get(rig.footL)!;
  const footRSource = source.get(rig.footR)!;
  const footLCan = canonical.get(rig.footL)!;
  const footRCan = canonical.get(rig.footR)!;
  const groundLift = Math.max(
    0,
    (footLSource.y - footLCan.y + (footRSource.y - footRCan.y)) * 0.5
  );
  if (groundLift > 1e-5) {
    for (const pt of canonical.values()) {
      pt.y += groundLift;
    }
  }

  for (const bone of rig.allBones) {
    const parent = bone.parent instanceof THREE.Bone ? bone.parent : null;
    bone.quaternion.identity();
    const point = canonical.get(bone);
    if (!point) continue;
    const parentPoint = parent ? canonical.get(parent) : undefined;
    bone.position.copy(point).sub(parentPoint ?? new THREE.Vector3());
    rig.restPositions.set(bone, bone.position.clone());
  }

  bindTwistBonesToParents(rig, source, sourceRotations);
  const one = new THREE.Vector3(1, 1, 1);
  const bind = new THREE.Matrix4();
  rig.skeleton.bones.forEach((bone, index) => {
    const point = source.get(bone) ?? canonical.get(bone) ?? new THREE.Vector3();
    bind.compose(point, sourceRotations.get(bone) ?? new THREE.Quaternion(), one);
    const inverse = bind.clone().invert();
    rig.bindInverses.set(bone, inverse);
    rig.skeleton.boneInverses[index].copy(inverse);
  });
  rig.root.updateWorldMatrix(true, true);
}
