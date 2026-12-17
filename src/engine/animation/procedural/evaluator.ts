import * as THREE from 'three';
import type { AnimationCheckRegion, AnimationId, PostureType } from '../../../types/character';
import type { BodyMetrics } from '../../anatomy/bodyMetrics';
import { adaptIkTargetToBody } from '../../anatomy/bodyCollisionPhysics';
import type { HumanoidRig } from '../../rigSystem';
import { applyBendySpine, createBendySpineInput } from './bendyRibbon';
import { getProceduralClipMeta } from './catalog';
import {
  applyClavicleFollow,
  applyHeadLookAt,
  applyWorldFootOrientation,
  computeAnatomicalArmPole,
  computeAnatomicalLegPole,
  extractRigRestMetrics,
  RigRestMetrics,
  solveTwoBoneIK,
} from './ikSolver';
import {
  easeInOutCubic,
  phaseLag,
  sampleJumpArcProfile,
  sampleLocomotionWeightCycle,
  samplePendulumArmArc,
  sampleStrikeEnvelope,
  wrap01,
} from './animationPrinciples';
import {
  DEFAULT_PROCEDURAL_IK_SETTINGS,
  ProceduralAnimationId,
  ProceduralIkSettings,
  ProceduralPoseFrame,
} from './types';

const TAU = Math.PI * 2;

function smoothstep01(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Evaluates a biomechanically grounded gait foot cycle (stance + swing) for a single foot.
 * - During stance (`u < duty`): foot travels linearly backwards at ground height `ankleY`
 *   with heel-strike -> flat-foot -> toe-off pitch transitions.
 * - During swing (`u >= duty`): foot arcs forward cleanly above the floor with natural toe clearance.
 */
function sampleGaitFoot(
  uRaw: number,
  duty: number,
  strideHalf: number,
  stepHeight: number,
  ankleY: number,
  heelStrikePitch: number,
  toeOffPitch: number
): { z: number; y: number; pitch: number; stance: boolean } {
  const u = wrap01(uRaw);
  if (u < duty) {
    const s = u / duty;
    const z = THREE.MathUtils.lerp(strideHalf, -strideHalf, s);
    let pitch = 0;
    if (s < 0.16) {
      pitch = THREE.MathUtils.lerp(heelStrikePitch, 0, smoothstep01(s / 0.16));
    } else if (s > 0.76) {
      pitch = THREE.MathUtils.lerp(0, toeOffPitch, smoothstep01((s - 0.76) / 0.24));
    }
    return { z, y: ankleY, pitch, stance: true };
  }
  const s = (u - duty) / Math.max(0.05, 1 - duty);
  const ease = 0.5 - 0.5 * Math.cos(s * Math.PI);
  const z = THREE.MathUtils.lerp(-strideHalf, strideHalf, ease);
  const arc = Math.pow(Math.sin(s * Math.PI), 0.85);
  const y = ankleY + arc * stepHeight;
  let pitch: number;
  if (s < 0.35) {
    pitch = THREE.MathUtils.lerp(toeOffPitch, 0.08, smoothstep01(s / 0.35));
  } else {
    pitch = THREE.MathUtils.lerp(0.08, heelStrikePitch, smoothstep01((s - 0.35) / 0.65));
  }
  return { z, y, pitch, stance: false };
}

/**
 * Computes lateral hand clearance so arms never clip wide hips, skirts, or muscular torsos.
 */
function computeHandClearanceX(
  rest: RigRestMetrics,
  metrics: BodyMetrics,
  extraArmOutward: number
): number {
  const bodyHalf = Math.max(rest.shoulderOffsetX * 1.15, metrics.hipW * 0.6 + metrics.armRadius * 1.55);
  return bodyHalf + extraArmOutward * rest.armLength * 0.55;
}

/**
 * Pure frame generator: produces world-space IK targets, Bendy Spine parameters,
 * foot orientations, look direction, and finger grips for any procedural animation at time `t`.
 */
export function sampleProceduralPoseFrame(
  animation: ProceduralAnimationId,
  time: number,
  rest: RigRestMetrics,
  metrics: BodyMetrics,
  posture: PostureType,
  extraArmOutward: number,
  settings: ProceduralIkSettings
): ProceduralPoseFrame {
  const meta = getProceduralClipMeta(animation);
  const duration = meta?.duration ?? 2.0;
  const u = wrap01(time / duration);
  const phase = u * TAU;

  const leg = rest.legLength;
  const arm = rest.armLength;
  const hipX = rest.hipOffsetX;
  const ankleY = rest.ankleRestY;
  const ankleZ = rest.ankleRestZ;
  const shZ = rest.shoulderRestZ;
  const handX = computeHandClearanceX(rest, metrics, extraArmOutward);
  const handRestY = rest.shoulderRestY - arm * 0.986;

  const frame: ProceduralPoseFrame = {
    hipsOffset: new THREE.Vector3(0, 0, 0),
    spine: createBendySpineInput(posture, settings.bendyStrength),
    footL: {
      target: new THREE.Vector3(hipX * 1.05, ankleY, ankleZ),
      pole: new THREE.Vector3(hipX * 1.2, rest.hipsRest.y - rest.thighLen * 0.45, ankleZ + leg * 0.9),
      weight: 1,
    },
    footR: {
      target: new THREE.Vector3(-hipX * 1.05, ankleY, ankleZ),
      pole: new THREE.Vector3(-hipX * 1.2, rest.hipsRest.y - rest.thighLen * 0.45, ankleZ + leg * 0.9),
      weight: 1,
    },
    footRotL: { pitch: 0, yaw: 0.08, roll: 0 },
    footRotR: { pitch: 0, yaw: -0.08, roll: 0 },
    handL: {
      target: new THREE.Vector3(handX, handRestY, shZ + arm * 0.04),
      pole: new THREE.Vector3(handX + arm * 0.1, rest.shoulderRestY - rest.upperArmLen * 0.55, shZ - arm * 1.0),
      weight: 1,
      softRatio: 0.992,
    },
    handR: {
      target: new THREE.Vector3(-handX, handRestY, shZ + arm * 0.04),
      pole: new THREE.Vector3(-handX - arm * 0.1, rest.shoulderRestY - rest.upperArmLen * 0.55, shZ - arm * 1.0),
      weight: 1,
      softRatio: 0.992,
    },
    lookDir: new THREE.Vector3(0, 0, 1),
    headRoll: 0,
    grip: meta ? [...meta.defaultGrip] : [0.14, 0.14],
  };

  if (animation === 'idle') {
    const breath = Math.sin(phase);
    const chestBreath = Math.sin(phaseLag(u, 0.08) * TAU);
    const sway = Math.sin(phase * 0.5);
    const armLag = Math.sin(phaseLag(u * 0.5, 0.06) * TAU);
    frame.hipsOffset.set(sway * hipX * 0.085, -leg * 0.0008 + breath * leg * 0.0012, 0);
    frame.spine.pelvisYaw = sway * 0.024;
    frame.spine.pelvisRoll = -sway * 0.015;
    frame.spine.chestPitch = -chestBreath * 0.019;
    frame.spine.chestYaw = -sway * 0.022;
    frame.spine.chestRoll = sway * 0.015;
    frame.spine.wavePhase = phase;
    frame.spine.waveAmpPitch = 0.009;

    frame.footL.target.set(hipX * 1.04, ankleY, ankleZ + leg * 0.01);
    frame.footR.target.set(-hipX * 1.04, ankleY, ankleZ - leg * 0.01);
    frame.footL.softRatio = 0.997;
    frame.footR.softRatio = 0.997;
    frame.footRotL.yaw = 0.07;
    frame.footRotR.yaw = -0.07;

    frame.handL.target.set(
      handX + chestBreath * arm * 0.01,
      handRestY + chestBreath * arm * 0.006,
      shZ + arm * 0.04 + armLag * arm * 0.022
    );
    frame.handR.target.set(
      -handX - chestBreath * arm * 0.01,
      handRestY + chestBreath * arm * 0.006,
      shZ + arm * 0.04 - armLag * arm * 0.022
    );
    frame.handL.softRatio = 0.996;
    frame.handR.softRatio = 0.996;
    frame.lookDir.set(Math.sin(phaseLag(u * 0.5, -0.06) * TAU) * 0.11, chestBreath * 0.022, 1).normalize();
    return frame;
  }

  if (animation === 'walk' || animation === 'jog' || animation === 'run' || animation === 'sneak') {
    const isRun = animation === 'run';
    const isJog = animation === 'jog';
    const isSneak = animation === 'sneak';

    const duty = isRun ? 0.38 : isJog ? 0.46 : isSneak ? 0.66 : 0.6;
    const strideHalf = leg * (isRun ? 0.44 : isJog ? 0.34 : isSneak ? 0.24 : 0.3);
    const stepH = leg * (isRun ? 0.25 : isJog ? 0.175 : isSneak ? 0.115 : 0.125);
    const hipDrop = leg * (isRun ? 0.056 : isJog ? 0.044 : isSneak ? 0.175 : 0.03);
    const bounceAmp = leg * (isRun ? 0.058 : isJog ? 0.042 : isSneak ? 0.017 : 0.026);
    const heelPitch = isRun ? -0.27 : isJog ? -0.22 : isSneak ? -0.06 : -0.21;
    const toePitch = isRun ? 0.48 : isJog ? 0.39 : isSneak ? 0.29 : 0.35;

    const footL = sampleGaitFoot(u, duty, strideHalf, stepH, ankleY, heelPitch, toePitch);
    const footR = sampleGaitFoot(u + 0.5, duty, strideHalf, stepH, ankleY, heelPitch, toePitch);

    // Endless Reference 4-Pose Weight Cycle (Contact -> Down -> Passing -> Up)
    const weight = sampleLocomotionWeightCycle(u, isRun || isJog);
    const lateralScale = isSneak ? 0.26 : isRun ? 0.13 : isJog ? 0.16 : 0.22;

    frame.hipsOffset.set(
      weight.lateralWeightShift * hipX * lateralScale,
      -hipDrop + weight.verticalWave * bounceAmp,
      0
    );

    const pelvYawAmp = isRun ? 0.21 : isJog ? 0.165 : isSneak ? 0.12 : 0.135;
    const chestYawAmp = isRun ? 0.23 : isJog ? 0.18 : isSneak ? 0.125 : 0.13;
    const leanFwd = isRun ? 0.22 : isJog ? 0.13 : isSneak ? 0.26 : 0.062;

    frame.spine.pelvisPitch = leanFwd * 0.34 + weight.verticalWave * (isRun ? 0.035 : 0.018);
    frame.spine.pelvisYaw = weight.pelvicYaw * pelvYawAmp;
    frame.spine.pelvisRoll = weight.pelvicList * (isRun ? 0.068 : 0.052);
    frame.spine.chestPitch = leanFwd + weight.chestPitchWave * (isRun ? 0.045 : 0.022);
    frame.spine.chestYaw = weight.chestYaw * chestYawAmp;
    frame.spine.chestRoll = -weight.pelvicList * (isRun ? 0.055 : 0.042);
    frame.spine.wavePhase = phase * 2;
    frame.spine.waveAmpPitch = isRun ? 0.06 : isJog ? 0.042 : 0.026;
    frame.spine.waveAmpRoll = isRun ? 0.045 : 0.028;

    const footWidth = hipX * (isSneak ? 1.18 : isRun ? 0.92 : 0.97);
    frame.footL.target.set(footWidth, footL.y, ankleZ + footL.z);
    frame.footR.target.set(-footWidth, footR.y, ankleZ + footR.z);
    frame.footRotL.pitch = footL.pitch;
    frame.footRotR.pitch = footR.pitch;
    frame.footRotL.yaw = 0.055;
    frame.footRotR.yaw = -0.055;

    // Opposing pendulum arm arcs with overlapping forearm phase lag (Principles: Arcs + Overlapping Action)
    const armSwing = -Math.cos(phase);
    const armLagSwing = -Math.cos(phaseLag(u, isRun ? 0.065 : 0.08) * TAU);
    const armSide = handX + (isSneak ? arm * 0.14 : isRun ? arm * 0.04 : arm * 0.01);
    const shY = rest.shoulderRestY + frame.hipsOffset.y;

    const maxSwingAngle = isRun ? 0.86 : isJog ? 0.68 : isSneak ? 0.36 : 0.47;
    const baseHangRatio = isRun ? 0.68 : isJog ? 0.78 : isSneak ? 0.82 : 0.968;
    const fwdFlex = isRun ? 0.14 : isJog ? 0.11 : isSneak ? 0.08 : 0.055;
    const fwdBiasZ = isRun ? 0.18 : isJog ? 0.11 : isSneak ? 0.22 : 0.03;
    const inwardScale = isRun ? 0.08 : isJog ? 0.055 : 0.04;

    samplePendulumArmArc(
      armSwing,
      armLagSwing,
      1,
      shY,
      shZ,
      arm,
      armSide,
      maxSwingAngle,
      baseHangRatio,
      fwdFlex,
      fwdBiasZ,
      inwardScale,
      frame.handL.target
    );
    samplePendulumArmArc(
      -armSwing,
      -armLagSwing,
      -1,
      shY,
      shZ,
      arm,
      armSide,
      maxSwingAngle,
      baseHangRatio,
      fwdFlex,
      fwdBiasZ,
      inwardScale,
      frame.handR.target
    );

    frame.lookDir
      .set(
        weight.lateralWeightShift * (isSneak ? 0.2 : 0.055),
        isSneak ? -0.06 : 0.02 + weight.chestPitchWave * 0.02,
        1
      )
      .normalize();
    return frame;
  }

  if (animation === 'crouch_idle') {
    const breath = Math.sin(phase);
    const chestBreath = Math.sin(phaseLag(u, 0.08) * TAU);
    const shift = Math.sin(phase * 0.5);
    const drop = leg * 0.25;
    frame.hipsOffset.set(shift * hipX * 0.12, -drop + breath * leg * 0.014, -leg * 0.06);
    frame.spine.pelvisPitch = 0.12;
    frame.spine.pelvisRoll = -shift * 0.03;
    frame.spine.chestPitch = 0.27 + chestBreath * 0.032;
    frame.spine.chestYaw = shift * 0.07;
    frame.spine.wavePhase = phase;
    frame.spine.waveAmpPitch = 0.028;

    frame.footL.target.set(hipX * 1.35, ankleY, leg * 0.09);
    frame.footR.target.set(-hipX * 1.35, ankleY, -leg * 0.08);
    frame.footRotL.yaw = 0.18;
    frame.footRotR.yaw = -0.2;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    frame.handL.target.set(handX * 1.08, shY - arm * 0.54 + chestBreath * arm * 0.024, shZ + arm * 0.34);
    frame.handR.target.set(-handX * 1.08, shY - arm * 0.54 + chestBreath * arm * 0.024, shZ + arm * 0.36);
    frame.lookDir
      .set(Math.sin(phaseLag(u * 0.5, -0.08) * TAU) * 0.3, 0.05 + chestBreath * 0.02, 1)
      .normalize();
    return frame;
  }

  if (animation === 'jump') {
    // 5-Stage Jump: Anticipation Squash -> Takeoff Stretch -> Parabolic Apex -> Landing Squash -> Recovery
    const jp = sampleJumpArcProfile(u);
    const hipYOff = jp.hipDropSquash * leg * 0.23 + jp.airHeight * leg * 0.4 + jp.stretchFactor * leg * 0.025;

    frame.hipsOffset.set(0, hipYOff, jp.hipDropSquash * leg * 0.045);
    frame.spine.pelvisPitch = jp.torsoPitch * 0.36;
    frame.spine.chestPitch = jp.torsoPitch;
    frame.spine.wavePhase = phase;
    frame.spine.waveAmpPitch = 0.055;

    const footLiftL = jp.airHeight * leg * 0.36 + jp.kneeTuckL * leg * 0.18;
    const footLiftR = jp.airHeight * leg * 0.32 + jp.kneeTuckR * leg * 0.12;
    const footZL = jp.kneeTuckL * leg * 0.18;
    const footZR = -jp.kneeTuckR * leg * 0.15;

    frame.footL.target.set(hipX * 1.14, ankleY + footLiftL, ankleZ + footZL);
    frame.footR.target.set(-hipX * 1.14, ankleY + footLiftR, ankleZ + footZR);
    frame.footRotL.pitch = jp.anklePitch;
    frame.footRotR.pitch = jp.anklePitch * 0.92;
    frame.footRotL.yaw = 0.08;
    frame.footRotR.yaw = -0.08;

    const shY = rest.shoulderRestY + hipYOff;
    const jumpHandX = handX * 1.24;
    frame.handL.target.set(
      jumpHandX + Math.max(0, jp.armLiftY) * arm * 0.14,
      shY - arm * 0.66 + jp.armLiftY * arm * 0.86,
      shZ + arm * 0.08 + jp.armSwingZ * arm * 0.34
    );
    frame.handR.target.set(
      -jumpHandX - Math.max(0, jp.armLiftY) * arm * 0.14,
      shY - arm * 0.66 + jp.armLiftY * arm * 0.86,
      shZ + arm * 0.08 + jp.armSwingZ * arm * 0.34
    );
    frame.lookDir.set(0, jp.airHeight > 0.1 ? 0.16 : jp.hipDropSquash < -0.2 ? -0.1 : 0.02, 1).normalize();
    return frame;
  }

  if (animation === 'combat_idle' || animation === 'punch_combo') {
    const isPunch = animation === 'punch_combo';
    const bounce = Math.sin(phase * 2) * leg * 0.017;
    const drop = leg * 0.095;

    // Anticipation (-coil) -> Explosive Whip Strike (+1.0) -> Recoil Overshoot -> Guard Recovery
    const jab = isPunch ? sampleStrikeEnvelope(u, 0.03, 0.11, 0.23, 0.4, 0.2, 0.09) : 0;
    const cross = isPunch ? sampleStrikeEnvelope(u, 0.4, 0.5, 0.64, 0.88, 0.26, 0.12) : 0;
    // Kinetic chain: hips initiate slightly ahead of chest/fist whip
    const hipLeadCross = isPunch ? sampleStrikeEnvelope(phaseLag(u, -0.03), 0.4, 0.5, 0.64, 0.88, 0.22, 0.08) : 0;

    const jabPos = Math.max(0, jab);
    const crossPos = Math.max(0, cross);
    const torsoTwist = -0.34 - jab * 0.24 + cross * 0.68;
    const pelvTwist = -0.22 - jab * 0.09 + hipLeadCross * 0.38;

    frame.hipsOffset.set(
      cross * hipX * 0.18 - jab * hipX * 0.06,
      -drop + bounce - (jabPos * 0.01 + crossPos * 0.018) * leg,
      (jab * 0.035 + cross * 0.095) * leg
    );
    frame.spine.pelvisPitch = 0.08 + crossPos * 0.03;
    frame.spine.pelvisYaw = pelvTwist;
    frame.spine.chestPitch = 0.14 + (jabPos + crossPos) * 0.055;
    frame.spine.chestYaw = torsoTwist;
    frame.spine.chestRoll = -cross * 0.085 + jab * 0.045;
    frame.spine.wavePhase = phase * 2;
    frame.spine.waveAmpPitch = 0.032;

    frame.footL.target.set(hipX * 1.18, ankleY, ankleZ + leg * 0.18);
    frame.footR.target.set(-hipX * 1.28, ankleY, ankleZ - leg * 0.18);
    frame.footRotL.yaw = -0.18;
    frame.footRotR.yaw = -0.52 + crossPos * 0.22;
    // Rear heel lifts on power cross to drive hip torque (Endless Reference boxing kinetic chain)
    frame.footRotR.pitch = crossPos * 0.26;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    const guardBob = Math.sin(phaseLag(u, 0.05) * TAU * 2) * arm * 0.024;
    const guardX = Math.max(rest.shoulderOffsetX * 0.88, metrics.chestW * 0.56 + metrics.armRadius * 1.28);

    // Lead Jab (left arm): coils slightly back on anticipation, whips straight out, pulls back tight during cross
    const jabTargetX = THREE.MathUtils.lerp(guardX, Math.max(0.09, rest.shoulderOffsetX * 0.42), jabPos);
    frame.handL.target.set(
      jabTargetX + crossPos * arm * 0.05,
      shY - arm * 0.15 + guardBob + jab * arm * 0.12 - crossPos * arm * 0.04,
      shZ + arm * 0.54 + jab * arm * 0.4 - crossPos * arm * 0.14
    );

    // Power Cross (right arm): chambers slightly back/out on anticipation, whips straight forward on peak
    const crossTargetX = THREE.MathUtils.lerp(-guardX * 1.06, -Math.max(0.09, rest.shoulderOffsetX * 0.38), crossPos);
    frame.handR.target.set(
      crossTargetX - Math.max(0, -cross) * arm * 0.08,
      shY - arm * 0.13 - guardBob + cross * arm * 0.11,
      shZ + arm * 0.46 + cross * arm * 0.48 - jabPos * arm * 0.08
    );

    frame.lookDir.set(0, 0.02, 1).normalize();
    return frame;
  }

  if (animation === 'kick') {
    // 3-Stage Martial Kick: Weight Shift & Chamber (0..0.28) -> Explosive Whip Extension (0.28..0.54) -> Re-Chamber & Step Down
    let chamber = 0;
    if (u < 0.28) {
      chamber = easeInOutCubic(u / 0.28);
    } else if (u < 0.54) {
      chamber = 1;
    } else if (u < 0.84) {
      chamber = 1 - easeInOutCubic((u - 0.54) / 0.3);
    }
    const whip = sampleStrikeEnvelope(u, 0.2, 0.28, 0.4, 0.56, 0.14, 0.08);
    const kickExt = Math.max(0, whip);
    const kickCoil = Math.max(0, -whip);

    // Standing leg bears full lateral CoG shift smoothly before kicking foot leaves ground
    frame.hipsOffset.set(
      hipX * 0.86 * chamber,
      -leg * 0.04 * (1 - kickExt * 0.45) - kickCoil * leg * 0.025,
      -leg * 0.055 * kickExt
    );
    frame.spine.pelvisPitch = -0.14 * kickExt + 0.04 * kickCoil;
    frame.spine.pelvisYaw = 0.24 * chamber + 0.08 * kickExt;
    frame.spine.pelvisRoll = 0.14 * chamber;
    frame.spine.chestPitch = -0.18 * kickExt + 0.09 * (1 - chamber) + 0.05 * kickCoil;
    frame.spine.chestYaw = -0.18 * chamber - 0.08 * kickExt;
    frame.spine.chestRoll = 0.15 * chamber;

    frame.footL.target.set(hipX * 0.94, ankleY, ankleZ);
    frame.footRotL.yaw = 0.3 * chamber;

    const kickY = ankleY + chamber * leg * 0.46 + kickExt * leg * 0.42;
    const kickZ = ankleZ + chamber * leg * 0.24 + kickExt * leg * 0.68 - kickCoil * leg * 0.08;
    frame.footR.target.set(-hipX * 0.68, kickY, kickZ);
    frame.footRotR.pitch = 0.32 * chamber - 0.54 * kickExt;

    // Counterbalance arm mechanics: lead left hand stays tight high guard, right arm sweeps out/back on kick snap
    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    frame.handL.target.set(handX * 0.95, shY - arm * 0.12 + chamber * arm * 0.04, shZ + arm * 0.38);
    frame.handR.target.set(
      -handX * 1.18 - kickExt * arm * 0.22,
      shY - arm * 0.24 - kickExt * arm * 0.08,
      shZ + arm * 0.24 - kickExt * arm * 0.28 + kickCoil * arm * 0.08
    );
    frame.lookDir.set(0, 0.04, 1).normalize();
    return frame;
  }

  if (animation === 'wave') {
    const waveOsc = Math.sin(phase * 3);
    const waveLag = Math.sin(phaseLag(u, 0.04) * TAU * 3);
    const sway = Math.sin(phase);
    frame.hipsOffset.set(sway * hipX * 0.11, -leg * 0.001 + Math.sin(phase * 2) * leg * 0.002, 0);
    frame.spine.pelvisRoll = -0.03 - sway * 0.016;
    frame.spine.chestRoll = -0.075 - sway * 0.028;
    frame.spine.chestYaw = -0.065;
    frame.spine.wavePhase = phase;
    frame.spine.waveAmpRoll = 0.025;

    frame.footL.target.set(hipX * 1.06, ankleY, ankleZ + leg * 0.012);
    frame.footR.target.set(-hipX * 1.06, ankleY, ankleZ - leg * 0.012);
    frame.footL.softRatio = 0.996;
    frame.footR.softRatio = 0.996;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    frame.handL.target.set(handX, handRestY + arm * 0.008, shZ + arm * 0.05);
    frame.handL.softRatio = 0.994;

    // Circular wrist arc (Arcs + Overlapping Action)
    frame.handR.target.set(
      -rest.shoulderOffsetX - arm * 0.42 + waveOsc * arm * 0.19,
      shY + arm * 0.56 - waveOsc * waveOsc * arm * 0.06,
      shZ + arm * 0.24 + waveLag * arm * 0.035
    );
    frame.lookDir.set(-0.09, 0.05, 1).normalize();
    frame.headRoll = 0.09 + waveLag * 0.04;
    return frame;
  }

  if (animation === 'celebrate') {
    // Rhythmic Anticipation dip -> Hop Stretch -> Overlapping Arm Pump
    const halfU = wrap01(u * 2);
    const anticDip = halfU < 0.24 ? Math.sin((halfU / 0.24) * Math.PI) : 0;
    const airHop = halfU >= 0.24 && halfU < 0.78 ? Math.sin(((halfU - 0.24) / 0.54) * Math.PI) : 0;
    const bounce = airHop * airHop;
    const armPump = Math.sin(phaseLag(u, 0.05) * TAU * 2);

    frame.hipsOffset.set(
      Math.sin(phase) * hipX * 0.14,
      -leg * 0.035 - anticDip * leg * 0.07 + bounce * leg * 0.16,
      0
    );
    frame.spine.pelvisPitch = anticDip * 0.06 - bounce * 0.04;
    frame.spine.chestPitch = -0.1 - bounce * 0.1 + anticDip * 0.09;
    frame.spine.chestRoll = Math.sin(phase) * 0.085;
    frame.spine.wavePhase = phase * 2;
    frame.spine.waveAmpPitch = 0.06;

    frame.footL.target.set(hipX * 1.24, ankleY + bounce * leg * 0.12, ankleZ);
    frame.footR.target.set(-hipX * 1.24, ankleY + bounce * leg * 0.12, ankleZ);
    frame.footRotL.pitch = bounce * 0.34;
    frame.footRotR.pitch = bounce * 0.34;
    frame.footRotL.yaw = 0.12;
    frame.footRotR.yaw = -0.12;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    frame.handL.target.set(
      rest.shoulderOffsetX + arm * 0.44,
      shY + arm * (0.64 + armPump * 0.15),
      shZ + arm * 0.17
    );
    frame.handR.target.set(
      -rest.shoulderOffsetX - arm * 0.44,
      shY + arm * (0.64 - armPump * 0.15),
      shZ + arm * 0.17
    );
    frame.lookDir.set(Math.sin(phase) * 0.1, 0.16 + bounce * 0.06, 1).normalize();
    return frame;
  }

  if (animation === 'dance_groove') {
    const beat = Math.sin(phase * 2);
    const groove = Math.sin(phase);
    const chestLagGroove = Math.sin(phaseLag(u, 0.07) * TAU);
    const armLagBeat = Math.sin(phaseLag(u, 0.05) * TAU * 2);
    const kneeDip = (0.5 - 0.5 * Math.cos(phase * 4)) * leg * 0.075;

    frame.hipsOffset.set(groove * hipX * 0.56, -leg * 0.042 - kneeDip, 0);
    frame.spine.pelvisYaw = groove * 0.19;
    frame.spine.pelvisRoll = -groove * 0.1;
    frame.spine.chestYaw = -chestLagGroove * 0.21;
    frame.spine.chestRoll = chestLagGroove * 0.14;
    frame.spine.chestPitch = 0.06 + beat * 0.05;
    frame.spine.wavePhase = phase * 2;
    frame.spine.waveAmpPitch = 0.055;
    frame.spine.waveAmpRoll = 0.09;

    frame.footL.target.set(hipX * 1.38, ankleY, ankleZ + leg * 0.04);
    frame.footR.target.set(-hipX * 1.38, ankleY, ankleZ - leg * 0.04);
    frame.footRotL.yaw = 0.18;
    frame.footRotR.yaw = -0.18;
    frame.footRotL.pitch = Math.max(0, groove) * 0.18;
    frame.footRotR.pitch = Math.max(0, -groove) * 0.18;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    const danceX = handX + arm * 0.19;
    frame.handL.target.set(
      danceX + chestLagGroove * arm * 0.13,
      shY - arm * 0.24 + armLagBeat * arm * 0.19,
      shZ + arm * 0.34 - chestLagGroove * arm * 0.11
    );
    frame.handR.target.set(
      -danceX + chestLagGroove * arm * 0.13,
      shY - arm * 0.24 - armLagBeat * arm * 0.19,
      shZ + arm * 0.34 + chestLagGroove * arm * 0.11
    );
    frame.lookDir.set(groove * 0.16, 0.04 + beat * 0.05, 1).normalize();
    frame.headRoll = -chestLagGroove * 0.12;
    return frame;
  }

  if (animation === 'stretch') {
    // Slow-in / Slow-out overhead breathing reach with overlapping thoracic side lean
    const rawReach = Math.sin(u * Math.PI);
    const reach = easeInOutCubic(rawReach);
    const sideLean = Math.sin(phaseLag(u, 0.05) * TAU) * reach;

    frame.hipsOffset.set(-sideLean * hipX * 0.16, -leg * 0.002 + reach * leg * 0.004, reach * leg * 0.02);
    frame.spine.pelvisPitch = -0.04 * reach;
    frame.spine.chestPitch = -0.18 * reach;
    frame.spine.chestRoll = sideLean * 0.15;
    frame.spine.wavePhase = phase;
    frame.spine.waveAmpPitch = 0.032;

    frame.footL.target.set(hipX * 1.08, ankleY, ankleZ);
    frame.footR.target.set(-hipX * 1.08, ankleY, ankleZ);
    frame.footL.softRatio = 0.996;
    frame.footR.softRatio = 0.996;

    const shY = rest.shoulderRestY + frame.hipsOffset.y;
    // True spherical overhead stretch arc (unit-length azimuth: sqrt(0.84^2 + 0.54^2) = 1.0)
    const theta = THREE.MathUtils.lerp(-Math.PI * 0.46, Math.PI * 0.44, reach);
    const stretchRadius = arm * 0.96;
    const outArc = Math.cos(theta) * stretchRadius;
    const armY = shY + Math.sin(theta) * stretchRadius;
    const armX = Math.max(handX, rest.shoulderOffsetX + outArc * 0.84);
    const armZ = shZ + arm * 0.06 + outArc * 0.54;
    frame.handL.target.set(armX + sideLean * arm * 0.06, armY, armZ);
    frame.handR.target.set(-armX + sideLean * arm * 0.06, armY, armZ);
    frame.handL.softRatio = 0.995;
    frame.handR.softRatio = 0.995;
    frame.lookDir.set(sideLean * 0.2, reach * 0.22, 1).normalize();
    return frame;
  }

  // 'look_around' — Disney Overlapping Action: Head Leads -> Chest Follows -> Pelvis Trails
  const headLead = Math.sin(phaseLag(u, -0.08) * TAU);
  const chestScan = Math.sin(phase);
  const pelvisTrail = Math.sin(phaseLag(u, 0.07) * TAU);
  const scanSlow = Math.sin(phase * 2) * 0.5;
  frame.hipsOffset.set(pelvisTrail * hipX * 0.085, -leg * 0.001, 0);
  frame.spine.pelvisYaw = pelvisTrail * 0.075;
  frame.spine.chestYaw = chestScan * 0.22;
  frame.spine.chestRoll = -chestScan * 0.028;
  frame.spine.wavePhase = phase;
  frame.spine.waveAmpPitch = 0.012;

  frame.footL.target.set(hipX * 1.06, ankleY, ankleZ + leg * 0.012);
  frame.footR.target.set(-hipX * 1.06, ankleY, ankleZ - leg * 0.012);
  frame.footL.softRatio = 0.996;
  frame.footR.softRatio = 0.996;

  frame.handL.target.set(
    handX,
    handRestY + Math.abs(chestScan) * arm * 0.015,
    shZ + arm * 0.05 + pelvisTrail * arm * 0.032
  );
  frame.handR.target.set(
    -handX,
    handRestY + Math.abs(chestScan) * arm * 0.015,
    shZ + arm * 0.05 - pelvisTrail * arm * 0.032
  );
  frame.handL.softRatio = 0.994;
  frame.handR.softRatio = 0.994;
  frame.lookDir.set(headLead * 0.78, scanSlow * 0.13, Math.max(0.35, Math.cos(headLead * 0.9))).normalize();
  frame.headRoll = headLead * 0.065;
  return frame;
}

/**
 * Evaluates a full procedural IK + Bendy Bones animation frame onto `rig`.
 * Returns the suggested finger grip `[left, right]` so `rigSystem` can apply it cleanly.
 */
export function evaluateProceduralAnimation(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  animation: AnimationId,
  time: number,
  posture: PostureType,
  extraArmOutward = 0,
  settings: Partial<ProceduralIkSettings> = {},
  activeRegions?: Record<AnimationCheckRegion, boolean>
): [number, number] | null {
  if (animation === 'none') return null;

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
    collisionMargin: THREE.MathUtils.clamp(
      settings.collisionMargin ?? DEFAULT_PROCEDURAL_IK_SETTINGS.collisionMargin ?? 0.012,
      0,
      0.04
    ),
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
  const frame = sampleProceduralPoseFrame(
    animation,
    time,
    rest,
    metrics,
    posture,
    extraArmOutward,
    cfg
  );

  const doTorso = !activeRegions || activeRegions.torso;
  const doLegs = !activeRegions || activeRegions.legs;
  const doFeet = !activeRegions || activeRegions.feet;
  const doArms = !activeRegions || activeRegions.arms;
  const doHead = !activeRegions || activeRegions.headNeck;
  const doHands = !activeRegions || activeRegions.hands;

  // Parent-aware region isolation: keep hips/spine stationary BEFORE solving child limb IK
  // so isolating arms (e.g. punch_combo / walk / stretch) solves cleanly against the actual upright torso!
  if (!doTorso && !doLegs) {
    const droppedOffset = frame.hipsOffset.clone();
    frame.hipsOffset.set(0, 0, 0);
    frame.handL.target.sub(droppedOffset);
    frame.handR.target.sub(droppedOffset);
  }

  rig.hips.position.set(
    rest.hipsRest.x + frame.hipsOffset.x,
    rest.hipsRest.y + frame.hipsOffset.y,
    rest.hipsRest.z + frame.hipsOffset.z
  );

  if (doTorso) {
    applyBendySpine(rig, frame.spine);
  }

  if (cfg.footLocking) {
    if (frame.footL.target.y < rest.ankleRestY) frame.footL.target.y = rest.ankleRestY;
    if (frame.footR.target.y < rest.ankleRestY) frame.footR.target.y = rest.ankleRestY;
  }

  rig.root.updateMatrixWorld(true);

  // Derive smooth, continuous anatomical arm & leg poles from live world joint positions
  if (doLegs) {
    const hipLWorld = new THREE.Vector3();
    const hipRWorld = new THREE.Vector3();
    rig.thighL.getWorldPosition(hipLWorld);
    rig.thighR.getWorldPosition(hipRWorld);
    const kneeOutHint =
      animation === 'crouch_idle'
        ? 0.22
        : animation === 'dance_groove' || animation === 'celebrate'
          ? 0.15
          : animation === 'combat_idle' || animation === 'punch_combo'
            ? 0.12
            : 0.08;
    computeAnatomicalLegPole(
      hipLWorld,
      frame.footL.target,
      1,
      rest.legLength,
      frame.footRotL.yaw,
      frame.footL.pole,
      kneeOutHint
    );
    computeAnatomicalLegPole(
      hipRWorld,
      frame.footR.target,
      -1,
      rest.legLength,
      frame.footRotR.yaw,
      frame.footR.pole,
      kneeOutHint
    );
  }

  if (doArms) {
    const shLWorld = new THREE.Vector3();
    const shRWorld = new THREE.Vector3();
    rig.upperArmL.getWorldPosition(shLWorld);
    rig.upperArmR.getWorldPosition(shRWorld);
    const lateralHint =
      animation === 'dance_groove' ? 0.16 : animation === 'celebrate' || animation === 'wave' ? 0.12 : 0;
    computeAnatomicalArmPole(shLWorld, frame.handL.target, 1, rest.armLength, frame.handL.pole, lateralHint);
    computeAnatomicalArmPole(shRWorld, frame.handR.target, -1, rest.armLength, frame.handR.pole, lateralHint);
  }

  // Pre-IK spatial adaptation: adapt hand/foot targets & poles to the live character volume
  // BEFORE 2-Bone IK solves joint angles so limbs wrap smoothly around wide/muscular bodies.
  if (cfg.collisionEnabled && !metrics.voxel) {
    const margin = cfg.collisionMargin ?? 0.012;
    const clothing = cfg.includeClothing ?? true;
    if (doArms) {
      adaptIkTargetToBody(rig, metrics, frame.handL.target, frame.handL.pole, 'arm', 1, margin, clothing);
      adaptIkTargetToBody(rig, metrics, frame.handR.target, frame.handR.pole, 'arm', -1, margin, clothing);

      // Prevent left and right hand targets from converging into the same point (e.g. tight guard)
      const handDelta = new THREE.Vector3().subVectors(frame.handL.target, frame.handR.target);
      const minHandSep = Math.max(0.08, metrics.handSize * 0.72) + margin;
      const handDist = handDelta.length();
      if (handDist < minHandSep) {
        if (handDist < 1e-4) handDelta.set(1, 0, 0);
        else handDelta.divideScalar(handDist);
        const push = (minHandSep - handDist) * 0.52;
        frame.handL.target.addScaledVector(handDelta, push);
        frame.handR.target.addScaledVector(handDelta, -push);
      }
    }

    // Adapt high-lifted feet (kicks / jumps) against the torso
    if (doLegs) {
      if (frame.footL.target.y > rest.ankleRestY + rest.legLength * 0.15) {
        adaptIkTargetToBody(rig, metrics, frame.footL.target, frame.footL.pole, 'leg', 1, margin, clothing);
      }
      if (frame.footR.target.y > rest.ankleRestY + rest.legLength * 0.15) {
        adaptIkTargetToBody(rig, metrics, frame.footR.target, frame.footR.pole, 'leg', -1, margin, clothing);
      }
    }
  }

  if (cfg.ikEnabled) {
    if (doLegs) {
      solveTwoBoneIK(rig.thighL, rig.shinL, rig.footL, frame.footL.target, frame.footL.pole, {
        poleSign: 1,
        weight: frame.footL.weight,
        softRatio: frame.footL.softRatio,
      });
      solveTwoBoneIK(rig.thighR, rig.shinR, rig.footR, frame.footR.target, frame.footR.pole, {
        poleSign: 1,
        weight: frame.footR.weight,
        softRatio: frame.footR.softRatio,
      });
    }

    if (doFeet) {
      applyWorldFootOrientation(
        rig.shinL,
        rig.footL,
        frame.footRotL.pitch,
        frame.footRotL.yaw,
        frame.footRotL.roll
      );
      applyWorldFootOrientation(
        rig.shinR,
        rig.footR,
        frame.footRotR.pitch,
        frame.footRotR.yaw,
        frame.footRotR.roll
      );
    } else if (doLegs) {
      applyWorldFootOrientation(rig.shinL, rig.footL, 0, 0.05, 0);
      applyWorldFootOrientation(rig.shinR, rig.footR, 0, -0.05, 0);
    }

    if (doArms) {
      applyClavicleFollow(rig.shoulderL, rig.upperArmL, frame.handL.target, 1, rest.armLength);
      applyClavicleFollow(rig.shoulderR, rig.upperArmR, frame.handR.target, -1, rest.armLength);

      solveTwoBoneIK(rig.upperArmL, rig.forearmL, rig.handL, frame.handL.target, frame.handL.pole, {
        poleSign: -1,
        weight: frame.handL.weight,
        softRatio: frame.handL.softRatio,
      });
      solveTwoBoneIK(rig.upperArmR, rig.forearmR, rig.handR, frame.handR.target, frame.handR.pole, {
        poleSign: -1,
        weight: frame.handR.weight,
        softRatio: frame.handR.softRatio,
      });
    } else {
      const clearZ = 0.12 + extraArmOutward;
      rig.upperArmL.rotation.z = clearZ;
      rig.upperArmR.rotation.z = -clearZ;
    }
  } else {
    const fkLeg = (thigh: THREE.Bone, shin: THREE.Bone, target: THREE.Vector3) => {
      const dz = target.z;
      const lift = Math.max(0, target.y - rest.ankleRestY);
      const pitch = THREE.MathUtils.clamp((-dz / Math.max(0.2, rest.legLength)) * 1.45 - lift * 0.9, -1.2, 1.0);
      const knee = THREE.MathUtils.clamp((lift / Math.max(0.2, rest.legLength)) * 2.2 + 0.08, 0, 2.0);
      thigh.rotation.set(pitch, 0, 0);
      shin.rotation.set(knee, 0, 0);
    };
    const fkArm = (upper: THREE.Bone, fore: THREE.Bone, target: THREE.Vector3, side: 1 | -1) => {
      const dz = target.z - rest.shoulderRestZ;
      const dy = target.y - (rest.shoulderRestY - rest.armLength * 0.85);
      const pitch = THREE.MathUtils.clamp((-dz / Math.max(0.2, rest.armLength)) * 1.3, -1.5, 1.2);
      const abduct =
        side *
        THREE.MathUtils.clamp(0.14 + Math.max(0, dy / Math.max(0.2, rest.armLength)) * 1.6, 0.08, 2.4);
      upper.rotation.set(pitch, 0, abduct);
      fore.rotation.set(-0.22 - Math.max(0, dz) * 0.9, 0, 0);
    };
    if (doLegs) {
      fkLeg(rig.thighL, rig.shinL, frame.footL.target);
      fkLeg(rig.thighR, rig.shinR, frame.footR.target);
    }
    if (doArms) {
      fkArm(rig.upperArmL, rig.forearmL, frame.handL.target, 1);
      fkArm(rig.upperArmR, rig.forearmR, frame.handR.target, -1);
    } else {
      const clearZ = 0.12 + extraArmOutward;
      rig.upperArmL.rotation.z = clearZ;
      rig.upperArmR.rotation.z = -clearZ;
    }
  }

  if (doHead) {
    applyHeadLookAt(rig, frame.lookDir, frame.headRoll, cfg.lookAtStrength);
  }

  rig.root.updateMatrixWorld(true);
  return doHands ? frame.grip : [0, 0];
}
