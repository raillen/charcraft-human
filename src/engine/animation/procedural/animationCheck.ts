import * as THREE from 'three';
import type {
  AnimationCheckRegion,
  AnimationCheckState,
  PostureType,
  RigIkTelemetry,
} from '../../../types/character';
import type { BodyMetrics } from '../../anatomy/bodyMetrics';
import {
  adaptIkTargetToBody,
  measureTorsoUpperLimbValidation,
} from '../../anatomy/bodyCollisionPhysics';
import type { HumanoidRig } from '../../rigSystem';
import { applyBendySpine, createBendySpineInput } from './bendyRibbon';
import {
  applyClavicleFollow,
  applyHeadLookAt,
  applyWorldFootOrientation,
  computeAnatomicalArmPole,
  computeAnatomicalLegPole,
  extractRigRestMetrics,
  solveTwoBoneIK,
} from './ikSolver';
import { DEFAULT_PROCEDURAL_IK_SETTINGS, ProceduralIkSettings } from './types';

export interface AnimationCheckRegionMeta {
  id: AnimationCheckRegion;
  label: string;
  shortLabel: string;
  description: string;
}

export const ANIMATION_CHECK_REGIONS: readonly AnimationCheckRegionMeta[] = [
  {
    id: 'headNeck',
    label: 'Cabeça / Pescoço',
    shortLabel: 'Cabeça',
    description: 'Rotação Look-At (yaw, pitch e roll) distribuída entre pescoço e cabeça.',
  },
  {
    id: 'torso',
    label: 'Tronco / Coluna',
    shortLabel: 'Coluna',
    description: 'Curva orgânica Bendy Bones (flexão, inclinação lateral e torção).',
  },
  {
    id: 'arms',
    label: 'Braços (Ombro + Cotovelo)',
    shortLabel: 'Braços',
    description: '2-Bone IK de alcance circular com auto-clavícula e plano de dobra do cotovelo.',
  },
  {
    id: 'hands',
    label: 'Mãos / Dedos',
    shortLabel: 'Mãos',
    description: 'Fechamento e abertura alternada dos 5 dedos ao longo dos eixos anatômicos.',
  },
  {
    id: 'legs',
    label: 'Pernas (Quadril + Joelho)',
    shortLabel: 'Pernas',
    description: '2-Bone IK das pernas com agachamento controlado e elevação alternada do joelho.',
  },
  {
    id: 'feet',
    label: 'Pés (Tornozelo)',
    shortLabel: 'Pés',
    description: 'Orientação mundial do tornozelo (calcanhar, ponta do pé e rolagem lateral).',
  },
] as const;

const TAU = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;

export function hasAnyCheckedRegion(regions: Record<AnimationCheckRegion, boolean>): boolean {
  return (
    regions.headNeck ||
    regions.torso ||
    regions.arms ||
    regions.hands ||
    regions.legs ||
    regions.feet
  );
}

/**
 * Evaluates a dedicated biomechanical IK calibration loop ONLY on the selected body regions,
 * keeping all unselected regions cleanly in their canonical rest pose so the user can inspect
 * one region at a time or any multi-region combination simultaneously.
 *
 * Returns `[gripL, gripR]` so `rigSystem` applies finger motion cleanly.
 */
export function evaluateAnimationCheckCalibration(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  time: number,
  posture: PostureType,
  extraArmOutward: number,
  settings: Partial<ProceduralIkSettings>,
  regions: Record<AnimationCheckRegion, boolean>
): [number, number] {
  const cfg: ProceduralIkSettings = {
    ikEnabled: settings.ikEnabled ?? DEFAULT_PROCEDURAL_IK_SETTINGS.ikEnabled,
    footLocking: settings.footLocking ?? DEFAULT_PROCEDURAL_IK_SETTINGS.footLocking,
    bendyStrength: THREE.MathUtils.clamp(
      settings.bendyStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.bendyStrength,
      0,
      1
    ),
    lookAtStrength: THREE.MathUtils.clamp(
      settings.lookAtStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.lookAtStrength,
      0,
      1
    ),
    collisionEnabled: settings.collisionEnabled ?? DEFAULT_PROCEDURAL_IK_SETTINGS.collisionEnabled,
    collisionMargin: settings.collisionMargin ?? DEFAULT_PROCEDURAL_IK_SETTINGS.collisionMargin,
    includeClothing: settings.includeClothing ?? DEFAULT_PROCEDURAL_IK_SETTINGS.includeClothing,
  };

  for (const bone of rig.allBones) {
    bone.quaternion.identity();
    const restPos = rig.restPositions.get(bone);
    if (restPos) bone.position.copy(restPos);
  }
  const restHipsPos = rig.restPositions.get(rig.hips);
  rig.hips.position.set(restHipsPos?.x ?? 0, restHipsPos?.y ?? metrics.hipY, restHipsPos?.z ?? 0);

  const rest = extractRigRestMetrics(rig);
  const leg = rest.legLength;
  const arm = rest.armLength;
  const hipX = rest.hipOffsetX;
  const ankleY = rest.ankleRestY;
  const ankleZ = rest.ankleRestZ;

  // Smooth 3.2s calibration cycle
  const cycle = ((time / 3.2) % 1 + 1) % 1;
  const phase = cycle * TAU;

  // 1. Torso / Spine (Bendy Ribbon calibration)
  const spineInput = createBendySpineInput(
    regions.torso ? posture : 'upright',
    regions.torso ? Math.max(0.5, cfg.bendyStrength) : 0
  );
  if (regions.torso) {
    spineInput.chestPitch = Math.sin(phase) * 0.24;
    spineInput.chestYaw = Math.sin(phase * 0.5) * 0.34;
    spineInput.chestRoll = Math.cos(phase) * 0.16;
    spineInput.pelvisYaw = -Math.sin(phase * 0.5) * 0.1;
    spineInput.wavePhase = phase;
    spineInput.waveAmpPitch = 0.05;
    spineInput.waveAmpRoll = 0.04;
  }

  // 2. Legs (2-Bone IK squat + alternating knee lift)
  let hipDrop = 0;
  const footLTarget = new THREE.Vector3(hipX, ankleY, ankleZ);
  const footRTarget = new THREE.Vector3(-hipX, ankleY, ankleZ);
  const footLPole = new THREE.Vector3(hipX * 1.15, rest.hipsRest.y - rest.thighLen * 0.45, ankleZ + leg * 0.95);
  const footRPole = new THREE.Vector3(-hipX * 1.15, rest.hipsRest.y - rest.thighLen * 0.45, ankleZ + leg * 0.95);

  if (regions.legs) {
    // First half: alternating high knee lift; second half: controlled squat
    const squatPulse = Math.max(0, -Math.sin(phase));
    const liftL = Math.max(0, Math.sin(phase * 2)) * (cycle < 0.5 ? 1 : 0);
    const liftR = Math.max(0, -Math.sin(phase * 2)) * (cycle < 0.5 ? 1 : 0);

    hipDrop = squatPulse * leg * 0.22;
    footLTarget.set(
      hipX * (1.02 + squatPulse * 0.12),
      ankleY + liftL * leg * 0.36,
      ankleZ + liftL * leg * 0.18
    );
    footRTarget.set(
      -hipX * (1.02 + squatPulse * 0.12),
      ankleY + liftR * leg * 0.36,
      ankleZ + liftR * leg * 0.18
    );
  }

  rig.hips.position.set(rest.hipsRest.x, rest.hipsRest.y - hipDrop, rest.hipsRest.z);
  applyBendySpine(rig, spineInput);

  // Solve Leg IK whenever legs or torso/feet need grounded feet
  if (regions.legs) {
    if (cfg.footLocking) {
      if (footLTarget.y < ankleY) footLTarget.y = ankleY;
      if (footRTarget.y < ankleY) footRTarget.y = ankleY;
    }
    rig.root.updateMatrixWorld(true);
    const hipLWorld = new THREE.Vector3();
    const hipRWorld = new THREE.Vector3();
    rig.thighL.getWorldPosition(hipLWorld);
    rig.thighR.getWorldPosition(hipRWorld);
    computeAnatomicalLegPole(hipLWorld, footLTarget, 1, leg, 0.05, footLPole, 0.12);
    computeAnatomicalLegPole(hipRWorld, footRTarget, -1, leg, -0.05, footRPole, 0.12);

    solveTwoBoneIK(rig.thighL, rig.shinL, rig.footL, footLTarget, footLPole, {
      poleSign: 1,
      weight: 1,
      softRatio: 0.992,
    });
    solveTwoBoneIK(rig.thighR, rig.shinR, rig.footR, footRTarget, footRPole, {
      poleSign: 1,
      weight: 1,
      softRatio: 0.992,
    });
  }

  // 3. Feet (Ankle pitch / yaw / roll test)
  if (regions.feet) {
    const pitchL = Math.sin(phase * 2) * 0.42;
    const pitchR = Math.sin(phase * 2 + Math.PI) * 0.42;
    const rollL = Math.cos(phase) * 0.18;
    const rollR = -Math.cos(phase) * 0.18;
    applyWorldFootOrientation(rig.shinL, rig.footL, pitchL, 0.06, rollL);
    applyWorldFootOrientation(rig.shinR, rig.footR, pitchR, -0.06, rollR);
  } else if (regions.legs) {
    // Keep feet flat during legs-only check so knee IK reads cleanly
    applyWorldFootOrientation(rig.shinL, rig.footL, 0, 0.05, 0);
    applyWorldFootOrientation(rig.shinR, rig.footR, 0, -0.05, 0);
  }

  // 4. Arms (3-phase full-range biomechanical 2-Bone IK test:
  //    Phase 1: Forward elevation arc | Phase 2: Anatomical bicep curl | Phase 3: Lateral abduction arc)
  if (regions.arms) {
    rig.root.updateMatrixWorld(true);
    const shLWorld = new THREE.Vector3();
    const shRWorld = new THREE.Vector3();
    rig.upperArmL.getWorldPosition(shLWorld);
    rig.upperArmR.getWorldPosition(shRWorld);

    const bodyHalf = Math.max(rest.shoulderOffsetX * 1.18, metrics.hipW * 0.62 + metrics.armRadius * 1.65);
    const baseArmX = bodyHalf + extraArmOutward * arm * 0.5;
    const armCycle = ((time / 4.2) % 1 + 1) % 1;
    const smoothPulse = (u: number) => 0.5 - 0.5 * Math.cos(THREE.MathUtils.clamp(u, 0, 1) * TAU);

    const computeArmTarget = (shWorld: THREE.Vector3, side: 1 | -1): THREE.Vector3 => {
      const neutralX = side * (baseArmX + arm * 0.02);
      const restRadius = arm * 0.984;
      const dxNeutral = Math.abs(neutralX - shWorld.x);
      const abdStart = Math.asin(THREE.MathUtils.clamp(dxNeutral / restRadius, 0.04, 0.35));

      if (armCycle < 0.34) {
        // Phase 1: Forward shoulder elevation arc (hanging -> front-raised -> hanging)
        const p = smoothPulse(armCycle / 0.34);
        const elev = THREE.MathUtils.lerp(-Math.PI * 0.48, Math.PI * 0.24, p);
        const r = arm * THREE.MathUtils.lerp(0.984, 0.955, p);
        return new THREE.Vector3(
          THREE.MathUtils.lerp(neutralX, side * (baseArmX + arm * 0.02), p),
          shWorld.y + Math.sin(elev) * r,
          shWorld.z + Math.cos(elev) * r
        );
      }

      if (armCycle < 0.68) {
        // Phase 2: Anatomical bicep curl (full extension ~18° -> deep flexion ~112° -> full extension)
        const p = smoothPulse((armCycle - 0.34) / 0.34);
        return new THREE.Vector3(
          THREE.MathUtils.lerp(neutralX, side * (baseArmX - arm * 0.015), p),
          THREE.MathUtils.lerp(shWorld.y - arm * 0.982, shWorld.y - arm * 0.32, p),
          THREE.MathUtils.lerp(shWorld.z + arm * 0.062, shWorld.z + arm * 0.45, p)
        );
      }

      // Phase 3: Lateral abduction arc (hanging -> wide T/overhead 130° -> hanging)
      const p = smoothPulse((armCycle - 0.68) / 0.32);
      const abd = THREE.MathUtils.lerp(abdStart, Math.PI * 0.72, p);
      const r = arm * THREE.MathUtils.lerp(0.984, 0.94, p);
      return new THREE.Vector3(
        shWorld.x + side * Math.sin(abd) * r,
        shWorld.y - Math.cos(abd) * r,
        shWorld.z + THREE.MathUtils.lerp(arm * 0.062, arm * 0.14, p)
      );
    };

    const handLTarget = computeArmTarget(shLWorld, 1);
    const handRTarget = computeArmTarget(shRWorld, -1);
    const lateralHint = armCycle >= 0.68 ? 0.14 : 0;
    const handLPole = computeAnatomicalArmPole(shLWorld, handLTarget, 1, arm, new THREE.Vector3(), lateralHint);
    const handRPole = computeAnatomicalArmPole(shRWorld, handRTarget, -1, arm, new THREE.Vector3(), lateralHint);

    if (cfg.collisionEnabled && !metrics.voxel) {
      const margin = cfg.collisionMargin ?? 0.012;
      const clothing = cfg.includeClothing ?? true;
      adaptIkTargetToBody(rig, metrics, handLTarget, handLPole, 'arm', 1, margin, clothing);
      adaptIkTargetToBody(rig, metrics, handRTarget, handRPole, 'arm', -1, margin, clothing);
    }

    applyClavicleFollow(rig.shoulderL, rig.upperArmL, handLTarget, 1, arm);
    applyClavicleFollow(rig.shoulderR, rig.upperArmR, handRTarget, -1, arm);
    solveTwoBoneIK(rig.upperArmL, rig.forearmL, rig.handL, handLTarget, handLPole, {
      poleSign: -1,
      weight: 1,
      softRatio: 0.994,
    });
    solveTwoBoneIK(rig.upperArmR, rig.forearmR, rig.handR, handRTarget, handRPole, {
      poleSign: -1,
      weight: 1,
      softRatio: 0.994,
    });
  } else {
    // Keep arms comfortably clear of hips in neutral standing rest when checking other parts
    const clearZ = 0.12 + extraArmOutward;
    rig.upperArmL.rotation.z = clearZ;
    rig.upperArmR.rotation.z = -clearZ;
  }

  // 5. Head / Neck (Look-At yaw + pitch + roll calibration)
  if (regions.headNeck) {
    const yaw = Math.sin(phase) * 0.72;
    const pitch = Math.sin(phase * 2) * 0.34;
    const roll = Math.sin(phase) * 0.14;
    const lookDir = new THREE.Vector3(Math.sin(yaw), Math.sin(pitch), Math.cos(yaw)).normalize();
    applyHeadLookAt(rig, lookDir, roll, Math.max(0.85, cfg.lookAtStrength));
  }

  // 6. Hands / Fingers (rhythmic open <-> fist wave)
  let gripL = 0.12;
  let gripR = 0.12;
  if (regions.hands) {
    gripL = 0.5 - 0.5 * Math.cos(phase * 2);
    gripR = 0.5 - 0.5 * Math.cos(phase * 2 + Math.PI * 0.5);
  }

  rig.root.updateMatrixWorld(true);
  return [gripL, gripR];
}

/**
 * Masks an already-evaluated rig pose so ONLY the selected regions move while
 * unselected regions remain locked in their canonical neutral rest pose.
 */
export function applyAnimationRegionMask(
  rig: HumanoidRig,
  regions: Record<AnimationCheckRegion, boolean>,
  extraArmOutward = 0
): void {
  const resetBone = (bone: THREE.Bone) => {
    bone.quaternion.identity();
  };

  if (!regions.torso && !regions.legs) {
    const restHips = rig.restPositions.get(rig.hips);
    if (restHips) rig.hips.position.copy(restHips);
  }
  if (!regions.torso) {
    resetBone(rig.hips);
    resetBone(rig.spine);
    resetBone(rig.chest);
  }
  if (!regions.headNeck) {
    resetBone(rig.neck);
    resetBone(rig.head);
  }
  if (!regions.arms) {
    resetBone(rig.shoulderL);
    resetBone(rig.upperArmL);
    resetBone(rig.forearmL);
    resetBone(rig.handL);
    resetBone(rig.shoulderR);
    resetBone(rig.upperArmR);
    resetBone(rig.forearmR);
    resetBone(rig.handR);
    rig.upperArmL.rotation.z = 0.12 + extraArmOutward;
    rig.upperArmR.rotation.z = -0.12 - extraArmOutward;
  }
  if (!regions.legs) {
    resetBone(rig.thighL);
    resetBone(rig.shinL);
    resetBone(rig.thighR);
    resetBone(rig.shinR);
  }
  if (!regions.feet) {
    if (regions.legs) {
      applyWorldFootOrientation(rig.shinL, rig.footL, 0, 0, 0);
      applyWorldFootOrientation(rig.shinR, rig.footR, 0, 0, 0);
    } else {
      resetBone(rig.footL);
      resetBone(rig.footR);
    }
  }
  if (!regions.hands) {
    const start = rig.allBones.length - rig.fingerAxes.length;
    for (let i = start; i < rig.allBones.length; i++) {
      rig.allBones[i].quaternion.identity();
    }
  }

  rig.root.updateMatrixWorld(true);
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');

function measureHingeBendDeg(rootBone: THREE.Bone, midBone: THREE.Bone, endBone: THREE.Bone): number {
  rootBone.getWorldPosition(_pA);
  midBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);
  _v1.subVectors(_pB, _pA);
  _v2.subVectors(_pC, _pB);
  if (_v1.lengthSq() < 1e-8 || _v2.lengthSq() < 1e-8) return 0;
  _v1.normalize();
  _v2.normalize();
  const angleRad = Math.acos(THREE.MathUtils.clamp(_v1.dot(_v2), -1, 1));
  return Math.round(angleRad * RAD_TO_DEG * 10) / 10;
}

/**
 * Measures live anatomical joint angles (in degrees) from the currently evaluated rig
 * so users inspecting IK can quantitatively verify knee straightness, elbow flexion,
 * spine tilt, and head yaw.
 */
export function measureRigIkTelemetry(
  rig: HumanoidRig,
  metrics?: BodyMetrics,
  includeClothing = false,
  margin = 0.012
): RigIkTelemetry {
  rig.root.updateMatrixWorld(true);
  const kneeLeftDeg = measureHingeBendDeg(rig.thighL, rig.shinL, rig.footL);
  const kneeRightDeg = measureHingeBendDeg(rig.thighR, rig.shinR, rig.footR);
  const elbowLeftDeg = measureHingeBendDeg(rig.upperArmL, rig.forearmL, rig.handL);
  const elbowRightDeg = measureHingeBendDeg(rig.upperArmR, rig.forearmR, rig.handR);

  const spineEuler = _eulerTmp.setFromQuaternion(rig.spine.quaternion, 'YXZ');
  const spineX = spineEuler.x;
  const chestEuler = _eulerTmp.setFromQuaternion(rig.chest.quaternion, 'YXZ');
  const spineTiltDeg = Math.round((spineX + chestEuler.x) * RAD_TO_DEG * 10) / 10;

  const neckEuler = _eulerTmp.setFromQuaternion(rig.neck.quaternion, 'YXZ');
  const neckY = neckEuler.y;
  const headEuler = _eulerTmp.setFromQuaternion(rig.head.quaternion, 'YXZ');
  const headYawDeg = Math.round((neckY + headEuler.y) * RAD_TO_DEG * 10) / 10;

  const torsoArmCollision =
    metrics && !metrics.voxel
      ? measureTorsoUpperLimbValidation(rig, metrics, includeClothing, margin).telemetry
      : undefined;

  return {
    kneeLeftDeg,
    kneeRightDeg,
    elbowLeftDeg,
    elbowRightDeg,
    spineTiltDeg,
    headYawDeg,
    torsoArmCollision,
  };
}

export function isAnimationCheckActive(state?: AnimationCheckState | null): boolean {
  return Boolean(state && state.enabled && hasAnyCheckedRegion(state.regions));
}
