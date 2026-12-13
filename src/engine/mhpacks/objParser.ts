import type { ParsedObjMesh } from './types';

/**
 * Parses a MakeHuman asset `.obj` keeping the exact `v` vertex order expected
 * by `.mhclo` / `.proxy` bindings while expanding `(v, vt)` seam pairs cleanly.
 */
export function parseMhPackObj(rawText: string): ParsedObjMesh {
  const verts: number[] = [];
  const rawUvs: number[] = [];
  const compactTrianglesArr: number[] = [];
  const renderFacePairs: Array<[number, number]> = [];

  for (const line of rawText.split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    if (s.startsWith('v ')) {
      const p = s.split(/\s+/);
      if (p.length >= 4) {
        verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
      }
    } else if (s.startsWith('vt ')) {
      const p = s.split(/\s+/);
      if (p.length >= 3) {
        rawUvs.push(parseFloat(p[1]), parseFloat(p[2]));
      }
    } else if (s.startsWith('f ')) {
      const tokens = s.split(/\s+/).slice(1);
      if (tokens.length < 3) continue;
      const parsed: Array<[number, number]> = [];
      for (const tok of tokens) {
        const parts = tok.split('/');
        const vi = parseInt(parts[0], 10) - 1;
        const vti = parts[1] ? parseInt(parts[1], 10) - 1 : -1;
        if (Number.isFinite(vi) && vi >= 0) {
          parsed.push([vi, Number.isFinite(vti) ? vti : -1]);
        }
      }
      for (let i = 1; i < parsed.length - 1; i++) {
        compactTrianglesArr.push(parsed[0][0], parsed[i][0], parsed[i + 1][0]);
        renderFacePairs.push(parsed[0], parsed[i], parsed[i + 1]);
      }
    }
  }

  const compactVertexCount = verts.length / 3;
  const pairToRender = new Map<number, number>();
  const renderToCompactArr: number[] = [];
  const uvsArr: number[] = [];
  const indices = new Uint32Array(renderFacePairs.length);

  for (let i = 0; i < renderFacePairs.length; i++) {
    const [ci, vti] = renderFacePairs[i];
    const uvSlot = vti >= 0 ? vti : 0;
    const key = ci * 1048576 + uvSlot;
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

  return {
    compactVertexCount,
    compactBasePositions: new Float32Array(verts),
    compactTriangles: new Uint32Array(compactTrianglesArr),
    renderVertexCount: renderToCompactArr.length,
    renderToCompact: new Int32Array(renderToCompactArr),
    uvs: new Float32Array(uvsArr),
    indices,
  };
}

/**
 * Computes welded smooth vertex normals in compact `v` space, then expands to UV-split
 * render buffers so UV seams never create shading creases.
 */
export function buildExpandedRenderNormals(
  compactPositions: Float32Array,
  compactTriangles: Uint32Array,
  renderToCompact: Int32Array
): Float32Array {
  const weldedNormals = new Float32Array(compactPositions.length);
  for (let i = 0; i < compactTriangles.length; i += 3) {
    const ia = compactTriangles[i] * 3;
    const ib = compactTriangles[i + 1] * 3;
    const ic = compactTriangles[i + 2] * 3;
    if (
      ia + 2 >= compactPositions.length ||
      ib + 2 >= compactPositions.length ||
      ic + 2 >= compactPositions.length
    ) {
      continue;
    }
    const ax = compactPositions[ia];
    const ay = compactPositions[ia + 1];
    const az = compactPositions[ia + 2];
    const ux = compactPositions[ib] - ax;
    const uy = compactPositions[ib + 1] - ay;
    const uz = compactPositions[ib + 2] - az;
    const vx = compactPositions[ic] - ax;
    const vy = compactPositions[ic + 1] - ay;
    const vz = compactPositions[ic + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    weldedNormals[ia] += nx;
    weldedNormals[ia + 1] += ny;
    weldedNormals[ia + 2] += nz;
    weldedNormals[ib] += nx;
    weldedNormals[ib + 1] += ny;
    weldedNormals[ib + 2] += nz;
    weldedNormals[ic] += nx;
    weldedNormals[ic + 1] += ny;
    weldedNormals[ic + 2] += nz;
  }

  for (let i = 0; i < weldedNormals.length; i += 3) {
    const len = Math.hypot(weldedNormals[i], weldedNormals[i + 1], weldedNormals[i + 2]);
    if (len > 1e-8) {
      weldedNormals[i] /= len;
      weldedNormals[i + 1] /= len;
      weldedNormals[i + 2] /= len;
    } else {
      weldedNormals[i + 1] = 1;
    }
  }

  const rCount = renderToCompact.length;
  const renderNormals = new Float32Array(rCount * 3);
  for (let ri = 0; ri < rCount; ri++) {
    const co = renderToCompact[ri] * 3;
    const ro = ri * 3;
    renderNormals[ro] = weldedNormals[co];
    renderNormals[ro + 1] = weldedNormals[co + 1];
    renderNormals[ro + 2] = weldedNormals[co + 2];
  }
  return renderNormals;
}
