import { createHumanoidRig, type HumanoidRig } from '../rigSystem';
import type { Hm08BodySupport } from '../styles/types';
import { evaluateCatmullClarkPositions, type Mpfb2SubdivisionData } from '../styles/mpfb2/subdivision';
import { computeSeamlessNormals } from '../styles/mpfb2/morph';
import {
  buildSurfaceAccel,
  buildVertexAdjacency,
  computeConservativeGarmentOcclusion,
  packCompactTop4,
  refitSurfaceAccel,
  refineCoarseGarmentMesh,
  resolveGarmentBodyClearance,
  resolveLayeredGarmentClearance,
  resolvePosedGarmentClearance,
  transferGarmentCompactWeightMaps,
  type FittedGarmentLayer,
  type InnerWeightSurface,
  type PosedClearanceBodyOverride,
  type SurfaceAccel,
} from '../mhpacks/garmentClearance';
import {
  computeMhcloCompactWeightMaps,
  evaluateMhcloCompactPositions,
  packAndExpandCanonicalMaps,
} from '../mhpacks/mhcloFitter';
import { buildExpandedRenderNormals } from '../mhpacks/objParser';
import type { ParsedObjMesh } from '../mhpacks/types';
import {
  collectUniqueTransferables,
  unpackWeightMapsFromCsr,
  type CharacterBakeWorkerInMessage,
  type CharacterBakeWorkerOutMessage,
  type SerializedGarmentAsset,
  type SerializedSubdivisionInit,
  type WorkerGarmentResult,
} from './bakeProtocol';

interface CachedSubdivisionEntry {
  baseKey: string;
  init: SerializedSubdivisionInit;
  subData: Mpfb2SubdivisionData;
}

interface CachedWeightsEntry {
  boneNames: string[];
  globalCanonicalWeights: Array<Map<number, number>>;
  compactWeights: Array<Map<number, number>>;
  l0PackedWeights?: { idx: Uint16Array; wgt: Float32Array };
}

let cachedSub: CachedSubdivisionEntry | null = null;
const cachedWeights = new Map<string, CachedWeightsEntry>();
const cachedGarments = new Map<string, SerializedGarmentAsset>();
const cachedGarmentBoundaryDist = new Map<string, Float32Array>();
const cachedGarmentAdj = new Map<string, Int32Array[]>();
let cachedBodyAccelL0: SurfaceAccel | null = null;
let cachedBodyAccelKey = '';
let workerRig: HumanoidRig | null = null;

function ensureWorkerRig(
  boneTransforms?: Float32Array,
  boneInverses?: Float32Array
): HumanoidRig | undefined {
  if (!boneTransforms || boneTransforms.length === 0) return undefined;
  if (!workerRig) {
    workerRig = createHumanoidRig();
  }
  const bones = workerRig.skeleton.bones;
  if (boneTransforms.length < bones.length * 7) return undefined;
  for (let i = 0; i < bones.length; i++) {
    const o = i * 7;
    bones[i].position.set(boneTransforms[o], boneTransforms[o + 1], boneTransforms[o + 2]);
    bones[i].quaternion.set(
      boneTransforms[o + 3],
      boneTransforms[o + 4],
      boneTransforms[o + 5],
      boneTransforms[o + 6]
    );
  }
  workerRig.root.updateMatrixWorld(true);
  if (boneInverses && boneInverses.length >= bones.length * 16) {
    for (let i = 0; i < bones.length; i++) {
      workerRig.skeleton.boneInverses[i].fromArray(boneInverses, i * 16);
    }
  } else {
    workerRig.skeleton.calculateInverses();
  }
  return workerRig;
}

function expandCompactToRender(
  compact: Float32Array,
  renderToCompact: Int32Array
): Float32Array {
  const rCount = renderToCompact.length;
  const out = new Float32Array(rCount * 3);
  const cCount = compact.length / 3;
  for (let ri = 0; ri < rCount; ri++) {
    const ci = renderToCompact[ri];
    if (ci < 0 || ci >= cCount) continue;
    const ro = ri * 3;
    const co = ci * 3;
    out[ro] = compact[co];
    out[ro + 1] = compact[co + 1];
    out[ro + 2] = compact[co + 2];
  }
  return out;
}

function filterIndicesByHiddenCompact(
  indices: Uint32Array,
  renderToCompact: Int32Array,
  hiddenCompactVerts?: Uint8Array
): Uint32Array {
  if (!hiddenCompactVerts) return new Uint32Array(indices);
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i];
    const ib = indices[i + 1];
    const ic = indices[i + 2];
    const ca = renderToCompact[ia];
    const cb = renderToCompact[ib];
    const cc = renderToCompact[ic];
    if (hiddenCompactVerts[ca] && hiddenCompactVerts[cb] && hiddenCompactVerts[cc]) {
      continue;
    }
    kept.push(ia, ib, ic);
  }
  return new Uint32Array(kept);
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<CharacterBakeWorkerInMessage>) => void) | null;
  postMessage: (msg: CharacterBakeWorkerOutMessage, transfer?: Transferable[]) => void;
};

ctx.onmessage = (ev: MessageEvent<CharacterBakeWorkerInMessage>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'initSubdivision') {
      const d = msg.data;
      cachedSub = {
        baseKey: msg.baseKey,
        init: d,
        subData: {
          originalVertexCount: d.originalVertexCount,
          edgeCount: d.edgeCount,
          faceCount: d.faceCount,
          subdividedVertexCount: d.subdividedVertexCount,
          edgeVertexA: d.edgeVertexA,
          edgeVertexB: d.edgeVertexB,
          edgeFaceLeft: d.edgeFaceLeft,
          edgeFaceRight: d.edgeFaceRight,
          vertexValence: d.vertexValence,
          vertexFaceOffsets: d.vertexFaceOffsets,
          vertexFaceList: d.vertexFaceList,
          vertexEdgeOffsets: d.vertexEdgeOffsets,
          vertexEdgeList: d.vertexEdgeList,
          compactIndices: d.compactIndices,
          indices: new Uint32Array(0),
          uvs: new Float32Array(0),
          renderToCompact: d.renderToCompact,
          subdividedSkinCache: new Map(),
        },
      };
      cachedBodyAccelL0 = null;
      cachedBodyAccelKey = msg.baseKey;
      return;
    }

    if (msg.type === 'cacheWeights') {
      cachedWeights.set(msg.weightsKey, {
        boneNames: msg.boneNames,
        globalCanonicalWeights: unpackWeightMapsFromCsr(msg.globalCanonicalWeights),
        compactWeights: unpackWeightMapsFromCsr(msg.compactWeights),
      });
      return;
    }

    if (msg.type === 'cacheGarmentAsset') {
      cachedGarments.set(msg.asset.assetKey, msg.asset);
      return;
    }

    if (msg.type === 'bakeFullPass') {
      const t0 = performance.now();
      const phases: Record<string, number> = {};
      const subEntry = cachedSub && cachedSub.baseKey === msg.baseKey ? cachedSub : null;
      const weightsEntry = cachedWeights.get(msg.weightsKey);

      let subdivisionResult:
        | {
            compactPositions: Float32Array;
            renderPositions: Float32Array;
            renderNormals: Float32Array;
          }
        | undefined;
      let subdividedOriginalPositions: Float32Array | undefined;

      if (msg.runSubdivisionL1 && subEntry) {
        const tSub = performance.now();
        const subCompact = evaluateCatmullClarkPositions(
          msg.compactPositionsL0,
          subEntry.init.compactQuads,
          subEntry.subData
        );
        const subNormals = computeSeamlessNormals(subCompact, subEntry.subData.compactIndices);
        const rCount = subEntry.subData.renderToCompact.length;
        const renderPositions = new Float32Array(rCount * 3);
        const renderNormals = new Float32Array(rCount * 3);
        const r2c = subEntry.subData.renderToCompact;
        for (let ri = 0; ri < rCount; ri++) {
          const ci = r2c[ri];
          const ro = ri * 3;
          const co = ci * 3;
          renderPositions[ro] = subCompact[co];
          renderPositions[ro + 1] = subCompact[co + 1];
          renderPositions[ro + 2] = subCompact[co + 2];
          renderNormals[ro] = subNormals[co];
          renderNormals[ro + 1] = subNormals[co + 1];
          renderNormals[ro + 2] = subNormals[co + 2];
        }
        subdivisionResult = {
          compactPositions: subCompact,
          renderPositions,
          renderNormals,
        };
        if (subCompact.length >= subEntry.init.baseCompactToGlobal.length * 3) {
          // Copy out original L0 slice because `subCompact` will be transferred back to main thread.
          subdividedOriginalPositions = subCompact.slice(
            0,
            subEntry.init.baseCompactToGlobal.length * 3
          );
        }
        phases.subMs = Math.round((performance.now() - tSub) * 10) / 10;
      }

      const garmentResults: WorkerGarmentResult[] = [];
      let deletedGlobalVerts: Uint8Array | null = null;

      if (msg.garments.length > 0 && subEntry && weightsEntry) {
        const tAccel = performance.now();
        // Use the exact Catmull-Clark limit positions on the 26k-tri L0 topology for BVH
        // clearance, weight transfer, and posed stress checks: vertices lie directly on the
        // L1 smoothed surface (< 0.2mm sagitta vs 4.5mm garment gap) while cutting BVH build,
        // refit, and query cost by ~4x compared to the 97k-tri L1 mesh.
        const baseC2G = subEntry.init.baseCompactToGlobal;
        const l0VertCount = baseC2G.length;
        const l0Positions = subdividedOriginalPositions ?? msg.compactPositionsL0;
        const l0Triangles = subEntry.init.baseCompactIndices;
        const l0CompactWeights =
          weightsEntry.compactWeights.length > l0VertCount
            ? weightsEntry.compactWeights.slice(0, l0VertCount)
            : weightsEntry.compactWeights;

        if (
          cachedBodyAccelL0 &&
          cachedBodyAccelKey === msg.baseKey &&
          cachedBodyAccelL0.triangles.length === l0Triangles.length
        ) {
          refitSurfaceAccel(cachedBodyAccelL0, l0Positions);
        } else {
          cachedBodyAccelL0 = buildSurfaceAccel(l0Positions, l0Triangles, undefined, 0.025, false);
          cachedBodyAccelKey = msg.baseKey;
        }
        const bodyAccel = cachedBodyAccelL0;

        const support: Hm08BodySupport = {
          fullPositions: msg.fullPositions,
          baseFullPositions: msg.baseFullPositions,
          globalToCompact: subEntry.init.baseGlobalToCompact,
          globalCanonicalWeights: weightsEntry.globalCanonicalWeights,
          boneNames: weightsEntry.boneNames,
          bodySurface: {
            positions: l0Positions,
            normals: bodyAccel.normals,
            triangles: l0Triangles,
            compactWeights: l0CompactWeights,
            compactToGlobal: baseC2G,
            subdivisionLevel: msg.runSubdivisionL1 ? 1 : 0,
            subdividedOriginalPositions,
          },
        };
        phases.accelMs = Math.round((performance.now() - tAccel) * 10) / 10;

        const subdivisionDelta = subdividedOriginalPositions
          ? {
              subdividedOriginalPositions,
              globalToCompact: subEntry.init.baseGlobalToCompact,
            }
          : undefined;

        interface LayerEntry {
          layer: FittedGarmentLayer;
          obj: ParsedObjMesh;
          fallbackMaps: Array<Map<number, number>>;
        }

        const garmentEntries: LayerEntry[] = [];
        const entryByLayer = new Map<FittedGarmentLayer, LayerEntry>();

        const tBodyClear = performance.now();
        for (const req of msg.garments) {
          const asset = cachedGarments.get(req.assetKey);
          if (!asset) continue;
          const initialPos = evaluateMhcloCompactPositions(
            asset.binding,
            msg.fullPositions,
            subdivisionDelta,
            msg.baseFullPositions
          );
          const initialMaps = computeMhcloCompactWeightMaps(
            asset.binding,
            weightsEntry.globalCanonicalWeights
          );
          const refined = refineCoarseGarmentMesh(asset.obj, initialPos, initialMaps, req.mhSlot);
          const vCount = refined.compactPos.length / 3;
          const adjKey = `${req.assetKey}|${vCount}|${refined.obj.compactTriangles.length}`;
          let adj = cachedGarmentAdj.get(adjKey);
          if (!adj) {
            adj = buildVertexAdjacency(vCount, refined.obj.compactTriangles);
            cachedGarmentAdj.set(adjKey, adj);
          }
          resolveGarmentBodyClearance(
            refined.compactPos,
            refined.obj.compactTriangles,
            req.mhSlot,
            bodyAccel,
            false,
            adj
          );
          const entry: LayerEntry = {
            obj: refined.obj,
            fallbackMaps: refined.mhcloMaps,
            layer: {
              meshId: req.meshId,
              slot: req.slot,
              mhSlot: req.mhSlot,
              zDepth: asset.binding.zDepth,
              binding: asset.binding,
              compactPos: refined.compactPos,
              compactTriangles: refined.obj.compactTriangles,
              renderToCompact: refined.obj.renderToCompact,
              isOpaque: req.isOpaque,
              canOccludeBody: req.canOccludeBody,
              adjacency: adj,
            },
          };
          garmentEntries.push(entry);
          entryByLayer.set(entry.layer, entry);
        }
        phases.bodyClearMs = Math.round((performance.now() - tBodyClear) * 10) / 10;

        const tLayer = performance.now();
        const layers = garmentEntries.map((e) => e.layer);
        const layerResult =
          layers.length > 0 ? resolveLayeredGarmentClearance(layers, bodyAccel) : null;
        phases.layerMs = Math.round((performance.now() - tLayer) * 10) / 10;

        const accelsByMeshId = new Map<string, SurfaceAccel>();
        if (layerResult) {
          for (let i = 0; i < layerResult.sortedLayers.length; i++) {
            accelsByMeshId.set(layerResult.sortedLayers[i].meshId, layerResult.layerAccels[i]);
          }
        }

        const tWeights = performance.now();
        if (layerResult) {
          for (let oi = 0; oi < layerResult.sortedLayers.length; oi++) {
            const layer = layerResult.sortedLayers[oi];
            const entry = entryByLayer.get(layer)!;
            const innerSurfaces: InnerWeightSurface[] = [];
            for (const ii of layerResult.coveredByIndex[oi]) {
              const innerLayer = layerResult.sortedLayers[ii];
              if (innerLayer.weightMaps) {
                innerSurfaces.push({
                  accel: layerResult.layerAccels[ii],
                  weightMaps: innerLayer.weightMaps,
                });
              }
            }
            layer.weightMaps = transferGarmentCompactWeightMaps(
              layer.compactPos,
              layer.compactTriangles,
              layer.binding,
              support,
              bodyAccel,
              layer.mhSlot,
              entry.fallbackMaps,
              innerSurfaces.length > 0 ? innerSurfaces : undefined,
              layer.adjacency
            );
          }
        }
        phases.weightMs = Math.round((performance.now() - tWeights) * 10) / 10;

        const tPosed = performance.now();
        const rig = ensureWorkerRig(msg.rigBoneTransforms, msg.rigBoneInverses);
        if (rig && layers.length > 0) {
          let posedOverride: PosedClearanceBodyOverride | undefined;
          if (
            l0Positions.length === l0VertCount * 3 &&
            l0Triangles.length > 0 &&
            l0CompactWeights.length >= l0VertCount
          ) {
            if (!weightsEntry.l0PackedWeights) {
              weightsEntry.l0PackedWeights = packCompactTop4(l0CompactWeights);
            }
            posedOverride = {
              positions: l0Positions,
              triangles: l0Triangles,
              packedWeights: weightsEntry.l0PackedWeights,
              templateAccel: bodyAccel,
            };
          }

          const anyMoved = resolvePosedGarmentClearance(
            layers,
            support,
            bodyAccel,
            rig,
            posedOverride
          );
          phases.posedMs = Math.round((performance.now() - tPosed) * 10) / 10;
          if (anyMoved) {
            const tPostLayer = performance.now();
            if (layers.length > 1) {
              const postResult = resolveLayeredGarmentClearance(layers, bodyAccel, {
                existingAccels: accelsByMeshId,
                fastTouchup: true,
              });
              for (let i = 0; i < postResult.sortedLayers.length; i++) {
                accelsByMeshId.set(postResult.sortedLayers[i].meshId, postResult.layerAccels[i]);
              }
            } else {
              const single = layers[0];
              const prevAccel = accelsByMeshId.get(single.meshId);
              if (prevAccel) refitSurfaceAccel(prevAccel, single.compactPos);
            }
            phases.postLayerMs = Math.round((performance.now() - tPostLayer) * 10) / 10;
          }
        }

        const tPack = performance.now();
        for (const entry of garmentEntries) {
          const { layer, obj, fallbackMaps } = entry;
          const weightMaps = layer.weightMaps ?? fallbackMaps;
          const { skinIndex, skinWeight } = packAndExpandCanonicalMaps(
            weightMaps,
            obj.renderToCompact
          );
          const positions = expandCompactToRender(layer.compactPos, obj.renderToCompact);
          const normals = buildExpandedRenderNormals(
            layer.compactPos,
            obj.compactTriangles,
            obj.renderToCompact
          );
          const indices = filterIndicesByHiddenCompact(
            obj.indices,
            obj.renderToCompact,
            layer.hiddenCompactVerts
          );
          garmentResults.push({
            meshId: layer.meshId,
            positions,
            normals,
            uvs: new Float32Array(obj.uvs),
            indices,
            skinIndex,
            skinWeight,
            renderToCompact: new Int32Array(obj.renderToCompact),
            compactTriangles: new Uint32Array(obj.compactTriangles),
            midpointParents: obj.midpointParents ? new Int32Array(obj.midpointParents) : undefined,
          });
        }
        phases.packMs = Math.round((performance.now() - tPack) * 10) / 10;

        const tOcc = performance.now();
        if (msg.computeOcclusion) {
          deletedGlobalVerts = computeConservativeGarmentOcclusion(
            layers,
            support,
            msg.totalGlobalVertices,
            {
              existingAccelsByMeshId: accelsByMeshId,
              boundaryDistCache: cachedGarmentBoundaryDist,
            }
          );
          if (msg.extraDeleteVerts.length > 0) {
            const mask = deletedGlobalVerts ?? new Uint8Array(msg.totalGlobalVertices);
            let anyExtra = deletedGlobalVerts !== null;
            for (const dv of msg.extraDeleteVerts) {
              for (let i = 0; i < dv.length; i++) {
                const gi = dv[i];
                if (gi >= 0 && gi < msg.totalGlobalVertices) {
                  mask[gi] = 1;
                  anyExtra = true;
                }
              }
            }
            deletedGlobalVerts = anyExtra ? mask : null;
          }
        }
        phases.occlusionMs = Math.round((performance.now() - tOcc) * 10) / 10;
      }

      const viewsToTransfer: Array<ArrayBufferView | null | undefined> = [
        subdivisionResult?.compactPositions,
        subdivisionResult?.renderPositions,
        subdivisionResult?.renderNormals,
        deletedGlobalVerts,
      ];
      for (const g of garmentResults) {
        viewsToTransfer.push(
          g.positions,
          g.normals,
          g.uvs,
          g.indices,
          g.skinIndex,
          g.skinWeight,
          g.renderToCompact,
          g.compactTriangles,
          g.midpointParents
        );
      }

      const transferables = collectUniqueTransferables(viewsToTransfer);
      ctx.postMessage(
        {
          type: 'bakeFullPassResult',
          jobId: msg.jobId,
          subdivision: subdivisionResult,
          garments: garmentResults,
          deletedGlobalVerts,
          elapsedMs: performance.now() - t0,
          phaseTimings: phases,
        },
        transferables
      );
    }
  } catch (err) {
    const jobId = msg.type === 'bakeFullPass' ? msg.jobId : -1;
    ctx.postMessage({
      type: 'bakeError',
      jobId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
