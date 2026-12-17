import type { MhPackSlotId } from '../../types/character';
import type { MhcloBindingData, ParsedObjMesh } from '../mhpacks/types';

/**
 * Compact CSR (Compressed Sparse Row) representation of `Array<Map<number, number>>`
 * bone weight maps for fast, zero-copy Transferable transmission to Web Workers.
 */
export interface CsrWeightMaps {
  offsets: Int32Array;
  boneIndices: Uint16Array;
  weights: Float32Array;
}

export function packWeightMapsToCsr(maps: ReadonlyArray<Map<number, number>>): CsrWeightMaps {
  const count = maps.length;
  const offsets = new Int32Array(count + 1);
  let total = 0;
  for (let i = 0; i < count; i++) {
    offsets[i] = total;
    total += maps[i].size;
  }
  offsets[count] = total;

  const boneIndices = new Uint16Array(total);
  const weights = new Float32Array(total);
  let write = 0;
  for (let i = 0; i < count; i++) {
    for (const [b, w] of maps[i].entries()) {
      boneIndices[write] = b;
      weights[write] = w;
      write++;
    }
  }
  return { offsets, boneIndices, weights };
}

export function unpackWeightMapsFromCsr(csr: CsrWeightMaps): Array<Map<number, number>> {
  const count = Math.max(0, csr.offsets.length - 1);
  const out: Array<Map<number, number>> = new Array(count);
  const { offsets, boneIndices, weights } = csr;
  for (let i = 0; i < count; i++) {
    const map = new Map<number, number>();
    const start = offsets[i];
    const end = offsets[i + 1];
    for (let k = start; k < end; k++) {
      map.set(boneIndices[k], weights[k]);
    }
    out[i] = map;
  }
  return out;
}

/**
 * Deduplicates underlying `ArrayBuffer` instances from a list of TypedArrays
 * so `postMessage(..., transferables)` never throws `DataCloneError`.
 */
export function collectUniqueTransferables(
  views: ReadonlyArray<ArrayBufferView | null | undefined>
): Transferable[] {
  const seen = new Set<ArrayBufferLike>();
  const out: Transferable[] = [];
  for (const view of views) {
    if (!view) continue;
    const buf = view.buffer;
    if (buf.byteLength === 0 || seen.has(buf)) continue;
    seen.add(buf);
    out.push(buf as ArrayBuffer);
  }
  return out;
}

export interface SerializedSubdivisionInit {
  originalVertexCount: number;
  edgeCount: number;
  faceCount: number;
  subdividedVertexCount: number;
  compactQuads: Uint32Array;
  edgeVertexA: Int32Array;
  edgeVertexB: Int32Array;
  edgeFaceLeft: Int32Array;
  edgeFaceRight: Int32Array;
  vertexValence: Uint8Array;
  vertexFaceOffsets: Int32Array;
  vertexFaceList: Int32Array;
  vertexEdgeOffsets: Int32Array;
  vertexEdgeList: Int32Array;
  compactIndices: Uint32Array;
  renderToCompact: Int32Array;
  baseCompactIndices: Uint32Array;
  baseGlobalToCompact: Int32Array;
  baseCompactToGlobal: Int32Array;
}

export interface SerializedGarmentAsset {
  assetKey: string;
  obj: ParsedObjMesh;
  binding: MhcloBindingData;
}

export interface WorkerGarmentLayerRequest {
  meshId: string;
  assetKey: string;
  slot: 'top' | 'bottom' | 'footwear' | 'accessories';
  mhSlot: MhPackSlotId;
  isOpaque: boolean;
  canOccludeBody: boolean;
}

export interface WorkerGarmentResult {
  meshId: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  renderToCompact: Int32Array;
  compactTriangles: Uint32Array;
  midpointParents?: Int32Array;
}

export type CharacterBakeWorkerInMessage =
  | {
      type: 'initSubdivision';
      baseKey: string;
      data: SerializedSubdivisionInit;
    }
  | {
      type: 'cacheWeights';
      weightsKey: string;
      boneNames: string[];
      globalCanonicalWeights: CsrWeightMaps;
      compactWeights: CsrWeightMaps;
    }
  | {
      type: 'cacheGarmentAsset';
      asset: SerializedGarmentAsset;
    }
  | {
      type: 'bakeFullPass';
      jobId: number;
      baseKey: string;
      weightsKey: string;
      runSubdivisionL1: boolean;
      compactPositionsL0: Float32Array;
      fullPositions: Float32Array;
      baseFullPositions: Float32Array;
      /** Packed rest-pose bone transforms [px, py, pz, qx, qy, qz, qw] per rig skeleton bone. */
      rigBoneTransforms?: Float32Array;
      /** Packed exact bind inverses (16 floats per rig skeleton bone) for MPFB2 A-pose skinning. */
      rigBoneInverses?: Float32Array;
      garments: WorkerGarmentLayerRequest[];
      extraDeleteVerts: Int32Array[];
      totalGlobalVertices: number;
      computeOcclusion: boolean;
    };

export type CharacterBakeWorkerOutMessage =
  | {
      type: 'bakeFullPassResult';
      jobId: number;
      subdivision?: {
        compactPositions: Float32Array;
        renderPositions: Float32Array;
        renderNormals: Float32Array;
      };
      garments: WorkerGarmentResult[];
      deletedGlobalVerts: Uint8Array | null;
      elapsedMs: number;
      phaseTimings?: Record<string, number>;
    }
  | {
      type: 'bakeError';
      jobId: number;
      message: string;
    };
