import * as THREE from 'three';
import type { AnimationId, PostureType } from '../../../types/character';

export type ProceduralAnimCategory = 'base' | 'locomotion' | 'combat' | 'traversal' | 'action';

export type ProceduralAnimationId = Exclude<AnimationId, 'none'>;

export interface ProceduralClipMeta {
  id: ProceduralAnimationId;
  label: string;
  shortLabel: string;
  category: ProceduralAnimCategory;
  duration: number;
  description: string;
  /** Default hand grip [left, right] in 0..1 when the user does not override it. */
  defaultGrip: [number, number];
}

export interface ProceduralIkSettings {
  /** Enables analytical 2-Bone IK for legs and arms (false falls back to FK approximation). */
  ikEnabled: boolean;
  /** Clamps stance feet cleanly to the rig's rest ankle height above y=0. */
  footLocking: boolean;
  /** Controls Bendy Spine Hermite spline curvature & Ribbon limb arc/twist blending (0..1). */
  bendyStrength: number;
  /** Controls head/neck stabilization & look-at responsiveness (0..1). */
  lookAtStrength: number;
  /** Enables pre-IK body spatial adaptation so targets wrap organically around the character. */
  collisionEnabled?: boolean;
  /** Extra safety margin in meters for pre-IK spatial adaptation (default 0.012). */
  collisionMargin?: number;
  /** Whether clothing thickness is included in collider radii (default true). */
  includeClothing?: boolean;
}

export const DEFAULT_PROCEDURAL_IK_SETTINGS: ProceduralIkSettings = {
  ikEnabled: true,
  footLocking: true,
  bendyStrength: 0.65,
  lookAtStrength: 0.6,
  collisionEnabled: true,
  collisionMargin: 0.012,
  includeClothing: true,
};

export interface LimbIkTarget {
  /** Desired world-space position of the end joint (foot or hand). */
  target: THREE.Vector3;
  /** World-space pole point that guides knee (+Z) or elbow (-Z) bend direction. */
  pole: THREE.Vector3;
  /** Blend weight 0..1 (1 = full IK). */
  weight: number;
  /** Soft-extension threshold ratio of (L1 + L2), default 0.94. */
  softRatio?: number;
}

export interface FootOrientationTarget {
  /** World pitch in radians (0 = flat on ground, negative = heel-strike toes up, positive = toe-off heel up). */
  pitch: number;
  /** World yaw in radians (outward toe angle). */
  yaw: number;
  /** World roll in radians. */
  roll: number;
}

export interface BendySpineInput {
  /** Pelvis orientation (radians). */
  pelvisPitch: number;
  pelvisYaw: number;
  pelvisRoll: number;
  /** Target upper torso / chest orientation relative to world (radians). */
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  /** Hermite curve tension & traveling S-curve wave offset. */
  bendyStrength: number;
  /** Optional lateral/sagittal traveling wave phase in radians. */
  wavePhase?: number;
  /** Amplitude of traveling spine wave in radians. */
  waveAmpPitch?: number;
  waveAmpRoll?: number;
  /** Posture bias applied smoothly across the spline. */
  posture: PostureType;
}

export interface ProceduralPoseFrame {
  hipsOffset: THREE.Vector3;
  spine: BendySpineInput;
  footL: LimbIkTarget;
  footR: LimbIkTarget;
  footRotL: FootOrientationTarget;
  footRotR: FootOrientationTarget;
  handL: LimbIkTarget;
  handR: LimbIkTarget;
  /** Desired world-space Look-At direction (normalized) for neck/head stabilization. */
  lookDir: THREE.Vector3;
  /** Extra head tilt (roll) in radians for expressive emotions (wave, dance, look around). */
  headRoll: number;
  /** Suggested finger grip [left, right] in 0..1. */
  grip: [number, number];
}
