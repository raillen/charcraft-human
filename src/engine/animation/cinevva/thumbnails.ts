/**
 * Stick-figure thumbnails for the Cinevva clip library.
 *
 * `computeClipThumbnail` samples a source clip (on the source skeleton, before
 * retargeting) and projects a small set of joints onto a 3/4 front view. The
 * result is a few frames of quantised 2D points that the UI draws as an SVG
 * card; motions get several frames so the card can play them on hover.
 *
 * Thumbnails are baked offline by `tools/build_anim_thumbnails.ts` into
 * `public/assets/animations/thumbnails.json` so the browser never has to parse
 * the GLB packs just to show the library.
 */
import * as THREE from 'three';
import { sampleSourceClip, type ParsedClip, type SourceSkeleton } from './glb';

export const THUMB_JOINTS = [
  'pelvis', 'spine_02', 'spine_03', 'neck_01', 'Head',
  'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r',
] as const;

const J = (name: (typeof THUMB_JOINTS)[number]) => THUMB_JOINTS.indexOf(name);

/** Segment list: [from, to, side] where side 0 = centre, 1 = left, 2 = right. */
export const THUMB_SEGMENTS: ReadonlyArray<readonly [number, number, 0 | 1 | 2]> = [
  [J('pelvis'), J('spine_02'), 0],
  [J('spine_02'), J('spine_03'), 0],
  [J('spine_03'), J('neck_01'), 0],
  [J('neck_01'), J('Head'), 0],
  [J('spine_03'), J('upperarm_l'), 1],
  [J('upperarm_l'), J('lowerarm_l'), 1],
  [J('lowerarm_l'), J('hand_l'), 1],
  [J('spine_03'), J('upperarm_r'), 2],
  [J('upperarm_r'), J('lowerarm_r'), 2],
  [J('lowerarm_r'), J('hand_r'), 2],
  [J('pelvis'), J('thigh_l'), 1],
  [J('thigh_l'), J('calf_l'), 1],
  [J('calf_l'), J('foot_l'), 1],
  [J('foot_l'), J('ball_l'), 1],
  [J('pelvis'), J('thigh_r'), 2],
  [J('thigh_r'), J('calf_r'), 2],
  [J('calf_r'), J('foot_r'), 2],
  [J('foot_r'), J('ball_r'), 2],
];

export const THUMB_HEAD_INDEX = J('Head');
export const THUMB_NECK_INDEX = J('neck_01');

/** Quantisation range of every coordinate (0..THUMB_GRID). */
export const THUMB_GRID = 100;

export interface ClipThumbnail {
  /** Frames of [x, y, depth] per joint, flattened, each in 0..THUMB_GRID (y down). */
  frames: number[][];
}

export interface ThumbnailFile {
  version: 1;
  joints: readonly string[];
  clips: Record<string, ClipThumbnail>;
}

/** Candidate camera yaws: 3/4 front, and a near-profile for strides/lying poses. */
const VIEW_YAWS = [28, 65].map((d) => THREE.MathUtils.degToRad(d));

function pickJoints(skeleton: SourceSkeleton, worldPos: THREE.Vector3[]): THREE.Vector3[] {
  return THUMB_JOINTS.map((name) => {
    const idx = skeleton.indexByName.get(name);
    return idx === undefined ? new THREE.Vector3() : worldPos[idx].clone();
  });
}

/** Samples `frameCount` evenly spaced frames (a single mid frame for 1). */
export function computeClipThumbnail(
  skeleton: SourceSkeleton,
  clip: ParsedClip,
  frameCount: number,
): ClipThumbnail {
  const n = skeleton.bones.length;
  const pos = Array.from({ length: n }, () => new THREE.Vector3());
  const quat = Array.from({ length: n }, () => new THREE.Quaternion());
  const pelvis = J('pelvis');

  const centred: THREE.Vector3[][] = [];
  for (let f = 0; f < frameCount; f++) {
    const t = frameCount === 1 ? clip.duration * 0.5 : (clip.duration * f) / frameCount;
    sampleSourceClip(skeleton, clip, t, pos, quat);
    // sampleSourceClip already returns world-space transforms.
    const joints = pickJoints(skeleton, pos);
    // In place: cancel horizontal root travel so walking cycles stay framed.
    const ox = joints[pelvis].x;
    const oz = joints[pelvis].z;
    centred.push(joints.map((p) => new THREE.Vector3(p.x - ox, p.y, p.z - oz)));
  }

  // Pick the view that spreads the figure widest (a stride or a plank reads
  // better near profile, an idle reads better 3/4 front).
  let bestYaw = VIEW_YAWS[0];
  let bestSpread = -Infinity;
  for (const yaw of VIEW_YAWS) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let spread = 0;
    for (const frame of centred) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of frame) {
        const x = p.x * c + p.z * s;
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
      spread += hi - lo;
    }
    // Favour the 3/4 view unless profile is clearly more readable.
    if (yaw !== VIEW_YAWS[0]) spread *= 0.8;
    if (spread > bestSpread) {
      bestSpread = spread;
      bestYaw = yaw;
    }
  }
  const cos = Math.cos(bestYaw);
  const sin = Math.sin(bestYaw);
  const raw = centred.map((frame) => frame.map((p) => new THREE.Vector3(
    p.x * cos + p.z * sin,
    p.y,
    -p.x * sin + p.z * cos,
  )));

  // Shared framing over every frame: square box, feet on the bottom margin.
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const frame of raw) for (const p of frame) { min.min(p); max.max(p); }
  const restHeight = skeletonRestHeight(skeleton);
  const span = Math.max(max.x - min.x, max.y - min.y, restHeight * 1.05, 1e-6);
  const margin = 0.08;
  const scale = (THUMB_GRID * (1 - margin * 2)) / span;
  const cx = (min.x + max.x) / 2;
  const depthSpan = Math.max(max.z - min.z, 1e-6);
  const q = (v: number) => Math.max(0, Math.min(THUMB_GRID, Math.round(v)));

  return {
    frames: raw.map((frame) => frame.flatMap((p) => [
      q(THUMB_GRID / 2 + (p.x - cx) * scale),
      q(THUMB_GRID * (1 - margin) - (p.y - min.y) * scale),
      q(((p.z - min.z) / depthSpan) * THUMB_GRID),
    ])),
  };
}

function skeletonRestHeight(skeleton: SourceSkeleton): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of skeleton.restWorldPositions) {
    lo = Math.min(lo, p.y);
    hi = Math.max(hi, p.y);
  }
  return Number.isFinite(hi - lo) && hi > lo ? hi - lo : 1.7;
}

/** Point `i` of a frame as [x, y, depth]. */
export function thumbJoint(frame: readonly number[], i: number): [number, number, number] {
  return [frame[i * 3], frame[i * 3 + 1], frame[i * 3 + 2]];
}
