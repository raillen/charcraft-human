import * as THREE from 'three';
import type { CharacterConfig, MhPackSlotId } from '../../types/character';
import type { HumanoidRig } from '../rigSystem';
import type { Hm08BodySupport } from '../styles/types';
import type { Mpfb2BaseMesh } from '../styles/mpfb2/types';
import { getMpfb2SubdivisionData } from '../styles/mpfb2/subdivision';
import { prepareGeometryForGpuMorphs } from '../styles/mpfb2/gpuMorphTargets';
import {
  collectActiveMhPackMeshes,
  getLoadedMhPackBinding,
  getLoadedMhPackObj,
} from '../mhpacks/assetLoader';
import type { MhPackGarmentMorphMeta, MhPackPreparedPass } from '../mhpacks/builder';
import type { MhcloBindingData } from '../mhpacks/types';
import {
  collectUniqueTransferables,
  packWeightMapsToCsr,
  type CharacterBakeWorkerInMessage,
  type CharacterBakeWorkerOutMessage,
  type WorkerGarmentLayerRequest,
} from './bakeProtocol';

const LAYER_FIT_SLOTS = new Set<MhPackSlotId>([
  'top',
  'bottom',
  'dress',
  'suit',
  'underwear',
  'footwear',
  'gloves',
  'hat',
  'facewear',
  'accessory',
]);

const BODY_OCCLUDING_SLOTS = new Set<MhPackSlotId>([
  'top',
  'bottom',
  'dress',
  'suit',
  'underwear',
  'footwear',
  'gloves',
]);

const SLOT_TO_MODULE_SLOT: Record<MhPackSlotId, 'top' | 'bottom' | 'footwear' | 'accessories'> = {
  hair: 'accessories',
  eyebrows: 'accessories',
  eyelashes: 'accessories',
  eyes: 'accessories',
  teeth: 'accessories',
  tongue: 'accessories',
  facialhair: 'accessories',
  top: 'top',
  suit: 'top',
  dress: 'top',
  underwear: 'bottom',
  bottom: 'bottom',
  footwear: 'footwear',
  hat: 'accessories',
  gloves: 'accessories',
  eyewear: 'accessories',
  facewear: 'accessories',
  accessory: 'accessories',
};

export interface WorkerFullBakeOutput {
  subdivision?: {
    compactPositions: Float32Array;
    renderPositions: Float32Array;
    renderNormals: Float32Array;
  };
  garmentPass?: MhPackPreparedPass;
  elapsedMs: number;
  phaseTimings?: Record<string, number>;
}

interface PendingJob {
  jobId: number;
  bindingsById: Map<string, MhcloBindingData>;
  resolve: (result: WorkerFullBakeOutput | null) => void;
}

/**
 * Manages the off-main-thread Web Worker for heavy Catmull-Clark level-1
 * subdivision + MakeHuman BVH / layered / posed garment clearance bakes, with
 * automatic asset caching and stale-job cancellation.
 */
export class CharacterBakeWorkerClient {
  private worker: Worker | null = null;
  private initFailed = false;
  private nextJobId = 1;
  private latestJobId = 0;
  private pending = new Map<number, PendingJob>();
  private sentBaseKey = '';
  private sentWeightKeys = new Set<string>();
  private sentGarmentKeys = new Set<string>();
  private lastError: string | null = null;

  public isAvailable(): boolean {
    return typeof Worker !== 'undefined' && !this.initFailed;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  private ensureWorker(): Worker | null {
    if (!this.isAvailable()) return null;
    if (this.worker) return this.worker;
    try {
      const worker = new Worker(new URL('./characterBake.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<CharacterBakeWorkerOutMessage>) => {
        this.handleMessage(ev.data);
      };
      worker.onerror = (ev) => {
        this.lastError = ev.message || 'Worker runtime error';
        console.warn('[polyforge] Bake worker failed, falling back to main thread:', this.lastError);
        this.initFailed = true;
        this.cancelAllPending();
        worker.terminate();
        this.worker = null;
      };
      this.worker = worker;
      return worker;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.initFailed = true;
      return null;
    }
  }

  private handleMessage(msg: CharacterBakeWorkerOutMessage): void {
    const entry = this.pending.get(msg.jobId);
    if (!entry) return;
    this.pending.delete(msg.jobId);

    // Stale job superseded by a newer request — drop its buffers cleanly.
    if (msg.jobId !== this.latestJobId) {
      entry.resolve(null);
      return;
    }

    if (msg.type === 'bakeError') {
      this.lastError = msg.message;
      console.warn('[polyforge] Bake worker error:', msg.message);
      entry.resolve(null);
      return;
    }

    let garmentPass: MhPackPreparedPass | undefined;
    if (msg.garments.length > 0 || msg.deletedGlobalVerts !== null) {
      const geometriesById = new Map<string, THREE.BufferGeometry>();
      const morphMetaById = new Map<string, MhPackGarmentMorphMeta>();
      for (const g of msg.garments) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
        geo.setAttribute('skinIndex', new THREE.BufferAttribute(g.skinIndex, 4));
        geo.setAttribute('skinWeight', new THREE.BufferAttribute(g.skinWeight, 4));
        geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
        prepareGeometryForGpuMorphs(geo);
        geometriesById.set(g.meshId, geo);

        const binding = entry.bindingsById.get(g.meshId);
        if (binding) {
          morphMetaById.set(g.meshId, {
            meshId: g.meshId,
            binding,
            renderToCompact: g.renderToCompact,
            midpointParents: g.midpointParents,
            compactTriangles: g.compactTriangles,
          });
        }
      }
      garmentPass = {
        geometriesById,
        morphMetaById,
        deletedGlobalVerts: msg.deletedGlobalVerts,
      };
    }

    entry.resolve({
      subdivision: msg.subdivision,
      garmentPass,
      elapsedMs: msg.elapsedMs,
      phaseTimings: msg.phaseTimings,
    });
  }

  private cancelAllPending(): void {
    for (const entry of this.pending.values()) {
      entry.resolve(null);
    }
    this.pending.clear();
  }

  public cancelPending(): void {
    this.latestJobId = this.nextJobId++;
    this.cancelAllPending();
  }

  private ensureBaseSynced(worker: Worker, baseKey: string, base: Mpfb2BaseMesh): void {
    if (this.sentBaseKey === baseKey) return;
    const sub = getMpfb2SubdivisionData(base);
    const msg: CharacterBakeWorkerInMessage = {
      type: 'initSubdivision',
      baseKey,
      data: {
        originalVertexCount: sub.originalVertexCount,
        edgeCount: sub.edgeCount,
        faceCount: sub.faceCount,
        subdividedVertexCount: sub.subdividedVertexCount,
        compactQuads: sub.compactIndices.length > 0 ? base.compactQuads : base.compactQuads,
        edgeVertexA: sub.edgeVertexA,
        edgeVertexB: sub.edgeVertexB,
        edgeFaceLeft: sub.edgeFaceLeft,
        edgeFaceRight: sub.edgeFaceRight,
        vertexValence: sub.vertexValence,
        vertexFaceOffsets: sub.vertexFaceOffsets,
        vertexFaceList: sub.vertexFaceList,
        vertexEdgeOffsets: sub.vertexEdgeOffsets,
        vertexEdgeList: sub.vertexEdgeList,
        compactIndices: sub.compactIndices,
        renderToCompact: sub.renderToCompact,
        baseCompactIndices: base.compactIndices,
        baseGlobalToCompact: base.globalToCompact,
        baseCompactToGlobal: base.compactToGlobal,
      },
    };
    worker.postMessage(msg);
    this.sentBaseKey = baseKey;
  }

  private ensureWeightsSynced(
    worker: Worker,
    weightsKey: string,
    support: Hm08BodySupport
  ): void {
    if (this.sentWeightKeys.has(weightsKey) || !support.bodySurface) return;
    const globalCsr = packWeightMapsToCsr(support.globalCanonicalWeights);
    const compactCsr = packWeightMapsToCsr(support.bodySurface.compactWeights);
    const transferables = collectUniqueTransferables([
      globalCsr.offsets,
      globalCsr.boneIndices,
      globalCsr.weights,
      compactCsr.offsets,
      compactCsr.boneIndices,
      compactCsr.weights,
    ]);
    const msg: CharacterBakeWorkerInMessage = {
      type: 'cacheWeights',
      weightsKey,
      boneNames: support.boneNames,
      globalCanonicalWeights: globalCsr,
      compactWeights: compactCsr,
    };
    worker.postMessage(msg, transferables);
    this.sentWeightKeys.add(weightsKey);
  }

  /**
   * Spawns the bake Worker and pre-syncs subdivision topology + skin weights during
   * idle time so the user's first slider release has zero cold-start setup latency.
   */
  public prewarm(params: {
    baseKey: string;
    base: Mpfb2BaseMesh;
    weightsKey?: string;
    support?: Hm08BodySupport | null;
  }): void {
    const worker = this.ensureWorker();
    if (!worker) return;
    this.ensureBaseSynced(worker, params.baseKey, params.base);
    if (params.weightsKey && params.support) {
      this.ensureWeightsSynced(worker, params.weightsKey, params.support);
    }
  }

  /**
   * Dispatches an off-main-thread high-quality bake (Catmull-Clark L1 + full
   * MakeHuman BVH / layered / posed garment clearance + occlusion mask).
   * Resolves to `null` if superseded by a newer job or if Worker is unavailable.
   */
  public runFullBakePass(params: {
    config: CharacterConfig;
    baseKey: string;
    base: Mpfb2BaseMesh;
    weightsKey: string;
    support: Hm08BodySupport | null;
    compactPositionsL0: Float32Array;
    fullPositions: Float32Array;
    baseFullPositions: Float32Array;
    runSubdivisionL1: boolean;
    includeGarments: boolean;
    rig?: HumanoidRig;
    totalGlobalVertices?: number;
  }): Promise<WorkerFullBakeOutput | null> {
    const worker = this.ensureWorker();
    if (!worker) return Promise.resolve(null);

    const jobId = this.nextJobId++;
    this.latestJobId = jobId;
    // Resolve any older pending promises immediately as superseded
    for (const [id, entry] of this.pending.entries()) {
      if (id !== jobId) {
        entry.resolve(null);
        this.pending.delete(id);
      }
    }

    this.ensureBaseSynced(worker, params.baseKey, params.base);

    const garments: WorkerGarmentLayerRequest[] = [];
    const extraDeleteVerts: Int32Array[] = [];
    const bindingsById = new Map<string, MhcloBindingData>();

    if (params.includeGarments && params.support && params.config.mhpacks.enabled) {
      this.ensureWeightsSynced(worker, params.weightsKey, params.support);
      const selections = collectActiveMhPackMeshes(params.config);
      for (const { mesh: meta, material } of selections) {
        const obj = getLoadedMhPackObj(meta.obj);
        const binding = getLoadedMhPackBinding(meta.mhclo);
        if (!obj || !binding || obj.compactVertexCount !== binding.vertexCount) continue;
        if (!LAYER_FIT_SLOTS.has(meta.slot)) {
          if (binding.deleteVerts.length > 0) {
            extraDeleteVerts.push(new Int32Array(binding.deleteVerts));
          }
          continue;
        }
        const assetKey = `${meta.obj}|${meta.mhclo}`;
        if (!this.sentGarmentKeys.has(assetKey)) {
          const cacheMsg: CharacterBakeWorkerInMessage = {
            type: 'cacheGarmentAsset',
            asset: { assetKey, obj, binding },
          };
          worker.postMessage(cacheMsg);
          this.sentGarmentKeys.add(assetKey);
        }
        bindingsById.set(meta.id, binding);
        const hasAlphaCutout =
          material.alphaCutout !== undefined ? material.alphaCutout : material.alphaToCoverage;
        const isOpaque =
          material.opacity >= 0.99 && (!material.transparent || hasAlphaCutout);
        garments.push({
          meshId: meta.id,
          assetKey,
          slot: SLOT_TO_MODULE_SLOT[meta.slot],
          mhSlot: meta.slot,
          isOpaque,
          canOccludeBody: BODY_OCCLUDING_SLOTS.has(meta.slot),
        });
      }
    }

    let rigBoneTransforms: Float32Array | undefined;
    let rigBoneInverses: Float32Array | undefined;
    if (params.rig && garments.length > 0) {
      const bones = params.rig.skeleton.bones;
      const inverses = params.rig.skeleton.boneInverses;
      rigBoneTransforms = new Float32Array(bones.length * 7);
      rigBoneInverses = new Float32Array(bones.length * 16);
      for (let i = 0; i < bones.length; i++) {
        const o = i * 7;
        const b = bones[i];
        rigBoneTransforms[o] = b.position.x;
        rigBoneTransforms[o + 1] = b.position.y;
        rigBoneTransforms[o + 2] = b.position.z;
        rigBoneTransforms[o + 3] = b.quaternion.x;
        rigBoneTransforms[o + 4] = b.quaternion.y;
        rigBoneTransforms[o + 5] = b.quaternion.z;
        rigBoneTransforms[o + 6] = b.quaternion.w;
        if (inverses[i]) {
          inverses[i].toArray(rigBoneInverses, i * 16);
        }
      }
    }

    // Clone dynamic vertex buffers before transferring so main thread keeps intact copies
    const compactCopy = new Float32Array(params.compactPositionsL0);
    const fullCopy = new Float32Array(params.fullPositions);
    const baseFullCopy = new Float32Array(params.baseFullPositions);

    const transferables = collectUniqueTransferables([
      compactCopy,
      fullCopy,
      baseFullCopy,
      rigBoneTransforms,
      rigBoneInverses,
      ...extraDeleteVerts,
    ]);

    return new Promise<WorkerFullBakeOutput | null>((resolve) => {
      this.pending.set(jobId, { jobId, bindingsById, resolve });
      const msg: CharacterBakeWorkerInMessage = {
        type: 'bakeFullPass',
        jobId,
        baseKey: params.baseKey,
        weightsKey: params.weightsKey,
        runSubdivisionL1: params.runSubdivisionL1,
        compactPositionsL0: compactCopy,
        fullPositions: fullCopy,
        baseFullPositions: baseFullCopy,
        rigBoneTransforms,
        rigBoneInverses,
        garments,
        extraDeleteVerts,
        totalGlobalVertices: params.totalGlobalVertices ?? 19158,
        computeOcclusion: !params.config.rig.showBaseMesh,
      };
      worker.postMessage(msg, transferables);
    });
  }

  public dispose(): void {
    this.cancelAllPending();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.sentBaseKey = '';
    this.sentWeightKeys.clear();
    this.sentGarmentKeys.clear();
  }
}
