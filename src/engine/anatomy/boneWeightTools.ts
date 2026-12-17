import * as THREE from 'three';
import type {
  BoneWeightAdjustment,
  BoneWeightDebugState,
  BoneWeightGroupId,
  BoneWeightGroupStats,
  BoneWeightOverrides,
  BoneWeightSideFilter,
} from '../../types/character';

export interface BoneWeightGroupMeta {
  id: BoneWeightGroupId;
  label: string;
  bilateral: boolean;
  description: string;
}

export const BONE_WEIGHT_GROUPS: readonly BoneWeightGroupMeta[] = [
  { id: 'hips', label: 'Quadril / Pelve', bilateral: false, description: 'Pelve e raiz do tronco.' },
  { id: 'spine', label: 'Coluna Lombar', bilateral: false, description: 'Região lombar e abdômen.' },
  { id: 'chest', label: 'Tórax / Peito', bilateral: false, description: 'Caixa torácica e costas superiores.' },
  { id: 'neck', label: 'Pescoço', bilateral: false, description: 'Coluna cervical e base da nuca.' },
  { id: 'head', label: 'Cabeça', bilateral: false, description: 'Crânio, rosto e mandíbula.' },
  { id: 'shoulders', label: 'Ombros / Clavículas', bilateral: true, description: 'Clavículas e trapézio lateral.' },
  { id: 'upperArms', label: 'Braços Superiores', bilateral: true, description: 'Úmero, deltoides e bíceps.' },
  { id: 'forearms', label: 'Antebraços', bilateral: true, description: 'Cotovelo, antebraço e torção de punho.' },
  { id: 'hands', label: 'Mãos / Dedos', bilateral: true, description: 'Palmas e todas as falanges dos dedos.' },
  { id: 'thighs', label: 'Coxas', bilateral: true, description: 'Quadril lateral, fêmur e quadríceps.' },
  { id: 'shins', label: 'Canelas / Joelhos', bilateral: true, description: 'Joelhos, panturrilhas e tíbias.' },
  { id: 'feet', label: 'Pés', bilateral: true, description: 'Tornozelos, solas e dedos dos pés.' },
] as const;

interface VertexAdjacency {
  offsets: Uint32Array;
  neighbors: Uint32Array;
}

const FINGER_PREFIXES = ['Thumb_', 'Index_', 'Middle_', 'Ring_', 'Pinky_'] as const;

/**
 * Resolves the skeleton bone indices and bone names belonging to a given anatomical
 * bone group and optional side filter (`both`, `L`, `R`).
 */
export function resolveBoneGroupIndices(
  boneNames: readonly string[],
  groupId: BoneWeightGroupId,
  side: BoneWeightSideFilter = 'both'
): { indices: number[]; names: string[]; primaryIndex: number } {
  const matchesSide = (name: string): boolean => {
    if (side === 'both') return true;
    return name.endsWith(`_${side}`) || name.includes(`_${side}_`);
  };

  const indices: number[] = [];
  const names: string[] = [];

  for (let i = 0; i < boneNames.length; i++) {
    const name = boneNames[i];
    let hit = false;
    switch (groupId) {
      case 'hips':
        hit = name === 'Hips';
        break;
      case 'spine':
        hit = name === 'Spine';
        break;
      case 'chest':
        hit = name === 'Chest';
        break;
      case 'neck':
        hit = name === 'Neck';
        break;
      case 'head':
        hit = name === 'Head';
        break;
      case 'shoulders':
        hit = (name === 'Shoulder_L' || name === 'Shoulder_R') && matchesSide(name);
        break;
      case 'upperArms':
        hit =
          (name === 'UpperArm_L' ||
            name === 'UpperArm_R' ||
            name === 'UpperArmRoll_L' ||
            name === 'UpperArmRoll_R') &&
          matchesSide(name);
        break;
      case 'forearms':
        hit =
          (name === 'Forearm_L' ||
            name === 'Forearm_R' ||
            name === 'ElbowRoll_L' ||
            name === 'ElbowRoll_R' ||
            name === 'WristRoll_L' ||
            name === 'WristRoll_R') &&
          matchesSide(name);
        break;
      case 'hands':
        hit =
          (name === 'Hand_L' ||
            name === 'Hand_R' ||
            FINGER_PREFIXES.some((prefix) => name.startsWith(prefix))) &&
          matchesSide(name);
        break;
      case 'thighs':
        hit = (name === 'Thigh_L' || name === 'Thigh_R') && matchesSide(name);
        break;
      case 'shins':
        hit =
          (name === 'Shin_L' ||
            name === 'Shin_R' ||
            name === 'KneeRoll_L' ||
            name === 'KneeRoll_R') &&
          matchesSide(name);
        break;
      case 'feet':
        hit = (name === 'Foot_L' || name === 'Foot_R') && matchesSide(name);
        break;
    }
    if (hit) {
      indices.push(i);
      names.push(name);
    }
  }

  return {
    indices,
    names,
    primaryIndex: indices[0] ?? 0,
  };
}

/**
 * Maps a normalized skinning weight `w` in [0, 1] to a high-contrast Blender/Maya
 * weight-paint RGB triple (0..1 per channel):
 * 0.00 = Deep Navy, 0.25 = Cyan, 0.50 = Emerald Green, 0.75 = Yellow, 1.00 = Crimson Red.
 */
export function weightToHeatmapRgb(wRaw: number): [number, number, number] {
  const w = THREE.MathUtils.clamp(wRaw, 0, 1);
  if (w < 0.002) return [0.09, 0.14, 0.34];
  if (w < 0.25) {
    const t = w / 0.25;
    return [
      THREE.MathUtils.lerp(0.1, 0.04, t),
      THREE.MathUtils.lerp(0.22, 0.72, t),
      THREE.MathUtils.lerp(0.54, 0.85, t),
    ];
  }
  if (w < 0.5) {
    const t = (w - 0.25) / 0.25;
    return [
      THREE.MathUtils.lerp(0.04, 0.16, t),
      THREE.MathUtils.lerp(0.72, 0.8, t),
      THREE.MathUtils.lerp(0.85, 0.34, t),
    ];
  }
  if (w < 0.75) {
    const t = (w - 0.5) / 0.25;
    return [
      THREE.MathUtils.lerp(0.16, 0.98, t),
      THREE.MathUtils.lerp(0.8, 0.8, t),
      THREE.MathUtils.lerp(0.34, 0.08, t),
    ];
  }
  const t = (w - 0.75) / 0.25;
  return [
    THREE.MathUtils.lerp(0.98, 0.94, t),
    THREE.MathUtils.lerp(0.8, 0.2, t),
    THREE.MathUtils.lerp(0.08, 0.16, t),
  ];
}

/**
 * Ensures pristine original skinning buffers are snapshotted once on `mesh.userData`
 * so weight corrections are always non-destructive and 100% reversible.
 */
export function captureBaseSkinWeights(mesh: THREE.SkinnedMesh): {
  baseSkinIndex: Uint16Array;
  baseSkinWeight: Float32Array;
} | null {
  const idxAttr = mesh.geometry.getAttribute('skinIndex');
  const wgtAttr = mesh.geometry.getAttribute('skinWeight');
  if (!idxAttr || !wgtAttr) return null;

  const existingIdx = mesh.userData.baseSkinIndex as Uint16Array | undefined;
  const existingWgt = mesh.userData.baseSkinWeight as Float32Array | undefined;
  if (
    existingIdx &&
    existingWgt &&
    existingIdx.length === idxAttr.array.length &&
    existingWgt.length === wgtAttr.array.length
  ) {
    return { baseSkinIndex: existingIdx, baseSkinWeight: existingWgt };
  }

  const baseSkinIndex = new Uint16Array(idxAttr.array.length);
  for (let i = 0; i < idxAttr.array.length; i++) baseSkinIndex[i] = idxAttr.array[i] as number;
  const baseSkinWeight = new Float32Array(wgtAttr.array.length);
  for (let i = 0; i < wgtAttr.array.length; i++) baseSkinWeight[i] = wgtAttr.array[i] as number;

  mesh.userData.baseSkinIndex = baseSkinIndex;
  mesh.userData.baseSkinWeight = baseSkinWeight;
  return { baseSkinIndex, baseSkinWeight };
}

function getOrBuildAdjacency(mesh: THREE.SkinnedMesh): VertexAdjacency {
  const cached = mesh.userData.weightAdjacency as VertexAdjacency | undefined;
  const posAttr = mesh.geometry.getAttribute('position');
  const vertCount = posAttr?.count ?? 0;
  if (cached && cached.offsets.length === vertCount + 1) {
    return cached;
  }

  const sets: Array<Set<number>> = Array.from({ length: vertCount }, () => new Set<number>());
  const index = mesh.geometry.getIndex();
  const addEdge = (a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= vertCount || b >= vertCount) return;
    sets[a].add(b);
    sets[b].add(a);
  };

  if (index) {
    const arr = index.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const a = arr[i] as number;
      const b = arr[i + 1] as number;
      const c = arr[i + 2] as number;
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
    }
  } else {
    for (let i = 0; i + 2 < vertCount; i += 3) {
      addEdge(i, i + 1);
      addEdge(i + 1, i + 2);
      addEdge(i + 2, i);
    }
  }

  // Link coincident UV-seam vertices so smoothing flows cleanly across UV cuts.
  if (posAttr) {
    const buckets = new Map<string, number>();
    for (let v = 0; v < vertCount; v++) {
      const key = `${Math.round(posAttr.getX(v) * 2000)}_${Math.round(posAttr.getY(v) * 2000)}_${Math.round(posAttr.getZ(v) * 2000)}`;
      const first = buckets.get(key);
      if (first !== undefined && first !== v) {
        addEdge(first, v);
      } else {
        buckets.set(key, v);
      }
    }
  }

  const offsets = new Uint32Array(vertCount + 1);
  let total = 0;
  for (let v = 0; v < vertCount; v++) {
    offsets[v] = total;
    total += sets[v].size;
  }
  offsets[vertCount] = total;

  const neighbors = new Uint32Array(total);
  let cursor = 0;
  for (let v = 0; v < vertCount; v++) {
    for (const n of sets[v]) {
      neighbors[cursor++] = n;
    }
  }

  const adj: VertexAdjacency = { offsets, neighbors };
  mesh.userData.weightAdjacency = adj;
  return adj;
}

function isAdjustmentNonDefault(adj?: BoneWeightAdjustment): adj is BoneWeightAdjustment {
  if (!adj) return false;
  return (
    Math.abs(adj.gain - 1) > 1e-3 ||
    Math.round(adj.smooth) > 0 ||
    Math.abs(adj.contrast - 1) > 1e-3
  );
}

/**
 * Pure computational core: applies a set of per-group weight overrides onto copied
 * `skinIndex` / `skinWeight` arrays (4 influences per vertex), renormalizing every
 * vertex so all weights remain finite, non-negative, and sum to 1.0.
 */
export function computeAdjustedSkinWeights(
  baseSkinIndex: Uint16Array,
  baseSkinWeight: Float32Array,
  boneNames: readonly string[],
  overrides: BoneWeightOverrides | undefined,
  adjacency?: VertexAdjacency
): { skinIndex: Uint16Array; skinWeight: Float32Array; modified: boolean } {
  const skinIndex = new Uint16Array(baseSkinIndex);
  const skinWeight = new Float32Array(baseSkinWeight);
  if (!overrides) return { skinIndex, skinWeight, modified: false };

  const activeEntries = (Object.entries(overrides) as Array<[BoneWeightGroupId, BoneWeightAdjustment]>)
    .filter(([, adj]) => isAdjustmentNonDefault(adj));
  if (activeEntries.length === 0) {
    return { skinIndex, skinWeight, modified: false };
  }

  const vertCount = Math.floor(skinWeight.length / 4);

  for (const [groupId, rawAdj] of activeEntries) {
    const gain = THREE.MathUtils.clamp(rawAdj.gain, 0.2, 2.5);
    const contrast = THREE.MathUtils.clamp(rawAdj.contrast, 0.4, 2.2);
    const smoothIters = Math.round(THREE.MathUtils.clamp(rawAdj.smooth, 0, 6));

    const { indices, primaryIndex } = resolveBoneGroupIndices(boneNames, groupId, 'both');
    if (indices.length === 0) continue;
    const groupSet = new Set<number>(indices);

    // 1. Contrast & Gain transform on every vertex touched by this bone group
    if (Math.abs(gain - 1) > 1e-3 || Math.abs(contrast - 1) > 1e-3) {
      for (let v = 0; v < vertCount; v++) {
        const o = v * 4;
        let groupSum = 0;
        let otherSum = 0;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight[o + k];
          if (groupSet.has(skinIndex[o + k])) groupSum += w;
          else otherSum += w;
        }
        if (groupSum <= 1e-5) continue;

        // If vertex is 100% owned by this bone group with no other bone present, contrast/gain
        // keeps ownership at 1.0 (only transition zones with competing bones shift balance).
        if (otherSum <= 1e-5) continue;

        const shapedGroup = Math.pow(THREE.MathUtils.clamp(groupSum, 0, 1), contrast) * gain;
        const scaleGroup = shapedGroup / groupSum;
        let total = 0;
        for (let k = 0; k < 4; k++) {
          if (groupSet.has(skinIndex[o + k])) {
            skinWeight[o + k] *= scaleGroup;
          }
          total += skinWeight[o + k];
        }
        if (total > 1e-6) {
          const inv = 1 / total;
          for (let k = 0; k < 4; k++) skinWeight[o + k] *= inv;
        }
      }
    }

    // 2. Laplacian mesh-edge smoothing on the group's scalar influence field
    if (smoothIters > 0 && adjacency && adjacency.offsets.length === vertCount + 1) {
      const fieldA = new Float32Array(vertCount);
      const fieldB = new Float32Array(vertCount);
      for (let v = 0; v < vertCount; v++) {
        const o = v * 4;
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          if (groupSet.has(skinIndex[o + k])) sum += skinWeight[o + k];
        }
        fieldA[v] = sum;
      }

      let src = fieldA;
      let dst = fieldB;
      for (let iter = 0; iter < smoothIters; iter++) {
        for (let v = 0; v < vertCount; v++) {
          const start = adjacency.offsets[v];
          const end = adjacency.offsets[v + 1];
          const deg = end - start;
          if (deg === 0) {
            dst[v] = src[v];
            continue;
          }
          let avg = 0;
          for (let e = start; e < end; e++) {
            avg += src[adjacency.neighbors[e]];
          }
          avg /= deg;
          dst[v] = src[v] * 0.45 + avg * 0.55;
        }
        const tmp = src;
        src = dst;
        dst = tmp;
      }

      // Write smoothed scalar influence back into the vertex's 4 slots cleanly
      for (let v = 0; v < vertCount; v++) {
        const targetGroupW = THREE.MathUtils.clamp(src[v], 0, 1);
        const o = v * 4;
        let curGroupW = 0;
        let curOtherW = 0;
        let minSlot = 0;
        let minVal = Infinity;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight[o + k];
          if (groupSet.has(skinIndex[o + k])) curGroupW += w;
          else curOtherW += w;
          if (w < minVal) {
            minVal = w;
            minSlot = k;
          }
        }
        if (Math.abs(targetGroupW - curGroupW) < 1e-4) continue;

        if (curGroupW > 1e-5) {
          if (curOtherW > 1e-5) {
            const groupScale = targetGroupW / curGroupW;
            const otherScale = (1 - targetGroupW) / curOtherW;
            for (let k = 0; k < 4; k++) {
              if (groupSet.has(skinIndex[o + k])) skinWeight[o + k] *= groupScale;
              else skinWeight[o + k] *= otherScale;
            }
          } else if (targetGroupW < 0.995) {
            // Vertex is currently 100% owned by this bone group: pull dominant rival bone from neighbors
            let rivalBone = -1;
            let bestRivalW = 0;
            const start = adjacency.offsets[v];
            const end = adjacency.offsets[v + 1];
            for (let e = start; e < end; e++) {
              const nv = adjacency.neighbors[e];
              const no = nv * 4;
              for (let k = 0; k < 4; k++) {
                const idx = skinIndex[no + k];
                const w = skinWeight[no + k];
                if (!groupSet.has(idx) && w > bestRivalW) {
                  bestRivalW = w;
                  rivalBone = idx;
                }
              }
            }
            if (rivalBone >= 0) {
              const groupScale = targetGroupW / curGroupW;
              for (let k = 0; k < 4; k++) {
                if (k !== minSlot) skinWeight[o + k] *= groupScale;
              }
              skinIndex[o + minSlot] = rivalBone;
              skinWeight[o + minSlot] = 1 - targetGroupW;
            }
          }
        } else if (targetGroupW > 0.015) {
          // Pick closest matching bilateral bone from neighbors if possible, else group's primary bone
          let chosenBone = primaryIndex;
          const start = adjacency.offsets[v];
          const end = adjacency.offsets[v + 1];
          for (let e = start; e < end; e++) {
            const nv = adjacency.neighbors[e];
            const no = nv * 4;
            for (let k = 0; k < 4; k++) {
              if (groupSet.has(skinIndex[no + k]) && skinWeight[no + k] > 0.05) {
                chosenBone = skinIndex[no + k];
                break;
              }
            }
          }
          // Replace weakest slot with chosenBone and rescale remaining slots
          let remaining = 0;
          for (let k = 0; k < 4; k++) {
            if (k !== minSlot) remaining += skinWeight[o + k];
          }
          skinIndex[o + minSlot] = chosenBone;
          skinWeight[o + minSlot] = targetGroupW;
          const otherTarget = 1 - targetGroupW;
          if (remaining > 1e-5) {
            const s = otherTarget / remaining;
            for (let k = 0; k < 4; k++) {
              if (k !== minSlot) skinWeight[o + k] *= s;
            }
          }
        }

        // Strict final renormalization
        let total = 0;
        for (let k = 0; k < 4; k++) total += skinWeight[o + k];
        if (total > 1e-6) {
          const inv = 1 / total;
          for (let k = 0; k < 4; k++) skinWeight[o + k] *= inv;
        }
      }
    }
  }

  return { skinIndex, skinWeight, modified: true };
}

/**
 * Applies `BoneWeightOverrides` non-destructively to every `SkinnedMesh` under `root`.
 * Runs after character rebuilds and live when the user tweaks bone-influence sliders.
 */
export function applyBoneWeightOverridesToTree(
  root: THREE.Object3D,
  skeleton: THREE.Skeleton,
  overrides: BoneWeightOverrides | undefined
): void {
  const boneNames = skeleton.bones.map((b) => b.name);
  const needsAdjacency = Boolean(
    overrides && Object.values(overrides).some((adj) => adj && Math.round(adj.smooth) > 0)
  );

  root.traverse((obj) => {
    if (!(obj instanceof THREE.SkinnedMesh) || obj.userData.isOutline) return;
    const base = captureBaseSkinWeights(obj);
    if (!base) return;

    const adj = needsAdjacency ? getOrBuildAdjacency(obj) : undefined;
    const result = computeAdjustedSkinWeights(
      base.baseSkinIndex,
      base.baseSkinWeight,
      boneNames,
      overrides,
      adj
    );

    const idxAttr = obj.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
    const wgtAttr = obj.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
    (idxAttr.array as Uint16Array).set(result.skinIndex);
    (wgtAttr.array as Float32Array).set(result.skinWeight);
    idxAttr.needsUpdate = true;
    wgtAttr.needsUpdate = true;
  });
}

function getHeatmapMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
}

/**
 * Enables or disables a live 3D vertex-color skinning-influence heatmap across every
 * `SkinnedMesh` under `root`, cleanly restoring original materials when disabled.
 */
export function updateBoneWeightHeatmapOnTree(
  root: THREE.Object3D,
  skeleton: THREE.Skeleton,
  debugState: BoneWeightDebugState
): BoneWeightGroupStats {
  const boneNames = skeleton.bones.map((b) => b.name);
  const { indices, names } = resolveBoneGroupIndices(
    boneNames,
    debugState.selectedGroup,
    debugState.side
  );
  const groupSet = new Set<number>(indices);

  let totalVertices = 0;
  let affectedVertices = 0;
  let weightSum = 0;
  let maxWeight = 0;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.SkinnedMesh) || obj.userData.isOutline) return;
    const idxAttr = obj.geometry.getAttribute('skinIndex');
    const wgtAttr = obj.geometry.getAttribute('skinWeight');
    if (!idxAttr || !wgtAttr) return;

    const vertCount = idxAttr.count;
    totalVertices += vertCount;

    let colorAttr = obj.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    const needColors = debugState.enabled;
    if (needColors && (!colorAttr || colorAttr.count !== vertCount)) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3);
      obj.geometry.setAttribute('color', colorAttr);
    }

    const colors = needColors && colorAttr ? (colorAttr.array as Float32Array) : null;
    for (let v = 0; v < vertCount; v++) {
      const o = v * 4;
      let w = 0;
      for (let k = 0; k < 4; k++) {
        if (groupSet.has(idxAttr.array[o + k] as number)) {
          w += wgtAttr.array[o + k] as number;
        }
      }
      w = THREE.MathUtils.clamp(w, 0, 1);
      if (w > 0.005) {
        affectedVertices++;
        weightSum += w;
        if (w > maxWeight) maxWeight = w;
      }
      if (colors) {
        const [r, g, b] = weightToHeatmapRgb(w);
        colors[v * 3] = r;
        colors[v * 3 + 1] = g;
        colors[v * 3 + 2] = b;
      }
    }

    if (debugState.enabled) {
      if (colorAttr) colorAttr.needsUpdate = true;
      if (!obj.userData.savedPreHeatmapMaterial) {
        obj.userData.savedPreHeatmapMaterial = obj.material;
      }
      if (!obj.userData.heatmapMaterial) {
        obj.userData.heatmapMaterial = getHeatmapMaterial();
      }
      obj.material = obj.userData.heatmapMaterial as THREE.Material;
    } else if (obj.userData.savedPreHeatmapMaterial) {
      obj.material = obj.userData.savedPreHeatmapMaterial as THREE.Material | THREE.Material[];
      delete obj.userData.savedPreHeatmapMaterial;
      if (obj.userData.heatmapMaterial instanceof THREE.Material) {
        obj.userData.heatmapMaterial.dispose();
        delete obj.userData.heatmapMaterial;
      }
    }
  });

  return {
    affectedVertices,
    totalVertices,
    avgWeight: affectedVertices > 0 ? Math.round((weightSum / affectedVertices) * 1000) / 1000 : 0,
    maxWeight: Math.round(maxWeight * 1000) / 1000,
    matchedBoneNames: names,
  };
}

export function clearBoneWeightHeatmapMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.SkinnedMesh)) return;
    if (obj.userData.savedPreHeatmapMaterial) {
      obj.material = obj.userData.savedPreHeatmapMaterial as THREE.Material | THREE.Material[];
      delete obj.userData.savedPreHeatmapMaterial;
    }
    if (obj.userData.heatmapMaterial instanceof THREE.Material) {
      obj.userData.heatmapMaterial.dispose();
      delete obj.userData.heatmapMaterial;
    }
  });
}
