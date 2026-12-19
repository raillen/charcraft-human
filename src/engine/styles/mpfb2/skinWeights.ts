import { Mpfb2RigPreset } from '../../../types/character';
import { topFourInfluences } from '../../rigTwist';
import { Mpfb2SubdivisionData } from './subdivision';
import { Mpfb2WeightsMap } from './types';

const FINGER_DIGIT_NUMBER: Record<string, number> = {
  Thumb: 1,
  Index: 2,
  Middle: 3,
  Ring: 4,
  Pinky: 5,
};

const GAME_ENGINE_FINGER_PREFIX: Record<string, string> = {
  Thumb: 'thumb',
  Index: 'index',
  Middle: 'middle',
  Ring: 'ring',
  Pinky: 'pinky',
};

const DEFAULT_HEAD_BONES = new Set([
  'head',
  'jaw',
  'eye.L',
  'eye.R',
  'oculi01.L',
  'oculi01.R',
  'oculi02.L',
  'oculi02.R',
  'orbicularis03.L',
  'orbicularis03.R',
  'orbicularis04.L',
  'orbicularis04.R',
  'oris01',
  'oris02',
  'oris03.L',
  'oris03.R',
  'oris04.L',
  'oris04.R',
  'oris05',
  'oris06',
  'oris06.L',
  'oris06.R',
  'oris07.L',
  'oris07.R',
  'risorius02.L',
  'risorius02.R',
  'risorius03.L',
  'risorius03.R',
  'levator02.L',
  'levator02.R',
  'levator03.L',
  'levator03.R',
  'levator04.L',
  'levator04.R',
  'levator05.L',
  'levator05.R',
  'levator06.L',
  'levator06.R',
  'special01',
  'special03',
  'special05.L',
  'special05.R',
  'special06.L',
  'special06.R',
  'temporalis01.L',
  'temporalis01.R',
  'temporalis02.L',
  'temporalis02.R',
  'tongue00',
  'tongue01',
  'tongue02',
  'tongue03',
  'tongue04',
  'tongue05.L',
  'tongue05.R',
  'tongue06.L',
  'tongue06.R',
  'tongue07.L',
  'tongue07.R',
]);

function toesForDefaultRig(side: 'L' | 'R'): string[] {
  const out: string[] = [];
  for (let t = 1; t <= 5; t++) {
    for (let k = 1; k <= 3; k++) {
      out.push(`toe${t}-${k}.${side}`);
    }
  }
  return out;
}

/**
 * Maps one canonical studio bone name (Hips, Spine, Chest, UpperArm_L, Thumb_01_L, ...)
 * to the corresponding MPFB2 rig bone names for the selected preset.
 */
export function mpfb2BoneNamesForCanonical(
  preset: Mpfb2RigPreset,
  canonical: string
): string[] {
  const side = canonical.endsWith('_L') ? 'L' : canonical.endsWith('_R') ? 'R' : null;
  const base = side ? canonical.slice(0, -2) : canonical;

  if (preset === 'default') {
    if (side) {
      const finger = /^(Thumb|Index|Middle|Ring|Pinky)_0([1-3])$/.exec(base);
      if (finger) return [`finger${FINGER_DIGIT_NUMBER[finger[1]]}-${finger[2]}.${side}`];
      switch (base) {
        case 'Shoulder': return [`clavicle.${side}`, `shoulder01.${side}`];
        case 'UpperArm': return [`upperarm01.${side}`, `upperarm02.${side}`];
        case 'Forearm': return [`lowerarm01.${side}`, `lowerarm02.${side}`];
        case 'Hand': return [`wrist.${side}`, `metacarpal1.${side}`, `metacarpal2.${side}`, `metacarpal3.${side}`, `metacarpal4.${side}`];
        case 'Thigh': return [`upperleg01.${side}`, `upperleg02.${side}`];
        case 'Shin': return [`lowerleg01.${side}`, `lowerleg02.${side}`];
        case 'Foot': return [`foot.${side}`, ...toesForDefaultRig(side)];
      // Roll helpers come after the primary limb bones in the skeleton, so these
      // later reverse-map entries move the split MakeHuman segments onto them.
      case 'UpperArmRoll': return [`upperarm01.${side}`];
      case 'ElbowRoll': return [`lowerarm01.${side}`];
      case 'WristRoll': return [`lowerarm02.${side}`];
      case 'KneeRoll': return [`lowerleg01.${side}`];
        default: return [];
      }
    }
    switch (canonical) {
      case 'Hips': return ['root', 'pelvis.L', 'pelvis.R'];
      case 'Spine': return ['spine05', 'spine04', 'spine03'];
      case 'Chest': return ['spine01', 'spine02', 'breast.L', 'breast.R', 'special04'];
      case 'Neck': return ['neck01', 'neck02', 'neck03'];
      case 'Head': return [...DEFAULT_HEAD_BONES];
      default: return [];
    }
  }

  if (preset === 'game_engine' || preset === 'game_engine_with_breast') {
    if (side) {
      const s = side.toLowerCase();
      const finger = /^(Thumb|Index|Middle|Ring|Pinky)_0([1-3])$/.exec(base);
      if (finger) return [`${GAME_ENGINE_FINGER_PREFIX[finger[1]]}_0${finger[2]}_${s}`];
      switch (base) {
        case 'Shoulder': return [`clavicle_${s}`];
        case 'UpperArm': return [`upperarm_${s}`];
        case 'Forearm': return [`lowerarm_${s}`];
        case 'Hand': return [`hand_${s}`];
        case 'Thigh': return [`thigh_${s}`];
        case 'Shin': return [`calf_${s}`];
        case 'Foot': return [`foot_${s}`, `ball_${s}`];
        default: return [];
      }
    }
    switch (canonical) {
      case 'Hips': return ['Root', 'pelvis'];
      case 'Spine': return ['spine_01', 'spine_02'];
      case 'Chest': return preset === 'game_engine_with_breast' ? ['spine_03', 'breast_l', 'breast_r'] : ['spine_03'];
      case 'Neck': return ['neck_01'];
      case 'Head': return ['head'];
      default: return [];
    }
  }

  // mixamo
  if (side) {
    const mxSide = side === 'L' ? 'Left' : 'Right';
    const finger = /^(Thumb|Index|Middle|Ring|Pinky)_0([1-3])$/.exec(base);
    if (finger) return [`mixamorig:${mxSide}Hand${finger[1]}${finger[2]}`];
    switch (base) {
      case 'Shoulder': return [`mixamorig:${mxSide}Shoulder`];
      case 'UpperArm': return [`mixamorig:${mxSide}Arm`];
      case 'Forearm': return [`mixamorig:${mxSide}ForeArm`];
      case 'Hand': return [`mixamorig:${mxSide}Hand`];
      case 'Thigh': return [`mixamorig:${mxSide}UpLeg`];
      case 'Shin': return [`mixamorig:${mxSide}Leg`];
      case 'Foot': return [`mixamorig:${mxSide}Foot`, `mixamorig:${mxSide}ToeBase`];
      default: return [];
    }
  }
  switch (canonical) {
    case 'Hips': return ['mixamorig:Hips'];
    case 'Spine': return ['mixamorig:Spine', 'mixamorig:Spine1'];
    case 'Chest': return ['mixamorig:Spine2'];
    case 'Neck': return ['mixamorig:Neck'];
    case 'Head': return ['mixamorig:Head'];
    default: return [];
  }
}

export interface Mpfb2SkinAttributes {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Per-compact-vertex canonical bone weights matching the body geometry vertices. */
  compactMaps?: Array<Map<number, number>>;
}

function buildMpfb2ReverseDistribution(
  preset: Mpfb2RigPreset,
  canonicalBoneNames: readonly string[]
): Map<string, Array<[number, number]>> {
  const dist = new Map<string, Array<[number, number]>>();
  const byName = new Map<string, number>();
  canonicalBoneNames.forEach((name, boneIndex) => {
    byName.set(name, boneIndex);
    for (const mpfbName of mpfb2BoneNamesForCanonical(preset, name)) {
      dist.set(mpfbName, [[boneIndex, 1]]);
    }
  });

  // In MakeHuman's default rig, `shoulder01.L/R` spans the upper deltoid cap.
  // Keeping it 100% on the clavicle freezes a horizontal coat-hanger shelf when
  // the arm drops from A-pose to neutral. Splitting 30% clavicle / 70% UpperArmRoll
  // lets the deltoid cap and garment sleeve caps drape naturally with the humerus.
  if (preset === 'default') {
    for (const side of ['L', 'R'] as const) {
      const clavIdx = byName.get(`Shoulder_${side}`);
      const armIdx = byName.get(`UpperArmRoll_${side}`) ?? byName.get(`UpperArm_${side}`);
      if (clavIdx !== undefined && armIdx !== undefined) {
        dist.set(`shoulder01.${side}`, [
          [clavIdx, 0.30],
          [armIdx, 0.70],
        ]);
      }
    }
  }
  return dist;
}

function accumulateCanonicalWeights(
  preset: Mpfb2RigPreset,
  globalToCompact: Int32Array,
  compactVertexCount: number,
  weights: Mpfb2WeightsMap,
  canonicalBoneNames: readonly string[]
): Array<Map<number, number>> {
  const reverse = buildMpfb2ReverseDistribution(preset, canonicalBoneNames);

  const acc: Array<Map<number, number>> = Array.from({ length: compactVertexCount }, () => new Map());
  for (const [mpfbBone, pairs] of Object.entries(weights)) {
    const targets = reverse.get(mpfbBone);
    if (!targets) continue;
    for (const [globalIndex, w] of pairs) {
      const compactIndex = globalToCompact[globalIndex];
      if (compactIndex < 0 || compactIndex >= compactVertexCount) continue;
      const map = acc[compactIndex];
      for (let t = 0; t < targets.length; t++) {
        const [boneIndex, share] = targets[t];
        map.set(boneIndex, (map.get(boneIndex) ?? 0) + w * share);
      }
    }
  }
  return acc;
}

const globalCanonicalCache = new WeakMap<Mpfb2WeightsMap, Map<string, Array<Map<number, number>>>>();

/**
 * Accumulates canonical bone weights across ALL global `hm08` vertices (`0..19,157`),
 * including helper groups (`helper-tights`, `helper-skirt`, `helper-hair`), so `.mhclo`
 * clothing & hair meshes inherit exact rig weights for every MPFB2 preset.
 */
export function accumulateCanonicalGlobalWeights(
  preset: Mpfb2RigPreset,
  totalGlobalVertices: number,
  weights: Mpfb2WeightsMap,
  canonicalBoneNames: readonly string[]
): Array<Map<number, number>> {
  let byKey = globalCanonicalCache.get(weights);
  if (!byKey) {
    byKey = new Map();
    globalCanonicalCache.set(weights, byKey);
  }
  const cacheKey = `${preset}:${totalGlobalVertices}:${canonicalBoneNames.join('|')}`;
  const cached = byKey.get(cacheKey);
  if (cached) return cached;

  const reverse = buildMpfb2ReverseDistribution(preset, canonicalBoneNames);

  const acc: Array<Map<number, number>> = Array.from(
    { length: totalGlobalVertices },
    () => new Map()
  );
  for (const [mpfbBone, pairs] of Object.entries(weights)) {
    const targets = reverse.get(mpfbBone);
    if (!targets) continue;
    for (const [globalIndex, w] of pairs) {
      if (globalIndex < 0 || globalIndex >= totalGlobalVertices) continue;
      const map = acc[globalIndex];
      for (let t = 0; t < targets.length; t++) {
        const [boneIndex, share] = targets[t];
        map.set(boneIndex, (map.get(boneIndex) ?? 0) + w * share);
      }
    }
  }
  byKey.set(cacheKey, acc);
  return acc;
}

function blendWeightMaps(
  sources: ReadonlyArray<{ map: Map<number, number>; factor: number }>
): Map<number, number> {
  const out = new Map<number, number>();
  for (const { map, factor } of sources) {
    if (factor === 0) continue;
    for (const [boneIndex, w] of map.entries()) {
      out.set(boneIndex, (out.get(boneIndex) ?? 0) + w * factor);
    }
  }
  return out;
}

function packAndExpandTopFour(
  compactMaps: ReadonlyArray<Map<number, number>>,
  renderToCompact: Int32Array
): Mpfb2SkinAttributes {
  const compactCount = compactMaps.length;
  const compactIdx = new Uint16Array(compactCount * 4);
  const compactWgt = new Float32Array(compactCount * 4);

  for (let v = 0; v < compactCount; v++) {
    const entries = topFourInfluences(compactMaps[v]);
    if (entries.length === 0) {
      compactIdx[v * 4] = 0;
      compactWgt[v * 4] = 1;
      continue;
    }
    let sum = 0;
    for (const [, w] of entries) sum += w;
    for (let k = 0; k < 4; k++) {
      const entry = entries[k];
      compactIdx[v * 4 + k] = entry ? entry[0] : entries[0][0];
      compactWgt[v * 4 + k] = entry && sum > 0 ? entry[1] / sum : 0;
    }
  }

  const renderCount = renderToCompact.length;
  const skinIndex = new Uint16Array(renderCount * 4);
  const skinWeight = new Float32Array(renderCount * 4);
  for (let ri = 0; ri < renderCount; ri++) {
    const ci = renderToCompact[ri];
    const ro = ri * 4;
    const co = ci * 4;
    skinIndex[ro] = compactIdx[co];
    skinIndex[ro + 1] = compactIdx[co + 1];
    skinIndex[ro + 2] = compactIdx[co + 2];
    skinIndex[ro + 3] = compactIdx[co + 3];
    skinWeight[ro] = compactWgt[co];
    skinWeight[ro + 1] = compactWgt[co + 1];
    skinWeight[ro + 2] = compactWgt[co + 2];
    skinWeight[ro + 3] = compactWgt[co + 3];
  }
  return { skinIndex, skinWeight };
}

/**
 * Builds canonical top-4 normalized skinning buffers for MPFB2, smoothly
 * interpolating weights across Catmull-Clark level-1 subdivided vertices when active.
 */
export function buildMpfb2SkinWeights(
  preset: Mpfb2RigPreset,
  globalToCompact: Int32Array,
  compactVertexCount: number,
  compactQuads: Uint32Array,
  weights: Mpfb2WeightsMap,
  canonicalBoneNames: readonly string[],
  renderToCompact: Int32Array,
  subdivision?: Mpfb2SubdivisionData
): Mpfb2SkinAttributes {
  const normalizeWeightMapArray = (maps: Array<Map<number, number>>) => {
    for (let i = 0; i < maps.length; i++) {
      const m = maps[i];
      let sum = 0;
      for (const w of m.values()) sum += w;
      if (sum > 1e-6 && Math.abs(sum - 1) > 1e-4) {
        for (const [k, w] of m.entries()) m.set(k, w / sum);
      }
    }
    return maps;
  };
  if (subdivision) {
    const cacheKey = `${preset}:${canonicalBoneNames.join('|')}`;
    const cached = subdivision.subdividedSkinCache.get(cacheKey);
    if (cached) return cached;

    const baseMaps = accumulateCanonicalWeights(
      preset,
      globalToCompact,
      compactVertexCount,
      weights,
      canonicalBoneNames
    );
    const vCount = subdivision.originalVertexCount;
    const eCount = subdivision.edgeCount;
    const fCount = subdivision.faceCount;
    const subMaps: Array<Map<number, number>> = new Array(subdivision.subdividedVertexCount);

    // Face weights
    for (let f = 0; f < fCount; f++) {
      const q = f * 4;
      subMaps[vCount + eCount + f] = blendWeightMaps([
        { map: baseMaps[compactQuads[q]], factor: 0.25 },
        { map: baseMaps[compactQuads[q + 1]], factor: 0.25 },
        { map: baseMaps[compactQuads[q + 2]], factor: 0.25 },
        { map: baseMaps[compactQuads[q + 3]], factor: 0.25 },
      ]);
    }

    // Edge weights
    for (let e = 0; e < eCount; e++) {
      const fl = subdivision.edgeFaceLeft[e];
      const fr = subdivision.edgeFaceRight[e];
      const va = subdivision.edgeVertexA[e];
      const vb = subdivision.edgeVertexB[e];
      if (fr >= 0) {
        subMaps[vCount + e] = blendWeightMaps([
          { map: baseMaps[va], factor: 0.25 },
          { map: baseMaps[vb], factor: 0.25 },
          { map: subMaps[vCount + eCount + fl], factor: 0.25 },
          { map: subMaps[vCount + eCount + fr], factor: 0.25 },
        ]);
      } else {
        subMaps[vCount + e] = blendWeightMaps([
          { map: baseMaps[va], factor: 0.5 },
          { map: baseMaps[vb], factor: 0.5 },
        ]);
      }
    }

    // Original vertex weights via Catmull-Clark stencil
    for (let v = 0; v < vCount; v++) {
      const n = subdivision.vertexValence[v];
      if (n === 0) {
        subMaps[v] = baseMaps[v];
        continue;
      }
      const fStart = subdivision.vertexFaceOffsets[v];
      const fEnd = subdivision.vertexFaceOffsets[v + 1];
      const eStart = subdivision.vertexEdgeOffsets[v];
      const eEnd = subdivision.vertexEdgeOffsets[v + 1];
      const invN = 1 / n;
      const parts: Array<{ map: Map<number, number>; factor: number }> = [
        { map: baseMaps[v], factor: (n - 3) * invN },
      ];
      const qScale = invN / Math.max(1, fEnd - fStart);
      for (let k = fStart; k < fEnd; k++) {
        parts.push({ map: subMaps[vCount + eCount + subdivision.vertexFaceList[k]], factor: qScale });
      }
      const rScale = invN / Math.max(1, eEnd - eStart);
      for (let k = eStart; k < eEnd; k++) {
        const eIdx = subdivision.vertexEdgeList[k];
        parts.push({ map: baseMaps[subdivision.edgeVertexA[eIdx]], factor: rScale });
        parts.push({ map: baseMaps[subdivision.edgeVertexB[eIdx]], factor: rScale });
      }
      subMaps[v] = blendWeightMaps(parts);
    }

    const packed: Mpfb2SkinAttributes = {
      ...packAndExpandTopFour(subMaps, subdivision.renderToCompact),
      compactMaps: normalizeWeightMapArray(subMaps),
    };
    subdivision.subdividedSkinCache.set(cacheKey, packed);
    return packed;
  }

  const baseMaps = accumulateCanonicalWeights(
    preset,
    globalToCompact,
    compactVertexCount,
    weights,
    canonicalBoneNames
  );
  return {
    ...packAndExpandTopFour(baseMaps, renderToCompact),
    compactMaps: normalizeWeightMapArray(baseMaps),
  };
}
