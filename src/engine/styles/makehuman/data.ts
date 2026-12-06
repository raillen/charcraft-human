/**
 * MakeHuman CC0 core assets (base mesh hm08 + macrodetail targets).
 * Source: github.com/makehumancommunity/makehuman (makehuman/data), explicitly
 * released as CC0 (see asset headers). Parsed once and cached.
 *
 * Browser loads through vite ?raw globs; node tests inject a raw provider
 * (see setRawProvider) so no node builtin is imported in client code.
 */
const isNode = typeof process !== 'undefined' && !!process.versions?.node;
const baseGlob = isNode
  ? null
  : (import.meta.glob('../../../../assets/makehuman/*.obj', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>);
const targetGlob = isNode
  ? null
  : (import.meta.glob('../../../../assets/makehuman/targets/*.target', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>);
const weightsGlob = isNode
  ? null
  : (import.meta.glob('../../../../assets/makehuman/*.mhw', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>);
const skelGlob = isNode
  ? null
  : (import.meta.glob('../../../../assets/makehuman/*.mhskel', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>);

export interface BaseMesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** global base.obj vertex index -> compact body vertex index (-1 = helper). */
  map: Int32Array;
}

export type GenderKey = 'male' | 'female';
export type AgeKey = 'child' | 'young' | 'old';
export type MuscleKey = 'minmuscle' | 'maxmuscle';
export type WeightKey = 'minweight' | 'maxweight';
export type TargetKey = `${GenderKey}-${AgeKey}-${MuscleKey}-${WeightKey}`;

export type VertexDeltas = Map<number, [number, number, number]>;

let baseCache: BaseMesh | null = null;

export interface RawProvider {
  base(): string;
  target(suffix: string): string | null;
  weights?(): string | null;
  skel?(): string | null;
}

let provider: RawProvider | null = null;

/** Node-only injection point (tests); browser uses the vite globs above. */
export function setRawProvider(p: RawProvider): void {
  provider = p;
  baseCache = null;
  fullCache = null;
  weightsCache = undefined;
  skelCache = undefined;
  deltaCache.clear();
}

function rawBase(): string {
  if (baseGlob) {
    const path = Object.keys(baseGlob).find((p) => p.endsWith('/base.obj'));
    if (path) return baseGlob[path];
  }
  if (provider) return provider.base();
  throw new Error('MakeHuman base.obj unavailable: no vite glob and no raw provider');
}

function rawTarget(key: TargetKey): string | null {
  const suffix = `universal-${key}.target`;
  if (targetGlob) {
    const path = Object.keys(targetGlob).find((p) => p.endsWith(suffix));
    return path ? targetGlob[path] : null;
  }
  return provider ? provider.target(suffix) : null;
}

/** Parses base.obj keeping the welded vertex order (targets index into it).
 *  Only the `body` group is mesh; helper geometry (fit helpers, joint cubes)
 *  is excluded from faces but kept in the vertex map for target indexing. */
export function getBaseMesh(): BaseMesh {
  if (baseCache) return baseCache;
  const verts: number[] = [];
  const faces: number[] = [];
  let group = '';
  for (const line of rawBase().split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    } else if (line.startsWith('g ')) {
      group = line.slice(2).trim();
    } else if (line.startsWith('f ') && group === 'body') {
      const idx = line
        .split(/\s+/)
        .slice(1)
        .map((tok) => parseInt(tok.split('/')[0], 10) - 1);
      for (let i = 1; i < idx.length - 1; i++) {
        faces.push(idx[0], idx[i], idx[i + 1]);
      }
    }
  }
  const map = new Int32Array(verts.length / 3).fill(-1);
  const compact: number[] = [];
  for (const gi of faces) {
    if (map[gi] < 0) {
      map[gi] = compact.length / 3;
      compact.push(verts[gi * 3], verts[gi * 3 + 1], verts[gi * 3 + 2]);
    }
  }
  const indices = new Uint32Array(faces.length);
  for (let i = 0; i < faces.length; i++) indices[i] = map[faces[i]];
  baseCache = { positions: new Float32Array(compact), indices, map };
  return baseCache;
}

const deltaCache = new Map<TargetKey, VertexDeltas>();

let fullCache: Float32Array | null = null;
let weightsCache: Record<string, Array<[number, number]>> | null | undefined;
let skelCache: Record<string, number[]> | null | undefined;

/** All base.obj vertices (body + helpers), in file order. */
export function getFullPositions(): Float32Array {
  if (fullCache) return fullCache;
  const verts: number[] = [];
  for (const line of rawBase().split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    }
  }
  fullCache = new Float32Array(verts);
  return fullCache;
}

/** Official CC0 per-bone vertex weights (default rig). */
export function getWeights(): Record<string, Array<[number, number]>> | null {
  if (weightsCache !== undefined) return weightsCache;
  let raw: string | null = null;
  if (weightsGlob) {
    const path = Object.keys(weightsGlob).find((p) => p.endsWith('.mhw'));
    raw = path ? weightsGlob[path] : null;
  } else if (provider?.weights) {
    raw = provider.weights();
  }
  weightsCache = raw ? (JSON.parse(raw).weights as Record<string, Array<[number, number]>>) : null;
  return weightsCache;
}

/** Official CC0 skeleton joint cubes (vertex index lists per joint). */
export function getSkeletonJoints(): Record<string, number[]> | null {
  if (skelCache !== undefined) return skelCache;
  let raw: string | null = null;
  if (skelGlob) {
    const path = Object.keys(skelGlob).find((p) => p.endsWith('.mhskel'));
    raw = path ? skelGlob[path] : null;
  } else if (provider?.skel) {
    raw = provider.skel();
  }
  skelCache = raw ? (JSON.parse(raw).joints as Record<string, number[]>) : null;
  return skelCache;
}

export function getTarget(key: TargetKey): VertexDeltas {
  const cached = deltaCache.get(key);
  if (cached) return cached;
  const deltas: VertexDeltas = new Map();
  const raw = rawTarget(key);
  if (raw) {
    for (const line of raw.split('\n')) {
      if (!line || line.startsWith('#')) continue;
      const p = line.trim().split(/\s+/);
      if (p.length < 4) continue;
      deltas.set(parseInt(p[0], 10), [parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
    }
  }
  deltaCache.set(key, deltas);
  return deltas;
}
