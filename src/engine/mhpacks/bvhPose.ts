import * as THREE from 'three';
import type { BoneTrack, ParsedClip, ParsedPack, SourceBone, SourceSkeleton } from '../animation/cinevva/glb';
import type { LoadedCinevvaClip } from '../animation/cinevva/loader';
import type { MhPackPoseAsset } from './types';

const DEG_TO_RAD = Math.PI / 180;
const BVH_TO_YUP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

/** Maps MakeHuman BVH bone names (default rig) onto Cinevva/MPFB2 source bone keys. */
const BVH_TO_SOURCE_NAME: Record<string, string> = {
  root: 'pelvis',
  spine05: 'spine_01',
  spine03: 'spine_02',
  spine01: 'spine_03',
  neck01: 'neck_01',
  head: 'Head',
  'clavicle.L': 'clavicle_l',
  'upperarm01.L': 'upperarm_l',
  'lowerarm01.L': 'lowerarm_l',
  'wrist.L': 'hand_l',
  'clavicle.R': 'clavicle_r',
  'upperarm01.R': 'upperarm_r',
  'lowerarm01.R': 'lowerarm_r',
  'wrist.R': 'hand_r',
  'upperleg01.L': 'thigh_l',
  'lowerleg01.L': 'calf_l',
  'foot.L': 'foot_l',
  'toe1-1.L': 'ball_l',
  'upperleg01.R': 'thigh_r',
  'lowerleg01.R': 'calf_r',
  'foot.R': 'foot_r',
  'toe1-1.R': 'ball_r',
};

const FINGER_DIGIT_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

function mapBvhBoneName(raw: string): string {
  if (BVH_TO_SOURCE_NAME[raw]) return BVH_TO_SOURCE_NAME[raw];
  const fm = /^finger([1-5])-([1-3])\.([LR])$/.exec(raw);
  if (fm) {
    const digit = FINGER_DIGIT_NAMES[Number(fm[1]) - 1];
    return `${digit}_0${fm[2]}_${fm[3].toLowerCase()}`;
  }
  return raw;
}

interface RawBvhJoint {
  name: string;
  parentIndex: number;
  offset: THREE.Vector3;
  channels: string[];
  channelOffset: number;
}

/**
 * Parses a MakeHuman Community `.bvh` pose/motion file into a `ParsedPack`
 * compatible with the Cinevva rest-basis quaternion retargeter (in Y-up meters).
 */
export function parseMakeHumanBvhToPack(id: string, rawText: string): ParsedPack {
  const lines = rawText.split(/\r?\n/);
  const joints: RawBvhJoint[] = [];
  const stack: number[] = [];
  let totalChannels = 0;
  let inEndSite = false;
  let endDepth = 0;
  let i = 0;

  // 1. Parse HIERARCHY
  while (i < lines.length) {
    const s = lines[i++].trim();
    if (!s) continue;
    if (s === 'MOTION') break;

    if (s.startsWith('ROOT ') || s.startsWith('JOINT ')) {
      const rawName = s.split(/\s+/)[1];
      const mapped = mapBvhBoneName(rawName);
      const parentIndex = stack.length > 0 ? stack[stack.length - 1] : -1;
      const idx = joints.length;
      joints.push({
        name: mapped,
        parentIndex,
        offset: new THREE.Vector3(),
        channels: [],
        channelOffset: totalChannels,
      });
      stack.push(idx);
    } else if (s.startsWith('End Site')) {
      inEndSite = true;
      endDepth = 0;
    } else if (s === '{') {
      if (inEndSite) endDepth++;
    } else if (s === '}') {
      if (inEndSite) {
        endDepth--;
        if (endDepth <= 0) inEndSite = false;
      } else {
        stack.pop();
      }
    } else if (s.startsWith('OFFSET ') && !inEndSite && stack.length > 0) {
      const ps = s.split(/\s+/);
      const j = joints[stack[stack.length - 1]];
      // Convert MakeHuman decimeters -> meters (and Z-up -> Y-up at root)
      const ox = parseFloat(ps[1]) * 0.1;
      const oy = parseFloat(ps[2]) * 0.1;
      const oz = parseFloat(ps[3]) * 0.1;
      j.offset.set(ox, oy, oz);
      if (j.parentIndex < 0) {
        j.offset.applyQuaternion(BVH_TO_YUP);
      }
    } else if (s.startsWith('CHANNELS ') && !inEndSite && stack.length > 0) {
      const ps = s.split(/\s+/);
      const count = parseInt(ps[1], 10);
      const j = joints[stack[stack.length - 1]];
      j.channels = ps.slice(2, 2 + count);
      j.channelOffset = totalChannels;
      totalChannels += count;
    }
  }

  // 2. Parse MOTION frames
  let frameTime = 1 / 24;
  const frames: number[][] = [];
  while (i < lines.length) {
    const s = lines[i++].trim();
    if (!s) continue;
    if (s.startsWith('Frames:')) continue;
    if (s.startsWith('Frame Time:')) {
      const ft = parseFloat(s.split(':')[1]);
      if (Number.isFinite(ft) && ft > 0) frameTime = ft;
      continue;
    }
    const vals = s.split(/\s+/).map(Number);
    if (vals.length >= totalChannels) {
      frames.push(vals);
    }
  }
  if (frames.length === 0) {
    frames.push(new Array(totalChannels).fill(0));
  }

  // 3. Build SourceSkeleton (root rotated from BVH Z-up to Y-up, children aligned in BVH frame)
  const bones: SourceBone[] = joints.map((j) => ({
    name: j.name,
    parentIndex: j.parentIndex,
    restPosition: j.offset.clone(),
    restQuaternion: j.parentIndex < 0 ? BVH_TO_YUP.clone() : new THREE.Quaternion(),
    restScale: new THREE.Vector3(1, 1, 1),
  }));

  const indexByName = new Map<string, number>();
  bones.forEach((b, idx) => indexByName.set(b.name, idx));

  const restWorldPositions: THREE.Vector3[] = new Array(bones.length);
  const restWorldQuaternions: THREE.Quaternion[] = new Array(bones.length);
  let minRestY = Infinity;
  for (let b = 0; b < bones.length; b++) {
    const bone = bones[b];
    if (bone.parentIndex < 0) {
      restWorldPositions[b] = bone.restPosition.clone();
      restWorldQuaternions[b] = bone.restQuaternion.clone();
    } else {
      const pPos = restWorldPositions[bone.parentIndex];
      const pQuat = restWorldQuaternions[bone.parentIndex];
      restWorldPositions[b] = pPos.clone().add(bone.restPosition.clone().applyQuaternion(pQuat));
      restWorldQuaternions[b] = pQuat.clone().multiply(bone.restQuaternion);
    }
    if (restWorldPositions[b].y < minRestY) minRestY = restWorldPositions[b].y;
  }

  // Ground the BVH source skeleton at y=0 so `sourcePelvisRestY > 0` matches Cinevva's leg-ratio scaling
  const groundOffsetY = Number.isFinite(minRestY) && minRestY < 0.2 ? -minRestY + 0.04 : 0;
  if (groundOffsetY !== 0 && bones.length > 0) {
    bones[0].restPosition.y += groundOffsetY;
    for (let b = 0; b < restWorldPositions.length; b++) {
      restWorldPositions[b].y += groundOffsetY;
    }
  }

  const skeleton: SourceSkeleton = {
    bones,
    indexByName,
    restWorldPositions,
    restWorldQuaternions,
    restWorldScales: bones.map(() => new THREE.Vector3(1, 1, 1)),
  };

  // 4. Build ParsedClip tracks
  const frameCount = frames.length;
  const duration = Math.max(frameTime, (frameCount - 1) * frameTime);
  const times = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    times[f] = f * frameTime;
  }

  const tracks = new Map<string, BoneTrack>();
  const qTmp = new THREE.Quaternion();
  const qAxis = new THREE.Quaternion();
  const vAxis = new THREE.Vector3();
  const vPos = new THREE.Vector3();

  for (let b = 0; b < joints.length; b++) {
    const j = joints[b];
    const rotValues = new Float32Array(frameCount * 4);
    const hasRootPos = j.parentIndex < 0 && j.channels.some((c) => c.endsWith('position'));
    const posValues = hasRootPos ? new Float32Array(frameCount * 3) : undefined;

    for (let f = 0; f < frameCount; f++) {
      const row = frames[f];
      qTmp.identity();
      let px = j.offset.x;
      let py = j.offset.y;
      let pz = j.offset.z;

      for (let c = 0; c < j.channels.length; c++) {
        const ch = j.channels[c];
        const val = row[j.channelOffset + c] ?? 0;
        if (ch === 'Xposition') px = val * 0.1;
        else if (ch === 'Yposition') py = val * 0.1;
        else if (ch === 'Zposition') pz = val * 0.1;
        else if (ch === 'Xrotation') {
          vAxis.set(1, 0, 0);
          qTmp.multiply(qAxis.setFromAxisAngle(vAxis, val * DEG_TO_RAD));
        } else if (ch === 'Yrotation') {
          vAxis.set(0, 1, 0);
          qTmp.multiply(qAxis.setFromAxisAngle(vAxis, val * DEG_TO_RAD));
        } else if (ch === 'Zrotation') {
          vAxis.set(0, 0, 1);
          qTmp.multiply(qAxis.setFromAxisAngle(vAxis, val * DEG_TO_RAD));
        }
      }

      if (j.parentIndex < 0) {
        // Convert BVH root rotation & translation into Y-up space (+ groundOffsetY)
        qTmp.premultiply(BVH_TO_YUP);
        if (posValues) {
          vPos.set(px, py, pz).applyQuaternion(BVH_TO_YUP);
          posValues[f * 3] = vPos.x;
          posValues[f * 3 + 1] = vPos.y + groundOffsetY;
          posValues[f * 3 + 2] = vPos.z;
        }
      }

      rotValues[f * 4] = qTmp.x;
      rotValues[f * 4 + 1] = qTmp.y;
      rotValues[f * 4 + 2] = qTmp.z;
      rotValues[f * 4 + 3] = qTmp.w;
    }

    tracks.set(j.name, {
      times,
      rotations: rotValues,
      translations: posValues,
      interpolation: 'LINEAR',
    });
  }

  const clip: ParsedClip = {
    name: id,
    duration,
    tracks,
  };

  return {
    file: `${id}.bvh`,
    skeleton,
    clips: new Map([[id, clip]]),
  };
}

export function bvhPoseToLoadedClip(meta: MhPackPoseAsset, rawText: string): LoadedCinevvaClip {
  const pack = parseMakeHumanBvhToPack(meta.id, rawText);
  const clip = pack.clips.get(meta.id)!;
  return {
    info: {
      id: meta.id,
      source: meta.slug,
      label: meta.name,
      pack: 'MakeHumanPosesBVH',
      group: 'poses',
      kind: meta.frames > 1 ? 'motion' : 'pose',
      loop: meta.frames > 1,
      rootMotion: false,
      grounded: true,
      duration: clip.duration,
    },
    clip,
    pack,
  };
}
