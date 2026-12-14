import * as THREE from 'three';
import type { BoneTrack, ParsedClip, ParsedPack, SourceBone, SourceSkeleton } from './glb';

/**
 * Generic BVH (Biovision hierarchy) reader for motion-capture libraries such as
 * CMU (cgspeed conversion) and the Bandai Namco Research Motion Dataset.
 *
 * The result is a `ParsedPack` in Y-up metres that the rest-basis retargeter
 * consumes like any GLB pack. Two things make raw mocap usable as a source:
 *  - the rest pose can be taken from a frame (CMU's frame 0 is a T-pose with
 *    corrective rotations) or from a fixed rotation table (Bandai joints are
 *    offset along their local X, so the zero-rotation pose is meaningless, and
 *    its walk files start mid-stride). The rest must be a neutral standing
 *    pose: the retarget transfers torso and foot motion as a delta from it;
 *  - the motion is yawed to face the rest pose and put on the floor, so a clip
 *    recorded walking diagonally across the stage still plays facing forward.
 */

const DEG_TO_RAD = Math.PI / 180;
const AXES: Record<string, THREE.Vector3> = {
  X: new THREE.Vector3(1, 0, 0),
  Y: new THREE.Vector3(0, 1, 0),
  Z: new THREE.Vector3(0, 0, 1),
};

export interface BvhJoint {
  name: string;
  parentIndex: number;
  offset: [number, number, number];
  channels: string[];
  /** Index of this joint's first channel in a frame row. */
  channelStart: number;
  /** True for synthetic joints created from `End Site` blocks (no channels). */
  endSite: boolean;
}

export interface BvhDocument {
  joints: BvhJoint[];
  frameTime: number;
  /** One row of channel values per frame. */
  frames: Float32Array[];
  channelCount: number;
}

/** Parses BVH text into its hierarchy and raw channel rows. */
export function parseBvh(text: string): BvhDocument {
  const motionAt = text.search(/^\s*MOTION\s*$/m);
  if (motionAt < 0) throw new Error('BVH: missing MOTION section');
  const head = text.slice(0, motionAt);
  const tokens = head.split(/\s+/).filter(Boolean);
  const joints: BvhJoint[] = [];
  const stack: number[] = [];
  let channelCount = 0;
  let pendingName: string | null = null;
  let pendingEnd = false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'ROOT' || tok === 'JOINT') {
      pendingName = tokens[++i];
      pendingEnd = false;
    } else if (tok === 'End') {
      i++; // "Site"
      const parent = stack[stack.length - 1];
      pendingName = `${joints[parent].name}_End`;
      pendingEnd = true;
    } else if (tok === '{') {
      if (pendingName === null) throw new Error('BVH: unexpected "{"');
      joints.push({
        name: pendingName,
        parentIndex: stack.length ? stack[stack.length - 1] : -1,
        offset: [0, 0, 0],
        channels: [],
        channelStart: channelCount,
        endSite: pendingEnd,
      });
      stack.push(joints.length - 1);
      pendingName = null;
    } else if (tok === '}') {
      stack.pop();
    } else if (tok === 'OFFSET') {
      const joint = joints[stack[stack.length - 1]];
      joint.offset = [Number(tokens[i + 1]), Number(tokens[i + 2]), Number(tokens[i + 3])];
      i += 3;
    } else if (tok === 'CHANNELS') {
      const joint = joints[stack[stack.length - 1]];
      const n = Number(tokens[++i]);
      joint.channelStart = channelCount;
      joint.channels = tokens.slice(i + 1, i + 1 + n);
      channelCount += n;
      i += n;
    }
  }

  const motionLines = text.slice(motionAt).split(/\r?\n/);
  let frameTime = 1 / 30;
  const frames: Float32Array[] = [];
  for (const raw of motionLines) {
    const line = raw.trim();
    if (!line || line === 'MOTION' || line.startsWith('Frames:')) continue;
    if (line.startsWith('Frame Time:')) {
      frameTime = Number(line.slice('Frame Time:'.length)) || frameTime;
      continue;
    }
    const values = line.split(/\s+/).map(Number);
    if (values.length < channelCount) continue;
    frames.push(Float32Array.from(values.slice(0, channelCount)));
  }
  return { joints, frameTime, frames, channelCount };
}

/** Local transform of every joint for one frame row (positions already scaled). */
function frameLocals(
  doc: BvhDocument,
  row: Float32Array,
  unitScale: number,
  outPos: THREE.Vector3[],
  outQuat: THREE.Quaternion[],
): void {
  const tmp = new THREE.Quaternion();
  doc.joints.forEach((joint, j) => {
    const pos = outPos[j].set(joint.offset[0], joint.offset[1], joint.offset[2]);
    const quat = outQuat[j].identity();
    joint.channels.forEach((channel, c) => {
      const value = row[joint.channelStart + c];
      const axis = channel[0];
      if (channel.endsWith('position')) {
        if (axis === 'X') pos.x = value;
        else if (axis === 'Y') pos.y = value;
        else if (axis === 'Z') pos.z = value;
      } else if (channel.endsWith('rotation') && AXES[axis]) {
        // BVH composes rotations in the order the channels are listed.
        quat.multiply(tmp.setFromAxisAngle(AXES[axis], value * DEG_TO_RAD));
      }
    });
    pos.multiplyScalar(unitScale);
  });
}

function worldFromLocals(
  doc: BvhDocument,
  pos: THREE.Vector3[],
  quat: THREE.Quaternion[],
  outPos: THREE.Vector3[],
  outQuat: THREE.Quaternion[],
): void {
  doc.joints.forEach((joint, j) => {
    const p = joint.parentIndex;
    if (p < 0) {
      outPos[j].copy(pos[j]);
      outQuat[j].copy(quat[j]);
    } else {
      outPos[j].copy(pos[j]).applyQuaternion(outQuat[p]).add(outPos[p]);
      outQuat[j].copy(outQuat[p]).multiply(quat[j]);
    }
  });
}

export interface BvhPackOptions {
  /** Metres per BVH unit (CMU cgspeed ≈ 0.056444, Bandai 0.01). */
  unitScale: number;
  /** Frame whose local transforms form the rest pose (default: offsets, no rotation). */
  restFrame?: number;
  /**
   * Fixed rest local rotations [x, y, z, w] by joint name, over the offsets
   * (wins over restFrame). The retarget transfers torso/clavicle/foot motion
   * as a delta from rest, so the rest must be a neutral standing pose.
   */
  restRotations?: Readonly<Record<string, readonly [number, number, number, number]>>;
  /** Inclusive source frame range of the clip (default: every frame). */
  range?: [number, number];
  /** Keep every n-th frame (e.g. 4 turns 120 fps into 30 fps). */
  step?: number;
  /**
   * Left/right thigh joints. When given, the motion is yawed so that its mean
   * facing matches the rest pose (recordings often walk diagonally).
   */
  facing?: { left: string; right: string };
}

/** First child that is not an end site. */
function firstChild(doc: BvhDocument, parent: number): number {
  return doc.joints.findIndex((j, i) => i > parent && j.parentIndex === parent && !j.endSite);
}

/**
 * How far the rest pose must rise for its legs to be straight: thigh + shin
 * length plus the stance ankle's height, minus the current hip-joint height
 * (all over the rest floor, averaged over both legs). 0 when a leg chain is
 * incomplete or the rest pose already stands straight.
 */
function straightLegRaise(doc: BvhDocument, restPos: THREE.Vector3[], restWorldPos: THREE.Vector3[], floor: number, thighs: number[]): number {
  let legs = 0;
  let hips = 0;
  let ankle = Infinity;
  for (const thigh of thighs) {
    const knee = firstChild(doc, thigh);
    const foot = knee >= 0 ? firstChild(doc, knee) : -1;
    if (foot < 0) return 0;
    legs += restPos[knee].length() + restPos[foot].length();
    hips += restWorldPos[thigh].y - floor;
    ankle = Math.min(ankle, restWorldPos[foot].y - floor);
  }
  return Math.max(0, (legs - hips) / thighs.length + ankle);
}

function horizontalLeft(positions: THREE.Vector3[], l: number, r: number): THREE.Vector3 {
  const v = positions[l].clone().sub(positions[r]);
  v.y = 0;
  return v.lengthSq() > 1e-12 ? v.normalize() : v;
}

/**
 * Builds a retargetable pack holding one clip named `clipName`.
 * Rest pose: standing on y = 0. Motion: lowest contact over the clip on
 * y = 0, starting above the rest root position horizontally.
 */
export function bvhToPack(file: string, clipName: string, doc: BvhDocument, options: BvhPackOptions): ParsedPack {
  const n = doc.joints.length;
  const { unitScale } = options;
  const step = Math.max(1, Math.round(options.step ?? 1));
  const first = Math.max(0, options.range?.[0] ?? 0);
  const last = Math.min(doc.frames.length - 1, options.range?.[1] ?? doc.frames.length - 1);
  if (last < first) throw new Error(`BVH ${file}: empty frame range`);
  const frameIndices: number[] = [];
  for (let f = first; f <= last; f += step) frameIndices.push(f);

  const vecs = (): THREE.Vector3[] => Array.from({ length: n }, () => new THREE.Vector3());
  const quats = (): THREE.Quaternion[] => Array.from({ length: n }, () => new THREE.Quaternion());

  // Rest locals.
  const restPos = vecs();
  const restQuat = quats();
  if (options.restRotations) {
    doc.joints.forEach((joint, j) => {
      restPos[j].fromArray(joint.offset).multiplyScalar(unitScale);
      const q = options.restRotations![joint.name];
      if (q) restQuat[j].set(q[0], q[1], q[2], q[3]).normalize();
    });
  } else if (options.restFrame !== undefined && doc.frames[options.restFrame]) {
    frameLocals(doc, doc.frames[options.restFrame], unitScale, restPos, restQuat);
  } else {
    doc.joints.forEach((joint, j) => restPos[j].fromArray(joint.offset).multiplyScalar(unitScale));
  }
  const restWorldPos = vecs();
  const restWorldQuat = quats();
  worldFromLocals(doc, restPos, restQuat, restWorldPos, restWorldQuat);

  // Motion locals per kept frame.
  const motionPos = frameIndices.map(() => vecs());
  const motionQuat = frameIndices.map(() => quats());
  frameIndices.forEach((f, k) => frameLocals(doc, doc.frames[f], unitScale, motionPos[k], motionQuat[k]));

  const worldPos = vecs();
  const worldQuat = quats();
  const roots = doc.joints.map((j, i) => (j.parentIndex < 0 ? i : -1)).filter((i) => i >= 0);

  // Facing: yaw every root so the mean motion facing equals the rest facing.
  const leftIdx = options.facing ? doc.joints.findIndex((j) => j.name === options.facing!.left) : -1;
  const rightIdx = options.facing ? doc.joints.findIndex((j) => j.name === options.facing!.right) : -1;
  if (leftIdx >= 0 && rightIdx >= 0) {
    const restLeft = horizontalLeft(restWorldPos, leftIdx, rightIdx);
    const mean = new THREE.Vector3();
    motionPos.forEach((pos, k) => {
      worldFromLocals(doc, pos, motionQuat[k], worldPos, worldQuat);
      mean.add(horizontalLeft(worldPos, leftIdx, rightIdx));
    });
    if (restLeft.lengthSq() > 0.5 && mean.lengthSq() > 1e-8) {
      mean.normalize();
      const yaw = Math.atan2(mean.z, mean.x) - Math.atan2(restLeft.z, restLeft.x);
      // Rotation about +Y by `yaw` maps the mean left vector onto restLeft.
      const q = new THREE.Quaternion().setFromAxisAngle(AXES.Y, yaw);
      motionPos.forEach((pos, k) => {
        for (const r of roots) {
          pos[r].applyQuaternion(q);
          motionQuat[k][r].premultiply(q);
        }
      });
    }
  }

  // Floors: rest pose stands on 0; the motion's lowest point over the clip is 0.
  let restFloor = Infinity;
  for (const p of restWorldPos) restFloor = Math.min(restFloor, p.y);
  let motionFloor = Infinity;
  const startRoot = new THREE.Vector3();
  motionPos.forEach((pos, k) => {
    worldFromLocals(doc, pos, motionQuat[k], worldPos, worldQuat);
    for (const p of worldPos) motionFloor = Math.min(motionFloor, p.y);
    if (k === 0) startRoot.copy(pos[roots[0]]);
  });
  // A rest frame taken mid-stride (Bandai) sits lower than a straight stance,
  // and the retarget measures pelvis motion against it: raise the rest root to
  // the straight-leg standing height so walking frames do not float.
  const raise = leftIdx >= 0 && rightIdx >= 0
    ? straightLegRaise(doc, restPos, restWorldPos, restFloor, [leftIdx, rightIdx])
    : 0;
  for (const r of roots) {
    restPos[r].y += (r === roots[0] ? raise : 0) - restFloor;
    // Horizontal rest root sits under the first motion frame, so 'full' root
    // motion starts at the origin offset the clip was recorded with removed.
    restPos[r].x = startRoot.x;
    restPos[r].z = startRoot.z;
  }
  motionPos.forEach((pos) => {
    for (const r of roots) pos[r].y -= motionFloor;
  });

  // Skeleton.
  const bones: SourceBone[] = doc.joints.map((joint, j) => ({
    name: joint.name,
    parentIndex: joint.parentIndex,
    restPosition: restPos[j].clone(),
    restQuaternion: restQuat[j].clone(),
    restScale: new THREE.Vector3(1, 1, 1),
  }));
  const restWorldPositions = vecs();
  const restWorldQuaternions = quats();
  worldFromLocals(doc, restPos, restQuat, restWorldPositions, restWorldQuaternions);
  const skeleton: SourceSkeleton = {
    bones,
    indexByName: new Map(bones.map((b, i) => [b.name, i])),
    restWorldPositions,
    restWorldQuaternions,
    restWorldScales: bones.map(() => new THREE.Vector3(1, 1, 1)),
  };

  // Tracks: rotations for animated joints, translations where the BVH has
  // position channels (roots, and every joint in Bandai files).
  const dt = doc.frameTime * step;
  const times = Float32Array.from(frameIndices.map((_, k) => k * dt));
  const tracks = new Map<string, BoneTrack>();
  doc.joints.forEach((joint, j) => {
    if (joint.endSite || joint.channels.length === 0) return;
    const hasRotation = joint.channels.some((c) => c.endsWith('rotation'));
    const hasPosition = joint.channels.some((c) => c.endsWith('position'));
    const rotations = hasRotation ? new Float32Array(frameIndices.length * 4) : undefined;
    const translations = hasPosition ? new Float32Array(frameIndices.length * 3) : undefined;
    const prev = new THREE.Quaternion();
    frameIndices.forEach((_, k) => {
      if (rotations) {
        const q = motionQuat[k][j];
        // Keep consecutive keys in the same hemisphere for clean slerps.
        if (k > 0 && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        q.toArray(rotations, k * 4);
        prev.copy(q);
      }
      if (translations) motionPos[k][j].toArray(translations, k * 3);
    });
    tracks.set(joint.name, { times, rotations, translations, interpolation: 'LINEAR' });
  });

  const clip: ParsedClip = {
    name: clipName,
    duration: frameIndices.length > 1 ? times[times.length - 1] : 0,
    tracks,
  };
  return { file, skeleton, clips: new Map([[clipName, clip]]) };
}

/** Convenience: parse text and build the pack in one go. */
export function parseBvhToPack(file: string, clipName: string, text: string, options: BvhPackOptions): ParsedPack {
  return bvhToPack(file, clipName, parseBvh(text), options);
}

/**
 * Finds a loop [start, end] inside `doc` whose end pose matches its start pose
 * (local joint rotations, root height and their velocities), with a length
 * between minSeconds and maxSeconds. Used offline to cut seamless cycles.
 */
export function findBvhLoop(
  doc: BvhDocument,
  options: {
    unitScale: number;
    minSeconds: number;
    maxSeconds: number;
    from?: number;
    to?: number;
    step?: number;
    /** Reject quiet stretches: minimum mean pose change per second. */
    minSpeed?: number;
    /** Reject turning stretches: maximum root heading spread (radians). */
    maxYawSpread?: number;
  },
): { start: number; end: number; cost: number; speed: number } {
  const step = Math.max(1, options.step ?? 1);
  const from = options.from ?? 0;
  const to = Math.min(doc.frames.length - 1, options.to ?? doc.frames.length - 1);
  const n = doc.joints.length;
  const roots = doc.joints.map((j, i) => (j.parentIndex < 0 ? i : -1)).filter((i) => i >= 0);
  const pos = Array.from({ length: n }, () => new THREE.Vector3());
  const quat = Array.from({ length: n }, () => new THREE.Quaternion());
  const yawFree = new THREE.Quaternion();
  const features: number[][] = [];
  const yaws: number[] = [];
  for (let f = from; f <= to; f++) {
    frameLocals(doc, doc.frames[f], options.unitScale, pos, quat);
    const feature: number[] = [];
    doc.joints.forEach((joint, j) => {
      if (joint.endSite) return;
      let q = quat[j];
      if (roots.includes(j)) {
        // Ignore heading so a straight walk loops regardless of direction.
        const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
        if (j === roots[0]) yaws.push(e.y);
        q = yawFree.setFromEuler(new THREE.Euler(e.x, 0, e.z, 'YXZ'));
      }
      const s = q.w < 0 ? -1 : 1;
      feature.push(q.x * s, q.y * s, q.z * s, q.w * s);
    });
    for (const r of roots) feature.push(pos[r].y * 4);
    features.push(feature);
  }
  const dist = (a: number[], b: number[]): number => {
    let d = 0;
    for (let i = 0; i < a.length; i++) d += (a[i] - b[i]) ** 2;
    return d;
  };
  const minLen = Math.round(options.minSeconds / doc.frameTime);
  const maxLen = Math.round(options.maxSeconds / doc.frameTime);
  const v = Math.max(1, Math.round(0.05 / doc.frameTime));
  // Prefix sums of per-frame pose change, for the mean speed of any stretch.
  const travel = [0];
  for (let k = 1; k < features.length; k++) travel.push(travel[k - 1] + Math.sqrt(dist(features[k - 1], features[k])));
  // Unwrapped heading for the turn check.
  for (let k = 1; k < yaws.length; k++) {
    while (yaws[k] - yaws[k - 1] > Math.PI) yaws[k] -= 2 * Math.PI;
    while (yaws[k] - yaws[k - 1] < -Math.PI) yaws[k] += 2 * Math.PI;
  }
  let best = { start: from, end: Math.min(to, from + minLen), cost: Infinity, speed: 0 };
  for (let i = v; i + minLen < features.length - v; i += step) {
    let yMin = yaws[i] ?? 0;
    let yMax = yMin;
    for (let k = i; k < i + minLen && k < yaws.length; k++) {
      yMin = Math.min(yMin, yaws[k]);
      yMax = Math.max(yMax, yaws[k]);
    }
    for (let len = minLen; len <= maxLen && i + len < features.length - v; len += step) {
      const j = i + len;
      for (let k = j - step + 1; k <= j && k < yaws.length; k++) {
        if (k < i + minLen) continue;
        yMin = Math.min(yMin, yaws[k]);
        yMax = Math.max(yMax, yaws[k]);
      }
      if (options.maxYawSpread !== undefined && yMax - yMin > options.maxYawSpread) break;
      const speed = (travel[j] - travel[i]) / (len * doc.frameTime);
      if (options.minSpeed !== undefined && speed < options.minSpeed) continue;
      const cost = dist(features[i], features[j])
        + dist(features[i - v], features[j - v])
        + dist(features[i + v], features[j + v]);
      if (cost < best.cost) best = { start: from + i, end: from + j, cost, speed };
    }
  }
  return best;
}
