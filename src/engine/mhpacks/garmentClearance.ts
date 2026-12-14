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
 * Computes welded smooth unit vertex normals directly on a compact indexed triangle mesh.
 */
export function computeCompactSmoothNormals(
  positions: Float32Array,
  triangles: Uint32Array
): Float32Array {
  const vCount = positions.length / 3;
  const normals = new Float32Array(vCount * 3);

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

    normals[a] += nx;
    normals[a + 1] += ny;
    normals[a + 2] += nz;
    normals[b] += nx;
    normals[b + 1] += ny;
    normals[b + 2] += nz;
    normals[c] += nx;
    normals[c + 1] += ny;
    normals[c + 2] += nz;
  }

  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const x = normals[o];
    const y = normals[o + 1];
    const z = normals[o + 2];
    const len = Math.hypot(x, y, z);
    if (len > 1e-8) {
      normals[o] = x / len;
      normals[o + 1] = y / len;
      normals[o + 2] = z / len;
    } else {
      normals[o + 1] = 1;
    }
  }

  return normals;
}

function detectBoundaryVertices(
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
    boundarySurfaceDist[vi] = groupDist[posGroup[vi]];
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
 * Updates an accel in place for new vertex positions on the same triangle topology (e.g. the
 * body skinned into a test pose): recomputes normals, triangle boxes and BVH node boxes
 * bottom-up. Queries stay exact; only tree quality degrades slightly for large deformations.
 */
export function refitSurfaceAccel(accel: SurfaceAccel, positions: Float32Array): void {
  const { triangles, triBounds, bvh } = accel;
  accel.positions = positions;
  accel.normals = computeCompactSmoothNormals(positions, triangles);
  const triCount = triangles.length / 3;
  for (let ti = 0; ti < triCount; ti++) {
    const a = triangles[ti * 3] * 3;
    const b = triangles[ti * 3 + 1] * 3;
    const c = triangles[ti * 3 + 2] * 3;
    const o = ti * 6;
    for (let k = 0; k < 3; k++) {
      const va = positions[a + k];
      const vb = positions[b + k];
      const vc = positions[c + k];
      triBounds[o + k] = Math.min(va, vb, vc);
      triBounds[o + 3 + k] = Math.max(va, vb, vc);
    }
  }
  const { nodeBounds, nodeData, nodeCount, order } = bvh;
  // Depth-first layout: every child has a larger index than its parent.
  for (let n = nodeCount - 1; n >= 0; n--) {
    const bo = n * 6;
    const count = nodeData[n * 2 + 1];
    let mnx = Infinity, mny = Infinity, mnz = Infinity;
    let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    if (count > 0) {
      const first = nodeData[n * 2];
      for (let i = first; i < first + count; i++) {
        const o = order[i] * 6;
        if (triBounds[o] < mnx) mnx = triBounds[o];
        if (triBounds[o + 1] < mny) mny = triBounds[o + 1];
        if (triBounds[o + 2] < mnz) mnz = triBounds[o + 2];
        if (triBounds[o + 3] > mxx) mxx = triBounds[o + 3];
        if (triBounds[o + 4] > mxy) mxy = triBounds[o + 4];
        if (triBounds[o + 5] > mxz) mxz = triBounds[o + 5];
      }
    } else {
      const l = (n + 1) * 6;
      const r = nodeData[n * 2] * 6;
      mnx = Math.min(nodeBounds[l], nodeBounds[r]);
      mny = Math.min(nodeBounds[l + 1], nodeBounds[r + 1]);
      mnz = Math.min(nodeBounds[l + 2], nodeBounds[r + 2]);
      mxx = Math.max(nodeBounds[l + 3], nodeBounds[r + 3]);
      mxy = Math.max(nodeBounds[l + 4], nodeBounds[r + 4]);
      mxz = Math.max(nodeBounds[l + 5], nodeBounds[r + 5]);
    }
    nodeBounds[bo] = mnx;
    nodeBounds[bo + 1] = mny;
    nodeBounds[bo + 2] = mnz;
    nodeBounds[bo + 3] = mxx;
    nodeBounds[bo + 4] = mxy;
    nodeBounds[bo + 5] = mxz;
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
const ALIGNED_FLOOR_SQ = 0.038 * 0.038;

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
  const { positions, normals, triangles, triBounds, bvh } = accel;
  if (bvh.nodeCount === 0) return null;
  const { nodeBounds, nodeData, order } = bvh;
  const hasPref = prefNx !== undefined && prefNy !== undefined && prefNz !== undefined;
  const maxRadiusSq = maxRadiusMeters * maxRadiusMeters;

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

  // Squared distance below which a primitive may still change the result. Aligned hits
  // beyond max(ALIGNED_FLOOR_SQ, 9 * bestDistSq) can never be selected, and that cap only
  // shrinks as the search proceeds, so pruning against it is exact.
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
      // Interior: visit the nearer child first (pushed last).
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

      const ia = triangles[ti * 3] * 3;
      const ib = triangles[ti * 3 + 1] * 3;
      const ic = triangles[ti * 3 + 2] * 3;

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
    bestAlignedDistSq <= Math.max(ALIGNED_FLOOR_SQ, bestDistSq * 9);
  const chosenTri = useAligned ? bestAlignedTri : bestTri;
  if (chosenTri < 0) return null;

  const chosenDistSq = useAligned ? bestAlignedDistSq : bestDistSq;
  const qx = useAligned ? aqx : bqx;
  const qy = useAligned ? aqy : bqy;
  const qz = useAligned ? aqz : bqz;
  const b0 = useAligned ? ab0 : bb0;
  const b1 = useAligned ? ab1 : bb1;
  const b2 = useAligned ? ab2 : bb2;

  const ia = triangles[chosenTri * 3] * 3;
  const ib = triangles[chosenTri * 3 + 1] * 3;
  const ic = triangles[chosenTri * 3 + 2] * 3;
  let nx = b0 * normals[ia] + b1 * normals[ib] + b2 * normals[ic];
  let ny = b0 * normals[ia + 1] + b1 * normals[ib + 1] + b2 * normals[ic + 1];
  let nz = b0 * normals[ia + 2] + b1 * normals[ib + 2] + b2 * normals[ic + 2];
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen > 1e-7) {
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
  } else {
    ny = 1;
  }

  return {
    triIndex: chosenTri,
    distSq: chosenDistSq,
    qx,
    qy,
    qz,
    nx,
    ny,
    nz,
    b0,
    b1,
    b2,
  };
}

function buildAdjacency(vertexCount: number, triangles: Uint32Array): Int32Array[] {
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
  // mesh is flip-free against the snapshot (worst case converges to the snapshot).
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
    const offset = vi * 3;
    positions[offset] = snapshotPositions[offset];
    positions[offset + 1] = snapshotPositions[offset + 1];
    positions[offset + 2] = snapshotPositions[offset + 2];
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
  isFootwear = false
): void {
  const snapshotBeforeClearance = compactPos.slice();
  const vCount = compactPos.length / 3;
  const gNorms = computeCompactSmoothNormals(compactPos, compactTriangles);
  const stamps = new Int32Array(refAccel.triangles.length / 3);
  const token = { value: 0 };
  const neighbors = adj ?? buildAdjacency(vCount, compactTriangles);
  const pushDelta = new Float32Array(compactPos.length);

  // Pass A: Direct vertex clearance against reference surface triangles.
  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const px = compactPos[o];
    const py = compactPos[o + 1];
    const pz = compactPos[o + 2];

    const hit = queryClosestSurface(
      refAccel,
      px,
      py,
      pz,
      maxProximity,
      stamps,
      token,
      gNorms[o],
      gNorms[o + 1],
      gNorms[o + 2]
    );
    if (!hit) continue;

    // Avoid pushing shoe sole bottoms downward into the floor.
    if (isFootwear && hit.qy < 0.02 && hit.ny < -0.5) continue;

    // Inner linings / turned-under hems facing opposite to the body normal use a
    // smaller inner threshold so they don't blow out through outer cloth faces.
    // Ignore deep negative points on opposite-facing walls to prevent chest->spine snapping.
    const normalDot =
      gNorms[o] * hit.nx + gNorms[o + 1] * hit.ny + gNorms[o + 2] * hit.nz;
    const targetGap = normalDot < -0.45 ? Math.min(minClearance, 0.0014) : minClearance;
    const signedDist =
      (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
    if (signedDist < -0.015 && normalDot < -0.25) continue;

    if (signedDist < targetGap && signedDist > -maxProximity) {
      const lift = targetGap - signedDist;
      pushDelta[o] = hit.nx * lift;
      pushDelta[o + 1] = hit.ny * lift;
      pushDelta[o + 2] = hit.nz * lift;
    }
  }

  smoothPushOffsets(pushDelta, neighbors, 2, 0.35);
  for (let i = 0; i < compactPos.length; i++) {
    compactPos[i] += pushDelta[i];
  }

  // Pass B: Coarse triangle chord lift — checks centroid and edge midpoints ONLY on
  // triangles with edge length >= 1.4cm so sparse polygons cannot chord across body curves.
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
  const vertMaxLift = new Float32Array(vCount);
  const vertLiftVec = new Float32Array(compactPos.length);

  for (let pass = 0; pass < 2; pass++) {
    vertMaxLift.fill(0);
    vertLiftVec.fill(0);

    for (let ti = 0; ti < compactTriangles.length; ti += 3) {
      const i0 = compactTriangles[ti];
      const i1 = compactTriangles[ti + 1];
      const i2 = compactTriangles[ti + 2];
      const a = i0 * 3;
      const b = i1 * 3;
      const c = i2 * 3;

      const abx = compactPos[b] - compactPos[a];
      const aby = compactPos[b + 1] - compactPos[a + 1];
      const abz = compactPos[b + 2] - compactPos[a + 2];
      const bcx = compactPos[c] - compactPos[b];
      const bcy = compactPos[c + 1] - compactPos[b + 1];
      const bcz = compactPos[c + 2] - compactPos[b + 2];
      const cax = compactPos[a] - compactPos[c];
      const cay = compactPos[a + 1] - compactPos[c + 1];
      const caz = compactPos[a + 2] - compactPos[c + 2];

      const maxEdgeSq = Math.max(
        abx * abx + aby * aby + abz * abz,
        bcx * bcx + bcy * bcy + bcz * bcz,
        cax * cax + cay * cay + caz * caz
      );
      if (maxEdgeSq < 0.010 * 0.010) continue;

      const sampleCount = maxEdgeSq >= 0.036 * 0.036 ? 7 : maxEdgeSq >= 0.020 * 0.020 ? 4 : 1;
      const acx = -cax;
      const acy = -cay;
      const acz = -caz;
      let tnx = aby * acz - abz * acy;
      let tny = abz * acx - abx * acz;
      let tnz = abx * acy - aby * acx;
      const tLen = Math.hypot(tnx, tny, tnz);
      if (tLen < 1e-8) continue;
      tnx /= tLen;
      tny /= tLen;
      tnz /= tLen;

      for (let si = 0; si < sampleCount; si++) {
        const [u, v, w] = chordSamples7[si];
        const sx = u * compactPos[a] + v * compactPos[b] + w * compactPos[c];
        const sy = u * compactPos[a + 1] + v * compactPos[b + 1] + w * compactPos[c + 1];
        const sz = u * compactPos[a + 2] + v * compactPos[b + 2] + w * compactPos[c + 2];

        const hit = queryClosestSurface(
          refAccel,
          sx,
          sy,
          sz,
          chordProximity,
          stamps,
          token,
          tnx,
          tny,
          tnz
        );
        if (!hit) continue;
        if (isFootwear && hit.qy < 0.02 && hit.ny < -0.5) continue;
        if (tnx * hit.nx + tny * hit.ny + tnz * hit.nz < -0.25) continue;

        const signedDist =
          (sx - hit.qx) * hit.nx + (sy - hit.qy) * hit.ny + (sz - hit.qz) * hit.nz;
        if (signedDist >= chordGap || signedDist < -chordProximity) continue;

        const needed = chordGap - signedDist;
        const cornerIndices = [i0, i1, i2];
        const cornerWeights = [u, v, w];
        for (let ci = 0; ci < 3; ci++) {
          if (cornerWeights[ci] < 0.2) continue;
          const vi = cornerIndices[ci];
          if (needed > vertMaxLift[vi]) {
            vertMaxLift[vi] = needed;
            const vo = vi * 3;
            vertLiftVec[vo] = hit.nx * needed;
            vertLiftVec[vo + 1] = hit.ny * needed;
            vertLiftVec[vo + 2] = hit.nz * needed;
          }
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
}

/**
 * Resolves single-garment clearance over the live body surface (L0, L1 Catmull-Clark, or lowpolyres).
 */
export function resolveGarmentBodyClearance(
  compactPos: Float32Array,
  compactTriangles: Uint32Array,
  mhSlot: MhPackSlotId,
  bodyAccel: SurfaceAccel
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
  const maxProximity = isClothBody ? 0.065 : mhSlot === 'footwear' || mhSlot === 'gloves' ? 0.032 : 0.012;
  enforceMinimumSurfaceClearance(
    compactPos,
    compactTriangles,
    bodyAccel,
    minClearance,
    maxProximity,
    undefined,
    mhSlot === 'footwear'
  );
}

/**
 * Computes effective layer sort order from `.mhclo` `z_depth` and normalized slot.
 */
export function effectiveLayerOrder(
  mhSlot: MhPackSlotId,
  zDepth: number,
  selectionOrder: number
): number {
  let slotBias = 0;
  if (mhSlot === 'underwear') slotBias = -15;
  else if (mhSlot === 'footwear' && zDepth < 35) slotBias = -5;
  else if (mhSlot === 'bottom') slotBias = 0;
  else if (mhSlot === 'top') slotBias = 2;
  else if (mhSlot === 'dress') slotBias = 4;
  else if (mhSlot === 'suit') slotBias = 6;
  else if (mhSlot === 'footwear' && zDepth >= 35) slotBias = 12;
  else if (mhSlot === 'gloves' || mhSlot === 'accessory' || mhSlot === 'facewear' || mhSlot === 'hat') {
    slotBias = 20;
  }
  return zDepth * 1000 + slotBias * 100 + selectionOrder;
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
  bodyAccel: SurfaceAccel
): LayeredClearanceResult {
  if (layers.length === 0) {
    return { sortedLayers: [], layerAccels: [], coveredByIndex: [] };
  }
  if (layers.length === 1) {
    return {
      sortedLayers: [...layers],
      layerAccels: [buildSurfaceAccel(layers[0].compactPos, layers[0].compactTriangles)],
      coveredByIndex: [[]],
    };
  }

  const sorted = layers
    .map((layer, idx) => ({
      layer,
      order: effectiveLayerOrder(layer.mhSlot, layer.zDepth, idx),
    }))
    .sort((a, b) => a.order - b.order)
    .map((x) => x.layer);

  const layerAccels: SurfaceAccel[] = [];
  const coveredByIndex: number[][] = Array.from({ length: sorted.length }, () => []);
  const adjCache = new Map<string, Int32Array[]>();

  for (let oi = 0; oi < sorted.length; oi++) {
    const current = sorted[oi];
    if (!OCCLUDABLE_SLOTS.has(current.mhSlot)) {
      layerAccels.push(buildSurfaceAccel(current.compactPos, current.compactTriangles));
      continue;
    }

    // Tuck earlier low-zDepth footwear upper cuffs (above sole/instep) cleanly beneath
    // overlapping pant/suit legs, plus expand lower pant cuff slightly so socks stay hidden.
    if (current.mhSlot === 'bottom' || current.mhSlot === 'suit' || current.mhSlot === 'dress') {
      const outerAccel = buildSurfaceAccel(current.compactPos, current.compactTriangles);
      const stamps = new Int32Array(outerAccel.triangles.length / 3);
      const token = { value: 0 };
      let outerMinY = Infinity;
      for (let i = 1; i < current.compactPos.length; i += 3) {
        if (current.compactPos[i] < outerMinY) outerMinY = current.compactPos[i];
      }
      // Capture smoothly from 2.8cm below the pant hem lip upward so shoe collars taper
      // cleanly into slim jeans/leggings before reaching the hem edge.
      const taperStartY = Math.max(0.045, outerMinY - 0.028);
      const fullInsideY = outerMinY - 0.002;

      for (let ii = 0; ii < oi; ii++) {
        const inner = sorted[ii];
        if (inner.mhSlot !== 'footwear' || inner.zDepth >= 35) continue;

        const ip = inner.compactPos;
        const ivCount = ip.length / 3;
        const innerNorms = computeCompactSmoothNormals(ip, inner.compactTriangles);
        const bodyStamps = new Int32Array(bodyAccel.triangles.length / 3);
        const bodyToken = { value: 0 };
        let touched = false;
        const snapshotBeforeTuck = ip.slice();

        for (let pass = 0; pass < 2; pass++) {
          for (let vi = 0; vi < ivCount; vi++) {
            const o = vi * 3;
            const py = ip[o + 1];
            if (py < taperStartY) continue;

            const px = ip[o];
            const pz = ip[o + 2];
            const hitOuter = queryClosestSurface(
              outerAccel,
              px,
              py,
              pz,
              0.058,
              stamps,
              token,
              innerNorms[o],
              innerNorms[o + 1],
              innerNorms[o + 2]
            );
            if (!hitOuter) continue;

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
              const hitBody = queryClosestSurface(
                bodyAccel,
                px,
                py,
                pz,
                0.042,
                bodyStamps,
                bodyToken,
                innerNorms[o],
                innerNorms[o + 1],
                innerNorms[o + 2]
              );
              const tx = hitBody ? hitBody.qx - hitBody.nx * 0.0005 : hitOuter.qx - hitOuter.nx * 0.008;
              const ty = hitBody ? hitBody.qy - hitBody.ny * 0.0005 : hitOuter.qy - hitOuter.ny * 0.008;
              const tz = hitBody ? hitBody.qz - hitBody.nz * 0.0005 : hitOuter.qz - hitOuter.nz * 0.008;
              ip[o] = px * (1 - t) + tx * t;
              ip[o + 1] = py * (1 - t) + ty * t;
              ip[o + 2] = pz * (1 - t) + tz * t;
              touched = true;
              if (current.isOpaque && py >= hitOuter.qy + 0.005 && py >= outerMinY + 0.005) {
                if (!inner.hiddenCompactVerts) {
                  inner.hiddenCompactVerts = new Uint8Array(ivCount);
                }
                inner.hiddenCompactVerts[vi] = 1;
              }
            }
          }
        }

        restoreFlippedTriangleVertices(ip, inner.compactTriangles, snapshotBeforeTuck);

        // Lift covering pant/suit ankle cuff smoothly over footwear upper collar (>= 8.5mm)
        const cp = current.compactPos;
        const snapshotBeforeCuffLift = cp.slice();
        const cvCount = cp.length / 3;
        const innerAccel = touched
          ? buildSurfaceAccel(inner.compactPos, inner.compactTriangles)
          : layerAccels[ii];
        layerAccels[ii] = innerAccel;
        const iStamps = new Int32Array(innerAccel.triangles.length / 3);
        const iToken = { value: 0 };
        let outerMoved = false;
        for (let vi = 0; vi < cvCount; vi++) {
          const o = vi * 3;
          const py = cp[o + 1];
          if (py < 0.04 || py > 0.30) continue;
          const px = cp[o];
          const pz = cp[o + 2];
          const hitIn = queryClosestSurface(innerAccel, px, py, pz, 0.038, iStamps, iToken);
          if (!hitIn) continue;
          const signedIn =
            (px - hitIn.qx) * hitIn.nx +
            (py - hitIn.qy) * hitIn.ny +
            (pz - hitIn.qz) * hitIn.nz;
          if (signedIn < 0.0085 && signedIn > -0.028) {
            const lift = 0.0085 - signedIn;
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
          let adj = adjCache.get(current.meshId);
          if (!adj) {
            adj = buildAdjacency(cvCount, current.compactTriangles);
            adjCache.set(current.meshId, adj);
          }
          enforceMinimumSurfaceClearance(
            current.compactPos,
            current.compactTriangles,
            innerAccel,
            0.0085,
            0.038,
            adj,
            false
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
      let adj = adjCache.get(current.meshId);
      if (!adj) {
        adj = buildAdjacency(current.compactPos.length / 3, current.compactTriangles);
        adjCache.set(current.meshId, adj);
      }
      const isCoarseInner = inner.compactTriangles.length / 3 < 1000;
      const gap =
        current.mhSlot === 'gloves' || current.mhSlot === 'footwear'
          ? 0.0030
          : current.mhSlot === 'dress'
            ? 0.0090
            : isCoarseInner
              ? 0.0070
              : 0.0055;
      const prox = current.mhSlot === 'dress' ? 0.075 : 0.045;
      enforceMinimumSurfaceClearance(
        current.compactPos,
        current.compactTriangles,
        layerAccels[ii],
        gap,
        prox,
        adj,
        current.mhSlot === 'footwear'
      );
    }

    layerAccels.push(buildSurfaceAccel(current.compactPos, current.compactTriangles));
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
  innerWeightSurfaces?: ReadonlyArray<InnerWeightSurface>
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
  const stamps = new Int32Array(bodyAccel.triangles.length / 3);
  const token = { value: 0 };

  const innerStamps = innerWeightSurfaces?.map((s) => new Int32Array(s.accel.triangles.length / 3));
  const innerTokens = innerWeightSurfaces?.map(() => ({ value: 0 }));

  const bodyWeights = surface.compactWeights;
  const bodyTris = bodyAccel.triangles;

  for (let vi = 0; vi < vCount; vi++) {
    const o = vi * 3;
    const px = compactPos[o];
    const py = compactPos[o + 1];
    const pz = compactPos[o + 2];
    const pnx = gNorms[o];
    const pny = gNorms[o + 1];
    const pnz = gNorms[o + 2];

    const bodyHit = queryClosestSurface(
      bodyAccel,
      px,
      py,
      pz,
      0.26,
      stamps,
      token,
      pnx,
      pny,
      pnz
    );

    // Prefer an already-weighted inner garment surface when closer than the bare body
    // (e.g. a flowing dress draped over cargo pants) so inner & outer layers deform identically.
    let bestInnerSurface: InnerWeightSurface | null = null;
    let bestInnerHit: ClosestSurfaceHit | null = null;
    let bestInnerDistSq = bodyHit ? bodyHit.distSq : 0.14 * 0.14;

    if (innerWeightSurfaces && innerStamps && innerTokens) {
      for (let si = 0; si < innerWeightSurfaces.length; si++) {
        const iSurf = innerWeightSurfaces[si];
        const iHit = queryClosestSurface(
          iSurf.accel,
          px,
          py,
          pz,
          0.12,
          innerStamps[si],
          innerTokens[si],
          pnx,
          pny,
          pnz
        );
        if (!iHit) continue;
        const dot = iHit.nx * pnx + iHit.ny * pny + iHit.nz * pnz;
        if (dot >= 0.25 && iHit.distSq < bestInnerDistSq) {
          bestInnerDistSq = iHit.distSq;
          bestInnerSurface = iSurf;
          bestInnerHit = iHit;
        }
      }
    }

    if (bestInnerHit && bestInnerSurface) {
      const iTris = bestInnerSurface.accel.triangles;
      const ia = iTris[bestInnerHit.triIndex * 3];
      const ib = iTris[bestInnerHit.triIndex * 3 + 1];
      const ic = iTris[bestInnerHit.triIndex * 3 + 2];
      const surfaceMap = new Map<number, number>();
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ia], bestInnerHit.b0);
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ib], bestInnerHit.b1);
      addWeightedMap(surfaceMap, bestInnerSurface.weightMaps[ic], bestInnerHit.b2);
      distToBody[vi] = bodyHit ? Math.sqrt(bodyHit.distSq) : Math.sqrt(bestInnerDistSq);
      out[vi] = surfaceMap;
      continue;
    }

    if (!bodyHit) {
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
  const garmentAdjacency = buildAdjacency(vCount, compactTriangles);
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

function packCompactTop4(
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

/**
 * Evaluates representative joint-flexion test poses (relaxed arms-down neutral, crouch flexion,
 * and stride) in compact space to catch LBS crease collapse & coarse triangle chord pokes at
 * armpits, shoulders, glutes, and knees, lifting affected garment vertices cleanly back in bind space.
 */
export function resolvePosedGarmentClearance(
  layers: FittedGarmentLayer[],
  support: Hm08BodySupport,
  bodyAccel: SurfaceAccel,
  rig: HumanoidRig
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
        l.mhSlot === 'underwear')
  );
  if (clothLayers.length === 0) return false;

  const snap = captureRigPose(rig);
  const boneCount = rig.skeleton.bones.length;
  const boneMats = new Float32Array(boneCount * 16);
  const bodyPacked = packCompactTop4(surface.compactWeights);
  const bodyBindPos = surface.positions;
  const layerPacked = clothLayers.map((l) => packCompactTop4(l.weightMaps!));
  const layerAdj = clothLayers.map((l) => buildAdjacency(l.compactPos.length / 3, l.compactTriangles));
  const maxPushDeltas = clothLayers.map((l) => new Float32Array(l.compactPos.length));
  const layerMoved = new Uint8Array(clothLayers.length);

  const testPoses: Array<() => void> = [
    // 1. Neutral arms-down pose (catches armpit/shoulder/back-scapula pinch vs A-pose)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.upperArmL.rotation.set(0.04, 0, 0.16);
      rig.upperArmR.rotation.set(0.04, 0, -0.16);
      rig.forearmL.rotation.set(-0.14, 0, 0);
      rig.forearmR.rotation.set(-0.14, 0, 0);
      rig.thighL.rotation.set(0, 0, 0.02);
      rig.thighR.rotation.set(0, 0, -0.02);
    },
    // 2. Deep flexion crouch (catches knee/thigh/glute/belly chord collapse)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.32, 0, 0);
      rig.chest.rotation.set(0.20, 0, 0);
      rig.upperArmL.rotation.set(-0.25, 0, 0.22);
      rig.upperArmR.rotation.set(-0.25, 0, -0.22);
      rig.forearmL.rotation.set(-0.45, 0, 0);
      rig.forearmR.rotation.set(-0.45, 0, 0);
      rig.thighL.rotation.set(-1.18, 0, 0.06);
      rig.thighR.rotation.set(-1.18, 0, -0.06);
      rig.shinL.rotation.set(1.38, 0, 0);
      rig.shinR.rotation.set(1.38, 0, 0);
    },
    // 3. Running stride (catches asymmetric thigh/glute/arm swing)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.14, 0.12, 0);
      rig.upperArmL.rotation.set(-0.65, 0, 0.18);
      rig.upperArmR.rotation.set(0.55, 0, -0.18);
      rig.forearmL.rotation.set(-0.85, 0, 0);
      rig.forearmR.rotation.set(-0.75, 0, 0);
      rig.thighL.rotation.set(-0.75, 0, 0.03);
      rig.thighR.rotation.set(0.58, 0, -0.03);
      rig.shinL.rotation.set(0.35, 0, 0);
      rig.shinR.rotation.set(0.95, 0, 0);
    },
    // 4. Mirrored stride (opposite gait phase: crotch/sleeve stress flips sides)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.14, -0.12, 0);
      rig.upperArmL.rotation.set(0.55, 0, 0.18);
      rig.upperArmR.rotation.set(-0.65, 0, -0.18);
      rig.forearmL.rotation.set(-0.75, 0, 0);
      rig.forearmR.rotation.set(-0.85, 0, 0);
      rig.thighL.rotation.set(0.58, 0, 0.03);
      rig.thighR.rotation.set(-0.75, 0, -0.03);
      rig.shinL.rotation.set(0.95, 0, 0);
      rig.shinR.rotation.set(0.35, 0, 0);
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
    // 6. Deep crouch variant (thigh flexion beyond Cinevva crouch clips)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.45, 0, 0);
      rig.chest.rotation.set(0.25, 0, 0);
      rig.upperArmL.rotation.set(-0.35, 0, 0.25);
      rig.upperArmR.rotation.set(-0.35, 0, -0.25);
      rig.forearmL.rotation.set(-0.60, 0, 0);
      rig.forearmR.rotation.set(-0.60, 0, 0);
      rig.thighL.rotation.set(-1.45, 0, 0.07);
      rig.thighR.rotation.set(-1.45, 0, -0.07);
      rig.shinL.rotation.set(1.60, 0, 0);
      rig.shinR.rotation.set(1.60, 0, 0);
    },
    // 6b. Slouched neutral (posture offset bends spine/chest over the belly and bust)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.12, 0, 0);
      rig.chest.rotation.set(0.08, 0, 0);
      rig.upperArmL.rotation.set(0.04, 0, 0.17);
      rig.upperArmR.rotation.set(0.04, 0, -0.17);
      rig.forearmL.rotation.set(-0.18, 0, 0);
      rig.forearmR.rotation.set(-0.18, 0, 0);
      rig.thighL.rotation.set(0, 0, 0.02);
      rig.thighR.rotation.set(0, 0, -0.02);
    },
    // 7. Single-leg step-up (deep one-sided hip/knee flexion + pelvis tilt)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.22, 0, 0.06);
      rig.chest.rotation.set(0.08, 0, 0);
      rig.upperArmL.rotation.set(-0.35, 0, 0.20);
      rig.upperArmR.rotation.set(0.30, 0, -0.20);
      rig.forearmL.rotation.set(-0.55, 0, 0);
      rig.forearmR.rotation.set(-0.40, 0, 0);
      rig.thighL.rotation.set(-1.35, 0, 0.08);
      rig.thighR.rotation.set(0.12, 0, -0.04);
      rig.shinL.rotation.set(1.25, 0, 0);
      rig.shinR.rotation.set(0.18, 0, 0);
    },
    // 8. Torso twist with flexed arms (sword swing: sleeve/armpit/bust shear)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.10, 0.45, 0);
      rig.chest.rotation.set(0.06, 0.30, 0);
      rig.upperArmL.rotation.set(-1.15, 0, 0.55);
      rig.upperArmR.rotation.set(-0.55, 0, -0.35);
      rig.forearmL.rotation.set(-0.50, 0, 0);
      rig.forearmR.rotation.set(-0.65, 0, 0);
      rig.thighL.rotation.set(-0.55, 0, 0.05);
      rig.thighR.rotation.set(0.35, 0, -0.05);
      rig.shinL.rotation.set(0.45, 0, 0);
      rig.shinR.rotation.set(0.70, 0, 0);
    },
    // 9. Deep crouch (thighs horizontal inside skirt/pant cones, belly folded over pelvis)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.45, 0, 0);
      rig.chest.rotation.set(0.28, 0, 0);
      rig.upperArmL.rotation.set(-0.45, 0, 0.25);
      rig.upperArmR.rotation.set(-0.45, 0, -0.25);
      rig.forearmL.rotation.set(-0.60, 0, 0);
      rig.forearmR.rotation.set(-0.60, 0, 0);
      rig.thighL.rotation.set(-1.45, 0, 0.08);
      rig.thighR.rotation.set(-1.45, 0, -0.08);
      rig.shinL.rotation.set(1.55, 0, 0);
      rig.shinR.rotation.set(1.55, 0, 0);
    },
    // 10. Run contact phase (front leg planted bent, trail leg extended, arms cocked)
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
    // 11. Run flight phase (both knees folding, one heel kicking up behind)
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
    // 12. Walk passing phase (swing leg knee bent mid-pass, stance leg straight)
    () => {
      for (const b of rig.allBones) b.rotation.set(0, 0, 0);
      rig.spine.rotation.set(0.06, 0.10, 0);
      rig.upperArmL.rotation.set(-0.45, 0, 0.16);
      rig.upperArmR.rotation.set(0.40, 0, -0.16);
      rig.forearmL.rotation.set(-0.35, 0, 0);
      rig.forearmR.rotation.set(-0.30, 0, 0);
      rig.thighL.rotation.set(-0.15, 0, 0.03);
      rig.thighR.rotation.set(0.38, 0, -0.03);
      rig.shinL.rotation.set(0.95, 0, 0);
      rig.shinR.rotation.set(0.08, 0, 0);
    },
  ];

  try {
    const bodyTris = surface.triangles;
    const stamps = new Int32Array(bodyTris.length / 3);
    const token = { value: 0 };

    // One tree topology (from the bind pose) refitted per test pose: far cheaper than a rebuild.
    let posedBodyAccel: SurfaceAccel | null = null;
    for (let pi = 0; pi < testPoses.length; pi++) {
      testPoses[pi]();
      computeSkeletonBoneMatrices(rig, boneMats);
      const posedPos = new Float32Array(bodyBindPos.length);
      skinCompactPositions(bodyBindPos, bodyPacked.idx, bodyPacked.wgt, boneMats, posedPos);
      if (!posedBodyAccel) {
        posedBodyAccel = buildSurfaceAccel(bodyBindPos, bodyTris, undefined, 0.014, false);
      }
      refitSurfaceAccel(posedBodyAccel, posedPos);

      for (let li = 0; li < clothLayers.length; li++) {
        const layer = clothLayers[li];
        const minClear = CLEARANCE_BY_SLOT[layer.mhSlot] ?? 0.0044;
        const bindPos = layer.compactPos;
        const vCount = bindPos.length / 3;
        const posedPos = new Float32Array(bindPos.length);
        skinCompactPositions(bindPos, layerPacked[li].idx, layerPacked[li].wgt, boneMats, posedPos);
        const posedNorms = computeCompactSmoothNormals(posedPos, layer.compactTriangles);
        const outDeltas = maxPushDeltas[li];

        const recordBindPush = (vi: number, px: number, py: number, pz: number) => {
          const [bdx, bdy, bdz] = mapPosedDeltaToBind(
            layerPacked[li].idx,
            layerPacked[li].wgt,
            vi,
            boneMats,
            px,
            py,
            pz
          );
          const bo = vi * 3;
          const prevSq = outDeltas[bo] ** 2 + outDeltas[bo + 1] ** 2 + outDeltas[bo + 2] ** 2;
          const newSq = bdx * bdx + bdy * bdy + bdz * bdz;
          if (newSq > prevSq) {
            const mag = Math.sqrt(newSq);
            const capMm = layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.045 : 0.028;
            const cap = mag > capMm ? capMm / mag : 1;
            outDeltas[bo] = bdx * cap;
            outDeltas[bo + 1] = bdy * cap;
            outDeltas[bo + 2] = bdz * cap;
            layerMoved[li] = 1;
          }
        };

        // Stride-2 sampling: pushes are smoothed over adjacency afterwards, so
        // evaluating every second vertex captures the same crease violations
        // at roughly half the closest-surface query cost.
        for (let vi = 0; vi < vCount; vi += 2) {
          const o = vi * 3;
          const gx = posedPos[o];
          const gy = posedPos[o + 1];
          const gz = posedPos[o + 2];
          const isSkirtSlot = layer.mhSlot === 'dress' || layer.mhSlot === 'suit';
          const hit = queryClosestSurface(
            posedBodyAccel,
            gx,
            gy,
            gz,
            isSkirtSlot ? 0.085 : 0.045,
            stamps,
            token,
            posedNorms[o],
            posedNorms[o + 1],
            posedNorms[o + 2]
          );
          if (!hit) continue;
          const dot = posedNorms[o] * hit.nx + posedNorms[o + 1] * hit.ny + posedNorms[o + 2] * hit.nz;
          const signed = (gx - hit.qx) * hit.nx + (gy - hit.qy) * hit.ny + (gz - hit.qz) * hit.nz;
          if (signed >= minClear || signed < (isSkirtSlot ? -0.080 : -0.042)) continue;
          const tangentSq = Math.max(0, hit.distSq - signed * signed);
          const maxTangent =
            layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.030 : 0.010;
          if (tangentSq > maxTangent * maxTangent) continue;

          // Only fix genuine anatomical crease/chord collapse (rest distance < 8.5cm),
          // never unrelated self-collisions like thigh hitting a short shirt hem.
          // Crease folds (crotch, armpit) have low normal alignment, so a close
          // rest pairing (< 7cm) overrides the dot gate.
          const ia = bodyTris[hit.triIndex * 3] * 3;
          const ib = bodyTris[hit.triIndex * 3 + 1] * 3;
          const ic = bodyTris[hit.triIndex * 3 + 2] * 3;
          const rbx = hit.b0 * bodyBindPos[ia] + hit.b1 * bodyBindPos[ib] + hit.b2 * bodyBindPos[ic];
          const rby = hit.b0 * bodyBindPos[ia + 1] + hit.b1 * bodyBindPos[ib + 1] + hit.b2 * bodyBindPos[ic + 1];
          const rbz = hit.b0 * bodyBindPos[ia + 2] + hit.b1 * bodyBindPos[ib + 2] + hit.b2 * bodyBindPos[ic + 2];
          const restDistSq =
            (rbx - bindPos[o]) ** 2 + (rby - bindPos[o + 1]) ** 2 + (rbz - bindPos[o + 2]) ** 2;
          // Flexed thighs intrude into pelvis panels from far bind positions, so bottoms
          // need a wider rest pairing than tops while the dot gate still rejects unrelated hits.
          const maxRestDist =
            layer.mhSlot === 'dress' || layer.mhSlot === 'suit'
              ? 0.20
              : layer.mhSlot === 'bottom'
                ? 0.16
                : 0.12;
          if (restDistSq > maxRestDist * maxRestDist) continue;
          if (dot < 0.35 && restDistSq > 0.070 * 0.070) continue;

          const lift = Math.min(layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.045 : 0.028, minClear - signed);
          recordBindPush(vi, hit.nx * lift, hit.ny * lift, hit.nz * lift);
        }

        // Also check coarse triangle centroids in posed space (stride 2;
        // adjacent triangles share the smoothed push field)
        const cTris = layer.compactTriangles;
        for (let ti = 0; ti < cTris.length; ti += 6) {
          const i0 = cTris[ti];
          const i1 = cTris[ti + 1];
          const i2 = cTris[ti + 2];
          const a = i0 * 3;
          const b = i1 * 3;
          const c = i2 * 3;
          const edgeSq = Math.max(
            (posedPos[b] - posedPos[a]) ** 2 + (posedPos[b + 1] - posedPos[a + 1]) ** 2 + (posedPos[b + 2] - posedPos[a + 2]) ** 2,
            (posedPos[c] - posedPos[b]) ** 2 + (posedPos[c + 1] - posedPos[b + 1]) ** 2 + (posedPos[c + 2] - posedPos[b + 2]) ** 2,
            (posedPos[a] - posedPos[c]) ** 2 + (posedPos[a + 1] - posedPos[c + 1]) ** 2 + (posedPos[a + 2] - posedPos[c + 2]) ** 2
          );
          if (edgeSq < 0.008 * 0.008) continue;

          const sx = (posedPos[a] + posedPos[b] + posedPos[c]) / 3;
          const sy = (posedPos[a + 1] + posedPos[b + 1] + posedPos[c + 1]) / 3;
          const sz = (posedPos[a + 2] + posedPos[b + 2] + posedPos[c + 2]) / 3;
          const abx = posedPos[b] - posedPos[a], aby = posedPos[b + 1] - posedPos[a + 1], abz = posedPos[b + 2] - posedPos[a + 2];
          const acx = posedPos[c] - posedPos[a], acy = posedPos[c + 1] - posedPos[a + 1], acz = posedPos[c + 2] - posedPos[a + 2];
          let tnx = aby * acz - abz * acy;
          let tny = abz * acx - abx * acz;
          let tnz = abx * acy - aby * acx;
          const tLen = Math.hypot(tnx, tny, tnz);
          if (tLen < 1e-8) continue;
          tnx /= tLen; tny /= tLen; tnz /= tLen;

          const isSkirtSlotC = layer.mhSlot === 'dress' || layer.mhSlot === 'suit';
          const hit = queryClosestSurface(
            posedBodyAccel,
            sx,
            sy,
            sz,
            isSkirtSlotC ? 0.080 : 0.042,
            stamps,
            token,
            tnx,
            tny,
            tnz
          );
          if (!hit) continue;
          const signed = (sx - hit.qx) * hit.nx + (sy - hit.qy) * hit.ny + (sz - hit.qz) * hit.nz;
          if (signed >= minClear || signed < (isSkirtSlotC ? -0.075 : -0.040)) continue;
          const tangentSq = Math.max(0, hit.distSq - signed * signed);
          const maxTangent =
            layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.030 : 0.010;
          if (tangentSq > maxTangent * maxTangent) continue;

          const ia = bodyTris[hit.triIndex * 3] * 3;
          const ib = bodyTris[hit.triIndex * 3 + 1] * 3;
          const ic = bodyTris[hit.triIndex * 3 + 2] * 3;
          const rbx = hit.b0 * bodyBindPos[ia] + hit.b1 * bodyBindPos[ib] + hit.b2 * bodyBindPos[ic];
          const rby = hit.b0 * bodyBindPos[ia + 1] + hit.b1 * bodyBindPos[ib + 1] + hit.b2 * bodyBindPos[ic + 1];
          const rbz = hit.b0 * bodyBindPos[ia + 2] + hit.b1 * bodyBindPos[ib + 2] + hit.b2 * bodyBindPos[ic + 2];
          const rcx = (bindPos[a] + bindPos[b] + bindPos[c]) / 3;
          const rcy = (bindPos[a + 1] + bindPos[b + 1] + bindPos[c + 1]) / 3;
          const rcz = (bindPos[a + 2] + bindPos[b + 2] + bindPos[c + 2]) / 3;
          const centroidRestDistSq = (rbx - rcx) ** 2 + (rby - rcy) ** 2 + (rbz - rcz) ** 2;
          const maxRestDistC =
            layer.mhSlot === 'dress' || layer.mhSlot === 'suit'
              ? 0.20
              : layer.mhSlot === 'bottom'
                ? 0.16
                : 0.12;
          if (centroidRestDistSq > maxRestDistC * maxRestDistC) continue;
          if (
            tnx * hit.nx + tny * hit.ny + tnz * hit.nz < 0.35 &&
            centroidRestDistSq > 0.070 * 0.070
          ) {
            continue;
          }

          const lift = Math.min(layer.mhSlot === 'dress' || layer.mhSlot === 'suit' ? 0.045 : 0.028, minClear - signed);
          recordBindPush(i0, hit.nx * lift, hit.ny * lift, hit.nz * lift);
          recordBindPush(i1, hit.nx * lift, hit.ny * lift, hit.nz * lift);
          recordBindPush(i2, hit.nx * lift, hit.ny * lift, hit.nz * lift);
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
    smoothPushOffsets(maxPushDeltas[li], layerAdj[li], 2, 0.38);
    const snapshotBeforePosedPush = layer.compactPos.slice();
    for (let i = 0; i < layer.compactPos.length; i++) {
      layer.compactPos[i] += maxPushDeltas[li][i];
    }
    restoreFlippedTriangleVertices(layer.compactPos, layer.compactTriangles, snapshotBeforePosedPush);
    resolveGarmentBodyClearance(layer.compactPos, layer.compactTriangles, layer.mhSlot, bodyAccel);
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
  totalGlobalVertices: number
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

  for (const layer of layers) {
    if (!layer.canOccludeBody || !layer.isOpaque) continue;

    const gAccel = buildSurfaceAccel(layer.compactPos, layer.compactTriangles, undefined, 0.035, true);
    const gTris = gAccel.triangles;
    const bSurfDist = gAccel.boundarySurfaceDist;
    const stamps = new Int32Array(gTris.length / 3);
    const token = { value: 0 };

    const explicitMask = new Uint8Array(totalGlobalVertices);
    const dv = layer.binding.deleteVerts;
    for (let i = 0; i < dv.length; i++) {
      const gi = dv[i];
      if (gi >= 0 && gi < totalGlobalVertices) explicitMask[gi] = 1;
    }

    // Enclosed tubular garments (pants, sweaters, suits) can drape 3-5.5cm off limbs/hips,
    // while loose open dresses/skirts only occlude tight body contact areas.
    const maxCoverRadius = layer.mhSlot === 'dress' ? 0.090 : 0.056;
    const maxInnerDepth = layer.mhSlot === 'dress' ? -0.060 : -0.054;

    for (let gi = 0; gi < totalGlobalVertices && gi < g2c.length; gi++) {
      if (deleted[gi]) continue;
      const ci = g2c[gi];
      if (ci < 0 || ci * 3 + 2 >= bodyPos.length || ci * 3 + 2 >= bodyCompactNormals.length) {
        continue;
      }

      const px = bodyPos[ci * 3];
      const py = bodyPos[ci * 3 + 1];
      const pz = bodyPos[ci * 3 + 2];
      const bnx = bodyCompactNormals[ci * 3];
      const bny = bodyCompactNormals[ci * 3 + 1];
      const bnz = bodyCompactNormals[ci * 3 + 2];

      const hit = queryClosestSurface(
        gAccel,
        px,
        py,
        pz,
        maxCoverRadius,
        stamps,
        token,
        bnx,
        bny,
        bnz
      );
      if (!hit) continue;

      const isExplicit = explicitMask[gi] === 1;
      const orientDot = bnx * hit.nx + bny * hit.ny + bnz * hit.nz;
      const signedBodyToCloth =
        (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;

      // Explicit author deletes: panel windings in `.obj` packs are inconsistent
      // (shoe/pants panels face inward), so signed/orient tests would reject nearly
      // everything. Trust proximity + interior projection + fabric-margin instead.
      // Dresses/suits share the inconsistent-winding problem in inferred occlusion
      // (bodice panels face inward), so they use unsigned proximity + depth cap.
      const dressLike = layer.mhSlot === 'dress' || layer.mhSlot === 'suit';
      if (!isExplicit) {
        if (orientDot < 0.45) continue;
        if (signedBodyToCloth > 0.0015 || signedBodyToCloth < maxInnerDepth) continue;
      }

      // Strictly require orthogonal interior projection onto the cloth triangle so bare neck/arm
      // vertices outside a collar, sleeve, or hem edge can never match via clamped border distance.
      // Author deletes on coarse meshes (pants/shoes) legitimately clamp up to ~12mm past a
      // triangle edge, so explicit verts get the wider tangent allowance.
      const tangentDistSq = Math.max(0, hit.distSq - signedBodyToCloth * signedBodyToCloth);
      const maxTangentMm = isExplicit ? 0.020 : dressLike || layer.mhSlot === 'bottom' ? 0.016 : 0.008;
      if (tangentDistSq > maxTangentMm * maxTangentMm) continue;

      if (bSurfDist) {
        const ia = gTris[hit.triIndex * 3];
        const ib = gTris[hit.triIndex * 3 + 1];
        const ic = gTris[hit.triIndex * 3 + 2];
        const surfDist = hit.b0 * bSurfDist[ia] + hit.b1 * bSurfDist[ib] + hit.b2 * bSurfDist[ic];
        // Explicit author deletes only need 6mm of fabric margin (interior of the
        // garment); inferred occlusion keeps the stricter 26mm collar/cuff guard.
        // This keeps neck/cuff skin that legitimately exits openings from being
        // erased into white holes at collars and sleeve hems.
        const minSurfDist = isExplicit ? 0.004 : dressLike ? 0.020 : layer.mhSlot === 'bottom' ? 0.018 : 0.026;
        if (surfDist < minSurfDist) continue;
      } else if (!isExplicit) {
        continue;
      }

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
    },
  };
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
