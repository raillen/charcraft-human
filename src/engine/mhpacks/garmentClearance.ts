import * as THREE from 'three';
import type { MhPackSlotId } from '../../types/character';
import { captureRigPose, restoreRigPose, topFourInfluences, updateRigTwist, type HumanoidRig } from '../rigSystem';
import type { Hm08BodySupport, Hm08BodySurface } from '../styles/types';
import { computeMhcloCompactWeightMaps } from './mhcloFitter';
import type { MhcloBindingData, MhPackMeshAsset, ParsedObjMesh } from './types';

export type MhPackCategory = MhPackMeshAsset['category'];

export interface SurfaceAccel {
  positions: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  /** Unused by the BVH; kept so existing callers that pass a tuning value still compile. */
  cellSize: number;
  /** Triangle BVH used by `queryClosestSurface`. */
  bvh: SurfaceBvh;
  /** Per-triangle AABB `[minX, minY, minZ, maxX, maxY, maxZ]` for cheap distance lower bounds. */
  triBounds: Float32Array;
  boundaryVerts: Uint8Array;
  boundaryVertIndices: Int32Array;
  boundarySurfaceDist?: Float32Array;
}

export interface SurfaceBvh {
  nodeBounds: Float32Array;
  nodeData: Int32Array;
  nodeCount: number;
  /** Triangle indices in leaf order. */
  order: Int32Array;
}

export interface ClosestSurfaceHit {
  triIndex: number;
  distSq: number;
  qx: number;
  qy: number;
  qz: number;
  nx: number;
  ny: number;
  nz: number;
  b0: number;
  b1: number;
  b2: number;
}

export interface FittedGarmentLayer {
  meshId: string;
  slot: 'top' | 'bottom' | 'footwear' | 'accessories';
  mhSlot: MhPackSlotId;
  zDepth: number;
  binding: MhcloBindingData;
  compactPos: Float32Array;
  compactTriangles: Uint32Array;
  renderToCompact: Int32Array;
  isOpaque: boolean;
  canOccludeBody: boolean;
  /** Compact vertices completely tucked beneath an opaque outer pant/suit leg. */
  hiddenCompactVerts?: Uint8Array;
  /** Surface-transferred canonical bone weight maps populated before posed clearance. */
  weightMaps?: Array<Map<number, number>>;
  /** Optional cached per-vertex neighbor list to avoid repeated adjacency rebuilds. */
  adjacency?: Int32Array[];
}

const OCCLUDABLE_SLOTS = new Set<MhPackSlotId>([
  'top',
  'bottom',
  'dress',
  'suit',
  'underwear',
  'footwear',
  'gloves',
]);

const CLEARANCE_BY_SLOT: Partial<Record<MhPackSlotId, number>> = {
  underwear: 0.0024,
  footwear: 0.0028,
  gloves: 0.0028,
  top: 0.0044,
  bottom: 0.0046,
  dress: 0.0048,
  suit: 0.0046,
  hat: 0.0022,
  facewear: 0.0022,
  accessory: 0.0020,
};

/**
 * Computes welded smooth unit vertex normals in place into `outNormals` (zero allocation).
 */
export function computeCompactSmoothNormalsInto(
  positions: Float32Array,
  triangles: Uint32Array,
  outNormals: Float32Array
): void {
  const vCount = positions.length / 3;
  outNormals.fill(0);

  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i] * 3;
    const b = triangles[i + 1] * 3;
    const c = triangles[i + 2] * 3;

    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    outNormals[a] += nx;
    outNormals[a + 1] += ny;
    outNormals[a + 2] += nz;
    outNormals[b] += nx;
    outNormals[b + 1] += ny;
    outNormals[b + 2] += nz;
    outNormals[c] += nx;
    outNormals[c + 1] += ny;
    outNormals[c + 2] += nz;
  }

  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const x = outNormals[o];
    const y = outNormals[o + 1];
    const z = outNormals[o + 2];
    const lenSq = x * x + y * y + z * z;
    if (lenSq > 1e-16) {
      const inv = 1 / Math.sqrt(lenSq);
      outNormals[o] = x * inv;
      outNormals[o + 1] = y * inv;
      outNormals[o + 2] = z * inv;
    } else {
      outNormals[o + 1] = 1;
    }
  }
}

/**
 * Computes welded smooth unit vertex normals directly on a compact indexed triangle mesh.
 */
export function computeCompactSmoothNormals(
  positions: Float32Array,
  triangles: Uint32Array
): Float32Array {
  const normals = new Float32Array(positions.length);
  computeCompactSmoothNormalsInto(positions, triangles, normals);
  return normals;
}

export function detectBoundaryVertices(
  positions: Float32Array,
  triangles: Uint32Array
): {
  boundaryVerts: Uint8Array;
  boundaryVertIndices: Int32Array;
  boundarySurfaceDist: Float32Array;
} {
  const vertexCount = positions.length / 3;
  // Weld only coincident OBJ panel-split vertices within 0.1mm so real folded
  // collar/cuff rims (~1-2mm thick) never collapse their open border edges.
  const posGroup = new Int32Array(vertexCount);
  const groupMap = new Map<string, number>();
  for (let vi = 0; vi < vertexCount; vi++) {
    const o = vi * 3;
    const key = `${Math.round(positions[o] * 10000)},${Math.round(positions[o + 1] * 10000)},${Math.round(positions[o + 2] * 10000)}`;
    let g = groupMap.get(key);
    if (g === undefined) {
      g = vi;
      groupMap.set(key, g);
    }
    posGroup[vi] = g;
  }

  const edgeCounts = new Map<number, [number, number, number]>();
  const addEdge = (u: number, v: number) => {
    const gu = posGroup[u];
    const gv = posGroup[v];
    if (gu === gv) return;
    const lo = gu < gv ? gu : gv;
    const hi = gu < gv ? gv : gu;
    const key = lo * 1048576 + hi;
    const prev = edgeCounts.get(key);
    if (prev) {
      prev[2] += 1;
    } else {
      edgeCounts.set(key, [lo, hi, 1]);
    }
  };

  for (let i = 0; i < triangles.length; i += 3) {
    addEdge(triangles[i], triangles[i + 1]);
    addEdge(triangles[i + 1], triangles[i + 2]);
    addEdge(triangles[i + 2], triangles[i]);
  }

  const boundaryGroups = new Uint8Array(vertexCount);
  for (const [, [lo, hi, count]] of edgeCounts) {
    if (count === 1) {
      boundaryGroups[lo] = 1;
      boundaryGroups[hi] = 1;
    }
  }

  const boundaryVerts = new Uint8Array(vertexCount);
  const indices: number[] = [];
  for (let vi = 0; vi < vertexCount; vi++) {
    if (boundaryGroups[posGroup[vi]]) {
      boundaryVerts[vi] = 1;
      indices.push(vi);
    }
  }

  // Multi-source Dijkstra along welded mesh edges for O(1) geodesic margin checks.
  const groupDist = new Float32Array(vertexCount).fill(Infinity);
  const adjNodes: Array<Array<[number, number]>> = Array.from({ length: vertexCount }, () => []);
  for (const [, [lo, hi]] of edgeCounts) {
    const d = Math.hypot(
      positions[lo * 3] - positions[hi * 3],
      positions[lo * 3 + 1] - positions[hi * 3 + 1],
      positions[lo * 3 + 2] - positions[hi * 3 + 2]
    );
    adjNodes[lo].push([hi, d]);
    adjNodes[hi].push([lo, d]);
  }

  const heapVerts: number[] = [];
  const heapDists: number[] = [];
  const pushHeap = (v: number, d: number) => {
    let idx = heapVerts.length;
    heapVerts.push(v);
    heapDists.push(d);
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heapDists[parent] <= heapDists[idx]) break;
      [heapVerts[parent], heapVerts[idx]] = [heapVerts[idx], heapVerts[parent]];
      [heapDists[parent], heapDists[idx]] = [heapDists[idx], heapDists[parent]];
      idx = parent;
    }
  };

  for (let vi = 0; vi < vertexCount; vi++) {
    if (boundaryGroups[vi] && posGroup[vi] === vi) {
      groupDist[vi] = 0;
      pushHeap(vi, 0);
    }
  }

  while (heapVerts.length > 0) {
    const u = heapVerts[0];
    const du = heapDists[0];
    const lastV = heapVerts.pop()!;
    const lastD = heapDists.pop()!;
    if (heapVerts.length > 0) {
      heapVerts[0] = lastV;
      heapDists[0] = lastD;
      let i = 0;
      const len = heapVerts.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < len && heapDists[l] < heapDists[smallest]) smallest = l;
        if (r < len && heapDists[r] < heapDists[smallest]) smallest = r;
        if (smallest === i) break;
        [heapVerts[i], heapVerts[smallest]] = [heapVerts[smallest], heapVerts[i]];
        [heapDists[i], heapDists[smallest]] = [heapDists[smallest], heapDists[i]];
        i = smallest;
      }
    }
    if (du > groupDist[u]) continue;
    const nbrs = adjNodes[u];
    for (let k = 0; k < nbrs.length; k++) {
      const [v, w] = nbrs[k];
      const nd = du + w;
      if (nd < groupDist[v]) {
        groupDist[v] = nd;
        pushHeap(v, nd);
      }
    }
  }

  const boundarySurfaceDist = new Float32Array(vertexCount);
  for (let vi = 0; vi < vertexCount; vi++) {
    const d = groupDist[posGroup[vi]];
    boundarySurfaceDist[vi] = Number.isFinite(d) ? d : 1.0;
  }

  return {
    boundaryVerts,
    boundaryVertIndices: new Int32Array(indices),
    boundarySurfaceDist,
  };
}

/**
 * Builds a bounding-volume hierarchy over the surface triangles for exact, fast closest-point
 * queries. `cellSize` is accepted for call-site compatibility with the former uniform grid but
 * no longer affects results or speed.
 */
export function buildSurfaceAccel(
  positions: Float32Array,
  triangles: Uint32Array,
  existingNormals?: Float32Array,
  cellSize = 0.045,
  trackBoundary = false
): SurfaceAccel {
  const normals =
    existingNormals && existingNormals.length === positions.length
      ? existingNormals
      : computeCompactSmoothNormals(positions, triangles);
  const { boundaryVerts, boundaryVertIndices, boundarySurfaceDist } = trackBoundary
    ? detectBoundaryVertices(positions, triangles)
    : {
        boundaryVerts: new Uint8Array(0),
        boundaryVertIndices: new Int32Array(0),
        boundarySurfaceDist: undefined,
      };

  const triCount = triangles.length / 3;
  const triBounds = new Float32Array(triCount * 6);
  const centroids = new Float32Array(triCount * 3);
  for (let ti = 0; ti < triCount; ti++) {
    const a = triangles[ti * 3] * 3;
    const b = triangles[ti * 3 + 1] * 3;
    const c = triangles[ti * 3 + 2] * 3;
    const o = ti * 6;
    for (let k = 0; k < 3; k++) {
      const va = positions[a + k];
      const vb = positions[b + k];
      const vc = positions[c + k];
      const mn = Math.min(va, vb, vc);
      const mx = Math.max(va, vb, vc);
      triBounds[o + k] = mn;
      triBounds[o + 3 + k] = mx;
      centroids[ti * 3 + k] = (mn + mx) * 0.5;
    }
  }

  return {
    positions,
    normals,
    triangles,
    cellSize,
    bvh: buildTriangleBvh(triCount, triBounds, centroids),
    triBounds,
    boundaryVerts,
    boundaryVertIndices,
    boundarySurfaceDist,
  };
}

const BVH_LEAF_SIZE = 4;

/**
 * Median-split BVH in depth-first layout: the left child of interior node `n` is `n + 1`,
 * `nodeData[2n]` holds the right child (interior) or first `order` slot (leaf), and
 * `nodeData[2n + 1]` holds the leaf triangle count (0 for interior nodes).
 */
function buildTriangleBvh(triCount: number, triBounds: Float32Array, centroids: Float32Array): SurfaceBvh {
  const order = new Int32Array(triCount);
  for (let i = 0; i < triCount; i++) order[i] = i;
  const maxNodes = Math.max(1, 2 * triCount);
  const nodeBounds = new Float32Array(maxNodes * 6);
  const nodeData = new Int32Array(maxNodes * 2);
  let nodeCount = 0;
  if (triCount === 0) return { nodeBounds, nodeData, nodeCount, order };

  // Work items are (start, end, parentWaitingForRightChild). The left range is pushed last so
  // it is popped next and lands at index n + 1; the right child is allocated (and patched into
  // its parent) once the whole left subtree has been emitted.
  const stack = new Int32Array(3 * 128);
  let sp = 0;
  stack[sp++] = 0;
  stack[sp++] = triCount;
  stack[sp++] = -1;
  while (sp > 0) {
    const parent = stack[--sp];
    const end = stack[--sp];
    const start = stack[--sp];
    const n = nodeCount++;
    if (parent >= 0) nodeData[parent * 2] = n;

    let mnx = Infinity, mny = Infinity, mnz = Infinity;
    let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    let cmnx = Infinity, cmny = Infinity, cmnz = Infinity;
    let cmxx = -Infinity, cmxy = -Infinity, cmxz = -Infinity;
    for (let i = start; i < end; i++) {
      const t = order[i];
      const o = t * 6;
      if (triBounds[o] < mnx) mnx = triBounds[o];
      if (triBounds[o + 1] < mny) mny = triBounds[o + 1];
      if (triBounds[o + 2] < mnz) mnz = triBounds[o + 2];
      if (triBounds[o + 3] > mxx) mxx = triBounds[o + 3];
      if (triBounds[o + 4] > mxy) mxy = triBounds[o + 4];
      if (triBounds[o + 5] > mxz) mxz = triBounds[o + 5];
      const c = t * 3;
      const x = centroids[c];
      const y = centroids[c + 1];
      const z = centroids[c + 2];
      if (x < cmnx) cmnx = x;
      if (x > cmxx) cmxx = x;
      if (y < cmny) cmny = y;
      if (y > cmxy) cmxy = y;
      if (z < cmnz) cmnz = z;
      if (z > cmxz) cmxz = z;
    }
    const bo = n * 6;
    nodeBounds[bo] = mnx;
    nodeBounds[bo + 1] = mny;
    nodeBounds[bo + 2] = mnz;
    nodeBounds[bo + 3] = mxx;
    nodeBounds[bo + 4] = mxy;
    nodeBounds[bo + 5] = mxz;

    const count = end - start;
    if (count <= BVH_LEAF_SIZE) {
      nodeData[n * 2] = start;
      nodeData[n * 2 + 1] = count;
      continue;
    }
    const ex = cmxx - cmnx;
    const ey = cmxy - cmny;
    const ez = cmxz - cmnz;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const mid = (start + end) >> 1;
    selectByCentroid(order, centroids, axis, start, end - 1, mid);
    nodeData[n * 2 + 1] = 0;
    stack[sp++] = mid;
    stack[sp++] = end;
    stack[sp++] = n;
    stack[sp++] = start;
    stack[sp++] = mid;
    stack[sp++] = -1;
  }
  return { nodeBounds, nodeData, nodeCount, order };
}

/**
 * Creates a shallow topology clone of an existing `SurfaceAccel` whose mutable
 * bounds and normals buffers can be safely refitted in place without mutating
 * the source accel or re-running BVH median partitioning.
 */
export function cloneSurfaceAccelForRefit(template: SurfaceAccel): SurfaceAccel {
  return {
    positions: template.positions,
    normals: new Float32Array(template.positions.length),
    triangles: template.triangles,
    cellSize: template.cellSize,
    bvh: {
      nodeBounds: new Float32Array(template.bvh.nodeBounds.length),
      nodeData: template.bvh.nodeData,
      nodeCount: template.bvh.nodeCount,
      order: template.bvh.order,
    },
    triBounds: new Float32Array(template.triBounds.length),
    boundaryVerts: template.boundaryVerts,
    boundaryVertIndices: template.boundaryVertIndices,
    boundarySurfaceDist: template.boundarySurfaceDist,
  };
}

/**
 * Updates an accel in place for new vertex positions on the same triangle topology (e.g. the
 * body skinned into a test pose): recomputes normals, triangle boxes and BVH node boxes
 * bottom-up without heap allocations. Queries stay exact; only tree quality degrades slightly
 * for large deformations.
 */
export function refitSurfaceAccel(
  accel: SurfaceAccel,
  positions: Float32Array,
  existingNormals?: Float32Array
): void {
  const { triangles, triBounds, bvh } = accel;
  accel.positions = positions;
  if (existingNormals && existingNormals.length === positions.length) {
    accel.normals = existingNormals;
  } else {
    if (accel.normals.length !== positions.length) {
      accel.normals = new Float32Array(positions.length);
    }
    computeCompactSmoothNormalsInto(positions, triangles, accel.normals);
  }
  const triCount = triangles.length / 3;
  for (let ti = 0; ti < triCount; ti++) {
    const t3 = ti * 3;
    const a = triangles[t3] * 3;
    const b = triangles[t3 + 1] * 3;
    const c = triangles[t3 + 2] * 3;
    const o = ti * 6;
    const ax = positions[a], bx = positions[b], cx = positions[c];
    const ay = positions[a + 1], by = positions[b + 1], cy = positions[c + 1];
    const az = positions[a + 2], bz = positions[b + 2], cz = positions[c + 2];
    triBounds[o] = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx);
    triBounds[o + 1] = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy);
    triBounds[o + 2] = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
    triBounds[o + 3] = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx);
    triBounds[o + 4] = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
    triBounds[o + 5] = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
  }
  const { nodeBounds, nodeData, nodeCount, order } = bvh;
  // Depth-first layout: every child has a larger index than its parent.
  for (let n = nodeCount - 1; n >= 0; n--) {
    const bo = n * 6;
    const count = nodeData[n * 2 + 1];
    if (count > 0) {
      let mnx = Infinity, mny = Infinity, mnz = Infinity;
      let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
      const first = nodeData[n * 2];
      for (let i = first; i < first + count; i++) {
        const o = order[i] * 6;
        const v0 = triBounds[o]; if (v0 < mnx) mnx = v0;
        const v1 = triBounds[o + 1]; if (v1 < mny) mny = v1;
        const v2 = triBounds[o + 2]; if (v2 < mnz) mnz = v2;
        const v3 = triBounds[o + 3]; if (v3 > mxx) mxx = v3;
        const v4 = triBounds[o + 4]; if (v4 > mxy) mxy = v4;
        const v5 = triBounds[o + 5]; if (v5 > mxz) mxz = v5;
      }
      nodeBounds[bo] = mnx;
      nodeBounds[bo + 1] = mny;
      nodeBounds[bo + 2] = mnz;
      nodeBounds[bo + 3] = mxx;
      nodeBounds[bo + 4] = mxy;
      nodeBounds[bo + 5] = mxz;
    } else {
      const l = (n + 1) * 6;
      const r = nodeData[n * 2] * 6;
      nodeBounds[bo] = nodeBounds[l] < nodeBounds[r] ? nodeBounds[l] : nodeBounds[r];
      nodeBounds[bo + 1] = nodeBounds[l + 1] < nodeBounds[r + 1] ? nodeBounds[l + 1] : nodeBounds[r + 1];
      nodeBounds[bo + 2] = nodeBounds[l + 2] < nodeBounds[r + 2] ? nodeBounds[l + 2] : nodeBounds[r + 2];
      nodeBounds[bo + 3] = nodeBounds[l + 3] > nodeBounds[r + 3] ? nodeBounds[l + 3] : nodeBounds[r + 3];
      nodeBounds[bo + 4] = nodeBounds[l + 4] > nodeBounds[r + 4] ? nodeBounds[l + 4] : nodeBounds[r + 4];
      nodeBounds[bo + 5] = nodeBounds[l + 5] > nodeBounds[r + 5] ? nodeBounds[l + 5] : nodeBounds[r + 5];
    }
  }
}

/** In-place quickselect: partially orders `order[lo..hi]` so slot `k` holds its median by axis. */
function selectByCentroid(
  order: Int32Array,
  centroids: Float32Array,
  axis: number,
  lo: number,
  hi: number,
  k: number
): void {
  while (hi > lo) {
    const pivot = centroids[order[(lo + hi) >> 1] * 3 + axis];
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (centroids[order[i] * 3 + axis] < pivot) i++;
      while (centroids[order[j] * 3 + axis] > pivot) j--;
      if (i <= j) {
        const t = order[i];
        order[i] = order[j];
        order[j] = t;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return;
  }
}

/**
 * Exact closest point and barycentric weights `(u, v, w)` on triangle `(A, B, C)`.
 * Alloc-free writes into `out` `[qx, qy, qz, u, v, w]`.
 */
function closestPointOnTriangleInto(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  out: Float64Array
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out[0] = ax;
    out[1] = ay;
    out[2] = az;
    out[3] = 1;
    out[4] = 0;
    out[5] = 0;
    return;
  }

  const bpx = px - bx;
  const bpy = py - by;
  const bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out[0] = bx;
    out[1] = by;
    out[2] = bz;
    out[3] = 0;
    out[4] = 1;
    out[5] = 0;
    return;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    out[0] = ax + v * abx;
    out[1] = ay + v * aby;
    out[2] = az + v * abz;
    out[3] = 1 - v;
    out[4] = v;
    out[5] = 0;
    return;
  }

  const cpx = px - cx;
  const cpy = py - cy;
  const cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out[0] = cx;
    out[1] = cy;
    out[2] = cz;
    out[3] = 0;
    out[4] = 0;
    out[5] = 1;
    return;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    out[0] = ax + w * acx;
    out[1] = ay + w * acy;
    out[2] = az + w * acz;
    out[3] = 1 - w;
    out[4] = 0;
    out[5] = w;
    return;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    out[0] = bx + w * (cx - bx);
    out[1] = by + w * (cy - by);
    out[2] = bz + w * (cz - bz);
    out[3] = 0;
    out[4] = 1 - w;
    out[5] = w;
    return;
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const u = 1 - v - w;
  out[0] = ax + abx * v + acx * w;
  out[1] = ay + aby * v + acy * w;
  out[2] = az + abz * v + acz * w;
  out[3] = u;
  out[4] = v;
  out[5] = w;
}

const SCRATCH_TRI = new Float64Array(6);
const BVH_STACK = new Int32Array(256);
/** An aligned hit is only preferred when within this bound of the plain best hit. */
const ALIGNED_FLOOR_SQ = 0.022 * 0.022;

export function createClosestSurfaceHit(): ClosestSurfaceHit {
  return {
    triIndex: -1,
    distSq: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    b0: 1,
    b1: 0,
    b2: 0,
  };
}

/**
 * Allocation-free BVH closest-surface query writing into `out`.
 * Returns `true` when a surface hit is found within `maxRadiusMeters`.
 */
export function queryClosestSurfaceInto(
  accel: SurfaceAccel,
  px: number,
  py: number,
  pz: number,
  maxRadiusMeters: number,
  out: ClosestSurfaceHit,
  prefNx?: number,
  prefNy?: number,
  prefNz?: number
): boolean {
  const { positions, normals, triangles, triBounds, bvh } = accel;
  if (bvh.nodeCount === 0) return false;
  const { nodeBounds, nodeData, order } = bvh;
  const maxRadiusSq = maxRadiusMeters * maxRadiusMeters;

  // Fast root AABB reject before entering stack loop.
  const rootDx = px < nodeBounds[0] ? nodeBounds[0] - px : px > nodeBounds[3] ? px - nodeBounds[3] : 0;
  const rootDy = py < nodeBounds[1] ? nodeBounds[1] - py : py > nodeBounds[4] ? py - nodeBounds[4] : 0;
  const rootDz = pz < nodeBounds[2] ? nodeBounds[2] - pz : pz > nodeBounds[5] ? pz - nodeBounds[5] : 0;
  if (rootDx * rootDx + rootDy * rootDy + rootDz * rootDz >= maxRadiusSq) return false;

  const hasPref = prefNx !== undefined && prefNy !== undefined && prefNz !== undefined;

  let bestTri = -1;
  let bestDistSq = maxRadiusSq;
  let bqx = 0;
  let bqy = 0;
  let bqz = 0;
  let bb0 = 1;
  let bb1 = 0;
  let bb2 = 0;

  let bestAlignedTri = -1;
  let bestAlignedDistSq = maxRadiusSq;
  let aqx = 0;
  let aqy = 0;
  let aqz = 0;
  let ab0 = 1;
  let ab1 = 0;
  let ab2 = 0;

  let bound = maxRadiusSq;

  let sp = 0;
  BVH_STACK[sp++] = 0;
  while (sp > 0) {
    const n = BVH_STACK[--sp];
    const bo = n * 6;
    const ndx = px < nodeBounds[bo] ? nodeBounds[bo] - px : px > nodeBounds[bo + 3] ? px - nodeBounds[bo + 3] : 0;
    const ndy = py < nodeBounds[bo + 1] ? nodeBounds[bo + 1] - py : py > nodeBounds[bo + 4] ? py - nodeBounds[bo + 4] : 0;
    const ndz = pz < nodeBounds[bo + 2] ? nodeBounds[bo + 2] - pz : pz > nodeBounds[bo + 5] ? pz - nodeBounds[bo + 5] : 0;
    if (ndx * ndx + ndy * ndy + ndz * ndz >= bound) continue;

    const count = nodeData[n * 2 + 1];
    if (count === 0) {
      const l = n + 1;
      const r = nodeData[n * 2];
      const lo = l * 6;
      const ro = r * 6;
      const ldx = px < nodeBounds[lo] ? nodeBounds[lo] - px : px > nodeBounds[lo + 3] ? px - nodeBounds[lo + 3] : 0;
      const ldy = py < nodeBounds[lo + 1] ? nodeBounds[lo + 1] - py : py > nodeBounds[lo + 4] ? py - nodeBounds[lo + 4] : 0;
      const ldz = pz < nodeBounds[lo + 2] ? nodeBounds[lo + 2] - pz : pz > nodeBounds[lo + 5] ? pz - nodeBounds[lo + 5] : 0;
      const rdx = px < nodeBounds[ro] ? nodeBounds[ro] - px : px > nodeBounds[ro + 3] ? px - nodeBounds[ro + 3] : 0;
      const rdy = py < nodeBounds[ro + 1] ? nodeBounds[ro + 1] - py : py > nodeBounds[ro + 4] ? py - nodeBounds[ro + 4] : 0;
      const rdz = pz < nodeBounds[ro + 2] ? nodeBounds[ro + 2] - pz : pz > nodeBounds[ro + 5] ? pz - nodeBounds[ro + 5] : 0;
      const lSq = ldx * ldx + ldy * ldy + ldz * ldz;
      const rSq = rdx * rdx + rdy * rdy + rdz * rdz;
      if (lSq <= rSq) {
        if (rSq < bound) BVH_STACK[sp++] = r;
        if (lSq < bound) BVH_STACK[sp++] = l;
      } else {
        if (lSq < bound) BVH_STACK[sp++] = l;
        if (rSq < bound) BVH_STACK[sp++] = r;
      }
      continue;
    }

    const first = nodeData[n * 2];
    for (let li = first; li < first + count; li++) {
      const ti = order[li];
      const to = ti * 6;
      const ddx = px < triBounds[to] ? triBounds[to] - px : px > triBounds[to + 3] ? px - triBounds[to + 3] : 0;
      const ddy = py < triBounds[to + 1] ? triBounds[to + 1] - py : py > triBounds[to + 4] ? py - triBounds[to + 4] : 0;
      const ddz = pz < triBounds[to + 2] ? triBounds[to + 2] - pz : pz > triBounds[to + 5] ? pz - triBounds[to + 5] : 0;
      if (ddx * ddx + ddy * ddy + ddz * ddz >= bound) continue;

      const t3 = ti * 3;
      const ia = triangles[t3] * 3;
      const ib = triangles[t3 + 1] * 3;
      const ic = triangles[t3 + 2] * 3;

      closestPointOnTriangleInto(
        px,
        py,
        pz,
        positions[ia],
        positions[ia + 1],
        positions[ia + 2],
        positions[ib],
        positions[ib + 1],
        positions[ib + 2],
        positions[ic],
        positions[ic + 1],
        positions[ic + 2],
        SCRATCH_TRI
      );

      const ex = px - SCRATCH_TRI[0];
      const ey = py - SCRATCH_TRI[1];
      const ez = pz - SCRATCH_TRI[2];
      const dSq = ex * ex + ey * ey + ez * ez;
      let changed = false;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTri = ti;
        bqx = SCRATCH_TRI[0];
        bqy = SCRATCH_TRI[1];
        bqz = SCRATCH_TRI[2];
        bb0 = SCRATCH_TRI[3];
        bb1 = SCRATCH_TRI[4];
        bb2 = SCRATCH_TRI[5];
        changed = true;
      }

      if (hasPref && dSq < bestAlignedDistSq) {
        const tnx =
          SCRATCH_TRI[3] * normals[ia] + SCRATCH_TRI[4] * normals[ib] + SCRATCH_TRI[5] * normals[ic];
        const tny =
          SCRATCH_TRI[3] * normals[ia + 1] +
          SCRATCH_TRI[4] * normals[ib + 1] +
          SCRATCH_TRI[5] * normals[ic + 1];
        const tnz =
          SCRATCH_TRI[3] * normals[ia + 2] +
          SCRATCH_TRI[4] * normals[ib + 2] +
          SCRATCH_TRI[5] * normals[ic + 2];
        const nDot = tnx * prefNx! + tny * prefNy! + tnz * prefNz!;
        if (nDot >= -0.05) {
          bestAlignedDistSq = dSq;
          bestAlignedTri = ti;
          aqx = SCRATCH_TRI[0];
          aqy = SCRATCH_TRI[1];
          aqz = SCRATCH_TRI[2];
          ab0 = SCRATCH_TRI[3];
          ab1 = SCRATCH_TRI[4];
          ab2 = SCRATCH_TRI[5];
          changed = true;
        }
      }
      if (changed) {
        if (hasPref) {
          const cap = bestDistSq * 9 > ALIGNED_FLOOR_SQ ? bestDistSq * 9 : ALIGNED_FLOOR_SQ;
          const aligned = bestAlignedDistSq < cap ? bestAlignedDistSq : cap;
          bound = aligned > bestDistSq ? aligned : bestDistSq;
        } else {
          bound = bestDistSq;
        }
      }
    }
  }

  const useAligned =
    hasPref &&
    bestAlignedTri >= 0 &&
    bestAlignedDistSq <= (bestDistSq * 9 > ALIGNED_FLOOR_SQ ? bestDistSq * 9 : ALIGNED_FLOOR_SQ);
  const chosenTri = useAligned ? bestAlignedTri : bestTri;
  if (chosenTri < 0) return false;

  const chosenDistSq = useAligned ? bestAlignedDistSq : bestDistSq;
  const qx = useAligned ? aqx : bqx;
  const qy = useAligned ? aqy : bqy;
  const qz = useAligned ? aqz : bqz;
  const b0 = useAligned ? ab0 : bb0;
  const b1 = useAligned ? ab1 : bb1;
  const b2 = useAligned ? ab2 : bb2;

  const t3 = chosenTri * 3;
  const ia = triangles[t3] * 3;
  const ib = triangles[t3 + 1] * 3;
  const ic = triangles[t3 + 2] * 3;
  let nx = b0 * normals[ia] + b1 * normals[ib] + b2 * normals[ic];
  let ny = b0 * normals[ia + 1] + b1 * normals[ib + 1] + b2 * normals[ic + 1];
  let nz = b0 * normals[ia + 2] + b1 * normals[ib + 2] + b2 * normals[ic + 2];
  const nLenSq = nx * nx + ny * ny + nz * nz;
  if (nLenSq > 1e-14) {
    const inv = 1 / Math.sqrt(nLenSq);
    nx *= inv;
    ny *= inv;
    nz *= inv;
  } else {
    nx = 0;
    ny = 1;
    nz = 0;
  }

  out.triIndex = chosenTri;
  out.distSq = chosenDistSq;
  out.qx = qx;
  out.qy = qy;
  out.qz = qz;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.b0 = b0;
  out.b1 = b1;
  out.b2 = b2;
  return true;
}

/**
 * Finds the closest surface point within `maxRadiusMeters`. With a preferred normal, a hit
 * whose interpolated surface normal faces the same way is preferred when it is not much
 * farther than the plain closest hit (within 3x distance, or under 3.8cm).
 * `_visitedStamp`/`_stampToken` are accepted for call-site compatibility and unused.
 */
export function queryClosestSurface(
  accel: SurfaceAccel,
  px: number,
  py: number,
  pz: number,
  maxRadiusMeters = 0.09,
  _visitedStamp?: Int32Array,
  _stampToken?: { value: number },
  prefNx?: number,
  prefNy?: number,
  prefNz?: number
): ClosestSurfaceHit | null {
  const hit = createClosestSurfaceHit();
  return queryClosestSurfaceInto(accel, px, py, pz, maxRadiusMeters, hit, prefNx, prefNy, prefNz)
    ? hit
    : null;
}

export function buildVertexAdjacency(vertexCount: number, triangles: Uint32Array): Int32Array[] {
  const adj = Array.from({ length: vertexCount }, () => new Set<number>());
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i];
    const b = triangles[i + 1];
    const c = triangles[i + 2];
    adj[a].add(b);
    adj[a].add(c);
    adj[b].add(a);
    adj[b].add(c);
    adj[c].add(a);
    adj[c].add(b);
  }
  return adj.map((s) => Int32Array.from(s));
}

const buildAdjacency = buildVertexAdjacency;

function smoothPushOffsets(
  deltas: Float32Array,
  adj: Int32Array[],
  passes: number,
  blend = 0.35
): void {
  const vCount = adj.length;
  const next = new Float32Array(deltas.length);

  for (let p = 0; p < passes; p++) {
    next.set(deltas);
    for (let i = 0; i < vCount; i++) {
      const neighbors = adj[i];
      if (neighbors.length === 0) continue;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < neighbors.length; k++) {
        const ni = neighbors[k] * 3;
        sx += deltas[ni];
        sy += deltas[ni + 1];
        sz += deltas[ni + 2];
      }
      const inv = 1 / neighbors.length;
      const o = i * 3;
      const ax = deltas[o] * (1 - blend) + sx * inv * blend;
      const ay = deltas[o + 1] * (1 - blend) + sy * inv * blend;
      const az = deltas[o + 2] * (1 - blend) + sz * inv * blend;

      // Preserve the stronger of smoothed and local push magnitudes so smoothing
      // never undoes required clearance at a crease peak.
      const origMagSq =
        deltas[o] * deltas[o] + deltas[o + 1] * deltas[o + 1] + deltas[o + 2] * deltas[o + 2];
      const newMagSq = ax * ax + ay * ay + az * az;
      if (newMagSq >= origMagSq) {
        next[o] = ax;
        next[o + 1] = ay;
        next[o + 2] = az;
      } else {
        const dotPos = ax * deltas[o] + ay * deltas[o + 1] + az * deltas[o + 2];
        if (origMagSq > 1e-10 && dotPos <= 0) {
          next[o] = deltas[o];
          next[o + 1] = deltas[o + 1];
          next[o + 2] = deltas[o + 2];
        } else {
          const origMag = Math.sqrt(origMagSq);
          const newMag = Math.sqrt(newMagSq);
          const scale = newMag > 1e-8 ? Math.max(1, origMag / newMag) : 1;
          next[o] = ax * scale;
          next[o + 1] = ay * scale;
          next[o + 2] = az * scale;
        }
      }
    }
    deltas.set(next);
  }
}

/**
 * Restores vertices of triangles whose winding flipped relative to `snapshotPositions`,
 * preventing clearance pushes from folding cloth through itself into backface-culled holes.
 */
export function restoreFlippedTriangleVertices(
  positions: Float32Array,
  triangles: Uint32Array,
  snapshotPositions: Float32Array
): void {
  // Restoring one vertex can flip a neighbouring triangle, so iterate until the
  // mesh is flip-free against the snapshot (gradual geometric damping preserves
  // as much surface clearance as possible before falling back to snapshot).
  const vertHitCount = new Uint8Array(positions.length / 3);
  for (let iteration = 0; iteration < 16; iteration++) {
    const flippedVerts = new Uint8Array(positions.length / 3);
    let hasFlipped = false;
    for (let i = 0; i < triangles.length; i += 3) {
      const ia = triangles[i] * 3;
      const ib = triangles[i + 1] * 3;
      const ic = triangles[i + 2] * 3;
      const snapUx = snapshotPositions[ib] - snapshotPositions[ia];
      const snapUy = snapshotPositions[ib + 1] - snapshotPositions[ia + 1];
      const snapUz = snapshotPositions[ib + 2] - snapshotPositions[ia + 2];
      const snapVx = snapshotPositions[ic] - snapshotPositions[ia];
      const snapVy = snapshotPositions[ic + 1] - snapshotPositions[ia + 1];
      const snapVz = snapshotPositions[ic + 2] - snapshotPositions[ia + 2];
      const snapNx = snapUy * snapVz - snapUz * snapVy;
      const snapNy = snapUz * snapVx - snapUx * snapVz;
      const snapNz = snapUx * snapVy - snapUy * snapVx;
      const snapLenSq = snapNx * snapNx + snapNy * snapNy + snapNz * snapNz;
      const snapEdgeSq = Math.max(
        snapUx * snapUx + snapUy * snapUy + snapUz * snapUz,
        snapVx * snapVx + snapVy * snapVy + snapVz * snapVz
      );
      // Skip sub-millimeter collinear sliver bevels (altitude < 0.7mm) on folded hems/seams
      // whose normals flip from sub-millimeter displacement tolerances.
      if (snapLenSq <= 1e-13 || snapLenSq < 0.0007 * 0.0007 * snapEdgeSq) continue;
      const ux = positions[ib] - positions[ia];
      const uy = positions[ib + 1] - positions[ia + 1];
      const uz = positions[ib + 2] - positions[ia + 2];
      const vx = positions[ic] - positions[ia];
      const vy = positions[ic + 1] - positions[ia + 1];
      const vz = positions[ic + 2] - positions[ia + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      if (nx * snapNx + ny * snapNy + nz * snapNz < 0) {
        flippedVerts[triangles[i]] = 1;
        flippedVerts[triangles[i + 1]] = 1;
        flippedVerts[triangles[i + 2]] = 1;
        hasFlipped = true;
      }
    }
    if (!hasFlipped) return;
    for (let vi = 0; vi < flippedVerts.length; vi++) {
      if (!flippedVerts[vi]) continue;
      const hits = ++vertHitCount[vi];
      const offset = vi * 3;
      const keep =
        hits <= 2 ? 0.65 : hits <= 5 ? 0.38 : hits <= 8 ? 0.16 : 0;
      if (keep > 0) {
        positions[offset] = snapshotPositions[offset] + (positions[offset] - snapshotPositions[offset]) * keep;
        positions[offset + 1] =
          snapshotPositions[offset + 1] + (positions[offset + 1] - snapshotPositions[offset + 1]) * keep;
        positions[offset + 2] =
          snapshotPositions[offset + 2] + (positions[offset + 2] - snapshotPositions[offset + 2]) * keep;
      } else {
        positions[offset] = snapshotPositions[offset];
        positions[offset + 1] = snapshotPositions[offset + 1];
        positions[offset + 2] = snapshotPositions[offset + 2];
      }
    }
  }
}

/**
 * Shared vertex + coarse-triangle chord clearance solver against any reference surface.
 * Used both for Garment-over-Body (`bodyAccel`) and Outer-Cloth-over-Inner-Cloth (`innerAccel`).
 */
export function enforceMinimumSurfaceClearance(
  compactPos: Float32Array,
  compactTriangles: Uint32Array,
  refAccel: SurfaceAccel,
  minClearance: number,
  maxProximity: number,
  adj?: Int32Array[],
  isFootwear = false,
  skipChordPass = false,
  maxTangent?: number
): void {
  if (refAccel.bvh.nodeCount === 0) return;
  const effectiveMaxTangent = maxTangent ?? Math.max(0.018, maxProximity * 0.45);
  const effectiveMaxTangentSq = effectiveMaxTangent * effectiveMaxTangent;
  const refBounds = refAccel.bvh.nodeBounds;
  const rMinX = refBounds[0] - maxProximity;
  const rMinY = refBounds[1] - maxProximity;
  const rMinZ = refBounds[2] - maxProximity;
  const rMaxX = refBounds[3] + maxProximity;
  const rMaxY = refBounds[4] + maxProximity;
  const rMaxZ = refBounds[5] + maxProximity;

  const vCount = compactPos.length / 3;
  // Fast whole-garment AABB reject when outer & inner layers don't even overlap (e.g. hat vs shoes).
  let gMinX = Infinity, gMinY = Infinity, gMinZ = Infinity;
  let gMaxX = -Infinity, gMaxY = -Infinity, gMaxZ = -Infinity;
  for (let i = 0; i < compactPos.length; i += 3) {
    const x = compactPos[i], y = compactPos[i + 1], z = compactPos[i + 2];
    if (x < gMinX) gMinX = x; if (x > gMaxX) gMaxX = x;
    if (y < gMinY) gMinY = y; if (y > gMaxY) gMaxY = y;
    if (z < gMinZ) gMinZ = z; if (z > gMaxZ) gMaxZ = z;
  }
  if (gMaxX < rMinX || gMinX > rMaxX || gMaxY < rMinY || gMinY > rMaxY || gMaxZ < rMinZ || gMinZ > rMaxZ) {
    return;
  }

  const snapshotBeforeClearance = compactPos.slice();
  const gNorms = computeCompactSmoothNormals(compactPos, compactTriangles);
  const neighbors = adj ?? buildAdjacency(vCount, compactTriangles);
  const pushDelta = new Float32Array(compactPos.length);
  const hit = createClosestSurfaceHit();

  // Detect community garments exported with globally inverted face winding so
  // clearance normal queries still match the outward body surface properly.
  let windingSign = 1;
  {
    const sampleStride = Math.max(1, Math.floor(vCount / 256));
    let posSamples = 0;
    let negSamples = 0;
    for (let vi = 0; vi < vCount; vi += sampleStride) {
      const o = vi * 3;
      const px = compactPos[o], py = compactPos[o + 1], pz = compactPos[o + 2];
      if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY || pz < rMinZ || pz > rMaxZ) continue;
      if (queryClosestSurfaceInto(refAccel, px, py, pz, maxProximity, hit)) {
        const d = gNorms[o] * hit.nx + gNorms[o + 1] * hit.ny + gNorms[o + 2] * hit.nz;
        if (d > 0.15) posSamples++;
        else if (d < -0.15) negSamples++;
      }
    }
    if (negSamples >= 12 && negSamples > posSamples * 1.45) {
      windingSign = -1;
    }
  }

  // Pass A: Direct vertex clearance against reference surface triangles.
  const touchedVerts = new Uint8Array(vCount);
  let anyPushedA = false;
  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const px = compactPos[o];
    const py = compactPos[o + 1];
    const pz = compactPos[o + 2];
    if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY || pz < rMinZ || pz > rMaxZ) continue;

    const qnx = gNorms[o] * windingSign;
    const qny = gNorms[o + 1] * windingSign;
    const qnz = gNorms[o + 2] * windingSign;

    if (
      !queryClosestSurfaceInto(
        refAccel,
        px,
        py,
        pz,
        maxProximity,
        hit,
        qnx,
        qny,
        qnz
      )
    ) {
      continue;
    }

    // Inner linings / turned-under hems facing opposite to the body normal track 0.5mm
    // behind the outer shell so double-walled hems lift cleanly without inverting bevels.
    const normalDot = qnx * hit.nx + qny * hit.ny + qnz * hit.nz;
    const targetGap =
      normalDot < -0.45 ? Math.max(0.0014, minClearance - 0.0005) : minClearance;
    const signedDist =
      (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
    if (signedDist < -0.032 && normalDot < -0.25) continue;
    // Skip non-orthogonal hits beyond an open hem/cuff boundary (e.g., pants waistband edge
    // below the bottom rim of a tucked shirt) so open borders never flare outward off air.
    const tangentSq = Math.max(0, hit.distSq - signedDist * signedDist);
    if (tangentSq > effectiveMaxTangentSq) continue;
    // Guard against angled collar lapels / cuffs matching an adjacent body overhang (e.g. chin).
    if (signedDist < -0.016 && normalDot < 0.40 && tangentSq > 0.012 * 0.012) continue;

    if (signedDist < targetGap && signedDist > -maxProximity) {
      const lift = targetGap - signedDist;
      let dy = hit.ny * lift;
      if (isFootwear && hit.qy < 0.025 && hit.ny < -0.35 && py + dy < -0.003) {
        dy = Math.min(0, -0.003 - py);
      }
      pushDelta[o] = hit.nx * lift;
      pushDelta[o + 1] = dy;
      pushDelta[o + 2] = hit.nz * lift;
      touchedVerts[vi] = 1;
      anyPushedA = true;
    }
  }

  if (anyPushedA) {
    smoothPushOffsets(pushDelta, neighbors, vCount > 400 ? 3 : 2, vCount > 400 ? 0.4 : 0.35);
    for (let i = 0; i < compactPos.length; i++) {
      compactPos[i] += pushDelta[i];
    }
    // Pass A2: Residual non-penetration check across all vertices inside the reference bounds
    // (catches clean neighbors pulled slightly inward when smoothing spread a neighbor's large delta).
    const minResidGap = minClearance * 0.85;
    const residDelta = new Float32Array(compactPos.length);
    let anyResid = false;
    for (let vi = 0; vi < vCount; vi++) {
      const o = vi * 3;
      const px = compactPos[o], py = compactPos[o + 1], pz = compactPos[o + 2];
      if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY || pz < rMinZ || pz > rMaxZ) continue;
      const qnx = gNorms[o] * windingSign;
      const qny = gNorms[o + 1] * windingSign;
      const qnz = gNorms[o + 2] * windingSign;
      if (!queryClosestSurfaceInto(refAccel, px, py, pz, maxProximity, hit, qnx, qny, qnz)) continue;
      const normalDot = qnx * hit.nx + qny * hit.ny + qnz * hit.nz;
      if (normalDot < (touchedVerts[vi] ? -0.45 : 0.28)) continue;
      const signedDist = (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
      const tangentSq = Math.max(0, hit.distSq - signedDist * signedDist);
      if (tangentSq > effectiveMaxTangentSq) continue;
      if (signedDist < -0.016 && normalDot < 0.40 && tangentSq > 0.012 * 0.012) continue;
      if (signedDist < minResidGap && signedDist > -maxProximity) {
        const extra = minResidGap - signedDist;
        let dy = hit.ny * extra;
        if (isFootwear && hit.qy < 0.025 && hit.ny < -0.35 && py + dy < -0.003) {
          dy = Math.min(0, -0.003 - py);
        }
        residDelta[o] = hit.nx * extra;
        residDelta[o + 1] = dy;
        residDelta[o + 2] = hit.nz * extra;
        anyResid = true;
      }
    }
    if (anyResid) {
      smoothPushOffsets(residDelta, neighbors, 1, 0.25);
      for (let i = 0; i < compactPos.length; i++) {
        compactPos[i] += residDelta[i];
      }
    }
  }

  const clampPinnedSkinPokes = () => {
    const floorGap = Math.min(0.0024, minClearance * 0.6);
    const pokeDelta = new Float32Array(compactPos.length);
    let anyPoke = false;
    for (let vi = 0; vi < vCount; vi++) {
      const o = vi * 3;
      const px = compactPos[o], py = compactPos[o + 1], pz = compactPos[o + 2];
      if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY || pz < rMinZ || pz > rMaxZ) continue;
      const qnx = gNorms[o] * windingSign;
      const qny = gNorms[o + 1] * windingSign;
      const qnz = gNorms[o + 2] * windingSign;
      if (!queryClosestSurfaceInto(refAccel, px, py, pz, maxProximity, hit, qnx, qny, qnz)) continue;
      const normalDot = qnx * hit.nx + qny * hit.ny + qnz * hit.nz;
      if (normalDot < 0.35) continue;
      const signedDist = (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
      const tangentSq = Math.max(0, hit.distSq - signedDist * signedDist);
      if (tangentSq > 0.014 * 0.014) continue;
      if (signedDist < floorGap && signedDist > -maxProximity) {
        const lift = floorGap - signedDist;
        let dy = hit.ny * lift;
        if (isFootwear && hit.qy < 0.025 && hit.ny < -0.35 && py + dy < -0.003) {
          dy = Math.min(0, -0.003 - py);
        }
        pokeDelta[o] = hit.nx * lift;
        pokeDelta[o + 1] = dy;
        pokeDelta[o + 2] = hit.nz * lift;
        anyPoke = true;
      }
    }
    if (!anyPoke) return;
    // Diffuse localized poke-lifts into immediate 1-ring neighbors so pants/shirts never form sharp spikes/lumps
    smoothPushOffsets(pokeDelta, neighbors, 1, 0.24);
    for (let i = 0; i < compactPos.length; i++) {
      compactPos[i] += pokeDelta[i];
    }
    // Second exact safety clamp so diffused vertices still clear the underlying skin
    for (let vi = 0; vi < vCount; vi++) {
      const o = vi * 3;
      const px = compactPos[o], py = compactPos[o + 1], pz = compactPos[o + 2];
      if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY || pz < rMinZ || pz > rMaxZ) continue;
      const qnx = gNorms[o] * windingSign;
      const qny = gNorms[o + 1] * windingSign;
      const qnz = gNorms[o + 2] * windingSign;
      if (!queryClosestSurfaceInto(refAccel, px, py, pz, maxProximity, hit, qnx, qny, qnz)) continue;
      if (qnx * hit.nx + qny * hit.ny + qnz * hit.nz < 0.35) continue;
      const signedDist = (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
      const tangentSq = Math.max(0, hit.distSq - signedDist * signedDist);
      if (tangentSq > 0.014 * 0.014) continue;
      if (signedDist < floorGap * 0.9 && signedDist > -maxProximity) {
        const lift = floorGap - signedDist;
        let dy = hit.ny * lift;
        if (isFootwear && hit.qy < 0.025 && hit.ny < -0.35 && py + dy < -0.003) {
          dy = Math.min(0, -0.003 - py);
        }
        compactPos[o] += hit.nx * lift;
        compactPos[o + 1] += dy;
        compactPos[o + 2] += hit.nz * lift;
      }
    }
  };

  if (skipChordPass) {
    restoreFlippedTriangleVertices(compactPos, compactTriangles, snapshotBeforeClearance);
    clampPinnedSkinPokes();
    return;
  }

  // Pass B: Coarse triangle chord lift — checks centroid and edge midpoints ONLY on
  // triangles with edge length >= 1.0cm so sparse polygons cannot chord across body curves.
  const chordSamples7: ReadonlyArray<[number, number, number]> = [
    [1 / 3, 1 / 3, 1 / 3],
    [0.5, 0.5, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.6, 0.2, 0.2],
    [0.2, 0.6, 0.2],
    [0.2, 0.2, 0.6],
  ];
  const triCount = compactTriangles.length / 3;
  const chordGap = triCount < 1000 ? Math.max(minClearance, 0.0058) : minClearance;
  const chordProximity = Math.min(maxProximity, 0.055);
  const cMinX = refBounds[0] - chordProximity;
  const cMinY = refBounds[1] - chordProximity;
  const cMinZ = refBounds[2] - chordProximity;
  const cMaxX = refBounds[3] + chordProximity;
  const cMaxY = refBounds[4] + chordProximity;
  const cMaxZ = refBounds[5] + chordProximity;
  const vertMaxLift = new Float32Array(vCount);
  const vertLiftVec = new Float32Array(compactPos.length);

  const chordPasses = triCount < 1000 ? 2 : 1;
  for (let pass = 0; pass < chordPasses; pass++) {
    vertMaxLift.fill(0);
    vertLiftVec.fill(0);

    for (let ti = 0; ti < compactTriangles.length; ti += 3) {
      const i0 = compactTriangles[ti];
      const i1 = compactTriangles[ti + 1];
      const i2 = compactTriangles[ti + 2];
      const a = i0 * 3;
      const b = i1 * 3;
      const c = i2 * 3;

      const ax = compactPos[a], ay = compactPos[a + 1], az = compactPos[a + 2];
      const bx = compactPos[b], by = compactPos[b + 1], bz = compactPos[b + 2];
      const cx = compactPos[c], cy = compactPos[c + 1], cz = compactPos[c + 2];

      if (
        (ax < cMinX && bx < cMinX && cx < cMinX) ||
        (ax > cMaxX && bx > cMaxX && cx > cMaxX) ||
        (ay < cMinY && by < cMinY && cy < cMinY) ||
        (ay > cMaxY && by > cMaxY && cy > cMaxY) ||
        (az < cMinZ && bz < cMinZ && cz < cMinZ) ||
        (az > cMaxZ && bz > cMaxZ && cz > cMaxZ)
      ) {
        continue;
      }

      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const bcx = cx - bx;
      const bcy = cy - by;
      const bcz = cz - bz;
      const cax = ax - cx;
      const cay = ay - cy;
      const caz = az - cz;

      const maxEdgeSq = Math.max(
        abx * abx + aby * aby + abz * abz,
        bcx * bcx + bcy * bcy + bcz * bcz,
        cax * cax + cay * cay + caz * caz
      );
      // Triangles shorter than 1.4cm have < 0.5mm chord sagitta vs 4.5mm vertex clearance.
      if (maxEdgeSq < 0.014 * 0.014) continue;

      const sampleCount = maxEdgeSq >= 0.055 * 0.055 ? 7 : maxEdgeSq >= 0.034 * 0.034 ? 4 : 1;
      const acx = -cax;
      const acy = -cay;
      const acz = -caz;
      let tnx = aby * acz - abz * acy;
      let tny = abz * acx - abx * acz;
      let tnz = abx * acy - aby * acx;
      const tLenSq = tnx * tnx + tny * tny + tnz * tnz;
      if (tLenSq < 1e-16) continue;
      const invTLen = 1 / Math.sqrt(tLenSq);
      tnx *= invTLen * windingSign;
      tny *= invTLen * windingSign;
      tnz *= invTLen * windingSign;

      for (let si = 0; si < sampleCount; si++) {
        const sample = chordSamples7[si];
        const u = sample[0], v = sample[1], w = sample[2];
        const sx = u * ax + v * bx + w * cx;
        const sy = u * ay + v * by + w * cy;
        const sz = u * az + v * bz + w * cz;

        if (
          !queryClosestSurfaceInto(
            refAccel,
            sx,
            sy,
            sz,
            chordProximity,
            hit,
            tnx,
            tny,
            tnz
          )
        ) {
          continue;
        }
        if (tnx * hit.nx + tny * hit.ny + tnz * hit.nz < -0.25) continue;

        const signedDist =
          (sx - hit.qx) * hit.nx + (sy - hit.qy) * hit.ny + (sz - hit.qz) * hit.nz;
        const tangentSq = Math.max(0, hit.distSq - signedDist * signedDist);
        if (tangentSq > effectiveMaxTangentSq) continue;
        if (signedDist >= chordGap || signedDist < -chordProximity) continue;

        const needed = chordGap - signedDist;
        const neededY =
          isFootwear && hit.qy < 0.025 && hit.ny < -0.35 && sy + hit.ny * needed < -0.003
            ? Math.min(0, -0.003 - sy)
            : hit.ny * needed;
        if (u >= 0.2 && needed > vertMaxLift[i0]) {
          vertMaxLift[i0] = needed;
          vertLiftVec[a] = hit.nx * needed;
          vertLiftVec[a + 1] = neededY;
          vertLiftVec[a + 2] = hit.nz * needed;
        }
        if (v >= 0.2 && needed > vertMaxLift[i1]) {
          vertMaxLift[i1] = needed;
          vertLiftVec[b] = hit.nx * needed;
          vertLiftVec[b + 1] = neededY;
          vertLiftVec[b + 2] = hit.nz * needed;
        }
        if (w >= 0.2 && needed > vertMaxLift[i2]) {
          vertMaxLift[i2] = needed;
          vertLiftVec[c] = hit.nx * needed;
          vertLiftVec[c + 1] = neededY;
          vertLiftVec[c + 2] = hit.nz * needed;
        }
      }
    }

    let anyLifted = false;
    for (let i = 0; i < compactPos.length; i++) {
      if (vertLiftVec[i] !== 0) {
        anyLifted = true;
        break;
      }
    }
    if (!anyLifted) break;

    smoothPushOffsets(vertLiftVec, neighbors, 1, 0.25);
    for (let i = 0; i < compactPos.length; i++) {
      compactPos[i] += vertLiftVec[i];
    }
  }

  restoreFlippedTriangleVertices(compactPos, compactTriangles, snapshotBeforeClearance);
  clampPinnedSkinPokes();
}

/**
 * Smooths open garment boundary loops (collars, necklines, sleeve cuffs, waistbands, and hems)
 * and their immediate 1-ring neighbor rows to eliminate sawtooth zig-zag distortions caused by
 * barycentric morph extrapolation or localized clearance lifts, then re-clamps clearance over the body.
 */
export function fairGarmentBoundaryEdges(
  compactPos: Float32Array,
  compactTriangles: Uint32Array,
  bodyAccel?: SurfaceAccel,
  minClearance = 0.0032,
  precomputedAdjacency?: Int32Array[],
  passes = 2
): void {
  const vCount = compactPos.length / 3;
  if (vCount < 4 || compactTriangles.length < 3) return;

  // Count undirected edge incidences to locate boundary edges (count === 1)
  const edgeCounts = new Map<number, number>();
  const edgeKey = (a: number, b: number) => (a < b ? a * vCount + b : b * vCount + a);
  for (let ti = 0; ti < compactTriangles.length; ti += 3) {
    const a = compactTriangles[ti];
    const b = compactTriangles[ti + 1];
    const c = compactTriangles[ti + 2];
    const k0 = edgeKey(a, b);
    const k1 = edgeKey(b, c);
    const k2 = edgeKey(c, a);
    edgeCounts.set(k0, (edgeCounts.get(k0) ?? 0) + 1);
    edgeCounts.set(k1, (edgeCounts.get(k1) ?? 0) + 1);
    edgeCounts.set(k2, (edgeCounts.get(k2) ?? 0) + 1);
  }

  // Build boundary-only neighbor lists (normally 2 neighbors along the collar/hem/cuff loop)
  const boundaryNeighbors: number[][] = Array.from({ length: vCount }, () => []);
  const isBoundary = new Uint8Array(vCount);
  for (const [key, count] of edgeCounts.entries()) {
    if (count !== 1) continue;
    const a = Math.floor(key / vCount);
    const b = key - a * vCount;
    boundaryNeighbors[a].push(b);
    boundaryNeighbors[b].push(a);
    isBoundary[a] = 1;
    isBoundary[b] = 1;
  }

  let boundaryVertCount = 0;
  for (let i = 0; i < vCount; i++) if (isBoundary[i]) boundaryVertCount++;
  if (boundaryVertCount < 3) return;

  const adj = precomputedAdjacency ?? buildAdjacency(vCount, compactTriangles);
  // Also mark the immediate 1-ring interior row next to open borders for gentle transition fairing
  const isNearBoundary = new Uint8Array(vCount);
  for (let vi = 0; vi < vCount; vi++) {
    if (!isBoundary[vi]) continue;
    const nb = adj[vi];
    for (let k = 0; k < nb.length; k++) {
      if (!isBoundary[nb[k]]) isNearBoundary[nb[k]] = 1;
    }
  }

  const snapshot = compactPos.slice();
  const next = new Float32Array(compactPos.length);

  for (let pass = 0; pass < passes; pass++) {
    next.set(compactPos);
    // 1. Curve fairing strictly along each open boundary loop (lambda = 0.34)
    for (let vi = 0; vi < vCount; vi++) {
      if (!isBoundary[vi]) continue;
      const bnb = boundaryNeighbors[vi];
      if (bnb.length !== 2) continue; // Keep sharp slit/corner junctions pinned
      const o = vi * 3;
      const n0 = bnb[0] * 3;
      const n1 = bnb[1] * 3;
      const mx = 0.5 * (compactPos[n0] + compactPos[n1]);
      const my = 0.5 * (compactPos[n0 + 1] + compactPos[n1 + 1]);
      const mz = 0.5 * (compactPos[n0 + 2] + compactPos[n1 + 2]);
      // Limit single-pass shift to 6mm so circular collars/cuffs never shrink noticeably
      let dx = (mx - compactPos[o]) * 0.34;
      let dy = (my - compactPos[o + 1]) * 0.34;
      let dz = (mz - compactPos[o + 2]) * 0.34;
      const step = Math.hypot(dx, dy, dz);
      if (step > 0.006) {
        const s = 0.006 / step;
        dx *= s;
        dy *= s;
        dz *= s;
      }
      next[o] = compactPos[o] + dx;
      next[o + 1] = compactPos[o + 1] + dy;
      next[o + 2] = compactPos[o + 2] + dz;
    }

    // 2. Gentle 1-ring interior fairing adjacent to borders (lambda = 0.16) to remove puckering
    for (let vi = 0; vi < vCount; vi++) {
      if (!isNearBoundary[vi]) continue;
      const nb = adj[vi];
      if (nb.length === 0) continue;
      let ax = 0, ay = 0, az = 0;
      for (let k = 0; k < nb.length; k++) {
        const no = nb[k] * 3;
        ax += compactPos[no];
        ay += compactPos[no + 1];
        az += compactPos[no + 2];
      }
      const inv = 1 / nb.length;
      const o = vi * 3;
      let dx = (ax * inv - compactPos[o]) * 0.16;
      let dy = (ay * inv - compactPos[o + 1]) * 0.16;
      let dz = (az * inv - compactPos[o + 2]) * 0.16;
      const step = Math.hypot(dx, dy, dz);
      if (step > 0.004) {
        const s = 0.004 / step;
        dx *= s;
        dy *= s;
        dz *= s;
      }
      next[o] = compactPos[o] + dx;
      next[o + 1] = compactPos[o + 1] + dy;
      next[o + 2] = compactPos[o + 2] + dz;
    }

    compactPos.set(next);
  }

  restoreFlippedTriangleVertices(compactPos, compactTriangles, snapshot);

  // Re-clamp faired boundary & near-boundary vertices so smoothing never dips back into body skin
  if (bodyAccel && minClearance > 0) {
    const hit = createClosestSurfaceHit();
    const floorGap = Math.min(0.0032, minClearance * 0.78);
    for (let vi = 0; vi < vCount; vi++) {
      if (!isBoundary[vi] && !isNearBoundary[vi]) continue;
      const o = vi * 3;
      const px = compactPos[o], py = compactPos[o + 1], pz = compactPos[o + 2];
      if (!queryClosestSurfaceInto(bodyAccel, px, py, pz, 0.045, hit)) continue;
      const sd = (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
      const tSq = Math.max(0, hit.distSq - sd * sd);
      if (tSq > 0.015 * 0.015) continue;
      if (sd < floorGap && sd > -0.04) {
        const lift = floorGap - sd;
        compactPos[o] += hit.nx * lift;
        compactPos[o + 1] += hit.ny * lift;
        compactPos[o + 2] += hit.nz * lift;
      }
    }
  }
}

/**
 * Resolves single-garment clearance over the live body surface (L0, L1 Catmull-Clark, or lowpolyres).
 */
export function resolveGarmentBodyClearance(
  compactPos: Float32Array,
  compactTriangles: Uint32Array,
  mhSlot: MhPackSlotId,
  bodyAccel: SurfaceAccel,
  skipChordPass = false,
  precomputedAdjacency?: Int32Array[]
): void {
  const minClearance = CLEARANCE_BY_SLOT[mhSlot] ?? 0;
  if (minClearance <= 0) return;

  // Main cloth slots need a wider search capture radius so extreme chest/bust/belly morphs
  // (up to 6.5cm radial delta) never sink too deep for lift correction.
  const isClothBody =
    mhSlot === 'top' ||
    mhSlot === 'bottom' ||
    mhSlot === 'dress' ||
    mhSlot === 'suit' ||
    mhSlot === 'underwear';
  const maxProximity = isClothBody
    ? 0.068
    : mhSlot === 'hat'
      ? 0.045
      : mhSlot === 'footwear'
        ? 0.055
        : mhSlot === 'gloves'
          ? 0.038
          : mhSlot === 'facewear'
            ? 0.028
            : 0.022;
  enforceMinimumSurfaceClearance(
    compactPos,
    compactTriangles,
    bodyAccel,
    minClearance,
    maxProximity,
    precomputedAdjacency,
    mhSlot === 'footwear',
    skipChordPass
  );
  if (isClothBody) {
    fairGarmentBoundaryEdges(
      compactPos,
      compactTriangles,
      bodyAccel,
      minClearance,
      precomputedAdjacency,
      2
    );
  }
}

/**
 * Computes effective layer sort order from `.mhclo` `z_depth`, normalized slot,
 * and garment identifier (distinguishing tucked-in shirts from untucked tops).
 */
export function effectiveLayerOrder(
  mhSlot: MhPackSlotId,
  zDepth: number,
  selectionOrder: number,
  meshId?: string
): number {
  let effDepth = zDepth;
  let slotBias = 0;
  const isExplicitTuckedTop =
    mhSlot === 'top' &&
    !!meshId &&
    /(?:^|[_-])tucked(?:[_-]|$)|bodysuit|leotard|swimsuit|undershirt/i.test(meshId) &&
    !/untucked/i.test(meshId);

  if (mhSlot === 'underwear') {
    slotBias = -15;
  } else if (mhSlot === 'footwear' && zDepth < 35) {
    slotBias = -5;
  } else if (isExplicitTuckedTop) {
    effDepth = Math.min(zDepth, 46);
    slotBias = -4;
  } else if (mhSlot === 'bottom') {
    slotBias = 0;
  } else if (mhSlot === 'top') {
    // Untucked/standard tops drape OUTSIDE standard pants & skirts even when
    // community `.mhclo` assets assign z_depth 47 vs bottom z_depth 50.
    effDepth = Math.max(zDepth, 52);
    slotBias = 3;
  } else if (mhSlot === 'dress') {
    slotBias = 5;
  } else if (mhSlot === 'suit') {
    slotBias = 7;
  } else if (mhSlot === 'footwear' && zDepth >= 35) {
    slotBias = 12;
  } else if (
    mhSlot === 'gloves' ||
    mhSlot === 'accessory' ||
    mhSlot === 'facewear' ||
    mhSlot === 'hat'
  ) {
    slotBias = 20;
  }
  return effDepth * 1000 + slotBias * 100 + selectionOrder;
}

export interface LayeredClearanceResult {
  /** Layers sorted from innermost to outermost. */
  sortedLayers: FittedGarmentLayer[];
  /** Per-sorted-layer compact accel matching final layered positions. */
  layerAccels: SurfaceAccel[];
  /** Indices of inner layers that directly lie underneath each sorted layer `oi`. */
  coveredByIndex: number[][];
}

/**
 * Sorts equipped layers from innermost to outermost, tucks low-`z_depth` footwear cuffs
 * inside overlapping pants/suits/dresses, and lifts outer cloth cleanly over inner cloth layers.
 */
export function resolveLayeredGarmentClearance(
  layers: FittedGarmentLayer[],
  bodyAccel: SurfaceAccel,
  options?: {
    existingAccels?: Map<string, SurfaceAccel>;
    fastTouchup?: boolean;
  }
): LayeredClearanceResult {
  const existingAccels = options?.existingAccels;
  const fastTouchup = Boolean(options?.fastTouchup);
  const getOrRefitLayerAccel = (layer: FittedGarmentLayer): SurfaceAccel => {
    const prev = existingAccels?.get(layer.meshId);
    if (prev && prev.triangles.length === layer.compactTriangles.length) {
      refitSurfaceAccel(prev, layer.compactPos);
      return prev;
    }
    return buildSurfaceAccel(layer.compactPos, layer.compactTriangles);
  };

  if (layers.length === 0) {
    return { sortedLayers: [], layerAccels: [], coveredByIndex: [] };
  }
  if (layers.length === 1) {
    return {
      sortedLayers: [...layers],
      layerAccels: [getOrRefitLayerAccel(layers[0])],
      coveredByIndex: [[]],
    };
  }

  const sorted = layers
    .map((layer, idx) => ({
      layer,
      order: effectiveLayerOrder(layer.mhSlot, layer.zDepth, idx, layer.meshId),
    }))
    .sort((a, b) => a.order - b.order)
    .map((x) => x.layer);

  const layerAccels: SurfaceAccel[] = [];
  const coveredByIndex: number[][] = Array.from({ length: sorted.length }, () => []);
  const adjCache = new Map<string, Int32Array[]>();
  const hitOuter = createClosestSurfaceHit();
  const hitBody = createClosestSurfaceHit();
  const hitIn = createClosestSurfaceHit();

  for (let oi = 0; oi < sorted.length; oi++) {
    const current = sorted[oi];
    if (!OCCLUDABLE_SLOTS.has(current.mhSlot)) {
      layerAccels.push(getOrRefitLayerAccel(current));
      continue;
    }

    // Tuck earlier low-zDepth footwear upper cuffs (above sole/instep) cleanly beneath
    // overlapping pant/suit legs, plus expand lower pant cuff slightly so socks stay hidden.
    if (
      !fastTouchup &&
      (current.mhSlot === 'bottom' || current.mhSlot === 'suit' || current.mhSlot === 'dress')
    ) {
      const outerAccel = getOrRefitLayerAccel(current);
      let outerMinY = Infinity;
      for (let i = 1; i < current.compactPos.length; i += 3) {
        if (current.compactPos[i] < outerMinY) outerMinY = current.compactPos[i];
      }
      // Capture smoothly from 3.4cm below the pant hem lip upward so shoe collars taper
      // cleanly into slim jeans/leggings before reaching the hem edge.
      const taperStartY = Math.max(0.038, outerMinY - 0.034);
      const fullInsideY = outerMinY - 0.006;

      for (let ii = 0; ii < oi; ii++) {
        const inner = sorted[ii];
        if (inner.mhSlot !== 'footwear' || inner.zDepth >= 35) continue;

        const ip = inner.compactPos;
        const ivCount = ip.length / 3;
        const innerNorms = computeCompactSmoothNormals(ip, inner.compactTriangles);
        let touched = false;
        const snapshotBeforeTuck = ip.slice();

        for (let pass = 0; pass < 2; pass++) {
          for (let vi = 0; vi < ivCount; vi++) {
            const o = vi * 3;
            const py = ip[o + 1];
            if (py < taperStartY) continue;

            const px = ip[o];
            const pz = ip[o + 2];
            if (
              !queryClosestSurfaceInto(
                outerAccel,
                px,
                py,
                pz,
                0.058,
                hitOuter,
                innerNorms[o],
                innerNorms[o + 1],
                innerNorms[o + 2]
              )
            ) {
              continue;
            }

            const signedOuter =
              (px - hitOuter.qx) * hitOuter.nx +
              (py - hitOuter.qy) * hitOuter.ny +
              (pz - hitOuter.qz) * hitOuter.nz;
            const horizDist = Math.hypot(px - hitOuter.qx, pz - hitOuter.qz);
            if (signedOuter > -0.009 && signedOuter < 0.042 && horizDist < 0.042) {
              const t =
                py >= fullInsideY
                  ? 1
                  : Math.max(0, Math.min(1, (py - taperStartY) / Math.max(1e-4, fullInsideY - taperStartY)));
              const hasBody = queryClosestSurfaceInto(
                bodyAccel,
                px,
                py,
                pz,
                0.042,
                hitBody,
                innerNorms[o],
                innerNorms[o + 1],
                innerNorms[o + 2]
              );
              const tx = hasBody ? hitBody.qx - hitBody.nx * 0.0008 : hitOuter.qx - hitOuter.nx * 0.010;
              const ty = hasBody ? hitBody.qy - hitBody.ny * 0.0008 : hitOuter.qy - hitOuter.ny * 0.010;
              const tz = hasBody ? hitBody.qz - hitBody.nz * 0.0008 : hitOuter.qz - hitOuter.nz * 0.010;
              ip[o] = px * (1 - t) + tx * t;
              ip[o + 1] = py * (1 - t) + ty * t;
              ip[o + 2] = pz * (1 - t) + tz * t;
              touched = true;
              if (current.isOpaque && py >= hitOuter.qy + 0.004 && py >= outerMinY + 0.004) {
                if (!inner.hiddenCompactVerts) {
                  inner.hiddenCompactVerts = new Uint8Array(ivCount);
                }
                inner.hiddenCompactVerts[vi] = 1;
              }
            }
          }
        }

        restoreFlippedTriangleVertices(ip, inner.compactTriangles, snapshotBeforeTuck);

        // Lift covering pant/suit ankle cuff smoothly over footwear upper collar (>= 10.8mm)
        const cp = current.compactPos;
        const snapshotBeforeCuffLift = cp.slice();
        const cvCount = cp.length / 3;
        const innerAccel = layerAccels[ii];
        if (touched) {
          refitSurfaceAccel(innerAccel, inner.compactPos);
        }
        let outerMoved = false;
        const cuffClearance = current.mhSlot === 'suit' ? 0.0108 : 0.0095;
        for (let vi = 0; vi < cvCount; vi++) {
          const o = vi * 3;
          const py = cp[o + 1];
          if (py < 0.04 || py > 0.30) continue;
          const px = cp[o];
          const pz = cp[o + 2];
          if (!queryClosestSurfaceInto(innerAccel, px, py, pz, 0.040, hitIn)) continue;
          const signedIn =
            (px - hitIn.qx) * hitIn.nx +
            (py - hitIn.qy) * hitIn.ny +
            (pz - hitIn.qz) * hitIn.nz;
          if (signedIn < cuffClearance && signedIn > -0.028) {
            const lift = cuffClearance - signedIn;
            cp[o] += hitIn.nx * lift;
            cp[o + 1] += hitIn.ny * lift;
            cp[o + 2] += hitIn.nz * lift;
            outerMoved = true;
          }
        }
        if (outerMoved) {
          restoreFlippedTriangleVertices(cp, current.compactTriangles, snapshotBeforeCuffLift);
        }
        if (outerMoved && current.mhSlot !== 'dress') {
          let adj = current.adjacency ?? adjCache.get(current.meshId);
          if (!adj) {
            adj = buildAdjacency(cvCount, current.compactTriangles);
            adjCache.set(current.meshId, adj);
          }
          enforceMinimumSurfaceClearance(
            current.compactPos,
            current.compactTriangles,
            innerAccel,
            cuffClearance,
            0.040,
            adj,
            false,
            false,
            0.018
          );
        }
      }
    }

    // Lift outer cloth over covered inner cloth layers (excluding low footwear already tucked).
    for (let ii = 0; ii < oi; ii++) {
      const inner = sorted[ii];
      if (!OCCLUDABLE_SLOTS.has(inner.mhSlot)) continue;
      if (
        inner.mhSlot === 'footwear' &&
        inner.zDepth < 35 &&
        (current.mhSlot === 'bottom' || current.mhSlot === 'suit' || current.mhSlot === 'dress')
      ) {
        continue;
      }
      coveredByIndex[oi].push(ii);
      let adj = current.adjacency ?? adjCache.get(current.meshId);
      if (!adj) {
        adj = buildAdjacency(current.compactPos.length / 3, current.compactTriangles);
        adjCache.set(current.meshId, adj);
      }
      const isCoarseInner = inner.compactTriangles.length / 3 < 1000;
      const gap =
        current.mhSlot === 'gloves' || current.mhSlot === 'footwear'
          ? 0.0032
          : current.mhSlot === 'dress'
            ? 0.0090
            : current.mhSlot === 'top' && inner.mhSlot === 'bottom'
              ? 0.0068
              : isCoarseInner
                ? 0.0070
                : 0.0055;
      const prox = current.mhSlot === 'dress' ? 0.075 : 0.055;
      enforceMinimumSurfaceClearance(
        current.compactPos,
        current.compactTriangles,
        layerAccels[ii],
        gap,
        prox,
        adj,
        current.mhSlot === 'footwear',
        fastTouchup,
        current.mhSlot === 'dress' ? 0.022 : 0.016
      );
    }

    if (
      current.mhSlot === 'top' ||
      current.mhSlot === 'bottom' ||
      current.mhSlot === 'dress' ||
      current.mhSlot === 'suit'
    ) {
      const adj = current.adjacency ?? adjCache.get(current.meshId);
      fairGarmentBoundaryEdges(
        current.compactPos,
        current.compactTriangles,
        bodyAccel,
        CLEARANCE_BY_SLOT[current.mhSlot] ?? 0.004,
        adj,
        2
      );
    }

    layerAccels.push(getOrRefitLayerAccel(current));
  }

  return { sortedLayers: sorted, layerAccels, coveredByIndex };
}

function addWeightedMap(
  target: Map<number, number>,
  source: Map<number, number> | undefined,
  factor: number
): void {
  if (!source || factor <= 0) return;
  for (const [boneIdx, w] of source.entries()) {
    target.set(boneIdx, (target.get(boneIdx) ?? 0) + w * factor);
  }
}

export interface InnerWeightSurface {
  accel: SurfaceAccel;
  weightMaps: ReadonlyArray<Map<number, number>>;
}

/**
 * Transfers canonical skin weights from the live rendered `bodySurface` (and any covered inner
 * garment layers so stacked clothes deform in 100% lockstep) onto fitted garment compact vertices
 * using normal-aware barycentric lookup, eliminating skirt/layer lag during locomotion.
 */
export function transferGarmentCompactWeightMaps(
  compactPos: Float32Array,
  compactTriangles: Uint32Array,
  binding: MhcloBindingData,
  support: Hm08BodySupport,
  bodyAccel: SurfaceAccel,
  mhSlot: MhPackSlotId,
  precomputedMhcloMaps?: Array<Map<number, number>>,
  innerWeightSurfaces?: ReadonlyArray<InnerWeightSurface>,
  precomputedAdjacency?: Int32Array[]
): Array<Map<number, number>> {
  const mhcloMaps =
    precomputedMhcloMaps ??
    computeMhcloCompactWeightMaps(binding, support.globalCanonicalWeights);
  const surface = support.bodySurface;
  if (!surface || surface.compactWeights.length === 0) {
    return mhcloMaps;
  }

  const vCount = compactPos.length / 3;
  const gNorms = computeCompactSmoothNormals(compactPos, compactTriangles);
  const out: Array<Map<number, number>> = new Array(vCount);
  const distToBody = new Float32Array(vCount);
  const bodyHit = createClosestSurfaceHit();
  const innerHit = createClosestSurfaceHit();
  const bestInnerHitCopy = createClosestSurfaceHit();

  const bodyWeights = surface.compactWeights;
  const bodyTris = bodyAccel.triangles;

  const bodyQueryRadius = mhSlot === 'dress' || mhSlot === 'suit' ? 0.24 : 0.14;
  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const px = compactPos[o];
    const py = compactPos[o + 1];
    const pz = compactPos[o + 2];
    const pnx = gNorms[o];
    const pny = gNorms[o + 1];
    const pnz = gNorms[o + 2];

    const hasBodyHit = queryClosestSurfaceInto(
      bodyAccel,
      px,
      py,
      pz,
      bodyQueryRadius,
      bodyHit,
      pnx,
      pny,
      pnz
    );

    // Prefer an already-weighted inner garment surface when closer than the bare body
    // (e.g. a flowing dress draped over cargo pants) so inner & outer layers deform identically.
    let bestInnerSurface: InnerWeightSurface | null = null;
    let hasBestInnerHit = false;
    let bestInnerDistSq = hasBodyHit ? bodyHit.distSq : 0.14 * 0.14;

    if (innerWeightSurfaces && (!hasBodyHit || bodyHit.distSq > 0.007 * 0.007)) {
      const innerQueryRadius = hasBodyHit ? Math.min(0.12, Math.sqrt(bodyHit.distSq)) : 0.12;
      for (let si = 0; si < innerWeightSurfaces.length; si++) {
        const iSurf = innerWeightSurfaces[si];
        if (
          !queryClosestSurfaceInto(
            iSurf.accel,
            px,
            py,
            pz,
            innerQueryRadius,
            innerHit,
            pnx,
            pny,
            pnz
          )
        ) {
          continue;
        }
        const dot = innerHit.nx * pnx + innerHit.ny * pny + innerHit.nz * pnz;
        if (dot >= 0.25 && innerHit.distSq < bestInnerDistSq) {
          bestInnerDistSq = innerHit.distSq;
          bestInnerSurface = iSurf;
          hasBestInnerHit = true;
          bestInnerHitCopy.triIndex = innerHit.triIndex;
          bestInnerHitCopy.distSq = innerHit.distSq;
          bestInnerHitCopy.b0 = innerHit.b0;
          bestInnerHitCopy.b1 = innerHit.b1;
          bestInnerHitCopy.b2 = innerHit.b2;
        }
      }
    }

    if (hasBestInnerHit && bestInnerSurface) {
      const iTris = bestInnerSurface.accel.triangles;
      const ia = iTris[bestInnerHitCopy.triIndex * 3];
      const ib = iTris[bestInnerHitCopy.triIndex * 3 + 1];
      const ic = iTris[bestInnerHitCopy.triIndex * 3 + 2];
      const surfaceMap = new Map<number, number>();
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ia], bestInnerHitCopy.b0);
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ib], bestInnerHitCopy.b1);
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ic], bestInnerHitCopy.b2);
      distToBody[vi] = hasBodyHit ? Math.sqrt(bodyHit.distSq) : Math.sqrt(bestInnerDistSq);
      out[vi] = surfaceMap;
      continue;
    }

    if (!hasBodyHit) {
      distToBody[vi] = 0.26;
      out[vi] = mhcloMaps[vi] ?? new Map();
      continue;
    }

    const d = Math.sqrt(bodyHit.distSq);
    distToBody[vi] = d;

    const ia = bodyTris[bodyHit.triIndex * 3];
    const ib = bodyTris[bodyHit.triIndex * 3 + 1];
    const ic = bodyTris[bodyHit.triIndex * 3 + 2];

    const surfaceMap = new Map<number, number>();
    addWeightedMap(surfaceMap, bodyWeights[ia], bodyHit.b0);
    addWeightedMap(surfaceMap, bodyWeights[ib], bodyHit.b1);
    addWeightedMap(surfaceMap, bodyWeights[ic], bodyHit.b2);

    // Track live surface weights 100% up to 28cm so skirts/dresses move in exact
    // lockstep with thighs/shins/knees without Hips-lag slicing through legs.
    const fullCutoff = mhSlot === 'dress' || mhSlot === 'suit' ? 0.24 : 0.14;
    const fadeWidth = 0.08;
    const minAlpha = mhSlot === 'dress' || mhSlot === 'suit' ? 0.90 : 0.65;
    const tSurface =
      d <= fullCutoff
        ? 1
        : Math.max(minAlpha, 1 - (d - fullCutoff) / fadeWidth);

    if (tSurface >= 0.999) {
      out[vi] = surfaceMap;
    } else {
      const blended = new Map<number, number>();
      addWeightedMap(blended, surfaceMap, tSurface);
      addWeightedMap(blended, mhcloMaps[vi], 1 - tSurface);
      out[vi] = blended;
    }
  }

  // Smooth transferred weights over garment adjacency: nearest-triangle sampling makes
  // neighbouring garment vertices jump between bones at blend zones (armpit, bust side,
  // hip crease, ankle), tearing the cloth apart under those bones' rotations. Two gentle
  // Laplacian passes restore the body's own smooth weight gradient on the garment surface.
  const garmentAdjacency = precomputedAdjacency ?? buildAdjacency(vCount, compactTriangles);
  let smoothedMaps = out;
  for (let pass = 0; pass < 2; pass++) {
    const nextMaps: Array<Map<number, number>> = new Array(vCount);
    for (let vi = 0; vi < vCount; vi++) {
      const neighbors = garmentAdjacency[vi];
      if (neighbors.length === 0) {
        nextMaps[vi] = smoothedMaps[vi];
        continue;
      }
      const mixed = new Map<number, number>();
      addWeightedMap(mixed, smoothedMaps[vi], 0.6);
      const neighborFactor = 0.4 / neighbors.length;
      for (let k = 0; k < neighbors.length; k++) {
        addWeightedMap(mixed, smoothedMaps[neighbors[k]], neighborFactor);
      }
      let weightSum = 0;
      for (const w of mixed.values()) weightSum += w;
      if (weightSum > 1e-6 && Math.abs(weightSum - 1) > 1e-4) {
        for (const [boneIndex, w] of mixed.entries()) mixed.set(boneIndex, w / weightSum);
      }
      nextMaps[vi] = mixed;
    }
    smoothedMaps = nextMaps;
  }

  // Smoothly bridge ONLY across the narrow midline between left and right legs on wide
  // skirts/dresses (`|x| < 3.2cm` & `d > 2.8cm`), keeping leg panels locked to their leg.
  if (mhSlot === 'dress' || mhSlot === 'suit') {
    const adj = garmentAdjacency;
    let current = smoothedMaps;
    for (let pass = 0; pass < 2; pass++) {
      const next: Array<Map<number, number>> = new Array(vCount);
      for (let vi = 0; vi < vCount; vi++) {
        const d = distToBody[vi];
        const absX = Math.abs(compactPos[vi * 3]);
        const neighbors = adj[vi];
        if (d <= 0.028 || absX >= 0.032 || neighbors.length === 0) {
          next[vi] = current[vi];
          continue;
        }
        const midlineWeight = 1 - absX / 0.032;
        const alpha = Math.min(0.45, ((d - 0.028) / 0.04) * 0.45 * midlineWeight);
        const mixed = new Map<number, number>();
        addWeightedMap(mixed, current[vi], 1 - alpha);
        const nFactor = alpha / neighbors.length;
        for (let k = 0; k < neighbors.length; k++) {
          addWeightedMap(mixed, current[neighbors[k]], nFactor);
        }
        next[vi] = mixed;
      }
      current = next;
    }
    return current;
  }

  return smoothedMaps;
}

export function packCompactTop4(
  maps: ReadonlyArray<Map<number, number>>
): { idx: Uint16Array; wgt: Float32Array } {
  const count = maps.length;
  const idx = new Uint16Array(count * 4);
  const wgt = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const m = maps[i];
    if (!m || m.size === 0) {
      wgt[i * 4] = 1;
      continue;
    }
    const entries = topFourInfluences(m);
    if (entries.length === 0) {
      wgt[i * 4] = 1;
      continue;
    }
    let sum = 0;
    for (const [, w] of entries) sum += w;
    for (let k = 0; k < 4; k++) {
      const e = entries[k];
      idx[i * 4 + k] = e ? e[0] : entries[0][0];
      wgt[i * 4 + k] = e && sum > 0 ? e[1] / sum : 0;
    }
  }
  return { idx, wgt };
}

function computeSkeletonBoneMatrices(rig: HumanoidRig, out: Float32Array): void {
  updateRigTwist(rig, false);
  rig.root.updateMatrixWorld(true);
  const bones = rig.skeleton.bones;
  const inverses = rig.skeleton.boneInverses;
  const tmp = new THREE.Matrix4();
  for (let bi = 0; bi < bones.length; bi++) {
    tmp.multiplyMatrices(bones[bi].matrixWorld, inverses[bi]);
    tmp.toArray(out, bi * 16);
  }
}

function skinCompactPositions(
  bindPos: Float32Array,
  idx: Uint16Array,
  wgt: Float32Array,
  boneMats: Float32Array,
  outPos: Float32Array
): void {
  const vCount = bindPos.length / 3;
  for (let vi = 0; vi < vCount; vi++) {
    const po = vi * 3;
    const wo = vi * 4;
    const x = bindPos[po];
    const y = bindPos[po + 1];
    const z = bindPos[po + 2];
    let rx = 0;
    let ry = 0;
    let rz = 0;
    for (let k = 0; k < 4; k++) {
      const w = wgt[wo + k];
      if (w <= 1e-6) continue;
      const mo = idx[wo + k] * 16;
      rx += w * (boneMats[mo] * x + boneMats[mo + 4] * y + boneMats[mo + 8] * z + boneMats[mo + 12]);
      ry += w * (boneMats[mo + 1] * x + boneMats[mo + 5] * y + boneMats[mo + 9] * z + boneMats[mo + 13]);
      rz += w * (boneMats[mo + 2] * x + boneMats[mo + 6] * y + boneMats[mo + 10] * z + boneMats[mo + 14]);
    }
    outPos[po] = rx;
    outPos[po + 1] = ry;
    outPos[po + 2] = rz;
  }
}

function mapPosedDeltaToBind(
  idx: Uint16Array,
  wgt: Float32Array,
  vi: number,
  boneMats: Float32Array,
  dx: number,
  dy: number,
  dz: number
): [number, number, number] {
  const wo = vi * 4;
  let j00 = 0, j01 = 0, j02 = 0;
  let j10 = 0, j11 = 0, j12 = 0;
  let j20 = 0, j21 = 0, j22 = 0;
  for (let k = 0; k < 4; k++) {
    const w = wgt[wo + k];
    if (w <= 1e-6) continue;
    const mo = idx[wo + k] * 16;
    j00 += w * boneMats[mo];     j01 += w * boneMats[mo + 4]; j02 += w * boneMats[mo + 8];
    j10 += w * boneMats[mo + 1]; j11 += w * boneMats[mo + 5]; j12 += w * boneMats[mo + 9];
    j20 += w * boneMats[mo + 2]; j21 += w * boneMats[mo + 6]; j22 += w * boneMats[mo + 10];
  }
  const c00 = j11 * j22 - j12 * j21;
  const c01 = j12 * j20 - j10 * j22;
  const c02 = j10 * j21 - j11 * j20;
  const c10 = j02 * j21 - j01 * j22;
  const c11 = j00 * j22 - j02 * j20;
  const c12 = j01 * j20 - j00 * j21;
  const c20 = j01 * j12 - j02 * j11;
  const c21 = j02 * j10 - j00 * j12;
  const c22 = j00 * j11 - j01 * j10;
  const det = j00 * c00 + j01 * c01 + j02 * c02;
  if (Math.abs(det) < 0.05) return [dx, dy, dz];
  const invDet = 1 / det;
  return [
    (c00 * dx + c10 * dy + c20 * dz) * invDet,
    (c01 * dx + c11 * dy + c21 * dz) * invDet,
    (c02 * dx + c12 * dy + c22 * dz) * invDet,
  ];
}

export interface PosedClearanceBodyOverride {
  positions: Float32Array;
  triangles: Uint32Array;
  packedWeights: { idx: Uint16Array; wgt: Float32Array };
  /** Optional cached BVH topology to clone & refit instead of rebuilding from scratch. */
  templateAccel?: SurfaceAccel;
}

/**
 * Evaluates representative joint-flexion test poses (slouched neutral, max deep crouch,
 * asymmetric run contact & flight, abducted arms, and torso twist + step-up) in compact
 * space to catch LBS crease collapse & coarse triangle chord pokes at armpits, shoulders,
 * glutes, and knees, lifting affected garment vertices cleanly back in bind space.
 */
export function resolvePosedGarmentClearance(
  layers: FittedGarmentLayer[],
  support: Hm08BodySupport,
  bodyAccel: SurfaceAccel,
  rig: HumanoidRig,
  posedBodyOverride?: PosedClearanceBodyOverride
): boolean {
  const surface = support.bodySurface;
  if (!surface || surface.compactWeights.length === 0 || layers.length === 0) return false;

  const clothLayers = layers.filter(
    (l) =>
      l.weightMaps &&
      (l.mhSlot === 'top' ||
        l.mhSlot === 'bottom' ||
        l.mhSlot === 'dress' ||
        l.mhSlot === 'suit' ||
        l.mhSlot === 'underwear' ||
        l.mhSlot === 'footwear')
  );
  if (clothLayers.length === 0) return false;

  const snap = captureRigPose(rig);
  const boneCount = rig.skeleton.bones.length;
  const boneMats = new Float32Array(boneCount * 16);
  const bodyBindPos = posedBodyOverride ? posedBodyOverride.positions : surface.positions;
  const bodyTris = posedBodyOverride ? posedBodyOverride.triangles : surface.triangles;
  const bodyPacked = posedBodyOverride
    ? posedBodyOverride.packedWeights
    : packCompactTop4(surface.compactWeights);
  const layerPacked = clothLayers.map((l) => packCompactTop4(l.weightMaps!));
  const layerAdj = clothLayers.map(
    (l) => l.adjacency ?? buildAdjacency(l.compactPos.length / 3, l.compactTriangles)
  );
  const maxPushDeltas = clothLayers.map((l) => new Float32Array(l.compactPos.length));
  const layerMoved = new Uint8Array(clothLayers.length);

  // Reusable per-pose scratch buffers (zero per-pose TypedArray allocations).
  const posedBodyPos = new Float32Array(bodyBindPos.length);
  const layerBindNorms = clothLayers.map((l) =>
    computeCompactSmoothNormals(l.compactPos, l.compactTriangles)
  );
  const layerPosedPos = clothLayers.map((l) => new Float32Array(l.compactPos.length));
  const layerPosedNorms = clothLayers.map((l) => new Float32Array(l.compactPos.length));
  const hit = createClosestSurfaceHit();
  const bindGuardHit = createClosestSurfaceHit();

  // 7 canonical stress poses: starts with exact upright neutral (stride=1 full-mesh check),
  // followed by slouched arms-down, deep crouch, run phases, abducted arms, and torso twist.
  const testPoses: Array<() => void> = [
    // 1. Exact upright resting neutral pose (matches evaluateRigPose(..., 'neutral'))
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.upperArmL.rotation.set(0.04, 0, 0.16);
      rig.upperArmR.rotation.set(0.04, 0, -0.16);
      rig.forearmL.rotation.set(-0.14, 0, 0);
      rig.forearmR.rotation.set(-0.14, 0, 0);
      rig.thighL.rotation.set(0, 0, 0.02);
      rig.thighR.rotation.set(0, 0, -0.02);
    },
    // 2. Max deep crouch (thighs horizontal inside skirt/pant cones, belly folded over pelvis)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.45, 0, 0);
      rig.chest.rotation.set(0.28, 0, 0);
      rig.upperArmL.rotation.set(-0.42, 0, 0.25);
      rig.upperArmR.rotation.set(-0.42, 0, -0.25);
      rig.forearmL.rotation.set(-0.60, 0, 0);
      rig.forearmR.rotation.set(-0.60, 0, 0);
      rig.thighL.rotation.set(-1.45, 0, 0.08);
      rig.thighR.rotation.set(-1.45, 0, -0.08);
      rig.shinL.rotation.set(1.60, 0, 0);
      rig.shinR.rotation.set(1.60, 0, 0);
    },
    // 3. Run contact phase (L leg forward, R trail leg folded deep, arms cocked)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.18, -0.18, 0);
      rig.chest.rotation.set(0.08, -0.12, 0);
      rig.upperArmL.rotation.set(0.85, 0, 0.22);
      rig.upperArmR.rotation.set(-0.95, 0, -0.22);
      rig.forearmL.rotation.set(-1.35, 0, 0);
      rig.forearmR.rotation.set(-1.05, 0, 0);
      rig.thighL.rotation.set(-0.85, 0, 0.04);
      rig.thighR.rotation.set(0.72, 0, -0.04);
      rig.shinL.rotation.set(0.55, 0, 0);
      rig.shinR.rotation.set(1.85, 0, 0);
    },
    // 4. Mirrored run flight phase (R leg forward, L trail leg folded deep, opposite arm swing)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.20, 0.16, 0);
      rig.chest.rotation.set(0.10, 0.10, 0);
      rig.upperArmL.rotation.set(-0.95, 0, 0.22);
      rig.upperArmR.rotation.set(0.80, 0, -0.22);
      rig.forearmL.rotation.set(-1.10, 0, 0);
      rig.forearmR.rotation.set(-1.40, 0, 0);
      rig.thighL.rotation.set(0.55, 0, 0.04);
      rig.thighR.rotation.set(-0.95, 0, -0.04);
      rig.shinL.rotation.set(1.95, 0, 0);
      rig.shinR.rotation.set(0.45, 0, 0);
    },
    // 5. Arms abducted + elbows flexed (sleeve/armpit/shoulder-blend stress)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.upperArmL.rotation.set(-0.15, 0, 0.85);
      rig.upperArmR.rotation.set(-0.15, 0, -0.85);
      rig.forearmL.rotation.set(-0.90, 0, 0);
      rig.forearmR.rotation.set(-0.90, 0, 0);
      rig.thighL.rotation.set(-0.10, 0, 0.10);
      rig.thighR.rotation.set(0.08, 0, -0.10);
    },
    // 6. Torso twist + single-leg step-up (armpit/bust shear + deep one-sided hip flexion)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.20, 0.45, 0.06);
      rig.chest.rotation.set(0.08, 0.30, 0);
      rig.upperArmL.rotation.set(-1.15, 0, 0.55);
      rig.upperArmR.rotation.set(-0.55, 0, -0.35);
      rig.forearmL.rotation.set(-0.55, 0, 0);
      rig.forearmR.rotation.set(-0.65, 0, 0);
      rig.thighL.rotation.set(-1.35, 0, 0.08);
      rig.thighR.rotation.set(0.25, 0, -0.05);
      rig.shinL.rotation.set(1.25, 0, 0);
      rig.shinR.rotation.set(0.45, 0, 0);
    },
    // 7. Slouched tight arms-down (extreme armpit/collar/chest compression)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.12, 0, 0);
      rig.chest.rotation.set(0.08, 0, 0);
      rig.upperArmL.rotation.set(0.04, 0, 0.12);
      rig.upperArmR.rotation.set(0.04, 0, -0.12);
      rig.forearmL.rotation.set(-0.18, 0, 0);
      rig.forearmR.rotation.set(-0.18, 0, 0);
      rig.thighL.rotation.set(0, 0, 0.02);
      rig.thighR.rotation.set(0, 0, -0.02);
    },
  ];

  try {
    // Reuse existing BVH topology (clone bounds only) instead of rebuilding the tree from scratch.
    const posedBodyAccel: SurfaceAccel = posedBodyOverride
      ? posedBodyOverride.templateAccel
        ? cloneSurfaceAccelForRefit(posedBodyOverride.templateAccel)
        : buildSurfaceAccel(bodyBindPos, bodyTris, undefined, 0.025, false)
      : cloneSurfaceAccelForRefit(bodyAccel);

    for (let pi = 0; pi < testPoses.length; pi++) {
      testPoses[pi]();
      computeSkeletonBoneMatrices(rig, boneMats);
      skinCompactPositions(bodyBindPos, bodyPacked.idx, bodyPacked.wgt, boneMats, posedBodyPos);
      refitSurfaceAccel(posedBodyAccel, posedBodyPos);

      for (let li = 0; li < clothLayers.length; li++) {
        const layer = clothLayers[li];
        const minClear = CLEARANCE_BY_SLOT[layer.mhSlot] ?? 0.0044;
        const bindPos = layer.compactPos;
        const vCount = bindPos.length / 3;
        const posedPos = layerPosedPos[li];
        const posedNorms = layerPosedNorms[li];
        skinCompactPositions(bindPos, layerPacked[li].idx, layerPacked[li].wgt, boneMats, posedPos);
        computeCompactSmoothNormalsInto(posedPos, layer.compactTriangles, posedNorms);
        const outDeltas = maxPushDeltas[li];
        const isSkirtSlot = layer.mhSlot === 'dress' || layer.mhSlot === 'suit';
        const isFootSlot = layer.mhSlot === 'footwear';
        const capMm = isSkirtSlot ? 0.050 : isFootSlot ? 0.036 : 0.042;
        const vertQueryRadius = isSkirtSlot ? 0.095 : isFootSlot ? 0.055 : 0.065;
        const vertMinSigned = isSkirtSlot ? -0.085 : isFootSlot ? -0.050 : -0.058;
        const maxTangent = isSkirtSlot ? 0.038 : isFootSlot ? 0.026 : 0.028;
        const maxTangentSq = maxTangent * maxTangent;
        const maxRestDist = isSkirtSlot ? 0.22 : layer.mhSlot === 'bottom' ? 0.16 : 0.14;
        const maxRestDistSq = maxRestDist * maxRestDist;
        const packedIdx = layerPacked[li].idx;
        const packedWgt = layerPacked[li].wgt;

        const guardBindPushAgainstBody = (
          vi: number,
          dx: number,
          dy: number,
          dz: number
        ): [number, number, number] => {
          const bo = vi * 3;
          const bx = bindPos[bo], by = bindPos[bo + 1], bz = bindPos[bo + 2];
          const bNorm = layerBindNorms[li];
          const bnx = bNorm[bo], bny = bNorm[bo + 1], bnz = bNorm[bo + 2];
          if (
            !queryClosestSurfaceInto(bodyAccel, bx, by, bz, 0.055, bindGuardHit, bnx, bny, bnz)
          ) {
            return [dx, dy, dz];
          }
          const bDot = bnx * bindGuardHit.nx + bny * bindGuardHit.ny + bnz * bindGuardHit.nz;
          const oldSd =
            (bx - bindGuardHit.qx) * bindGuardHit.nx +
            (by - bindGuardHit.qy) * bindGuardHit.ny +
            (bz - bindGuardHit.qz) * bindGuardHit.nz;
          const bTanSq = Math.max(0, bindGuardHit.distSq - oldSd * oldSd);
          if (bDot < 0.20 || bTanSq > 0.025 * 0.025) return [dx, dy, dz];
          const newSd =
            oldSd + dx * bindGuardHit.nx + dy * bindGuardHit.ny + dz * bindGuardHit.nz;
          const floorSd = Math.min(oldSd, minClear * 0.65);
          if (newSd >= floorSd) return [dx, dy, dz];
          const fix = floorSd - newSd;
          return [
            dx + bindGuardHit.nx * fix,
            dy + bindGuardHit.ny * fix,
            dz + bindGuardHit.nz * fix,
          ];
        };

        const recordBindPush = (vi: number, px: number, py: number, pz: number) => {
          const rawBind = mapPosedDeltaToBind(
            packedIdx,
            packedWgt,
            vi,
            boneMats,
            px,
            py,
            pz
          );
          const [bdx, bdy, bdz] = guardBindPushAgainstBody(
            vi,
            rawBind[0],
            rawBind[1],
            rawBind[2]
          );
          const bo = vi * 3;
          const prevSq = outDeltas[bo] * outDeltas[bo] + outDeltas[bo + 1] * outDeltas[bo + 1] + outDeltas[bo + 2] * outDeltas[bo + 2];
          const newSq = bdx * bdx + bdy * bdy + bdz * bdz;
          if (newSq > prevSq) {
            const mag = Math.sqrt(newSq);
            const cap = mag > capMm ? capMm / mag : 1;
            outDeltas[bo] = bdx * cap;
            outDeltas[bo + 1] = bdy * cap;
            outDeltas[bo + 2] = bdz * cap;
            layerMoved[li] = 1;
          }
        };

        // Evaluate 100% of vertices on default upright neutral pose (pi === 0);
        // staggered stride-2 sampling across the remaining 6 stress poses.
        const vertStride = pi === 0 ? 1 : 2;
        const vertStart = pi === 0 ? 0 : (pi & 1);
        for (let vi = vertStart; vi < vCount; vi += vertStride) {
          const o = vi * 3;
          const gx = posedPos[o];
          const gy = posedPos[o + 1];
          const gz = posedPos[o + 2];
          if (
            !queryClosestSurfaceInto(
              posedBodyAccel,
              gx,
              gy,
              gz,
              vertQueryRadius,
              hit,
              posedNorms[o],
              posedNorms[o + 1],
              posedNorms[o + 2]
            )
          ) {
            continue;
          }
          const dot = posedNorms[o] * hit.nx + posedNorms[o + 1] * hit.ny + posedNorms[o + 2] * hit.nz;
          if (dot < -0.10) continue;
          const signed = (gx - hit.qx) * hit.nx + (gy - hit.qy) * hit.ny + (gz - hit.qz) * hit.nz;
          if (signed >= minClear || signed < vertMinSigned) continue;
          const tangentSq = Math.max(0, hit.distSq - signed * signed);
          if (tangentSq > maxTangentSq) continue;

          const t3 = hit.triIndex * 3;
          const ia = bodyTris[t3] * 3;
          const ib = bodyTris[t3 + 1] * 3;
          const ic = bodyTris[t3 + 2] * 3;
          const rbx = hit.b0 * bodyBindPos[ia] + hit.b1 * bodyBindPos[ib] + hit.b2 * bodyBindPos[ic];
          const rby = hit.b0 * bodyBindPos[ia + 1] + hit.b1 * bodyBindPos[ib + 1] + hit.b2 * bodyBindPos[ic + 1];
          const rbz = hit.b0 * bodyBindPos[ia + 2] + hit.b1 * bodyBindPos[ib + 2] + hit.b2 * bodyBindPos[ic + 2];
          const dxr = rbx - bindPos[o];
          const dyr = rby - bindPos[o + 1];
          const dzr = rbz - bindPos[o + 2];
          const restDistSq = dxr * dxr + dyr * dyr + dzr * dzr;
          if (restDistSq > maxRestDistSq) continue;
          if (dot < 0.20 && restDistSq > 0.085 * 0.085) continue;

          const lift = Math.min(capMm, minClear - signed);
          recordBindPush(vi, hit.nx * lift, hit.ny * lift, hit.nz * lift);
        }

        // Also check coarse triangle centroids in posed space (all on pi === 0, stride 2 thereafter)
        const cTris = layer.compactTriangles;
        const centQueryRadius = isSkirtSlot ? 0.090 : isFootSlot ? 0.050 : 0.060;
        const centMinSigned = isSkirtSlot ? -0.080 : isFootSlot ? -0.046 : -0.054;
        const triStep = pi === 0 ? 3 : 6;
        const triStart = pi === 0 ? 0 : (pi & 1) * 3;
        for (let ti = triStart; ti < cTris.length; ti += triStep) {
          const i0 = cTris[ti];
          const i1 = cTris[ti + 1];
          const i2 = cTris[ti + 2];
          const a = i0 * 3;
          const b = i1 * 3;
          const c = i2 * 3;
          const abx = posedPos[b] - posedPos[a];
          const aby = posedPos[b + 1] - posedPos[a + 1];
          const abz = posedPos[b + 2] - posedPos[a + 2];
          const bcx = posedPos[c] - posedPos[b];
          const bcy = posedPos[c + 1] - posedPos[b + 1];
          const bcz = posedPos[c + 2] - posedPos[b + 2];
          const acx = posedPos[c] - posedPos[a];
          const acy = posedPos[c + 1] - posedPos[a + 1];
          const acz = posedPos[c + 2] - posedPos[a + 2];
          const edgeSq = Math.max(
            abx * abx + aby * aby + abz * abz,
            bcx * bcx + bcy * bcy + bcz * bcz,
            acx * acx + acy * acy + acz * acz
          );
          if (edgeSq < 0.022 * 0.022) continue;

          const sx = (posedPos[a] + posedPos[b] + posedPos[c]) * (1 / 3);
          const sy = (posedPos[a + 1] + posedPos[b + 1] + posedPos[c + 1]) * (1 / 3);
          const sz = (posedPos[a + 2] + posedPos[b + 2] + posedPos[c + 2]) * (1 / 3);
          let tnx = aby * acz - abz * acy;
          let tny = abz * acx - abx * acz;
          let tnz = abx * acy - aby * acx;
          const tLenSq = tnx * tnx + tny * tny + tnz * tnz;
          if (tLenSq < 1e-16) continue;
          const invTLen = 1 / Math.sqrt(tLenSq);
          tnx *= invTLen; tny *= invTLen; tnz *= invTLen;

          if (
            !queryClosestSurfaceInto(
              posedBodyAccel,
              sx,
              sy,
              sz,
              centQueryRadius,
              hit,
              tnx,
              tny,
              tnz
            )
          ) {
            continue;
          }
          const signed = (sx - hit.qx) * hit.nx + (sy - hit.qy) * hit.ny + (sz - hit.qz) * hit.nz;
          if (signed >= minClear || signed < centMinSigned) continue;
          const tangentSq = Math.max(0, hit.distSq - signed * signed);
          if (tangentSq > maxTangentSq) continue;

          const t3 = hit.triIndex * 3;
          const ia = bodyTris[t3] * 3;
          const ib = bodyTris[t3 + 1] * 3;
          const ic = bodyTris[t3 + 2] * 3;
          const rbx = hit.b0 * bodyBindPos[ia] + hit.b1 * bodyBindPos[ib] + hit.b2 * bodyBindPos[ic];
          const rby = hit.b0 * bodyBindPos[ia + 1] + hit.b1 * bodyBindPos[ib + 1] + hit.b2 * bodyBindPos[ic + 1];
          const rbz = hit.b0 * bodyBindPos[ia + 2] + hit.b1 * bodyBindPos[ib + 2] + hit.b2 * bodyBindPos[ic + 2];
          const rcx = (bindPos[a] + bindPos[b] + bindPos[c]) * (1 / 3);
          const rcy = (bindPos[a + 1] + bindPos[b + 1] + bindPos[c + 1]) * (1 / 3);
          const rcz = (bindPos[a + 2] + bindPos[b + 2] + bindPos[c + 2]) * (1 / 3);
          const dxc = rbx - rcx;
          const dyc = rby - rcy;
          const dzc = rbz - rcz;
          const centroidRestDistSq = dxc * dxc + dyc * dyc + dzc * dzc;
          if (centroidRestDistSq > maxRestDistSq) continue;
          if (
            tnx * hit.nx + tny * hit.ny + tnz * hit.nz < 0.20 &&
            centroidRestDistSq > 0.085 * 0.085
          ) {
            continue;
          }

          const lift = Math.min(capMm, minClear - signed);
          recordBindPush(i0, hit.nx * lift, hit.ny * lift, hit.nz * lift);
          recordBindPush(i1, hit.nx * lift, hit.ny * lift, hit.nz * lift);
          recordBindPush(i2, hit.nx * lift, hit.ny * lift, hit.nz * lift);
        }

        // In default neutral pose (pi === 0), also sweep posed body vertices against the
        // garment surface so convex torso/armpit curves cannot poke between sparse cloth vertices.
        if (pi === 0 && layer.mhSlot !== 'footwear') {
          const posedGarmentAccel = buildSurfaceAccel(
            posedPos,
            cTris,
            posedNorms,
            0.032,
            true
          );
          const bDist = posedGarmentAccel.boundarySurfaceDist;
          if (bDist) {
            const gBounds = posedGarmentAccel.bvh.nodeBounds;
            const gMinX = gBounds[0] - 0.045, gMinY = gBounds[1] - 0.045, gMinZ = gBounds[2] - 0.045;
            const gMaxX = gBounds[3] + 0.045, gMaxY = gBounds[4] + 0.045, gMaxZ = gBounds[5] + 0.045;
            const bodyVertCount = posedBodyPos.length / 3;
            const posedBodyNorms = computeCompactSmoothNormals(posedBodyPos, bodyTris);
            const gHit = createClosestSurfaceHit();
            for (let bvi = 0; bvi < bodyVertCount; bvi++) {
              const bo = bvi * 3;
              const px = posedBodyPos[bo], py = posedBodyPos[bo + 1], pz = posedBodyPos[bo + 2];
              if (px < gMinX || px > gMaxX || py < gMinY || py > gMaxY || pz < gMinZ || pz > gMaxZ) {
                continue;
              }
              const bnx = posedBodyNorms[bo], bny = posedBodyNorms[bo + 1], bnz = posedBodyNorms[bo + 2];
              if (!queryClosestSurfaceInto(posedGarmentAccel, px, py, pz, 0.048, gHit, bnx, bny, bnz)) {
                continue;
              }
              if (gHit.nx * bnx + gHit.ny * bny + gHit.nz * bnz < 0.42) continue;
              const sd = (px - gHit.qx) * gHit.nx + (py - gHit.qy) * gHit.ny + (pz - gHit.qz) * gHit.nz;
              if (sd <= 0.0005 || sd > 0.045) continue;
              const tSq = Math.max(0, gHit.distSq - sd * sd);
              if (tSq > 0.016 * 0.016) continue;
              const t3 = gHit.triIndex * 3;
              const gi0 = cTris[t3], gi1 = cTris[t3 + 1], gi2 = cTris[t3 + 2];
              const sDist = gHit.b0 * bDist[gi0] + gHit.b1 * bDist[gi1] + gHit.b2 * bDist[gi2];
              if (sDist < 0.024) continue;

              // Guard: only lift if this body vertex was covered in bind pose too
              // (allow wider 7.5cm bind gap deep inside baggy jackets/polos vs 4.2cm near openings).
              const brx =
                gHit.b0 * bindPos[gi0 * 3] + gHit.b1 * bindPos[gi1 * 3] + gHit.b2 * bindPos[gi2 * 3];
              const bry =
                gHit.b0 * bindPos[gi0 * 3 + 1] +
                gHit.b1 * bindPos[gi1 * 3 + 1] +
                gHit.b2 * bindPos[gi2 * 3 + 1];
              const brz =
                gHit.b0 * bindPos[gi0 * 3 + 2] +
                gHit.b1 * bindPos[gi1 * 3 + 2] +
                gHit.b2 * bindPos[gi2 * 3 + 2];
              const bindGapSq =
                (bodyBindPos[bo] - brx) ** 2 +
                (bodyBindPos[bo + 1] - bry) ** 2 +
                (bodyBindPos[bo + 2] - brz) ** 2;
              const maxBindGap = sDist >= 0.055 ? 0.055 : 0.038;
              if (bindGapSq > maxBindGap * maxBindGap) continue;

              const lift = Math.min(capMm, minClear + sd);
              recordBindPush(gi0, gHit.nx * lift, gHit.ny * lift, gHit.nz * lift);
              recordBindPush(gi1, gHit.nx * lift, gHit.ny * lift, gHit.nz * lift);
              recordBindPush(gi2, gHit.nx * lift, gHit.ny * lift, gHit.nz * lift);
            }
          }
        }
      }
    }
  } finally {
    restoreRigPose(rig, snap);
  }

  let anyLayerMoved = false;
  for (let li = 0; li < clothLayers.length; li++) {
    if (!layerMoved[li]) continue;
    anyLayerMoved = true;
    const layer = clothLayers[li];
    smoothPushOffsets(maxPushDeltas[li], layerAdj[li], 2, 0.28);
    const snapshotBeforePosedPush = layer.compactPos.slice();
    for (let i = 0; i < layer.compactPos.length; i++) {
      layer.compactPos[i] += maxPushDeltas[li][i];
    }
    restoreFlippedTriangleVertices(layer.compactPos, layer.compactTriangles, snapshotBeforePosedPush);
    resolveGarmentBodyClearance(layer.compactPos, layer.compactTriangles, layer.mhSlot, bodyAccel, true);
  }

  // Targeted residual neutral-pose touchup strictly for deep interior high-alignment
  // armpit/torso regions so smoothing attenuation never leaves interior pokes.
  try {
    testPoses[0]();
    computeSkeletonBoneMatrices(rig, boneMats);
    skinCompactPositions(bodyBindPos, bodyPacked.idx, bodyPacked.wgt, boneMats, posedBodyPos);
    const posedBodyNormsResid = computeCompactSmoothNormals(posedBodyPos, bodyTris);
    const residHit = createClosestSurfaceHit();
    for (let li = 0; li < clothLayers.length; li++) {
      const layer = clothLayers[li];
      if (layer.mhSlot === 'footwear') continue;
      const bindPos = layer.compactPos;
      const cTris = layer.compactTriangles;
      const posedPos = layerPosedPos[li];
      const posedNorms = layerPosedNorms[li];
      skinCompactPositions(bindPos, layerPacked[li].idx, layerPacked[li].wgt, boneMats, posedPos);
      computeCompactSmoothNormalsInto(posedPos, cTris, posedNorms);
      const accel = buildSurfaceAccel(posedPos, cTris, posedNorms, 0.032, true);
      const bDist = accel.boundarySurfaceDist;
      if (!bDist) continue;
      const minClear = CLEARANCE_BY_SLOT[layer.mhSlot] ?? 0.0044;
      const capMm = layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.042 : 0.036;
      const gBounds = accel.bvh.nodeBounds;
      const gMinX = gBounds[0] - 0.042, gMinY = gBounds[1] - 0.042, gMinZ = gBounds[2] - 0.042;
      const gMaxX = gBounds[3] + 0.042, gMaxY = gBounds[4] + 0.042, gMaxZ = gBounds[5] + 0.042;
      const residDeltas = new Float32Array(bindPos.length);
      let residMoved = false;
      const packedIdx = layerPacked[li].idx;
      const packedWgt = layerPacked[li].wgt;
      for (let bvi = 0; bvi < posedBodyPos.length / 3; bvi++) {
        const bo = bvi * 3;
        const px = posedBodyPos[bo], py = posedBodyPos[bo + 1], pz = posedBodyPos[bo + 2];
        if (px < gMinX || px > gMaxX || py < gMinY || py > gMaxY || pz < gMinZ || pz > gMaxZ) continue;
        const bnx = posedBodyNormsResid[bo], bny = posedBodyNormsResid[bo + 1], bnz = posedBodyNormsResid[bo + 2];
        if (!queryClosestSurfaceInto(accel, px, py, pz, 0.040, residHit, bnx, bny, bnz)) continue;
        if (residHit.nx * bnx + residHit.ny * bny + residHit.nz * bnz < 0.65) continue;
        const sd = (px - residHit.qx) * residHit.nx + (py - residHit.qy) * residHit.ny + (pz - residHit.qz) * residHit.nz;
        if (sd <= 0.001 || sd > 0.036) continue;
        const tSq = Math.max(0, residHit.distSq - sd * sd);
        if (tSq > 0.012 * 0.012) continue;
        const t3 = residHit.triIndex * 3;
        const gi0 = cTris[t3], gi1 = cTris[t3 + 1], gi2 = cTris[t3 + 2];
        const sDist = residHit.b0 * bDist[gi0] + residHit.b1 * bDist[gi1] + residHit.b2 * bDist[gi2];
        if (sDist < 0.065) continue;
        const brx = residHit.b0 * bindPos[gi0 * 3] + residHit.b1 * bindPos[gi1 * 3] + residHit.b2 * bindPos[gi2 * 3];
        const bry = residHit.b0 * bindPos[gi0 * 3 + 1] + residHit.b1 * bindPos[gi1 * 3 + 1] + residHit.b2 * bindPos[gi2 * 3 + 1];
        const brz = residHit.b0 * bindPos[gi0 * 3 + 2] + residHit.b1 * bindPos[gi1 * 3 + 2] + residHit.b2 * bindPos[gi2 * 3 + 2];
        const bindGapSq = (bodyBindPos[bo] - brx) ** 2 + (bodyBindPos[bo + 1] - bry) ** 2 + (bodyBindPos[bo + 2] - brz) ** 2;
        if (bindGapSq > 0.048 * 0.048) continue;
        const lift = Math.min(capMm, minClear + sd);
        for (const gi of [gi0, gi1, gi2]) {
          const rawBind = mapPosedDeltaToBind(packedIdx, packedWgt, gi, boneMats, residHit.nx * lift, residHit.ny * lift, residHit.nz * lift);
          let bdx = rawBind[0], bdy = rawBind[1], bdz = rawBind[2];
          const gOff = gi * 3;
          const bx = bindPos[gOff], by = bindPos[gOff + 1], bz = bindPos[gOff + 2];
          const bNorm = layerBindNorms[li];
          if (queryClosestSurfaceInto(bodyAccel, bx, by, bz, 0.055, bindGuardHit, bNorm[gOff], bNorm[gOff + 1], bNorm[gOff + 2])) {
            const bDot = bNorm[gOff] * bindGuardHit.nx + bNorm[gOff + 1] * bindGuardHit.ny + bNorm[gOff + 2] * bindGuardHit.nz;
            const oldSd = (bx - bindGuardHit.qx) * bindGuardHit.nx + (by - bindGuardHit.qy) * bindGuardHit.ny + (bz - bindGuardHit.qz) * bindGuardHit.nz;
            if (bDot >= 0.20 && Math.max(0, bindGuardHit.distSq - oldSd * oldSd) <= 0.025 * 0.025) {
              const newSd = oldSd + bdx * bindGuardHit.nx + bdy * bindGuardHit.ny + bdz * bindGuardHit.nz;
              const floorSd = Math.min(oldSd, minClear * 0.65);
              if (newSd < floorSd) {
                const fix = floorSd - newSd;
                bdx += bindGuardHit.nx * fix;
                bdy += bindGuardHit.ny * fix;
                bdz += bindGuardHit.nz * fix;
              }
            }
          }
          const prevSq = residDeltas[gOff] ** 2 + residDeltas[gOff + 1] ** 2 + residDeltas[gOff + 2] ** 2;
          const newSq = bdx * bdx + bdy * bdy + bdz * bdz;
          if (newSq > prevSq) {
            const mag = Math.sqrt(newSq);
            const cap = mag > capMm ? capMm / mag : 1;
            residDeltas[gOff] = bdx * cap;
            residDeltas[gOff + 1] = bdy * cap;
            residDeltas[gOff + 2] = bdz * cap;
            residMoved = true;
          }
        }
      }
      if (residMoved) {
        anyLayerMoved = true;
        smoothPushOffsets(residDeltas, layerAdj[li], 1, 0.22);
        const snapResid = bindPos.slice();
        for (let i = 0; i < bindPos.length; i++) bindPos[i] += residDeltas[i];
        restoreFlippedTriangleVertices(bindPos, cTris, snapResid);
        resolveGarmentBodyClearance(bindPos, cTris, layer.mhSlot, bodyAccel, true, layerAdj[li]);
      }
    }
  } finally {
    restoreRigPose(rig, snap);
  }
  return anyLayerMoved;
}

/**
 * Combines explicit `.mhclo` `delete_verts` with conservative interior-only occlusion
 * for opaque garments lacking explicit `delete_verts`, preventing hidden double-skin
 * poke-through while keeping collars, cuffs, necklines, and open hems 100% intact.
 */
export function computeConservativeGarmentOcclusion(
  layers: ReadonlyArray<FittedGarmentLayer>,
  support: Hm08BodySupport,
  totalGlobalVertices: number,
  options?: {
    existingAccelsByMeshId?: Map<string, SurfaceAccel>;
    boundaryDistCache?: Map<string, Float32Array>;
  }
): Uint8Array | null {
  const deleted = new Uint8Array(totalGlobalVertices);
  let hasAny = false;

  // Explicit `delete_verts` of occludable opaque layers are validated per-vertex below
  // against actual fitted-fabric coverage; other layers keep the unconditional mask.
  for (const layer of layers) {
    if (layer.canOccludeBody && layer.isOpaque) continue;
    const dv = layer.binding.deleteVerts;
    for (let i = 0; i < dv.length; i++) {
      const gi = dv[i];
      if (gi >= 0 && gi < totalGlobalVertices) {
        deleted[gi] = 1;
        hasAny = true;
      }
    }
  }

  const bodySurface = support.bodySurface;
  if (!bodySurface) {
    return hasAny ? deleted : null;
  }

  const bodyCompactNormals =
    bodySurface.normals ?? computeCompactSmoothNormals(bodySurface.positions, bodySurface.triangles);
  bodySurface.normals = bodyCompactNormals;
  const bodyPos = bodySurface.positions;
  const g2c = support.globalToCompact;

  const hit = createClosestSurfaceHit();
  const existingAccels = options?.existingAccelsByMeshId;
  const boundaryCache = options?.boundaryDistCache;
  for (const layer of layers) {
    if (!layer.canOccludeBody || !layer.isOpaque) continue;

    let gAccel = existingAccels?.get(layer.meshId);
    if (gAccel && gAccel.triangles.length === layer.compactTriangles.length) {
      if (gAccel.positions !== layer.compactPos) {
        refitSurfaceAccel(gAccel, layer.compactPos);
      }
    } else {
      gAccel = buildSurfaceAccel(layer.compactPos, layer.compactTriangles, undefined, 0.035, false);
    }
    if (gAccel.bvh.nodeCount === 0) continue;
    const gTris = gAccel.triangles;
    const cacheKey = `${layer.meshId}|v${layer.compactPos.length / 3}|t${layer.compactTriangles.length / 3}`;
    let bSurfDist = gAccel.boundarySurfaceDist ?? boundaryCache?.get(cacheKey);
    if (!bSurfDist) {
      bSurfDist = detectBoundaryVertices(layer.compactPos, layer.compactTriangles).boundarySurfaceDist;
      boundaryCache?.set(cacheKey, bSurfDist);
    }

    const explicitMask = new Uint8Array(totalGlobalVertices);
    const dv = layer.binding.deleteVerts;
    for (let i = 0; i < dv.length; i++) {
      const gi = dv[i];
      if (gi >= 0 && gi < totalGlobalVertices) explicitMask[gi] = 1;
    }

    // Enclosed tubular garments & chunky boots can drape 4-7.5cm off limbs/feet,
    // while loose open dresses/skirts only occlude tight body contact areas.
    const isFootwearSlot = layer.mhSlot === 'footwear';
    const maxCoverRadius =
      layer.mhSlot === 'dress' ? 0.090 : isFootwearSlot ? 0.078 : 0.056;
    const maxInnerDepth =
      layer.mhSlot === 'dress' ? -0.060 : isFootwearSlot ? -0.075 : -0.054;
    const gBounds = gAccel.bvh.nodeBounds;
    const gMinX = gBounds[0] - maxCoverRadius;
    const gMinY = gBounds[1] - maxCoverRadius;
    const gMinZ = gBounds[2] - maxCoverRadius;
    const gMaxX = gBounds[3] + maxCoverRadius;
    const gMaxY = gBounds[4] + maxCoverRadius;
    const gMaxZ = gBounds[5] + maxCoverRadius;
    const dressLike = layer.mhSlot === 'dress' || layer.mhSlot === 'suit';

    for (let gi = 0; gi < totalGlobalVertices && gi < g2c.length; gi++) {
      if (deleted[gi]) continue;
      const ci = g2c[gi];
      if (ci < 0 || ci * 3 + 2 >= bodyPos.length || ci * 3 + 2 >= bodyCompactNormals.length) {
        continue;
      }

      const co = ci * 3;
      const px = bodyPos[co];
      const py = bodyPos[co + 1];
      const pz = bodyPos[co + 2];
      // Fast root AABB culling skips 70-90% of body vertices outside this garment's bounds.
      if (px < gMinX || px > gMaxX || py < gMinY || py > gMaxY || pz < gMinZ || pz > gMaxZ) {
        continue;
      }

      const bnx = bodyCompactNormals[co];
      const bny = bodyCompactNormals[co + 1];
      const bnz = bodyCompactNormals[co + 2];

      if (
        !queryClosestSurfaceInto(
          gAccel,
          px,
          py,
          pz,
          maxCoverRadius,
          hit,
          bnx,
          bny,
          bnz
        )
      ) {
        continue;
      }

      const isExplicit = explicitMask[gi] === 1;
      const orientDot = bnx * hit.nx + bny * hit.ny + bnz * hit.nz;
      const signedBodyToCloth =
        (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;

      let surfDist = 1.0;
      if (bSurfDist) {
        const t3 = hit.triIndex * 3;
        const ia = gTris[t3];
        const ib = gTris[t3 + 1];
        const ic = gTris[t3 + 2];
        surfDist = hit.b0 * bSurfDist[ia] + hit.b1 * bSurfDist[ib] + hit.b2 * bSurfDist[ic];
        const minSurfDist = isExplicit
          ? isFootwearSlot
            ? 0.001
            : 0.003
          : isFootwearSlot
            ? 0.012
            : dressLike
              ? 0.034
              : layer.mhSlot === 'bottom'
                ? 0.030
                : 0.048;
        if (surfDist < minSurfDist) continue;
      } else if (!isExplicit) {
        continue;
      }

      const isDeepInterior = surfDist >= 0.085;
      if (!isExplicit) {
        const minDot = isFootwearSlot ? 0.30 : isDeepInterior && layer.mhSlot !== 'dress' ? 0.35 : 0.50;
        const maxOut = isDeepInterior && layer.mhSlot !== 'dress' ? 0.0035 : 0.0012;
        if (orientDot < minDot) continue;
        if (signedBodyToCloth > maxOut || signedBodyToCloth < maxInnerDepth) continue;
      }

      const tangentDistSq = Math.max(0, hit.distSq - signedBodyToCloth * signedBodyToCloth);
      const maxTangentMm = isExplicit
        ? isFootwearSlot
          ? 0.060
          : 0.036
        : isFootwearSlot
          ? 0.022
          : isDeepInterior && layer.mhSlot !== 'dress'
            ? 0.018
            : dressLike || layer.mhSlot === 'bottom'
              ? 0.014
              : 0.008;
      if (tangentDistSq > maxTangentMm * maxTangentMm) continue;

      deleted[gi] = 1;
      hasAny = true;
    }
  }

  return hasAny ? deleted : null;
}

export function buildBodySurfaceAccel(surface: Hm08BodySurface): SurfaceAccel {
  const normals =
    surface.normals ?? computeCompactSmoothNormals(surface.positions, surface.triangles);
  surface.normals = normals;
  const cellSize = surface.triangles.length / 3 > 40000 ? 0.014 : 0.03;
  return buildSurfaceAccel(surface.positions, surface.triangles, normals, cellSize);
}

function subdivideGarmentOnce(
  obj: ParsedObjMesh,
  compactPos: Float32Array,
  weightMaps: ReadonlyArray<Map<number, number>>,
  shouldSubdivide?: (a: number, b: number, c: number) => boolean
): { obj: ParsedObjMesh; compactPos: Float32Array; weightMaps: Array<Map<number, number>> } {
  const cTris = obj.compactTriangles;
  const rIdx = obj.indices;
  const r2c = obj.renderToCompact;
  const oldUvs = obj.uvs;

  const cEdgeMid = new Map<number, number>();
  const newCPos: number[] = Array.from(compactPos);
  const newMaps: Array<Map<number, number>> = [...weightMaps];
  const baseCompactCount = obj.baseCompactVertexCount ?? obj.compactVertexCount;
  const parentPairs: number[] = obj.midpointParents ? Array.from(obj.midpointParents) : [];

  const getCompactMid = (a: number, b: number): number => {
    if (a === b) return a;
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * 262144 + hi;
    const existing = cEdgeMid.get(key);
    if (existing !== undefined) return existing;

    const idx = newCPos.length / 3;
    newCPos.push(
      0.5 * (compactPos[a * 3] + compactPos[b * 3]),
      0.5 * (compactPos[a * 3 + 1] + compactPos[b * 3 + 1]),
      0.5 * (compactPos[a * 3 + 2] + compactPos[b * 3 + 2])
    );
    const merged = new Map<number, number>();
    addWeightedMap(merged, weightMaps[a], 0.5);
    addWeightedMap(merged, weightMaps[b], 0.5);
    newMaps.push(merged);
    parentPairs.push(a, b);
    cEdgeMid.set(key, idx);
    return idx;
  };

  const rEdgeMid = new Map<number, number>();
  const newUvs: number[] = Array.from(oldUvs);
  const newR2c: number[] = Array.from(r2c);

  const getRenderMid = (ra: number, rb: number): number => {
    if (ra === rb) return ra;
    const lo = ra < rb ? ra : rb;
    const hi = ra < rb ? rb : ra;
    const key = lo * 262144 + hi;
    const existing = rEdgeMid.get(key);
    if (existing !== undefined) return existing;

    const ri = newUvs.length / 2;
    newUvs.push(
      0.5 * (oldUvs[ra * 2] + oldUvs[rb * 2]),
      0.5 * (oldUvs[ra * 2 + 1] + oldUvs[rb * 2 + 1])
    );
    newR2c.push(getCompactMid(r2c[ra], r2c[rb]));
    rEdgeMid.set(key, ri);
    return ri;
  };

  const newCTris = new Uint32Array(cTris.length * 4);
  let compactOutCount = 0;
  for (let i = 0, outI = 0; i < cTris.length; i += 3) {
    const a = cTris[i];
    const b = cTris[i + 1];
    const c = cTris[i + 2];
    if (shouldSubdivide && !shouldSubdivide(a, b, c)) {
      newCTris[outI++] = a;
      newCTris[outI++] = b;
      newCTris[outI++] = c;
      compactOutCount = outI;
      continue;
    }
    const ab = getCompactMid(a, b);
    const bc = getCompactMid(b, c);
    const ca = getCompactMid(c, a);
    newCTris[outI++] = a;
    newCTris[outI++] = ab;
    newCTris[outI++] = ca;
    newCTris[outI++] = ab;
    newCTris[outI++] = b;
    newCTris[outI++] = bc;
    newCTris[outI++] = ca;
    newCTris[outI++] = bc;
    newCTris[outI++] = c;
    newCTris[outI++] = ab;
    newCTris[outI++] = bc;
    newCTris[outI++] = ca;
    compactOutCount = outI;
  }
  const finalCTris = compactOutCount === newCTris.length ? newCTris : newCTris.slice(0, compactOutCount);

  const newRIdx = new Uint32Array(rIdx.length * 4);
  let renderOutCount = 0;
  for (let i = 0, outI = 0; i < rIdx.length; i += 3) {
    const ra = rIdx[i];
    const rb = rIdx[i + 1];
    const rc = rIdx[i + 2];
    if (shouldSubdivide && !shouldSubdivide(r2c[ra], r2c[rb], r2c[rc])) {
      newRIdx[outI++] = ra;
      newRIdx[outI++] = rb;
      newRIdx[outI++] = rc;
      renderOutCount = outI;
      continue;
    }
    const rab = getRenderMid(ra, rb);
    const rbc = getRenderMid(rb, rc);
    const rca = getRenderMid(rc, ra);
    newRIdx[outI++] = ra;
    newRIdx[outI++] = rab;
    newRIdx[outI++] = rca;
    newRIdx[outI++] = rab;
    newRIdx[outI++] = rb;
    newRIdx[outI++] = rbc;
    newRIdx[outI++] = rca;
    newRIdx[outI++] = rbc;
    newRIdx[outI++] = rc;
    newRIdx[outI++] = rab;
    newRIdx[outI++] = rbc;
    newRIdx[outI++] = rca;
    renderOutCount = outI;
  }
  const finalRIdx = renderOutCount === newRIdx.length ? newRIdx : newRIdx.slice(0, renderOutCount);

  const nextPos = new Float32Array(newCPos);
  return {
    compactPos: nextPos,
    weightMaps: newMaps,
    obj: {
      compactVertexCount: nextPos.length / 3,
      compactBasePositions: nextPos,
      compactTriangles: finalCTris,
      renderVertexCount: newR2c.length,
      renderToCompact: new Int32Array(newR2c),
      uvs: new Float32Array(newUvs),
      indices: finalRIdx,
      baseCompactVertexCount: baseCompactCount,
      midpointParents: new Int32Array(parentPairs),
    },
  };
}

/**
 * Propagates unrefined garment compact positions (or relative deltas) through
 * recorded midpoint refinement parents in linear O(V) time.
 */
export function expandGarmentCompactWithMidpoints(
  baseCompact: Float32Array,
  midpointParents?: Int32Array
): Float32Array {
  if (!midpointParents || midpointParents.length === 0) return baseCompact;
  const baseCount = baseCompact.length / 3;
  const midCount = midpointParents.length / 2;
  const out = new Float32Array((baseCount + midCount) * 3);
  out.set(baseCompact);
  for (let k = 0; k < midCount; k++) {
    const a = midpointParents[k * 2] * 3;
    const b = midpointParents[k * 2 + 1] * 3;
    const dst = (baseCount + k) * 3;
    out[dst] = 0.5 * (out[a] + out[b]);
    out[dst + 1] = 0.5 * (out[a + 1] + out[b + 1]);
    out[dst + 2] = 0.5 * (out[a + 2] + out[b + 2]);
  }
  return out;
}

/**
 * Refines coarse garment meshes (`< 6,000` tris) by one midpoint subdivision pass while
 * preserving UVs cleanly, so blend zones (shoulder, hip crease, bust) can follow the body's
 * smooth skin-weight gradient and clearance chords never cut through curved L1 skin.
 * Very coarse meshes (`< 550` tris) get a second pass.
 */
export function refineCoarseGarmentMesh(
  obj: ParsedObjMesh,
  compactPos: Float32Array,
  mhcloMaps: Array<Map<number, number>>,
  mhSlot: MhPackSlotId
): { obj: ParsedObjMesh; compactPos: Float32Array; mhcloMaps: Array<Map<number, number>> } {
  if (
    mhSlot !== 'top' &&
    mhSlot !== 'bottom' &&
    mhSlot !== 'dress' &&
    mhSlot !== 'suit' &&
    mhSlot !== 'underwear'
  ) {
    return { obj, compactPos, mhcloMaps };
  }

  const passes =
    obj.compactTriangles.length / 3 < 550
      ? 2
      : obj.compactTriangles.length / 3 < 6000
        ? 1
        : 0;
  let curObj = obj;
  let curPos = compactPos;
  let curMaps = mhcloMaps;
  for (let p = 0; p < passes; p++) {
    const next = subdivideGarmentOnce(curObj, curPos, curMaps);
    curObj = next.obj;
    curPos = next.compactPos;
    curMaps = next.weightMaps;
  }

  return { obj: curObj, compactPos: curPos, mhcloMaps: curMaps };
}
