import * as THREE from 'three';

/**
 * Minimal dependency-free GLB animation reader (stripped Cinevva packs and
 * Mixamo-rigged glTF).
 * Parses node TRS hierarchy + animation samplers (LINEAR/STEP) and samples
 * world-space bone transforms. Works identically in browser and Node tests.
 */

export interface SourceBone {
  name: string;
  parentIndex: number;
  restPosition: THREE.Vector3;
  restQuaternion: THREE.Quaternion;
  restScale: THREE.Vector3;
}

export interface SourceSkeleton {
  bones: SourceBone[];
  indexByName: Map<string, number>;
  /** World transforms at node rest pose (no animation applied). */
  restWorldPositions: THREE.Vector3[];
  restWorldQuaternions: THREE.Quaternion[];
  /**
   * Accumulated rest scale per bone (scale channels are ignored). Mixamo/FBX
   * exports keep bones in centimetres under a 0.01-scaled armature node.
   */
  restWorldScales: THREE.Vector3[];
}

export interface BoneTrack {
  times: Float32Array;
  rotations?: Float32Array; // 4 per key (x,y,z,w)
  translations?: Float32Array; // 3 per key
  /** Key times of each channel; glTF lets rotation and translation use different inputs. */
  rotationTimes?: Float32Array;
  translationTimes?: Float32Array;
  interpolation: string;
}

export interface ParsedClip {
  name: string;
  duration: number;
  tracks: Map<string, BoneTrack>;
}

export interface ParsedPack {
  file: string;
  skeleton: SourceSkeleton;
  clips: Map<string, ParsedClip>;
}

const COMPONENT_TYPES: Record<number, { Array: typeof Float32Array | typeof Uint32Array | typeof Uint16Array | typeof Uint8Array; size: number }> = {
  5126: { Array: Float32Array, size: 4 },
  5125: { Array: Uint32Array, size: 4 },
  5123: { Array: Uint16Array, size: 2 },
  5121: { Array: Uint8Array, size: 1 },
};
const TYPE_COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}
interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}
interface GltfNode {
  name?: string;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  mesh?: number;
  skin?: number;
}

function readAccessor(
  accessors: GltfAccessor[],
  bufferViews: GltfBufferView[],
  bin: ArrayBuffer,
  index: number,
): Float32Array {
  const acc = accessors[index];
  const bv = bufferViews[acc.bufferView];
  const comp = COMPONENT_TYPES[acc.componentType];
  if (!comp) throw new Error(`unsupported glTF componentType ${acc.componentType}`);
  const ncomp = TYPE_COMPONENTS[acc.type];
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? comp.size * ncomp;
  const view = new DataView(bin);
  const out = new Float32Array(acc.count * ncomp);
  for (let i = 0; i < acc.count; i++) {
    const base = start + i * stride;
    for (let k = 0; k < ncomp; k++) {
      const o = base + k * comp.size;
      if (acc.componentType === 5126) out[i * ncomp + k] = view.getFloat32(o, true);
      else if (acc.componentType === 5125) out[i * ncomp + k] = view.getUint32(o, true);
      else if (acc.componentType === 5123) out[i * ncomp + k] = view.getUint16(o, true);
      else out[i * ncomp + k] = view.getUint8(o);
    }
  }
  return out;
}

export function parseGlbPack(file: string, data: ArrayBuffer): ParsedPack {
  const view = new DataView(data);
  if (view.byteLength < 20 || view.getUint32(0, false) !== 0x676C5446) {
    throw new Error(`cinevva pack ${file}: not a GLB file`);
  }
  const jsonLength = view.getUint32(12, true);
  const jsonText = new TextDecoder().decode(new Uint8Array(data, 20, jsonLength));
  const gltf = JSON.parse(jsonText) as {
    nodes?: GltfNode[];
    scenes?: Array<{ nodes?: number[] }>;
    scene?: number;
    accessors?: GltfAccessor[];
    bufferViews?: GltfBufferView[];
    animations?: Array<{
      name?: string;
      samplers: Array<{ input: number; output: number; interpolation?: string }>;
      channels: Array<{ sampler: number; target: { node: number; path: string } }>;
    }>;
  };
  const nodes = gltf.nodes ?? [];
  const accessors = gltf.accessors ?? [];
  const bufferViews = gltf.bufferViews ?? [];

  // Binary chunk: first chunk after JSON.
  let bin: ArrayBuffer = new ArrayBuffer(0);
  let offset = 20 + jsonLength;
  while (offset + 8 <= view.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    if (chunkType === 0x004E4942) {
      bin = data.slice(offset + 8, offset + 8 + chunkLength);
      break;
    }
    offset += 8 + chunkLength;
  }

  // Bone hierarchy in topological (parent-first) order, mesh/camera nodes skipped.
  const parentOf = new Map<number, number>();
  nodes.forEach((node, i) => (node.children ?? []).forEach((c) => parentOf.set(c, i)));
  const roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !parentOf.has(i));
  const order: number[] = [];
  const visited = new Set<number>();
  const visit = (i: number, trail: Set<number>) => {
    if (visited.has(i) || trail.has(i)) return;
    trail.add(i);
    order.push(i);
    visited.add(i);
    (nodes[i].children ?? []).forEach((c) => visit(c, trail));
    trail.delete(i);
  };
  roots.forEach((r) => visit(r, new Set()));
  nodes.forEach((_, i) => visit(i, new Set())); // any orphans, parent-first still holds via parentOf remap below

  const indexByName = new Map<string, number>();
  const bones: SourceBone[] = [];
  const gltfIndexToBone = new Map<number, number>();
  for (const gi of order) {
    const node = nodes[gi];
    if (node.mesh !== undefined || node.skin !== undefined) continue;
    const name = node.name ?? `node-${gi}`;
    if (indexByName.has(name)) continue;
    gltfIndexToBone.set(gi, bones.length);
    indexByName.set(name, bones.length);
    bones.push({
      name,
      parentIndex: -1,
      restPosition: new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
      restQuaternion: new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      restScale: new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
    });
  }
  bones.forEach((bone, i) => {
    // Parent in glTF terms: find via order position.
    const gi = order.filter((g) => gltfIndexToBone.get(g) === i)[0];
    const parent = parentOf.get(gi);
    bone.parentIndex = parent !== undefined ? (gltfIndexToBone.get(parent) ?? -1) : -1;
  });

  // Rest world transforms via FK.
  const restWorldPositions: THREE.Vector3[] = [];
  const restWorldQuaternions: THREE.Quaternion[] = [];
  const restWorldScales: THREE.Vector3[] = [];
  bones.forEach((bone) => {
    if (bone.parentIndex < 0) {
      restWorldPositions.push(bone.restPosition.clone());
      restWorldQuaternions.push(bone.restQuaternion.clone());
      restWorldScales.push(bone.restScale.clone());
    } else {
      const p = bone.parentIndex;
      const scaled = bone.restPosition.clone().multiply(restWorldScales[p]);
      restWorldPositions.push(scaled.applyQuaternion(restWorldQuaternions[p]).add(restWorldPositions[p]));
      restWorldQuaternions.push(restWorldQuaternions[p].clone().multiply(bone.restQuaternion));
      restWorldScales.push(restWorldScales[p].clone().multiply(bone.restScale));
    }
  });

  const clips = new Map<string, ParsedClip>();
  for (const anim of gltf.animations ?? []) {
    const name = anim.name ?? '';
    const tracks = new Map<string, BoneTrack>();
    let duration = 0;
    for (const sampler of anim.samplers) {
      const timesAcc = accessors[sampler.input];
      if (timesAcc?.max?.length) duration = Math.max(duration, timesAcc.max[0]);
    }
    for (const channel of anim.channels) {
      const nodeName = nodes[channel.target.node]?.name;
      if (!nodeName || channel.target.path === 'scale' || channel.target.path === 'weights') continue;
      const sampler = anim.samplers[channel.sampler];
      if (!sampler) continue;
      const times = readAccessor(accessors, bufferViews, bin, sampler.input);
      const interpolation = sampler.interpolation ?? 'LINEAR';
      let values = readAccessor(accessors, bufferViews, bin, sampler.output);
      const width = channel.target.path === 'rotation' ? 4 : 3;
      if (interpolation === 'CUBICSPLINE') {
        // [inTangent, value, outTangent] per key: keep the values, sample linearly.
        const keyed = new Float32Array(times.length * width);
        for (let k = 0; k < times.length; k++) {
          keyed.set(values.subarray((k * 3 + 1) * width, (k * 3 + 2) * width), k * width);
        }
        values = keyed;
      }
      const existing = tracks.get(nodeName) ?? ({ times, interpolation: interpolation === 'STEP' ? 'STEP' : 'LINEAR' } as BoneTrack);
      if (channel.target.path === 'rotation') {
        existing.rotations = values;
        existing.rotationTimes = times;
      } else if (channel.target.path === 'translation') {
        existing.translations = values;
        existing.translationTimes = times;
      } else continue;
      tracks.set(nodeName, existing);
    }
    clips.set(name, { name, duration, tracks });
  }

  return {
    file,
    skeleton: { bones, indexByName, restWorldPositions, restWorldQuaternions, restWorldScales },
    clips,
  };
}

function sampleTrackTimes(times: Float32Array, t: number): [number, number, number] {
  // Returns [keyIndex, nextIndex, factor].
  if (times.length === 0) return [0, 0, 0];
  if (t <= times[0]) return [0, 0, 0];
  const last = times.length - 1;
  if (t >= times[last]) return [last, last, 0];
  let lo = 0;
  let hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  return [lo, hi, span > 0 ? (t - times[lo]) / span : 0];
}

const tmpQa = new THREE.Quaternion();
const tmpQb = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

/** Samples one clip at time t, returning world positions/quaternions per skeleton bone. */
export function sampleSourceClip(
  skeleton: SourceSkeleton,
  clip: ParsedClip,
  time: number,
  outPositions: THREE.Vector3[],
  outQuaternions: THREE.Quaternion[],
): void {
  const bones = skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i];
    let pos = bone.restPosition;
    let quat = bone.restQuaternion;
    const track = clip.tracks.get(bone.name);
    if (track) {
      const rotationTimes = track.rotationTimes ?? track.times;
      const translationTimes = track.translationTimes ?? track.times;
      if (track.rotations && rotationTimes.length > 0) {
        const [a, b, f] = sampleTrackTimes(rotationTimes, time);
        tmpQa.set(
          track.rotations[a * 4], track.rotations[a * 4 + 1],
          track.rotations[a * 4 + 2], track.rotations[a * 4 + 3],
        ).normalize();
        if (b !== a && track.interpolation !== 'STEP') {
          tmpQb.set(
            track.rotations[b * 4], track.rotations[b * 4 + 1],
            track.rotations[b * 4 + 2], track.rotations[b * 4 + 3],
          ).normalize();
          quat = tmpQa.clone().slerp(tmpQb, f);
        } else {
          quat = tmpQa.clone();
        }
      }
      if (track.translations && translationTimes.length > 0) {
        const [a, b, f] = sampleTrackTimes(translationTimes, time);
        if (b !== a && track.interpolation !== 'STEP') {
          tmpV.set(
            track.translations[a * 3] + (track.translations[b * 3] - track.translations[a * 3]) * f,
            track.translations[a * 3 + 1] + (track.translations[b * 3 + 1] - track.translations[a * 3 + 1]) * f,
            track.translations[a * 3 + 2] + (track.translations[b * 3 + 2] - track.translations[a * 3 + 2]) * f,
          );
        } else {
          tmpV.set(track.translations[a * 3], track.translations[a * 3 + 1], track.translations[a * 3 + 2]);
        }
        pos = tmpV.clone();
      }
    }
    const parent = bone.parentIndex;
    if (parent < 0) {
      outPositions[i].copy(pos);
      outQuaternions[i].copy(quat);
    } else {
      // Child translations live in the parent's scaled space (cm under a
      // 0.01 armature for Mixamo); UAL packs have unit scale throughout.
      outPositions[i].copy(pos).multiply(skeleton.restWorldScales[parent])
        .applyQuaternion(outQuaternions[parent]).add(outPositions[parent]);
      outQuaternions[i].copy(outQuaternions[parent]).multiply(quat);
    }
  }
}

export function wrapClipTime(clip: ParsedClip, loop: boolean, time: number): number {
  const d = clip.duration;
  if (!(d > 0)) return 0;
  if (loop) return ((time % d) + d) % d;
  return THREE.MathUtils.clamp(time, 0, d);
}
