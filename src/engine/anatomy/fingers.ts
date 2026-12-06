import * as THREE from 'three';
import type { BodyMetrics } from './bodyMetrics';
import { BONE_INDEX } from './skinWeights';

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

export const FINGERS = [
  { name: 'Thumb', x: -0.33, y: -0.34, z: 0.104, length: 0.67, radius: 0.135, spread: -0.94, curl: 0.36 },
  { name: 'Index', x: -0.337, y: -0.765, z: 0.016, length: 0.69, radius: 0.104, spread: -0.08, curl: 0.10 },
  { name: 'Middle', x: -0.114, y: -0.805, z: 0.011, length: 0.765, radius: 0.108, spread: -0.018, curl: 0.14 },
  { name: 'Ring', x: 0.111, y: -0.774, z: 0.009, length: 0.716, radius: 0.100, spread: 0.043, curl: 0.18 },
  { name: 'Pinky', x: 0.319, y: -0.695, z: 0.005, length: 0.558, radius: 0.083, spread: 0.126, curl: 0.23 },
] as const;

export const FINGER_SEGMENTS = [0.45, 0.32, 0.23] as const;
const THUMB_SEGMENTS = [0.42, 0.32, 0.26] as const;
export const FINGER_JOINT_COUNT = FINGERS.length * FINGER_SEGMENTS.length;
const BASE_BONE_COUNT = BONE_INDEX.footR + 1;

export interface FingerLayout {
  name: typeof FINGERS[number]['name'];
  joints: THREE.Vector3[];
  axes: THREE.Quaternion[];
  flexAxes: THREE.Vector3[];
  radius: number;
  widthRadius: number;
  indices: number[];
}

export function handTwist(side: -1 | 1): number {
  return -side * Math.PI * 0.30;
}

type HandDimensions = Pick<BodyMetrics, 'handSize' | 'fingerLength' | 'palmWidth' | 'fingerThickness'>;

export function getFingerLayout(hand: HandDimensions, side: -1 | 1): FingerLayout[] {
  const { handSize: size, fingerLength, palmWidth, fingerThickness } = hand;
  const wrist = new THREE.Quaternion().setFromAxisAngle(UP, handTwist(side));
  return FINGERS.map((finger, i) => {
    const thumb = finger.name === 'Thumb';
    const base = new THREE.Vector3(side * finger.x * palmWidth, finger.y, finger.z).multiplyScalar(size).applyQuaternion(wrist);
    const joints = [base];
    const axes: THREE.Quaternion[] = [];
    const length = size * finger.length * fingerLength;
    const proportions = thumb ? THUMB_SEGMENTS : FINGER_SEGMENTS;
    for (const [segment, fraction] of proportions.entries()) {
      const splay = finger.spread * (1 - segment * (thumb ? 0.23 : 0.20));
      const bend = new THREE.Euler(-finger.curl - segment * 0.092, 0, side * splay, 'ZXY');
      const axis = wrist.clone().multiply(new THREE.Quaternion().setFromEuler(bend));
      axes.push(axis);
      joints.push(DOWN.clone().applyQuaternion(axis).multiplyScalar(length * fraction).add(joints[segment]));
    }
    const flexAxes = axes.map((axis, segment) => new THREE.Vector3(
      thumb && segment === 0 ? -0.64 : -1, 0, thumb && segment === 0 ? side * 0.77 : 0,
    ).normalize().applyQuaternion(axis));
    const offset = BASE_BONE_COUNT + (side > 0 ? 0 : FINGER_JOINT_COUNT) + i * FINGER_SEGMENTS.length;
    const radius = size * finger.radius * fingerThickness;
    return {
      name: finger.name,
      joints,
      axes,
      flexAxes,
      radius,
      widthRadius: thumb ? radius * 0.88 : Math.min(radius * 0.91, size * palmWidth * 0.102),
      indices: FINGER_SEGMENTS.map((_, segment) => offset + segment),
    };
  });
}
