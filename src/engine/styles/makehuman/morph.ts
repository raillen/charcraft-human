import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { AgeKey, GenderKey, getBaseMesh, getFullPositions, getSkeletonJoints, getTarget, getWeights, MuscleKey, WeightKey } from './data';
import { mhNamesFor } from './skinWeights';
import { resolveHeadCenterY } from '../../../core/headProfiles';

/**
 * Baked MakeHuman body in character world space (feet at y=0, height =
 * metrics.totalHeight), plus anatomical bands measured from the morphed mesh.
 * These bands feed metrics/rig/colliders so shared wardrobe & hair follow the
 * real mesh instead of the procedural silhouette.
 */
export interface BakedBody {
  positions: Float32Array;
  indices: Uint32Array;
  height: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  shoulderY: number;
  elbowY: number;
  wristY: number;
  neckY: number;
  headBaseY: number;
  headCenterY: number;
  headCenterZ: number;
  headRadius: number;
  headWidth: number;
  headHeight: number;
  headDepth: number;
  shoulderX: number;
  hipOffsetX: number;
  chestW: number;
  waistW: number;
  hipW: number;
  torsoDepth: number;
  armRadius: number;
  legRadius: number;
  upperArmLen: number;
  forearmLen: number;
  thighLen: number;
  shinLen: number;
  /** Official joint cube centroids, in baked world space (mhskel joint names). */
  joints: Record<string, [number, number, number]>;
}

function ageBlend(age: CharacterConfig['body']['age']): Array<[AgeKey, AgeKey, number]> {
  if (age === 'child') return [['child', 'child', 0]];
  if (age === 'teen') return [['child', 'young', 0.4]];
  if (age === 'elder') return [['old', 'old', 0]];
  return [['young', 'young', 0]];
}

function cornerWeight(t: number, key: 'min' | 'max'): number {
  return key === 'min' ? 1 - t : t;
}

/** Bilinear macro phenotype blend: gender x age x muscle x weight grid. */
export function bakeBody(config: CharacterConfig, totalHeight: number): BakedBody {
  const base = getBaseMesh();
  const body = config.body;
  const g = body.gender === 'feminine' ? 0 : body.gender === 'masculine' ? 1 : 0.5;
  const muscle = clamp(body.musculature, 0, 1);
  const weight = clamp(((body.weight - 0.7) / 0.65) * 0.45 + clamp(body.bodyFat, 0, 1) * 0.55, 0, 1);
  const ages = ageBlend(body.age);

  // Morph the full MakeHuman mesh, helpers included, so joint cubes and body
  // pixels share one deformation. Targets index the full base.obj order.
  const full = new Float32Array(getFullPositions());
  const genders: Array<[GenderKey, number]> = [
    ['female', 1 - g],
    ['male', g],
  ];
  for (const [gender, gw] of genders) {
    if (gw <= 0) continue;
    for (const [a0, a1, ta] of ages) {
      const agePairs: Array<[AgeKey, number]> = [
        [a0, 1 - ta],
        [a1, ta],
      ];
      for (const [age, aw] of agePairs) {
        if (aw <= 0) continue;
        for (const mk of ['minmuscle', 'maxmuscle'] as MuscleKey[]) {
          for (const wk of ['minweight', 'maxweight'] as WeightKey[]) {
            const w =
              gw * aw * cornerWeight(muscle, mk === 'minmuscle' ? 'min' : 'max') *
              cornerWeight(weight, wk === 'minweight' ? 'min' : 'max');
            if (w <= 0.0001) continue;
            const deltas = getTarget(`${gender}-${age}-${mk}-${wk}`);
            for (const [idx, d] of deltas) {
              const o = idx * 3;
              full[o] += d[0] * w;
              full[o + 1] += d[1] * w;
              full[o + 2] += d[2] * w;
            }
          }
        }
      }
    }
  }

  const positions = new Float32Array(base.positions.length);
  for (let gi = 0; gi < base.map.length; gi++) {
    const li = base.map[gi];
    if (li < 0) continue;
    positions[li * 3] = full[gi * 3];
    positions[li * 3 + 1] = full[gi * 3 + 1];
    positions[li * 3 + 2] = full[gi * 3 + 2];
  }

  // Normalize: feet on ground, centered, scaled to the semantic total height.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    minX = Math.min(minX, positions[i]); maxX = Math.max(maxX, positions[i]);
    minY = Math.min(minY, positions[i + 1]); maxY = Math.max(maxY, positions[i + 1]);
    minZ = Math.min(minZ, positions[i + 2]); maxZ = Math.max(maxZ, positions[i + 2]);
  }
  const scale = totalHeight / (maxY - minY);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const normalizePoint = (p: Float32Array, i: number) => {
    p[i] = (p[i] - cx) * scale;
    p[i + 1] = (p[i + 1] - minY) * scale;
    p[i + 2] = (p[i + 2] - cz) * scale;
  };
  for (let i = 0; i < positions.length; i += 3) normalizePoint(positions, i);
  for (let i = 0; i < full.length; i += 3) normalizePoint(full, i);
  const H = totalHeight;

  // Official joint centroids in baked world space. The mesh keeps its bind pose;
  // rest-pose conversion happens on the skeleton, never on the skinned vertices.
  const skelJoints = getSkeletonJoints();
  const joints: Record<string, [number, number, number]> = {};
  if (skelJoints) {
    for (const [name, idxs] of Object.entries(skelJoints)) {
      if (!idxs.length) continue;
      let x = 0, y = 0, z = 0;
      for (const gi of idxs) { x += full[gi * 3]; y += full[gi * 3 + 1]; z += full[gi * 3 + 2]; }
      joints[name] = [x / idxs.length, y / idxs.length, z / idxs.length];
    }
  }

  // Classify the morphed vertices with the official weights so torso bands and
  // limb colliders cannot be inflated by arms, hands, or the opposite body part.
  const weights = getWeights();
  const influence = (canonicals: string[]): Float32Array => {
    const out = new Float32Array(positions.length / 3);
    if (!weights) return out;
    const names = new Set(canonicals.flatMap(mhNamesFor));
    for (const [bone, pairs] of Object.entries(weights)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const li = base.map[gi];
        if (li >= 0 && li < out.length) out[li] += w;
      }
    }
    return out;
  };
  const torsoInfluence = influence(['Hips', 'Spine', 'Chest']);
  const headInfluence = influence(['Head']);
  const hasTorsoWeights = torsoInfluence.some((w) => w > 0);

  const band = (y0: number, y1: number) => {
    let hx = 0, hz = 0;
    for (let v = 0; v < positions.length / 3; v++) {
      const i = v * 3;
      const y = positions[i + 1];
      if (y < y0 * H || y > y1 * H) continue;
      const torso = hasTorsoWeights ? torsoInfluence[v] > 0.2 : Math.abs(positions[i]) < 0.14 * H;
      if (!torso) continue;
      hx = Math.max(hx, Math.abs(positions[i]));
      hz = Math.max(hz, Math.abs(positions[i + 2]));
    }
    return { hx, hz, torsoX: hx };
  };

  // Skull bounds from the real head vertices, not from bone endpoints. The
  // shared head/hair contract uses a sphere radius, so take the largest
  // horizontal half-extent; height/depth stay available for style-exact fits.
  let headMinX = Infinity, headMaxX = -Infinity;
  let headMinY = Infinity, headMaxY = -Infinity;
  let headMinZ = Infinity, headMaxZ = -Infinity;
  for (let v = 0; v < positions.length / 3; v++) {
    if (headInfluence[v] <= 0.2) continue;
    const i = v * 3;
    headMinX = Math.min(headMinX, positions[i]); headMaxX = Math.max(headMaxX, positions[i]);
    headMinY = Math.min(headMinY, positions[i + 1]); headMaxY = Math.max(headMaxY, positions[i + 1]);
    headMinZ = Math.min(headMinZ, positions[i + 2]); headMaxZ = Math.max(headMaxZ, positions[i + 2]);
  }
  const headWidth = Number.isFinite(headMinX) ? (headMaxX - headMinX) / 2 : 0.05 * H;
  const headHeight = Number.isFinite(headMinY) ? (headMaxY - headMinY) / 2 : 0.08 * H;
  const headDepth = Number.isFinite(headMinZ) ? (headMaxZ - headMinZ) / 2 : 0.06 * H;
  const headCenterY = Number.isFinite(headMinY) ? (headMinY + headMaxY) / 2 : 0.9 * H;
  const headCenterZ = Number.isFinite(headMinZ) ? (headMinZ + headMaxZ) / 2 : 0;
  const headRadius = Math.max(headWidth, headDepth, 0.04 * H);
  const headBaseY = headCenterY - resolveHeadCenterY(config.head, headRadius);

  const chest = band(0.7, 0.78);
  const waist = band(0.58, 0.64);
  const hip = band(0.48, 0.55);

  const jY = (k: string, fb: number) => (joints[k] ? joints[k][1] : fb);
  const jX = (k: string, fb: number) => (joints[k] ? Math.abs(joints[k][0]) : fb);

  // Collider radii are measured perpendicular to the real morphed limb bones.
  // Each segment only counts vertices weighted to its own canonical bone, so
  // hands, shoulders and the opposite limb cannot inflate the measurement.
  const segmentRadius = (
    aKey: string,
    bKey: string,
    limbInfluence: Float32Array,
    t0: number,
    t1: number
  ): number => {
    const a = joints[aKey];
    const b = joints[bKey];
    if (!a || !b) return 0;
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const len2 = abx * abx + aby * aby + abz * abz;
    if (len2 < 1e-8) return 0;
    const side = a[0] >= 0 ? 1 : -1;
    let radius = 0;
    for (let v = 0; v < positions.length / 3; v++) {
      const i = v * 3;
      if (limbInfluence[v] <= 0.2 || positions[i] * side < 0) continue;
      const px = positions[i] - a[0], py = positions[i + 1] - a[1], pz = positions[i + 2] - a[2];
      const t = (px * abx + py * aby + pz * abz) / len2;
      if (t < t0 || t > t1) continue;
      const dx = px - abx * t, dy = py - aby * t, dz = pz - abz * t;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.12 * H) radius = Math.max(radius, d);
    }
    return radius;
  };
  const armInfluences = {
    L: { upper: influence(['UpperArm_L']), fore: influence(['Forearm_L']) },
    R: { upper: influence(['UpperArm_R']), fore: influence(['Forearm_R']) },
  };
  const legInfluences = {
    L: { thigh: influence(['Thigh_L']), shin: influence(['Shin_L']) },
    R: { thigh: influence(['Thigh_R']), shin: influence(['Shin_R']) },
  };
  const armR = Math.max(
    segmentRadius('upperarm01.L____head', 'lowerarm01.L____head', armInfluences.L.upper, 0.28, 0.78),
    segmentRadius('lowerarm01.L____head', 'wrist.L____head', armInfluences.L.fore, 0.2, 0.82),
    segmentRadius('upperarm01.R____head', 'lowerarm01.R____head', armInfluences.R.upper, 0.28, 0.78),
    segmentRadius('lowerarm01.R____head', 'wrist.R____head', armInfluences.R.fore, 0.2, 0.82),
  );
  const legR = Math.max(
    segmentRadius('upperleg01.L____head', 'lowerleg01.L____head', legInfluences.L.thigh, 0.18, 0.78),
    segmentRadius('lowerleg01.L____head', 'foot.L____head', legInfluences.L.shin, 0.18, 0.82),
    segmentRadius('upperleg01.R____head', 'lowerleg01.R____head', legInfluences.R.thigh, 0.18, 0.78),
    segmentRadius('lowerleg01.R____head', 'foot.R____head', legInfluences.R.shin, 0.18, 0.82),
  );

  const jointDistance = (aKey: string, bKey: string, fb: [number, number, number]) => {
    const a = joints[aKey];
    const b = joints[bKey];
    if (!a || !b) return fb[0];
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  };
  const limbLength = (aL: string, bL: string, aR: string, bR: string, fb: number) =>
    (jointDistance(aL, bL, [fb, 0, 0]) + jointDistance(aR, bR, [fb, 0, 0])) / 2;

  const neckY = jY('neck01____head', 0.87 * H);
  const shoulderY = jY('upperarm01.L____head', 0.82 * H);
  const elbowY = jY('lowerarm01.L____head', 0.6 * H);
  const wristY = jY('wrist.L____head', 0.47 * H);
  const hipY = jY('upperleg01.L____head', 0.52 * H);
  const kneeY = jY('lowerleg01.L____head', 0.28 * H);
  const ankleY = jY('foot.L____head', 0.05 * H);
  return {
    positions,
    indices: base.indices,
    height: H,
    hipY,
    kneeY,
    ankleY,
    shoulderY,
    elbowY,
    wristY,
    neckY,
    headBaseY,
    headCenterY,
    headCenterZ,
    headRadius,
    headWidth,
    headHeight,
    headDepth,
    shoulderX: Math.max(chest.torsoX * 1.12, jX('upperarm01.L____head', 0)),
    hipOffsetX: Math.max(hip.torsoX * 0.5, jX('upperleg01.L____head', 0)),
    chestW: chest.torsoX,
    waistW: waist.torsoX,
    hipW: hip.torsoX,
    torsoDepth: chest.hz,
    armRadius: Math.max(armR, 0.02 * H),
    legRadius: Math.max(legR, 0.03 * H),
    upperArmLen: limbLength('upperarm01.L____head', 'lowerarm01.L____head', 'upperarm01.R____head', 'lowerarm01.R____head', 0.11 * H),
    forearmLen: limbLength('lowerarm01.L____head', 'wrist.L____head', 'lowerarm01.R____head', 'wrist.R____head', 0.1 * H),
    thighLen: limbLength('upperleg01.L____head', 'lowerleg01.L____head', 'upperleg01.R____head', 'lowerleg01.R____head', 0.25 * H),
    shinLen: limbLength('lowerleg01.L____head', 'foot.L____head', 'lowerleg01.R____head', 'foot.R____head', 0.23 * H),
    joints,
  };
}

const bakeCache = new Map<string, BakedBody>();

export function getBakedBody(config: CharacterConfig, totalHeight: number): BakedBody {
  const b = config.body;
  const key = `${b.gender}|${b.age}|${b.musculature}|${b.weight}|${b.bodyFat}|${totalHeight.toFixed(4)}`;
  const cached = bakeCache.get(key);
  if (cached) return cached;
  const baked = bakeBody(config, totalHeight);
  bakeCache.set(key, baked);
  return baked;
}

/** Smooth proximity skinning onto the canonical bone segments (rest pose). */
export function computeSkinWeights(
  positions: Float32Array,
  segments: Array<[THREE.Vector3, THREE.Vector3]>
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const n = positions.length / 3;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const p = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ap = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const dists: Array<[number, number]> = [];
  for (let v = 0; v < n; v++) {
    p.set(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    dists.length = 0;
    for (let s = 0; s < segments.length; s++) {
      const [a, b] = segments[s];
      ab.subVectors(b, a);
      ap.subVectors(p, a);
      const t = clamp(ap.dot(ab) / Math.max(ab.lengthSq(), 1e-8), 0, 1);
      closest.copy(a).addScaledVector(ab, t);
      const d = closest.distanceTo(p);
      dists.push([1 / Math.pow(d * d + 1e-4, 2), s]);
    }
    dists.sort((x, y) => y[0] - x[0]);
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += dists[k]?.[0] ?? 0;
    for (let k = 0; k < 4; k++) {
      const entry = dists[k];
      skinIndex[v * 4 + k] = entry ? entry[1] : 0;
      skinWeight[v * 4 + k] = entry && sum > 0 ? entry[0] / sum : 0;
    }
  }
  return { skinIndex, skinWeight };
}
