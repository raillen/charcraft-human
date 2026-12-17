import type { MhcloAxisScale, MhcloBindingData } from './types';
import { topFourInfluences } from '../rigTwist';

const DEFAULT_SCALE_X: MhcloAxisScale = { v0: 5399, v1: 11998, denom: 1.48 };
const DEFAULT_SCALE_Y: MhcloAxisScale = { v0: 791, v1: 881, denom: 2.3298 };
const DEFAULT_SCALE_Z: MhcloAxisScale = { v0: 962, v1: 5320, denom: 1.9221 };

function parseScaleDirective(parts: string[]): MhcloAxisScale | null {
  if (parts.length === 4) {
    const v0 = parseInt(parts[1], 10);
    const v1 = parseInt(parts[2], 10);
    const denom = Math.abs(parseFloat(parts[3]));
    if (Number.isFinite(v0) && Number.isFinite(v1) && Number.isFinite(denom) && denom > 1e-6) {
      return { v0, v1, denom };
    }
  } else if (parts.length >= 5) {
    const v0 = parseInt(parts[1], 10);
    const v1 = parseInt(parts[2], 10);
    const c0 = parseFloat(parts[3]);
    const c1 = parseFloat(parts[4]);
    const denom = Math.abs(c1 - c0);
    if (Number.isFinite(v0) && Number.isFinite(v1) && Number.isFinite(denom) && denom > 1e-6) {
      return { v0, v1, denom };
    }
  }
  return null;
}

function parseDeleteVertsTokens(tokens: string[], out: number[]): void {
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (i + 2 < tokens.length && tokens[i + 1] === '-') {
      const a = parseInt(tok, 10);
      const b = parseInt(tokens[i + 2], 10);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        for (let idx = lo; idx <= hi; idx++) out.push(idx);
      }
      i += 3;
    } else if (tok.includes('-') && tok.length > 1) {
      const [aStr, bStr] = tok.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        for (let idx = lo; idx <= hi; idx++) out.push(idx);
      }
      i += 1;
    } else {
      const v = parseInt(tok, 10);
      if (Number.isFinite(v) && v >= 0) out.push(v);
      i += 1;
    }
  }
}

/**
 * Parses a MakeHuman `.mhclo` or `.proxy` attachment file into typed arrays.
 * Supports both modern `x_scale`/`y_scale`/`z_scale` and legacy `shear_*` / `l_shear_*`
 * directives, inline header lines after `verts 0`, and `delete_verts` ranges.
 */
export function parseMhcloBinding(rawText: string): MhcloBindingData {
  let zDepth = 50;
  let xScale = DEFAULT_SCALE_X;
  let yScale = DEFAULT_SCALE_Y;
  let zScale = DEFAULT_SCALE_Z;
  let xScaleRight: MhcloAxisScale | undefined;
  let yScaleRight: MhcloAxisScale | undefined;
  let zScaleRight: MhcloAxisScale | undefined;

  const rowKindArr: number[] = [];
  const v0Arr: number[] = [];
  const v1Arr: number[] = [];
  const v2Arr: number[] = [];
  const w0Arr: number[] = [];
  const w1Arr: number[] = [];
  const w2Arr: number[] = [];
  const dxArr: number[] = [];
  const dyArr: number[] = [];
  const dzArr: number[] = [];
  const deleteVertsArr: number[] = [];

  let mode: 'header' | 'verts' | 'delete_verts' = 'header';

  for (const line of rawText.split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const parts = s.split(/\s+/);
    const head = parts[0];

    if (head === 'verts') {
      mode = 'verts';
      continue;
    }
    if (head === 'delete_verts') {
      mode = 'delete_verts';
      if (parts.length > 1) parseDeleteVertsTokens(parts.slice(1), deleteVertsArr);
      continue;
    }

    if (head === 'x_scale' || head === 'shear_x' || head === 'l_shear_x') {
      xScale = parseScaleDirective(parts) ?? xScale;
      continue;
    }
    if (head === 'y_scale' || head === 'shear_y' || head === 'l_shear_y') {
      yScale = parseScaleDirective(parts) ?? yScale;
      continue;
    }
    if (head === 'z_scale' || head === 'shear_z' || head === 'l_shear_z') {
      zScale = parseScaleDirective(parts) ?? zScale;
      continue;
    }
    if (head === 'r_shear_x') {
      xScaleRight = parseScaleDirective(parts) ?? xScaleRight;
      continue;
    }
    if (head === 'r_shear_y') {
      yScaleRight = parseScaleDirective(parts) ?? yScaleRight;
      continue;
    }
    if (head === 'r_shear_z') {
      zScaleRight = parseScaleDirective(parts) ?? zScaleRight;
      continue;
    }
    if (head === 'z_depth') {
      const parsedDepth = Number.parseFloat(parts[1] ?? '');
      if (Number.isFinite(parsedDepth)) zDepth = parsedDepth;
      continue;
    }

    if (mode === 'delete_verts') {
      parseDeleteVertsTokens(parts, deleteVertsArr);
      continue;
    }

    if (mode === 'verts') {
      if (!/^-?\d+$/.test(head)) {
        // Skip stray header keywords placed inside `verts` (e.g. shoes02/05/06)
        continue;
      }
      if (parts.length === 1) {
        rowKindArr.push(1);
        v0Arr.push(parseInt(parts[0], 10));
        v1Arr.push(0);
        v2Arr.push(0);
        w0Arr.push(1);
        w1Arr.push(0);
        w2Arr.push(0);
        dxArr.push(0);
        dyArr.push(0);
        dzArr.push(0);
      } else if (parts.length >= 9) {
        rowKindArr.push(3);
        v0Arr.push(parseInt(parts[0], 10));
        v1Arr.push(parseInt(parts[1], 10));
        v2Arr.push(parseInt(parts[2], 10));
        w0Arr.push(parseFloat(parts[3]));
        w1Arr.push(parseFloat(parts[4]));
        w2Arr.push(parseFloat(parts[5]));
        dxArr.push(parseFloat(parts[6]));
        dyArr.push(parseFloat(parts[7]));
        dzArr.push(parseFloat(parts[8]));
      }
    }
  }

  return {
    vertexCount: rowKindArr.length,
    zDepth,
    xScale,
    yScale,
    zScale,
    xScaleRight,
    yScaleRight,
    zScaleRight,
    rowKind: new Uint8Array(rowKindArr),
    v0: new Int32Array(v0Arr),
    v1: new Int32Array(v1Arr),
    v2: new Int32Array(v2Arr),
    w0: new Float32Array(w0Arr),
    w1: new Float32Array(w1Arr),
    w2: new Float32Array(w2Arr),
    dx: new Float32Array(dxArr),
    dy: new Float32Array(dyArr),
    dz: new Float32Array(dzArr),
    deleteVerts: new Int32Array(deleteVertsArr),
  };
}

function measureAxisScale(
  positions: Float32Array,
  axis: 0 | 1 | 2,
  spec: MhcloAxisScale
): number {
  const maxVerts = positions.length / 3;
  if (spec.v0 < 0 || spec.v1 < 0 || spec.v0 >= maxVerts || spec.v1 >= maxVerts) {
    return 0.1;
  }
  const diff = Math.abs(positions[spec.v1 * 3 + axis] - positions[spec.v0 * 3 + axis]);
  const s = diff / spec.denom;
  if (!Number.isFinite(s) || s <= 1e-5) return 0.1;
  // Guard against degenerate/collapsed reference pairs exploding offsets.
  return Math.max(0.015, Math.min(0.45, s));
}

export interface MhcloSubdivisionDelta {
  subdividedOriginalPositions: Float32Array;
  globalToCompact: Int32Array;
}

/**
 * Fits `.mhclo` / `.proxy` vertices directly onto a morphed & meter-normalized
 * `hm08` global vertex buffer (`fullPositions`), working identically for BOTH
 * `mpfb2` and `lowpolyres`.
 *
 * When `baseFullPositions` (unmorphed `hm08` decimeter buffer) is supplied,
 * extrapolated barycentric rows (`|w0|+|w1|+|w2| > 1.5`, common in MakeHuman
 * suits, robes, helmets, and accessories with weights up to ±350) are evaluated
 * via rest-pose extrapolation offset + convex-clamped morph displacement so
 * non-linear morphs, procedural sculpting, and Catmull-Clark L1 smoothing can
 * never amplify tiny triangle deltas into spikes.
 */
export function evaluateMhcloCompactPositions(
  binding: MhcloBindingData,
  fullPositions: Float32Array,
  subdivisionDelta?: MhcloSubdivisionDelta,
  baseFullPositions?: Float32Array
): Float32Array {
  const count = binding.vertexCount;
  const out = new Float32Array(count * 3);
  const maxGlobal = fullPositions.length / 3;
  const hasBase = Boolean(baseFullPositions && baseFullPositions.length >= fullPositions.length);
  const sxL = measureAxisScale(fullPositions, 0, binding.xScale);
  const syL = measureAxisScale(fullPositions, 1, binding.yScale);
  const szL = measureAxisScale(fullPositions, 2, binding.zScale);
  const hasRight = Boolean(
    binding.xScaleRight || binding.yScaleRight || binding.zScaleRight
  );
  const sxR = binding.xScaleRight
    ? measureAxisScale(fullPositions, 0, binding.xScaleRight)
    : sxL;
  const syR = binding.yScaleRight
    ? measureAxisScale(fullPositions, 1, binding.yScaleRight)
    : syL;
  const szR = binding.zScaleRight
    ? measureAxisScale(fullPositions, 2, binding.zScaleRight)
    : szL;

  const leftRefIdx = Math.max(0, Math.min(maxGlobal - 1, binding.xScale.v0)) * 3;
  const rightRefIdx =
    binding.xScaleRight && binding.xScaleRight.v0 >= 0 && binding.xScaleRight.v0 < maxGlobal
      ? binding.xScaleRight.v0 * 3
      : leftRefIdx;
  const leftRefX = fullPositions[leftRefIdx];
  const rightRefX = fullPositions[rightRefIdx];

  const subPos = subdivisionDelta?.subdividedOriginalPositions;
  const g2c = subdivisionDelta?.globalToCompact;

  const clampIdx = (vi: number) => (vi >= 0 && vi < maxGlobal ? vi * 3 : 0);
  const ccDeltaAxis = (vi: number, axis: 0 | 1 | 2): number => {
    if (!subPos || !g2c || vi < 0 || vi >= g2c.length) return 0;
    const ci = g2c[vi];
    if (ci < 0 || ci * 3 + 2 >= subPos.length) return 0;
    return subPos[ci * 3 + axis] - fullPositions[clampIdx(vi) + axis];
  };

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const v0i = binding.v0[i];
    const o0 = clampIdx(v0i);
    if (binding.rowKind[i] === 1) {
      out[o] = fullPositions[o0] + ccDeltaAxis(v0i, 0);
      out[o + 1] = fullPositions[o0 + 1] + ccDeltaAxis(v0i, 1);
      out[o + 2] = fullPositions[o0 + 2] + ccDeltaAxis(v0i, 2);
      continue;
    }

    const v1i = binding.v1[i];
    const v2i = binding.v2[i];
    const o1 = clampIdx(v1i);
    const o2 = clampIdx(v2i);
    const w0 = binding.w0[i];
    const w1 = binding.w1[i];
    const w2 = binding.w2[i];

    const absSum = Math.abs(w0) + Math.abs(w1) + Math.abs(w2);
    const isExtrapolated = absSum > 1.5;

    let cw0 = w0;
    let cw1 = w1;
    let cw2 = w2;
    if (isExtrapolated || w0 < 0 || w1 < 0 || w2 < 0) {
      const p0 = Math.max(0, w0);
      const p1 = Math.max(0, w1);
      const p2 = Math.max(0, w2);
      const pSum = p0 + p1 + p2;
      if (pSum > 1e-6) {
        cw0 = p0 / pSum;
        cw1 = p1 / pSum;
        cw2 = p2 / pSum;
      } else {
        cw0 = 1 / 3;
        cw1 = 1 / 3;
        cw2 = 1 / 3;
      }
    }

    let ax: number;
    let ay: number;
    let az: number;
    let useRight: boolean;

    if (isExtrapolated && hasBase && baseFullPositions) {
      // Convex anchor on the live morphed body + exact rest-pose extrapolation
      // vector scaled by the current axis scales: 0 error on unmorphed hm08,
      // Lipschitz <= 1 under any morph/sculpt (no 100x-350x spikes).
      const cx =
        cw0 * fullPositions[o0] + cw1 * fullPositions[o1] + cw2 * fullPositions[o2];
      const cy =
        cw0 * fullPositions[o0 + 1] + cw1 * fullPositions[o1 + 1] + cw2 * fullPositions[o2 + 1];
      const cz =
        cw0 * fullPositions[o0 + 2] + cw1 * fullPositions[o1 + 2] + cw2 * fullPositions[o2 + 2];

      const dw0 = w0 - cw0;
      const dw1 = w1 - cw1;
      const dw2 = w2 - cw2;
      const exBase =
        dw0 * baseFullPositions[o0] + dw1 * baseFullPositions[o1] + dw2 * baseFullPositions[o2];
      const eyBase =
        dw0 * baseFullPositions[o0 + 1] +
        dw1 * baseFullPositions[o1 + 1] +
        dw2 * baseFullPositions[o2 + 1];
      const ezBase =
        dw0 * baseFullPositions[o0 + 2] +
        dw1 * baseFullPositions[o1 + 2] +
        dw2 * baseFullPositions[o2 + 2];

      useRight = hasRight && Math.abs(cx - rightRefX) < Math.abs(cx - leftRefX);
      const sx = useRight ? sxR : sxL;
      const sy = useRight ? syR : syL;
      const sz = useRight ? szR : szL;
      ax = cx + exBase * sx;
      ay = cy + eyBase * sy;
      az = cz + ezBase * sz;
    } else {
      ax = w0 * fullPositions[o0] + w1 * fullPositions[o1] + w2 * fullPositions[o2];
      ay = w0 * fullPositions[o0 + 1] + w1 * fullPositions[o1 + 1] + w2 * fullPositions[o2 + 1];
      az = w0 * fullPositions[o0 + 2] + w1 * fullPositions[o1 + 2] + w2 * fullPositions[o2 + 2];
      useRight = hasRight && Math.abs(ax - rightRefX) < Math.abs(ax - leftRefX);
    }

    // Apply Catmull-Clark L1 delta using convex weights (and smooth attenuation
    // for far-extrapolated rows) so L1 smoothing never explodes or tears seams.
    if (subPos && g2c) {
      const ccAtten = isExtrapolated ? Math.min(1, 1.5 / absSum) : 1;
      ax += (cw0 * ccDeltaAxis(v0i, 0) + cw1 * ccDeltaAxis(v1i, 0) + cw2 * ccDeltaAxis(v2i, 0)) * ccAtten;
      ay += (cw0 * ccDeltaAxis(v0i, 1) + cw1 * ccDeltaAxis(v1i, 1) + cw2 * ccDeltaAxis(v2i, 1)) * ccAtten;
      az += (cw0 * ccDeltaAxis(v0i, 2) + cw1 * ccDeltaAxis(v1i, 2) + cw2 * ccDeltaAxis(v2i, 2)) * ccAtten;
    }

    out[o] = ax + binding.dx[i] * (useRight ? sxR : sxL);
    out[o + 1] = ay + binding.dy[i] * (useRight ? syR : syL);
    out[o + 2] = az + binding.dz[i] * (useRight ? szR : szL);
  }

  return out;
}

/**
 * Builds unnormalized canonical bone weight maps per compact vertex from `.mhclo`
 * barycentric anchors against `globalCanonicalWeights`.
 */
export function computeMhcloCompactWeightMaps(
  binding: MhcloBindingData,
  globalCanonicalWeights: ReadonlyArray<Map<number, number>>
): Array<Map<number, number>> {
  const cCount = binding.vertexCount;
  const out: Array<Map<number, number>> = new Array(cCount);
  const maxGlobal = globalCanonicalWeights.length;

  const addCorner = (accum: Map<number, number>, gi: number, factor: number) => {
    if (gi < 0 || gi >= maxGlobal || factor <= 0) return;
    const map = globalCanonicalWeights[gi];
    for (const [boneIdx, w] of map.entries()) {
      accum.set(boneIdx, (accum.get(boneIdx) ?? 0) + w * factor);
    }
  };

  for (let i = 0; i < cCount; i++) {
    const accum = new Map<number, number>();
    if (binding.rowKind[i] === 1) {
      addCorner(accum, binding.v0[i], 1);
    } else {
      // Clamp negative extrapolation weights to 0 so skin blending stays convex;
      // if all three are <= 0, fall back equally to the triangle vertices.
      let f0 = Math.max(0, binding.w0[i]);
      let f1 = Math.max(0, binding.w1[i]);
      let f2 = Math.max(0, binding.w2[i]);
      if (f0 + f1 + f2 <= 1e-5) {
        f0 = 1;
        f1 = 1;
        f2 = 1;
      }
      addCorner(accum, binding.v0[i], f0);
      addCorner(accum, binding.v1[i], f1);
      addCorner(accum, binding.v2[i], f2);
    }
    out[i] = accum;
  }

  return out;
}

/**
 * Packs top-4 normalized canonical bone influences per compact vertex and expands
 * them to UV-split render vertices.
 */
export function packAndExpandCanonicalMaps(
  compactMaps: ReadonlyArray<Map<number, number>>,
  renderToCompact: Int32Array
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const cCount = compactMaps.length;
  const compactIdx = new Uint16Array(cCount * 4);
  const compactWgt = new Float32Array(cCount * 4);

  for (let i = 0; i < cCount; i++) {
    const entries = topFourInfluences(compactMaps[i]);

    if (entries.length === 0) {
      compactIdx[i * 4] = 0;
      compactWgt[i * 4] = 1;
      continue;
    }

    let sum = 0;
    for (const [, w] of entries) sum += w;
    for (let k = 0; k < 4; k++) {
      const entry = entries[k];
      compactIdx[i * 4 + k] = entry ? entry[0] : entries[0][0];
      compactWgt[i * 4 + k] = entry && sum > 0 ? entry[1] / sum : 0;
    }
  }

  const rCount = renderToCompact.length;
  const skinIndex = new Uint16Array(rCount * 4);
  const skinWeight = new Float32Array(rCount * 4);
  for (let ri = 0; ri < rCount; ri++) {
    const ci = renderToCompact[ri];
    if (ci < 0 || ci >= cCount) {
      skinWeight[ri * 4] = 1;
      continue;
    }
    const ro = ri * 4;
    const co = ci * 4;
    skinIndex[ro] = compactIdx[co];
    skinIndex[ro + 1] = compactIdx[co + 1];
    skinIndex[ro + 2] = compactIdx[co + 2];
    skinIndex[ro + 3] = compactIdx[co + 3];
    skinWeight[ro] = compactWgt[co];
    skinWeight[ro + 1] = compactWgt[co + 1];
    skinWeight[ro + 2] = compactWgt[co + 2];
    skinWeight[ro + 3] = compactWgt[co + 3];
  }

  return { skinIndex, skinWeight };
}

/**
 * Interpolates canonical top-4 normalized skinning weights for every vertex of
 * a fitted `.mhclo` / `.proxy` mesh directly from the active body rig's global
 * `hm08` vertex weights, then expands onto UV-split render vertices.
 */
export function interpolateMhcloSkinWeights(
  binding: MhcloBindingData,
  globalCanonicalWeights: ReadonlyArray<Map<number, number>>,
  renderToCompact: Int32Array
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const compactMaps = computeMhcloCompactWeightMaps(binding, globalCanonicalWeights);
  return packAndExpandCanonicalMaps(compactMaps, renderToCompact);
}
