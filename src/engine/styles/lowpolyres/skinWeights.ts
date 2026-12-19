import { topFourInfluences } from '../../rigTwist';
/**
 * Real MakeHuman skinning weights (CC0 default_weights.mhw) aggregated
 * onto the canonical rig bone names, supporting both welded compact vertices
 * and UV-split render vertices.
 */

const FINGER_MH: Record<string, number> = { Thumb: 1, Index: 2, Middle: 3, Ring: 4, Pinky: 5 };

function toes(side: string): string[] {
  const out: string[] = [];
  for (let t = 1; t <= 5; t++) for (let k = 1; k <= 3; k++) out.push(`toe${t}-${k}.${side}`);
  return out;
}

/** MakeHuman bone names folded into one canonical bone. */
export function mhNamesFor(canonical: string): string[] {
  const side = canonical.endsWith('_L') ? 'L' : canonical.endsWith('_R') ? 'R' : null;
  const base = side ? canonical.slice(0, -2) : canonical;
  if (side) {
    const finger = /^(Thumb|Index|Middle|Ring|Pinky)_0([1-3])$/.exec(base);
    if (finger) return [`finger${FINGER_MH[finger[1]]}-${finger[2]}.${side}`];
    switch (base) {
      case 'Shoulder': return [`clavicle.${side}`, `shoulder01.${side}`];
      case 'UpperArm': return [`upperarm01.${side}`, `upperarm02.${side}`];
      case 'Forearm': return [`lowerarm01.${side}`, `lowerarm02.${side}`];
      case 'Hand': return [`wrist.${side}`, `metacarpal1.${side}`, `metacarpal2.${side}`, `metacarpal3.${side}`, `metacarpal4.${side}`];
      case 'Thigh': return [`upperleg01.${side}`, `upperleg02.${side}`];
      case 'Shin': return [`lowerleg01.${side}`, `lowerleg02.${side}`];
      case 'Foot': return [`foot.${side}`, ...toes(side)];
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
    case 'Head': return [
      'head', 'jaw', 'eye.L', 'eye.R', 'oculi01.L', 'oculi01.R',
      'orbicularis03.L', 'orbicularis03.R', 'orbicularis04.L', 'orbicularis04.R',
      'oris01', 'oris03.L', 'oris03.R', 'oris05', 'oris07.L', 'oris07.R',
      'risorius03.L', 'risorius03.R', 'special05.L', 'special05.R',
      'levator05.L', 'levator05.R', 'levator06.L', 'levator06.R',
      'tongue00', 'tongue01', 'tongue02', 'tongue03', 'tongue04',
      'tongue05.L', 'tongue05.R', 'tongue06.L', 'tongue06.R', 'tongue07.L', 'tongue07.R',
    ];
    default: return [];
  }
}

export interface SkinAttributes {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

const lowPolyGlobalWeightCache = new WeakMap<
  object,
  Map<string, Array<Map<number, number>>>
>();

function buildLowPolyReverseDistribution(
  boneNames: readonly string[]
): Map<string, Array<[number, number]>> {
  const dist = new Map<string, Array<[number, number]>>();
  const byName = new Map<string, number>();
  boneNames.forEach((name, ci) => {
    byName.set(name, ci);
    for (const mh of mhNamesFor(name)) dist.set(mh, [[ci, 1]]);
  });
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
  return dist;
}

/**
 * Accumulates canonical bone weights across ALL global `hm08` vertices (`0..19,157`),
 * including helper groups (`helper-tights`, `helper-skirt`, `helper-hair`), so `.mhclo`
 * clothing & hair meshes inherit exact rig weights on the LowPolyRes backend too.
 */
export function accumulateLowPolyGlobalWeights(
  totalGlobalVertices: number,
  weights: Record<string, Array<[number, number]>>,
  boneNames: readonly string[]
): Array<Map<number, number>> {
  let byKey = lowPolyGlobalWeightCache.get(weights);
  if (!byKey) {
    byKey = new Map();
    lowPolyGlobalWeightCache.set(weights, byKey);
  }
  const cacheKey = `${totalGlobalVertices}:${boneNames.join('|')}`;
  const cached = byKey.get(cacheKey);
  if (cached) return cached;

  const reverse = buildLowPolyReverseDistribution(boneNames);

  const acc: Array<Map<number, number>> = Array.from(
    { length: totalGlobalVertices },
    () => new Map()
  );
  for (const [mhBone, pairs] of Object.entries(weights)) {
    const targets = reverse.get(mhBone);
    if (!targets) continue;
    for (const [gi, w] of pairs) {
      if (gi < 0 || gi >= totalGlobalVertices) continue;
      const map = acc[gi];
      for (let t = 0; t < targets.length; t++) {
        const [ci, share] = targets[t];
        map.set(ci, (map.get(ci) ?? 0) + w * share);
      }
    }
  }
  byKey.set(cacheKey, acc);
  return acc;
}

/**
 * Aggregates official weights onto canonical bones (top-4, normalized).
 * When `renderToCompact` is supplied, weights are solved on compact welded
 * vertices and expanded 1:1 to UV-split render vertices so UV seams deform identically.
 * Returns null when weights are unavailable or any vertex ends up unweighted.
 */
export function buildRealSkinWeights(
  map: Int32Array,
  compactVertexCount: number,
  weights: Record<string, Array<[number, number]>>,
  boneNames: string[],
  renderToCompact?: Int32Array
): SkinAttributes | null {
  const reverse = buildLowPolyReverseDistribution(boneNames);
  const acc: Array<Map<number, number>> = Array.from({ length: compactVertexCount }, () => new Map());
  for (const [mhBone, pairs] of Object.entries(weights)) {
    const targets = reverse.get(mhBone);
    if (!targets) continue;
    for (const [gi, w] of pairs) {
      const li = map[gi];
      if (li < 0 || li >= compactVertexCount) continue;
      const m = acc[li];
      for (let t = 0; t < targets.length; t++) {
        const [ci, share] = targets[t];
        m.set(ci, (m.get(ci) ?? 0) + w * share);
      }
    }
  }

  const compactIdx = new Uint16Array(compactVertexCount * 4);
  const compactWgt = new Float32Array(compactVertexCount * 4);
  for (let v = 0; v < compactVertexCount; v++) {
    const entries = topFourInfluences(acc[v]);
    if (entries.length === 0) return null;
    let sum = 0;
    for (const [, w] of entries) sum += w;
    for (let k = 0; k < 4; k++) {
      const e = entries[k];
      compactIdx[v * 4 + k] = e ? e[0] : entries[0][0];
      compactWgt[v * 4 + k] = e && sum > 0 ? e[1] / sum : 0;
    }
  }

  if (!renderToCompact) {
    return { skinIndex: compactIdx, skinWeight: compactWgt };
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
