import { Mpfb2BaseMesh } from './types';

export interface Mpfb2SubdivisionData {
  readonly originalVertexCount: number;
  readonly edgeCount: number;
  readonly faceCount: number;
  readonly subdividedVertexCount: number;
  /** Compact edge endpoints & adjacent face indices (0 boundary edges in hm08). */
  readonly edgeVertexA: Int32Array;
  readonly edgeVertexB: Int32Array;
  readonly edgeFaceLeft: Int32Array;
  readonly edgeFaceRight: Int32Array;
  /** CSR adjacency lists per original vertex for fast Catmull-Clark stencil evaluation. */
  readonly vertexValence: Uint8Array;
  readonly vertexFaceOffsets: Int32Array;
  readonly vertexFaceList: Int32Array;
  readonly vertexEdgeOffsets: Int32Array;
  readonly vertexEdgeList: Int32Array;
  /** Subdivided welded triangles (4 sub-quads * 2 tris per original quad). */
  readonly compactIndices: Uint32Array;
  /** Subdivided UV-split render buffers. */
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
  readonly renderToCompact: Int32Array;
  /** Interpolated skinning buffers matching `indices` / `uvs` for a given rig key. */
  readonly subdividedSkinCache: Map<string, { skinIndex: Uint16Array; skinWeight: Float32Array }>;
}

let cachedBaseRef: Mpfb2BaseMesh | null = null;
let cachedSubdivision: Mpfb2SubdivisionData | null = null;

function edgeKey(a: number, b: number): number {
  return a < b ? a * 65536 + b : b * 65536 + a;
}

/**
 * Precomputes the Catmull-Clark level-1 topology, CSR vertex adjacency, and
 * UV-seam-preserving render buffers once per loaded `base.obj` mesh.
 */
export function getMpfb2SubdivisionData(base: Mpfb2BaseMesh): Mpfb2SubdivisionData {
  if (cachedSubdivision && cachedBaseRef === base) {
    return cachedSubdivision;
  }

  const originalVertexCount = base.positions.length / 3;
  const faceCount = base.compactQuads.length / 4;
  const quads = base.compactQuads;
  const renderQuads = base.renderQuadCorners;
  const baseUvs = base.uvs;

  const edgeLookup = new Map<number, number>();
  const edgeVertexAArr: number[] = [];
  const edgeVertexBArr: number[] = [];
  const edgeFaceLArr: number[] = [];
  const edgeFaceRArr: number[] = [];
  const quadEdges = new Int32Array(faceCount * 4);

  const vertexFaces: number[][] = Array.from({ length: originalVertexCount }, () => []);
  const vertexEdges: number[][] = Array.from({ length: originalVertexCount }, () => []);

  for (let faceIndex = 0; faceIndex < faceCount; faceIndex++) {
    const qBase = faceIndex * 4;
    for (let corner = 0; corner < 4; corner++) {
      const va = quads[qBase + corner];
      const vb = quads[qBase + ((corner + 1) & 3)];
      vertexFaces[va].push(faceIndex);

      const key = edgeKey(va, vb);
      let edgeIndex = edgeLookup.get(key);
      if (edgeIndex === undefined) {
        edgeIndex = edgeVertexAArr.length;
        edgeLookup.set(key, edgeIndex);
        edgeVertexAArr.push(va < vb ? va : vb);
        edgeVertexBArr.push(va < vb ? vb : va);
        edgeFaceLArr.push(faceIndex);
        edgeFaceRArr.push(-1);
        vertexEdges[va].push(edgeIndex);
        vertexEdges[vb].push(edgeIndex);
      } else if (edgeFaceRArr[edgeIndex] < 0) {
        edgeFaceRArr[edgeIndex] = faceIndex;
      }
      quadEdges[qBase + corner] = edgeIndex;
    }
  }

  const edgeCount = edgeVertexAArr.length;
  const edgeVertexA = new Int32Array(edgeVertexAArr);
  const edgeVertexB = new Int32Array(edgeVertexBArr);
  const edgeFaceLeft = new Int32Array(edgeFaceLArr);
  const edgeFaceRight = new Int32Array(edgeFaceRArr);

  const vertexValence = new Uint8Array(originalVertexCount);
  const vertexFaceOffsets = new Int32Array(originalVertexCount + 1);
  const vertexEdgeOffsets = new Int32Array(originalVertexCount + 1);
  const flatFaces: number[] = [];
  const flatEdges: number[] = [];

  for (let v = 0; v < originalVertexCount; v++) {
    vertexFaceOffsets[v] = flatFaces.length;
    for (const f of vertexFaces[v]) flatFaces.push(f);
    vertexEdgeOffsets[v] = flatEdges.length;
    for (const e of vertexEdges[v]) flatEdges.push(e);
    vertexValence[v] = vertexFaces[v].length;
  }
  vertexFaceOffsets[originalVertexCount] = flatFaces.length;
  vertexEdgeOffsets[originalVertexCount] = flatEdges.length;

  const edgeBaseOffset = originalVertexCount;
  const faceBaseOffset = originalVertexCount + edgeCount;
  const subdividedVertexCount = originalVertexCount + edgeCount + faceCount;

  // Welded subdivided triangle indices
  const compactIndices = new Uint32Array(faceCount * 4 * 6);
  // Render UV-split buffers: deduplicate by (subdividedCompactIndex, quantizedUvSlot)
  const renderToCompactArr: number[] = [];
  const uvsArr: number[] = [];
  const renderMap = new Map<string, number>();
  const indices = new Uint32Array(faceCount * 4 * 6);

  const getOrAddRenderVertex = (compactIndex: number, u: number, v: number): number => {
    const qU = Math.round(u * 100000);
    const qV = Math.round(v * 100000);
    const key = `${compactIndex}:${qU}:${qV}`;
    const existing = renderMap.get(key);
    if (existing !== undefined) return existing;
    const renderIndex = renderToCompactArr.length;
    renderMap.set(key, renderIndex);
    renderToCompactArr.push(compactIndex);
    uvsArr.push(u, v);
    return renderIndex;
  };

  let compactWrite = 0;
  let renderWrite = 0;

  for (let f = 0; f < faceCount; f++) {
    const qOff = f * 4;
    const c0 = quads[qOff];
    const c1 = quads[qOff + 1];
    const c2 = quads[qOff + 2];
    const c3 = quads[qOff + 3];

    const e0 = edgeBaseOffset + quadEdges[qOff];
    const e1 = edgeBaseOffset + quadEdges[qOff + 1];
    const e2 = edgeBaseOffset + quadEdges[qOff + 2];
    const e3 = edgeBaseOffset + quadEdges[qOff + 3];
    const fc = faceBaseOffset + f;

    // 4 sub-quads in CCW order
    const subQuadsCompact: [number, number, number, number][] = [
      [c0, e0, fc, e3],
      [e0, c1, e1, fc],
      [fc, e1, c2, e2],
      [e3, fc, e2, c3],
    ];

    const r0 = renderQuads[qOff];
    const r1 = renderQuads[qOff + 1];
    const r2 = renderQuads[qOff + 2];
    const r3 = renderQuads[qOff + 3];

    const u0 = baseUvs[r0 * 2], v0 = baseUvs[r0 * 2 + 1];
    const u1 = baseUvs[r1 * 2], v1 = baseUvs[r1 * 2 + 1];
    const u2 = baseUvs[r2 * 2], v2 = baseUvs[r2 * 2 + 1];
    const u3 = baseUvs[r3 * 2], v3 = baseUvs[r3 * 2 + 1];

    const ue0 = (u0 + u1) * 0.5, ve0 = (v0 + v1) * 0.5;
    const ue1 = (u1 + u2) * 0.5, ve1 = (v1 + v2) * 0.5;
    const ue2 = (u2 + u3) * 0.5, ve2 = (v2 + v3) * 0.5;
    const ue3 = (u3 + u0) * 0.5, ve3 = (v3 + v0) * 0.5;
    const ufc = (u0 + u1 + u2 + u3) * 0.25, vfc = (v0 + v1 + v2 + v3) * 0.25;

    const rc0 = getOrAddRenderVertex(c0, u0, v0);
    const rc1 = getOrAddRenderVertex(c1, u1, v1);
    const rc2 = getOrAddRenderVertex(c2, u2, v2);
    const rc3 = getOrAddRenderVertex(c3, u3, v3);
    const re0 = getOrAddRenderVertex(e0, ue0, ve0);
    const re1 = getOrAddRenderVertex(e1, ue1, ve1);
    const re2 = getOrAddRenderVertex(e2, ue2, ve2);
    const re3 = getOrAddRenderVertex(e3, ue3, ve3);
    const rfc = getOrAddRenderVertex(fc, ufc, vfc);

    const subQuadsRender: [number, number, number, number][] = [
      [rc0, re0, rfc, re3],
      [re0, rc1, re1, rfc],
      [rfc, re1, rc2, re2],
      [re3, rfc, re2, rc3],
    ];

    for (let s = 0; s < 4; s++) {
      const [ca, cb, cc, cd] = subQuadsCompact[s];
      compactIndices[compactWrite++] = ca;
      compactIndices[compactWrite++] = cb;
      compactIndices[compactWrite++] = cc;
      compactIndices[compactWrite++] = ca;
      compactIndices[compactWrite++] = cc;
      compactIndices[compactWrite++] = cd;

      const [ra, rb, rc, rd] = subQuadsRender[s];
      indices[renderWrite++] = ra;
      indices[renderWrite++] = rb;
      indices[renderWrite++] = rc;
      indices[renderWrite++] = ra;
      indices[renderWrite++] = rc;
      indices[renderWrite++] = rd;
    }
  }

  cachedBaseRef = base;
  cachedSubdivision = {
    originalVertexCount,
    edgeCount,
    faceCount,
    subdividedVertexCount,
    edgeVertexA,
    edgeVertexB,
    edgeFaceLeft,
    edgeFaceRight,
    vertexValence,
    vertexFaceOffsets,
    vertexFaceList: new Int32Array(flatFaces),
    vertexEdgeOffsets,
    vertexEdgeList: new Int32Array(flatEdges),
    compactIndices,
    indices,
    uvs: new Float32Array(uvsArr),
    renderToCompact: new Int32Array(renderToCompactArr),
    subdividedSkinCache: new Map(),
  };
  return cachedSubdivision;
}

/**
 * Evaluates Catmull-Clark level-1 vertex positions from the morphed 13,380
 * welded base mesh positions in three tight typed-array passes.
 */
export function evaluateCatmullClarkPositions(
  compactPositions: Float32Array,
  compactQuads: Uint32Array,
  data: Mpfb2SubdivisionData
): Float32Array {
  const out = new Float32Array(data.subdividedVertexCount * 3);
  const vCount = data.originalVertexCount;
  const eCount = data.edgeCount;
  const fCount = data.faceCount;
  const edgeBaseOffset = vCount * 3;
  const faceBaseOffset = (vCount + eCount) * 3;

  // 1. Face points
  for (let f = 0; f < fCount; f++) {
    const q = f * 4;
    const i0 = compactQuads[q] * 3;
    const i1 = compactQuads[q + 1] * 3;
    const i2 = compactQuads[q + 2] * 3;
    const i3 = compactQuads[q + 3] * 3;
    const fo = faceBaseOffset + f * 3;
    out[fo] = (compactPositions[i0] + compactPositions[i1] + compactPositions[i2] + compactPositions[i3]) * 0.25;
    out[fo + 1] = (compactPositions[i0 + 1] + compactPositions[i1 + 1] + compactPositions[i2 + 1] + compactPositions[i3 + 1]) * 0.25;
    out[fo + 2] = (compactPositions[i0 + 2] + compactPositions[i1 + 2] + compactPositions[i2 + 2] + compactPositions[i3 + 2]) * 0.25;
  }

  // 2. Edge points
  const eA = data.edgeVertexA;
  const eB = data.edgeVertexB;
  const eFL = data.edgeFaceLeft;
  const eFR = data.edgeFaceRight;
  for (let e = 0; e < eCount; e++) {
    const ia = eA[e] * 3;
    const ib = eB[e] * 3;
    const fl = faceBaseOffset + eFL[e] * 3;
    const frIdx = eFR[e];
    const eo = edgeBaseOffset + e * 3;
    if (frIdx >= 0) {
      const fr = faceBaseOffset + frIdx * 3;
      out[eo] = (compactPositions[ia] + compactPositions[ib] + out[fl] + out[fr]) * 0.25;
      out[eo + 1] = (compactPositions[ia + 1] + compactPositions[ib + 1] + out[fl + 1] + out[fr + 1]) * 0.25;
      out[eo + 2] = (compactPositions[ia + 2] + compactPositions[ib + 2] + out[fl + 2] + out[fr + 2]) * 0.25;
    } else {
      out[eo] = (compactPositions[ia] + compactPositions[ib]) * 0.5;
      out[eo + 1] = (compactPositions[ia + 1] + compactPositions[ib + 1]) * 0.5;
      out[eo + 2] = (compactPositions[ia + 2] + compactPositions[ib + 2]) * 0.5;
    }
  }

  // 3. Original vertex Catmull-Clark smoothed positions
  const fOff = data.vertexFaceOffsets;
  const fList = data.vertexFaceList;
  const eOff = data.vertexEdgeOffsets;
  const eList = data.vertexEdgeList;

  for (let v = 0; v < vCount; v++) {
    const n = data.vertexValence[v];
    const vo = v * 3;
    if (n === 0) {
      out[vo] = compactPositions[vo];
      out[vo + 1] = compactPositions[vo + 1];
      out[vo + 2] = compactPositions[vo + 2];
      continue;
    }

    let qx = 0, qy = 0, qz = 0;
    const fStart = fOff[v], fEnd = fOff[v + 1];
    for (let k = fStart; k < fEnd; k++) {
      const fo = faceBaseOffset + fList[k] * 3;
      qx += out[fo];
      qy += out[fo + 1];
      qz += out[fo + 2];
    }
    const fLen = Math.max(1, fEnd - fStart);
    qx /= fLen;
    qy /= fLen;
    qz /= fLen;

    let rx = 0, ry = 0, rz = 0;
    const eStart = eOff[v], eEnd = eOff[v + 1];
    for (let k = eStart; k < eEnd; k++) {
      const eIdx = eList[k];
      const ia = eA[eIdx] * 3;
      const ib = eB[eIdx] * 3;
      rx += (compactPositions[ia] + compactPositions[ib]) * 0.5;
      ry += (compactPositions[ia + 1] + compactPositions[ib + 1]) * 0.5;
      rz += (compactPositions[ia + 2] + compactPositions[ib + 2]) * 0.5;
    }
    const eLen = Math.max(1, eEnd - eStart);
    rx /= eLen;
    ry /= eLen;
    rz /= eLen;

    const invN = 1 / n;
    const origScale = (n - 3) * invN;
    const edgeScale = 2 * invN;
    out[vo] = qx * invN + rx * edgeScale + compactPositions[vo] * origScale;
    out[vo + 1] = qy * invN + ry * edgeScale + compactPositions[vo + 1] * origScale;
    out[vo + 2] = qz * invN + rz * edgeScale + compactPositions[vo + 2] * origScale;
  }

  return out;
}
