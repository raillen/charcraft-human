/**
 * MakeHuman CC0 core assets (base mesh hm08 + macrodetail targets).
 * Source: github.com/makehumancommunity/makehuman (makehuman/data), explicitly
 * released as CC0 (see asset headers). Parsed once and cached.
 *
 * Browser loads the raw texts on demand from `public/assets/lowpolyres/`
 * (see loadLowPolyResAssets) so they stay out of the main JS chunk; node
 * tests inject a raw provider (see setRawProvider) so no node builtin is
 * imported in client code.
 */
let fetchedBase: string | null = null;
let fetchedWeightsRaw: string | null = null;
let fetchedSkelRaw: string | null = null;
const fetchedTargets = new Map<string, string>();
let loadAssetsPromise: Promise<boolean> | null = null;

function resolveLowPolyResBaseUrl(): string {
  const viteBase = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL;
  const normalized = viteBase && viteBase.endsWith('/') ? viteBase : `${viteBase ?? '/'}`;
  return `${normalized}assets/lowpolyres`;
}

/** True when browser-fetched texts (or a test provider) are available synchronously. */
export function isLowPolyResDataLoaded(): boolean {
  return fetchedBase !== null || provider !== null;
}

/**
 * Fetches base mesh, weights, skeleton and all 24 macro targets in parallel.
 * Returns true only when this call transitioned loaded state (rebuild needed).
 */
export async function loadLowPolyResAssets(): Promise<boolean> {
  if (isLowPolyResDataLoaded()) return false;
  if (typeof fetch === 'undefined') return false;
  if (!loadAssetsPromise) {
    const base = resolveLowPolyResBaseUrl();
    const targetNames: string[] = [];
    for (const gender of ['male', 'female'] as const) {
      for (const age of ['child', 'young', 'old'] as const) {
        for (const muscle of ['minmuscle', 'maxmuscle'] as const) {
          for (const weight of ['minweight', 'maxweight'] as const) {
            targetNames.push(`universal-${gender}-${age}-${muscle}-${weight}.target`);
          }
        }
      }
    }
    loadAssetsPromise = (async () => {
      try {
        const [baseText, weightsText, skelText, ...targetTexts] = await Promise.all([
          fetch(`${base}/base.obj`).then((r) => {
            if (!r.ok) throw new Error(`lowpolyres base.obj HTTP ${r.status}`);
            return r.text();
          }),
          fetch(`${base}/default_weights.mhw`).then((r) => {
            if (!r.ok) throw new Error(`lowpolyres weights HTTP ${r.status}`);
            return r.text();
          }),
          fetch(`${base}/default.mhskel`).then((r) => {
            if (!r.ok) throw new Error(`lowpolyres skel HTTP ${r.status}`);
            return r.text();
          }),
          ...targetNames.map((name) =>
            fetch(`${base}/targets/${name}`).then((r) => {
              if (!r.ok) throw new Error(`lowpolyres target ${name} HTTP ${r.status}`);
              return r.text();
            })
          ),
        ]);
        fetchedBase = baseText;
        fetchedWeightsRaw = weightsText;
        fetchedSkelRaw = skelText;
        targetNames.forEach((name, i) => fetchedTargets.set(name, targetTexts[i]));
        return true;
      } catch {
        return false;
      } finally {
        loadAssetsPromise = null;
      }
    })();
  }
  return loadAssetsPromise;
}

export interface BaseMesh {
  /** Welded body vertex positions (13,380 verts), used for morphing & seamless normal smoothing. */
  positions: Float32Array;
  /** Welded triangle indices referencing `positions` (for seamless normal computation). */
  compactIndices: Uint32Array;
  /** Render triangle indices referencing UV-split render buffers (`renderToCompact`, `uvs`). */
  indices: Uint32Array;
  /** UV coordinates (2 floats per render vertex, matching `indices`). */
  uvs: Float32Array;
  /** Render vertex index -> compact welded body vertex index. */
  renderToCompact: Int32Array;
  /** Compact welded body vertex index -> global base.obj vertex index. */
  compactToGlobal: Int32Array;
  /** Global base.obj vertex index -> compact welded body vertex index (-1 = helper). */
  map: Int32Array;
  /** Global base.obj vertex indices for MakeHuman helper eye spheres. */
  eyeHelpers: {
    L: number[];
    R: number[];
  };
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
  fetchedBase = null;
  fetchedWeightsRaw = null;
  fetchedSkelRaw = null;
  fetchedTargets.clear();
  baseCache = null;
  fullCache = null;
  weightsCache = undefined;
  skelCache = undefined;
  deltaCache.clear();
}

function rawBase(): string {
  if (fetchedBase !== null) return fetchedBase;
  if (provider) return provider.base();
  throw new Error('LowPolyRes base.obj unavailable: assets not loaded yet (call loadLowPolyResAssets)');
}

function rawTarget(key: TargetKey): string | null {
  const suffix = `universal-${key}.target`;
  const fetched = fetchedTargets.get(suffix);
  if (fetched !== undefined) return fetched;
  return provider ? provider.target(suffix) : null;
}

/**
 * Parses base.obj keeping welded vertex order (targets & .mhw weights index into it),
 * while preserving UV seam splits for crisp UV texturing without normal seams.
 */
export function getBaseMesh(): BaseMesh {
  if (baseCache) return baseCache;
  const verts: number[] = [];
  const rawUvs: number[] = [];
  const compactFaces: number[] = [];
  const renderFacePairs: Array<[number, number]> = [];
  const eyeL = new Set<number>();
  const eyeR = new Set<number>();

  let group = '';
  for (const line of rawBase().split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.trim().split(/\s+/);
      verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    } else if (line.startsWith('vt ')) {
      const p = line.trim().split(/\s+/);
      rawUvs.push(parseFloat(p[1]), parseFloat(p[2]));
    } else if (line.startsWith('g ')) {
      group = line.slice(2).trim();
    } else if (line.startsWith('f ')) {
      const tokens = line.trim().split(/\s+/).slice(1);
      const parsed = tokens.map((tok) => {
        const parts = tok.split('/');
        const vi = parseInt(parts[0], 10) - 1;
        const vti = parts[1] ? parseInt(parts[1], 10) - 1 : -1;
        return [vi, vti] as [number, number];
      });
      if (group === 'body') {
        for (let i = 1; i < parsed.length - 1; i++) {
          compactFaces.push(parsed[0][0], parsed[i][0], parsed[i + 1][0]);
          renderFacePairs.push(parsed[0], parsed[i], parsed[i + 1]);
        }
      } else if (group === 'helper-l-eye') {
        for (const [vi] of parsed) eyeL.add(vi);
      } else if (group === 'helper-r-eye') {
        for (const [vi] of parsed) eyeR.add(vi);
      }
    }
  }

  const map = new Int32Array(verts.length / 3).fill(-1);
  const compact: number[] = [];
  const compactToGlobalArr: number[] = [];
  for (const gi of compactFaces) {
    if (map[gi] < 0) {
      map[gi] = compact.length / 3;
      compact.push(verts[gi * 3], verts[gi * 3 + 1], verts[gi * 3 + 2]);
      compactToGlobalArr.push(gi);
    }
  }
  const compactIndices = new Uint32Array(compactFaces.length);
  for (let i = 0; i < compactFaces.length; i++) {
    compactIndices[i] = map[compactFaces[i]];
  }

  // Split vertices only at UV seams so smooth normals can be computed on welded `compact`
  // and copied seamlessly across UV boundaries.
  const pairToRender = new Map<number, number>();
  const renderToCompactArr: number[] = [];
  const uvsArr: number[] = [];
  const indices = new Uint32Array(renderFacePairs.length);

  for (let i = 0; i < renderFacePairs.length; i++) {
    const [gi, vti] = renderFacePairs[i];
    const ci = map[gi];
    const uvSlot = vti >= 0 ? vti : 0;
    const key = ci * 65536 + uvSlot;
    let ri = pairToRender.get(key);
    if (ri === undefined) {
      ri = renderToCompactArr.length;
      pairToRender.set(key, ri);
      renderToCompactArr.push(ci);
      if (vti >= 0 && vti * 2 + 1 < rawUvs.length) {
        uvsArr.push(rawUvs[vti * 2], rawUvs[vti * 2 + 1]);
      } else {
        uvsArr.push(0, 0);
      }
    }
    indices[i] = ri;
  }

  baseCache = {
    positions: new Float32Array(compact),
    compactIndices,
    indices,
    uvs: new Float32Array(uvsArr),
    renderToCompact: new Int32Array(renderToCompactArr),
    compactToGlobal: new Int32Array(compactToGlobalArr),
    map,
    eyeHelpers: {
      L: [...eyeL],
      R: [...eyeR],
    },
  };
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
      const p = line.trim().split(/\s+/);
      verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    }
  }
  fullCache = new Float32Array(verts);
  return fullCache;
}

/** Official CC0 per-bone vertex weights (default rig). */
export function getWeights(): Record<string, Array<[number, number]>> | null {
  if (weightsCache !== undefined) return weightsCache;
  let raw: string | null = fetchedWeightsRaw;
  if (raw === null && provider?.weights) {
    raw = provider.weights();
  }
  if (raw === null && !isLowPolyResDataLoaded()) return null;
  weightsCache = raw ? (JSON.parse(raw).weights as Record<string, Array<[number, number]>>) : null;
  return weightsCache;
}

/** Official CC0 skeleton joint cubes (vertex index lists per joint). */
export function getSkeletonJoints(): Record<string, number[]> | null {
  if (skelCache !== undefined) return skelCache;
  let raw: string | null = fetchedSkelRaw;
  if (raw === null && provider?.skel) {
    raw = provider.skel();
  }
  if (raw === null && !isLowPolyResDataLoaded()) return null;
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
  if (raw === null && !isLowPolyResDataLoaded()) return deltas;
  deltaCache.set(key, deltas);
  return deltas;
}
