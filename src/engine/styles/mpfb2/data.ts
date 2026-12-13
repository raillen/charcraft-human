import { Mpfb2RigPreset } from '../../../types/character';
import {
  Mpfb2BaseMesh,
  Mpfb2MacroConfig,
  Mpfb2MaskBuffers,
  Mpfb2RigBoneSpec,
  Mpfb2RigDefinition,
  Mpfb2VertexDeltas,
  Mpfb2VertexGroups,
  Mpfb2WeightsMap,
} from './types';

export interface Mpfb2RawProvider {
  base(): string;
  vertexGroups(): string;
  macroConfig(): string;
  rig(preset: Mpfb2RigPreset): string;
  weights(preset: Mpfb2RigPreset): string;
  target(relativePath: string): string | null;
}

let rawProvider: Mpfb2RawProvider | null = null;
let baseMeshCache: Mpfb2BaseMesh | null = null;
let fullPositionsCache: Float32Array | null = null;
let vertexGroupsCache: Mpfb2VertexGroups | null = null;
let macroConfigCache: Mpfb2MacroConfig | null = null;
let skinMasksCache: Mpfb2MaskBuffers | null = null;
let assetVersion = 0;

const rigCache = new Map<Mpfb2RigPreset, Mpfb2RigDefinition>();
const weightsCache = new Map<Mpfb2RigPreset, Mpfb2WeightsMap>();
const targetCache = new Map<string, Mpfb2VertexDeltas>();

export function getMpfb2AssetVersion(): number {
  return assetVersion;
}

/** Clears caches and optionally installs a synchronous provider (used in Node tests). */
export function setMpfb2Provider(provider: Mpfb2RawProvider | null): void {
  rawProvider = provider;
  baseMeshCache = null;
  fullPositionsCache = null;
  vertexGroupsCache = null;
  macroConfigCache = null;
  skinMasksCache = null;
  rigCache.clear();
  weightsCache.clear();
  targetCache.clear();
  assetVersion++;
}

export function storeMpfb2BaseAssets(
  objText: string,
  vertexGroupsJson: string,
  macroConfigJson: string
): void {
  parseAndCacheBaseMesh(objText);
  vertexGroupsCache = parseMpfb2VertexGroupsJson(vertexGroupsJson);
  macroConfigCache = JSON.parse(macroConfigJson) as Mpfb2MacroConfig;
  assetVersion++;
}

export function storeMpfb2RigAssets(
  preset: Mpfb2RigPreset,
  rigJson: string,
  weightsJson: string
): void {
  rigCache.set(preset, parseMpfb2RigJson(rigJson));
  weightsCache.set(preset, parseMpfb2WeightsJson(weightsJson));
  assetVersion++;
}

export function storeMpfb2TargetText(relativePath: string, rawText: string | null): void {
  targetCache.set(relativePath, rawText ? parseMpfb2TargetText(rawText) : new Map());
  assetVersion++;
}

export function storeMpfb2SkinMasks(masks: Mpfb2MaskBuffers): void {
  skinMasksCache = masks;
  assetVersion++;
}

export function hasMpfb2BaseAssets(): boolean {
  return baseMeshCache !== null && vertexGroupsCache !== null && macroConfigCache !== null;
}

export function hasMpfb2RigAssets(preset: Mpfb2RigPreset): boolean {
  return rigCache.has(preset) && weightsCache.has(preset);
}

export function isMpfb2Ready(preset: Mpfb2RigPreset): boolean {
  return rawProvider !== null || (hasMpfb2BaseAssets() && hasMpfb2RigAssets(preset));
}

export function hasMpfb2Target(relativePath: string): boolean {
  return targetCache.has(relativePath);
}

export function hasMpfb2SkinMasks(): boolean {
  return skinMasksCache !== null;
}

export function getMpfb2SkinMasks(): Mpfb2MaskBuffers | null {
  return skinMasksCache;
}

export function parseMpfb2VertexGroupsJson(rawJson: string): Mpfb2VertexGroups {
  const parsed = JSON.parse(rawJson) as Record<string, Array<[number, number]>>;
  const expanded: Mpfb2VertexGroups = {};
  for (const [groupName, ranges] of Object.entries(parsed)) {
    const indices: number[] = [];
    for (const [start, end] of ranges) {
      for (let index = start; index <= end; index++) {
        indices.push(index);
      }
    }
    expanded[groupName] = indices;
  }
  return expanded;
}

export function parseMpfb2RigJson(rawJson: string): Mpfb2RigDefinition {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  const rawBones =
    parsed.bones && typeof parsed.bones === 'object' && !Array.isArray(parsed.bones)
      ? (parsed.bones as Record<string, unknown>)
      : parsed;

  const result: Mpfb2RigDefinition = {};
  for (const [boneName, value] of Object.entries(rawBones)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const candidate = value as Record<string, unknown>;
    if (!candidate.head || !candidate.tail) continue;
    result[boneName] = candidate as unknown as Mpfb2RigBoneSpec;
  }
  return result;
}

export function parseMpfb2WeightsJson(rawJson: string): Mpfb2WeightsMap {
  const parsed = JSON.parse(rawJson) as { weights?: Mpfb2WeightsMap };
  return parsed.weights ?? {};
}

export function parseMpfb2TargetText(rawText: string): Mpfb2VertexDeltas {
  const deltas: Mpfb2VertexDeltas = new Map();
  for (const line of rawText.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const vertexIndex = parseInt(parts[0], 10);
    const dx = parseFloat(parts[1]);
    const dy = parseFloat(parts[2]);
    const dz = parseFloat(parts[3]);
    if (Number.isFinite(vertexIndex) && Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz)) {
      deltas.set(vertexIndex, [dx, dy, dz]);
    }
  }
  return deltas;
}

function parseAndCacheBaseMesh(objText: string): Mpfb2BaseMesh {
  const verts: number[] = [];
  const rawUvs: number[] = [];
  const compactQuadGlobal: number[] = [];
  const renderQuadPairs: Array<[number, number]> = [];
  const eyeLeft = new Set<number>();
  const eyeRight = new Set<number>();

  let currentGroup = '';
  for (const line of objText.split('\n')) {
    if (line.startsWith('v ')) {
      const parts = line.trim().split(/\s+/);
      verts.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
    } else if (line.startsWith('vt ')) {
      const parts = line.trim().split(/\s+/);
      rawUvs.push(parseFloat(parts[1]), parseFloat(parts[2]));
    } else if (line.startsWith('g ')) {
      currentGroup = line.slice(2).trim();
    } else if (line.startsWith('f ')) {
      const tokens = line.trim().split(/\s+/).slice(1);
      const parsed = tokens.map((token) => {
        const parts = token.split('/');
        const vi = parseInt(parts[0], 10) - 1;
        const vti = parts[1] ? parseInt(parts[1], 10) - 1 : -1;
        return [vi, vti] as [number, number];
      });
      if (currentGroup === 'body' && parsed.length === 4) {
        compactQuadGlobal.push(parsed[0][0], parsed[1][0], parsed[2][0], parsed[3][0]);
        renderQuadPairs.push(parsed[0], parsed[1], parsed[2], parsed[3]);
      } else if (currentGroup === 'body' && parsed.length > 4) {
        for (let i = 1; i < parsed.length - 2; i++) {
          compactQuadGlobal.push(parsed[0][0], parsed[i][0], parsed[i + 1][0], parsed[i + 2][0]);
          renderQuadPairs.push(parsed[0], parsed[i], parsed[i + 1], parsed[i + 2]);
        }
      } else if (currentGroup === 'helper-l-eye') {
        for (const [vi] of parsed) eyeLeft.add(vi);
      } else if (currentGroup === 'helper-r-eye') {
        for (const [vi] of parsed) eyeRight.add(vi);
      }
    }
  }

  fullPositionsCache = new Float32Array(verts);
  const totalGlobalVertices = verts.length / 3;
  const globalToCompact = new Int32Array(totalGlobalVertices).fill(-1);
  const compactPositionsArr: number[] = [];
  const compactToGlobalArr: number[] = [];

  for (const globalIndex of compactQuadGlobal) {
    if (globalToCompact[globalIndex] < 0) {
      globalToCompact[globalIndex] = compactPositionsArr.length / 3;
      compactPositionsArr.push(
        verts[globalIndex * 3],
        verts[globalIndex * 3 + 1],
        verts[globalIndex * 3 + 2]
      );
      compactToGlobalArr.push(globalIndex);
    }
  }

  const quadCount = compactQuadGlobal.length / 4;
  const compactQuads = new Uint32Array(compactQuadGlobal.length);
  const compactIndices = new Uint32Array(quadCount * 6);
  for (let q = 0; q < quadCount; q++) {
    const a = globalToCompact[compactQuadGlobal[q * 4]];
    const b = globalToCompact[compactQuadGlobal[q * 4 + 1]];
    const c = globalToCompact[compactQuadGlobal[q * 4 + 2]];
    const d = globalToCompact[compactQuadGlobal[q * 4 + 3]];
    compactQuads[q * 4] = a;
    compactQuads[q * 4 + 1] = b;
    compactQuads[q * 4 + 2] = c;
    compactQuads[q * 4 + 3] = d;
    compactIndices[q * 6] = a;
    compactIndices[q * 6 + 1] = b;
    compactIndices[q * 6 + 2] = c;
    compactIndices[q * 6 + 3] = a;
    compactIndices[q * 6 + 4] = c;
    compactIndices[q * 6 + 5] = d;
  }

  const pairToRender = new Map<number, number>();
  const renderToCompactArr: number[] = [];
  const uvsArr: number[] = [];
  const renderQuadCorners = new Uint32Array(renderQuadPairs.length);
  const indices = new Uint32Array(quadCount * 6);

  for (let i = 0; i < renderQuadPairs.length; i++) {
    const [globalIndex, uvIndex] = renderQuadPairs[i];
    const compactIndex = globalToCompact[globalIndex];
    const uvSlot = uvIndex >= 0 ? uvIndex : 0;
    const key = compactIndex * 65536 + uvSlot;
    let renderIndex = pairToRender.get(key);
    if (renderIndex === undefined) {
      renderIndex = renderToCompactArr.length;
      pairToRender.set(key, renderIndex);
      renderToCompactArr.push(compactIndex);
      if (uvIndex >= 0 && uvIndex * 2 + 1 < rawUvs.length) {
        uvsArr.push(rawUvs[uvIndex * 2], rawUvs[uvIndex * 2 + 1]);
      } else {
        uvsArr.push(0, 0);
      }
    }
    renderQuadCorners[i] = renderIndex;
  }

  for (let q = 0; q < quadCount; q++) {
    const r0 = renderQuadCorners[q * 4];
    const r1 = renderQuadCorners[q * 4 + 1];
    const r2 = renderQuadCorners[q * 4 + 2];
    const r3 = renderQuadCorners[q * 4 + 3];
    indices[q * 6] = r0;
    indices[q * 6 + 1] = r1;
    indices[q * 6 + 2] = r2;
    indices[q * 6 + 3] = r0;
    indices[q * 6 + 4] = r2;
    indices[q * 6 + 5] = r3;
  }

  baseMeshCache = {
    positions: new Float32Array(compactPositionsArr),
    compactQuads,
    compactIndices,
    indices,
    renderQuadCorners,
    uvs: new Float32Array(uvsArr),
    renderToCompact: new Int32Array(renderToCompactArr),
    compactToGlobal: new Int32Array(compactToGlobalArr),
    globalToCompact,
    totalGlobalVertices,
    eyeHelpers: {
      left: [...eyeLeft],
      right: [...eyeRight],
    },
  };
  return baseMeshCache;
}

export function getMpfb2BaseMesh(): Mpfb2BaseMesh {
  if (baseMeshCache) return baseMeshCache;
  if (rawProvider) {
    return parseAndCacheBaseMesh(rawProvider.base());
  }
  throw new Error('MPFB2 base.obj not loaded yet.');
}

export function getMpfb2FullPositions(): Float32Array {
  if (!fullPositionsCache) {
    getMpfb2BaseMesh();
  }
  return fullPositionsCache!;
}

export function getMpfb2VertexGroups(): Mpfb2VertexGroups {
  if (vertexGroupsCache) return vertexGroupsCache;
  if (rawProvider) {
    vertexGroupsCache = parseMpfb2VertexGroupsJson(rawProvider.vertexGroups());
    return vertexGroupsCache;
  }
  throw new Error('MPFB2 vertex groups not loaded yet.');
}

export function getMpfb2MacroConfig(): Mpfb2MacroConfig {
  if (macroConfigCache) return macroConfigCache;
  if (rawProvider) {
    macroConfigCache = JSON.parse(rawProvider.macroConfig()) as Mpfb2MacroConfig;
    return macroConfigCache;
  }
  throw new Error('MPFB2 macro.json not loaded yet.');
}

export function getMpfb2RigDefinition(preset: Mpfb2RigPreset): Mpfb2RigDefinition {
  const cached = rigCache.get(preset);
  if (cached) return cached;
  if (rawProvider) {
    const parsed = parseMpfb2RigJson(rawProvider.rig(preset));
    rigCache.set(preset, parsed);
    return parsed;
  }
  throw new Error(`MPFB2 rig "${preset}" not loaded yet.`);
}

export function getMpfb2RigWeights(preset: Mpfb2RigPreset): Mpfb2WeightsMap {
  const cached = weightsCache.get(preset);
  if (cached) return cached;
  if (rawProvider) {
    const parsed = parseMpfb2WeightsJson(rawProvider.weights(preset));
    weightsCache.set(preset, parsed);
    return parsed;
  }
  throw new Error(`MPFB2 weights "${preset}" not loaded yet.`);
}

export function getMpfb2TargetDeltas(relativePath: string): Mpfb2VertexDeltas {
  const cached = targetCache.get(relativePath);
  if (cached) return cached;
  if (rawProvider) {
    const raw = rawProvider.target(relativePath);
    const parsed = raw ? parseMpfb2TargetText(raw) : new Map();
    targetCache.set(relativePath, parsed);
    return parsed;
  }
  return new Map();
}
