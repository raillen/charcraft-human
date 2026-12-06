import * as THREE from 'three';

export interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  xOffset?: number;
  zOffset?: number;
  squareness?: number; // 0 = ellipse, 1 = rounded square
  pleats?: number;     // optional sinusoidal pleat count around circumference
  pleatAmp?: number;   // optional radial pleat amplitude
  frontBulge?: number; // optional extra forward (+Z) anatomical/bust swell
  bustSplit?: number;  // optional gentle feminine dual-contour shaping on +Z
  backIndent?: number; // optional spine groove on -Z
}

export interface LoftOptions {
  /** Number of extra interpolated rings inserted between each adjacent pair of input rings (default 0). */
  axialSubdivisions?: number;
  /** When true (and axialSubdivisions > 0), uses Fritsch-Carlson monotonic cubic Hermite interpolation (no overshoot / negative radii). */
  smoothProfile?: boolean;
  /** Input ring indices that represent intentional hard profile creases (breaks normal & spline continuity). */
  hardRingIndices?: number[];
  /** Averages and normalizes vertex normals along the longitudinal UV seam (u=0 / u=1). Defaults to true. */
  smoothUvSeam?: boolean;
}


/**
 * Computes Fritsch-Carlson monotonic cubic Hermite tangents for a 1D sample array `vals`
 * over strictly increasing parameter knots `knots`. Guarantees zero overshoot between knots.
 */
function computeMonotonicTangents(knots: number[], vals: number[]): number[] {
  const n = vals.length;
  const tangents = new Array<number>(n).fill(0);
  if (n < 2) return tangents;

  const h = new Array<number>(n - 1);
  const delta = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = Math.max(1e-5, knots[i + 1] - knots[i]);
    delta[i] = (vals[i + 1] - vals[i]) / h[i];
  }

  tangents[0] = delta[0];
  tangents[n - 1] = delta[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      tangents[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    }
  }

  // Clamp tangents to prevent overshoot on steep transitions
  for (let i = 0; i < n - 1; i++) {
    const d = delta[i];
    if (Math.abs(d) < 1e-8) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / d;
      const beta = tangents[i + 1] / d;
      const mag = Math.hypot(alpha, beta);
      if (mag > 3) {
        const tau = 3 / mag;
        tangents[i] = tau * alpha * d;
        tangents[i + 1] = tau * beta * d;
      }
    }
  }

  return tangents;
}

function evalHermite(
  t: number,
  h: number,
  v0: number,
  v1: number,
  m0: number,
  m1: number
): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * v0 + h10 * h * m0 + h01 * v1 + h11 * h * m1;
}

/**
 * Expands a single smooth segment of LoftRings using monotonic cubic Hermite (or linear) interpolation.
 */
function subdivideLoftSegment(
  segRings: LoftRing[],
  axialSubdivisions: number,
  smoothProfile: boolean
): LoftRing[] {
  const n = segRings.length;
  if (n < 2 || axialSubdivisions <= 0) return segRings;

  const steps = axialSubdivisions + 1;
  const knots: number[] = [0];
  for (let i = 1; i < n; i++) {
    const dy = Math.abs(segRings[i].y - segRings[i - 1].y);
    knots.push(knots[i - 1] + Math.max(1e-4, dy));
  }

  const fieldNames = [
    'y',
    'rx',
    'rz',
    'xOffset',
    'zOffset',
    'squareness',
    'pleatAmp',
    'frontBulge',
    'bustSplit',
    'backIndent',
  ] as const;

  const series: Record<(typeof fieldNames)[number], number[]> = {
    y: segRings.map((r) => r.y),
    rx: segRings.map((r) => Math.max(1e-4, r.rx)),
    rz: segRings.map((r) => Math.max(1e-4, r.rz)),
    xOffset: segRings.map((r) => r.xOffset ?? 0),
    zOffset: segRings.map((r) => r.zOffset ?? 0),
    squareness: segRings.map((r) => r.squareness ?? 0),
    pleatAmp: segRings.map((r) => r.pleatAmp ?? 0),
    frontBulge: segRings.map((r) => r.frontBulge ?? 0),
    bustSplit: segRings.map((r) => r.bustSplit ?? 0),
    backIndent: segRings.map((r) => r.backIndent ?? 0),
  };

  const tangents = smoothProfile
    ? {
        y: computeMonotonicTangents(knots, series.y),
        rx: computeMonotonicTangents(knots, series.rx),
        rz: computeMonotonicTangents(knots, series.rz),
        xOffset: computeMonotonicTangents(knots, series.xOffset),
        zOffset: computeMonotonicTangents(knots, series.zOffset),
        squareness: computeMonotonicTangents(knots, series.squareness),
        pleatAmp: computeMonotonicTangents(knots, series.pleatAmp),
        frontBulge: computeMonotonicTangents(knots, series.frontBulge),
        bustSplit: computeMonotonicTangents(knots, series.bustSplit),
        backIndent: computeMonotonicTangents(knots, series.backIndent),
      }
    : null;

  const out: LoftRing[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = knots[i + 1] - knots[i];
    const startS = i === 0 ? 0 : 1;
    const pleats = segRings[i].pleats || segRings[i + 1].pleats || 0;

    for (let s = startS; s <= steps; s++) {
      if (s === 0) {
        out.push(segRings[i]);
        continue;
      }
      if (s === steps) {
        out.push(segRings[i + 1]);
        continue;
      }
      const t = s / steps;
      const sample = (key: (typeof fieldNames)[number]): number => {
        const v0 = series[key][i];
        const v1 = series[key][i + 1];
        if (!tangents) return THREE.MathUtils.lerp(v0, v1, t);
        const val = evalHermite(t, h, v0, v1, tangents[key][i], tangents[key][i + 1]);
        const lo = Math.min(v0, v1);
        const hi = Math.max(v0, v1);
        return THREE.MathUtils.clamp(val, lo, hi);
      };

      out.push({
        y: sample('y'),
        rx: Math.max(1e-4, sample('rx')),
        rz: Math.max(1e-4, sample('rz')),
        xOffset: sample('xOffset'),
        zOffset: sample('zOffset'),
        squareness: THREE.MathUtils.clamp(sample('squareness'), 0, 1),
        pleats,
        pleatAmp: Math.max(0, sample('pleatAmp')),
        frontBulge: sample('frontBulge'),
        bustSplit: sample('bustSplit'),
        backIndent: sample('backIndent'),
      });
    }
  }
  return out;
}

function sampleRingPoint(ring: LoftRing, theta: number): [number, number, number] {
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const sq = THREE.MathUtils.clamp(ring.squareness ?? 0, 0, 1);
  const pleats = ring.pleats ?? 0;
  const pleatAmp = ring.pleatAmp ?? 0;
  const frontBulge = ring.frontBulge ?? 0;
  const bustSplit = ring.bustSplit ?? 0;
  const backIndent = ring.backIndent ?? 0;

  const exp = 1 - sq * 0.42;
  const sx = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);
  const sz = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);

  let radialMul = 1.0;
  if (pleats > 0 && pleatAmp > 0) {
    radialMul += Math.sin(theta * pleats) * pleatAmp;
  }

  const rx = Math.max(1e-4, ring.rx);
  const rz = Math.max(1e-4, ring.rz);
  const x = sx * rx * radialMul + (ring.xOffset ?? 0);
  let z = sz * rz * radialMul + (ring.zOffset ?? 0);

  if (sinT > 0) {
    if (frontBulge > 0) {
      z += frontBulge * Math.pow(sinT, 1.35);
    }
    if (bustSplit > 0) {
      const dual = Math.sin(Math.min(1, Math.abs(cosT) * 1.45) * Math.PI);
      const centerDip = Math.exp(-Math.pow(cosT * 3.8, 2));
      z += sinT * (dual * bustSplit - centerDip * bustSplit * 0.34);
    }
  } else if (backIndent > 0) {
    const spineMask = Math.exp(-Math.pow(cosT * 4.2, 2)) * Math.abs(sinT);
    z += spineMask * backIndent;
  }

  return [x, ring.y, z];
}


/**
 * Multi-ring sculpted lofted geometry supporting superellipse cross-sections,
 * Fritsch-Carlson monotonic cubic Hermite profile smoothing, hard crease rings,
 * separated cap normals, pleated skirts, anatomical contours, and seamless UV seam normals.
 */
export function createLoftGeometry(
  rings: LoftRing[],
  radialSegments: number,
  capBottom = true,
  capTop = true,
  options: LoftOptions = {}
): THREE.BufferGeometry {
  const segs = Math.max(4, radialSegments);
  const axialSubdivisions = Math.max(0, Math.floor(options.axialSubdivisions ?? 0));
  const smoothProfile = options.smoothProfile ?? false;
  const smoothUvSeam = options.smoothUvSeam ?? true;
  const hardSet = new Set(
    (options.hardRingIndices ?? []).filter((idx) => idx > 0 && idx < rings.length - 1)
  );

  // Split rings into smooth segments across explicit hard crease rings
  const rawSegments: LoftRing[][] = [];
  let currentSeg: LoftRing[] = [rings[0]];
  for (let i = 1; i < rings.length; i++) {
    currentSeg.push(rings[i]);
    if (hardSet.has(i)) {
      rawSegments.push(currentSeg);
      currentSeg = [rings[i]];
    }
  }
  if (currentSeg.length >= 2) {
    rawSegments.push(currentSeg);
  }

  const segments = rawSegments.map((seg) =>
    subdivideLoftSegment(seg, axialSubdivisions, smoothProfile)
  );

  const minY = rings[0].y;
  const maxY = rings[rings.length - 1].y;
  const spanY = Math.max(0.0001, maxY - minY);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = segs + 1;

  // Track vertex start offsets & ring counts for per-segment seam normal reconciliation
  const segMeta: Array<{ startVertex: number; ringCount: number }> = [];

  for (const segRings of segments) {
    const startVertex = positions.length / 3;
    const rc = segRings.length;
    segMeta.push({ startVertex, ringCount: rc });

    for (let r = 0; r < rc; r++) {
      const ring = segRings[r];
      const v = (ring.y - minY) / spanY;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const theta = u * Math.PI * 2;
        const [x, y, z] = sampleRingPoint(ring, theta);
        positions.push(x, y, z);
        uvs.push(u, v);
      }
    }

    for (let r = 0; r < rc - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const a = startVertex + r * stride + s;
        const b = a + 1;
        const c = startVertex + (r + 1) * stride + s;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
  }

  // Separate cap vertices so bottom/top caps keep pure flat normals without darkening side walls!
  const firstRing = segments[0][0];
  const lastSeg = segments[segments.length - 1];
  const lastRing = lastSeg[lastSeg.length - 1];

  if (capBottom && (firstRing.rx > 1e-4 || firstRing.rz > 1e-4)) {
    const centerIdx = positions.length / 3;
    positions.push(firstRing.xOffset ?? 0, firstRing.y, firstRing.zOffset ?? 0);
    uvs.push(0.5, 0);
    const rimStart = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const [x, y, z] = sampleRingPoint(firstRing, u * Math.PI * 2);
      positions.push(x, y, z);
      uvs.push(u, 0);
    }
    for (let s = 0; s < segs; s++) {
      indices.push(centerIdx, rimStart + s, rimStart + s + 1);
    }
  }

  if (capTop && (lastRing.rx > 1e-4 || lastRing.rz > 1e-4)) {
    const centerIdx = positions.length / 3;
    positions.push(lastRing.xOffset ?? 0, lastRing.y, lastRing.zOffset ?? 0);
    uvs.push(0.5, 1);
    const rimStart = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const [x, y, z] = sampleRingPoint(lastRing, u * Math.PI * 2);
      positions.push(x, y, z);
      uvs.push(u, 1);
    }
    for (let s = 0; s < segs; s++) {
      indices.push(centerIdx, rimStart + s + 1, rimStart + s);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  if (smoothUvSeam) {
    for (const meta of segMeta) {
      reconcileSeamNormals(geo, meta.ringCount, segs, meta.startVertex);
    }
  }
  return geo;
}


/**
 * Averages and normalizes vertex normals along the longitudinal UV seam (col = 0 and col = radialSegments)
 * of an indexed cylindrical/spherical grid so lighting and specular highlights wrap seamlessly without
 * affecting hard top/bottom cap vertices.
 */
export function reconcileSeamNormals(
  geo: THREE.BufferGeometry,
  ringCount: number,
  radialSegments: number,
  vertexOffset = 0
): void {
  const norm = geo.attributes.normal;
  if (!norm) return;
  const stride = radialSegments + 1;
  for (let r = 0; r < ringCount; r++) {
    const idx0 = vertexOffset + r * stride;
    const idx1 = vertexOffset + r * stride + radialSegments;
    if (idx1 >= norm.count) break;
    const nx = norm.getX(idx0) + norm.getX(idx1);
    const ny = norm.getY(idx0) + norm.getY(idx1);
    const nz = norm.getZ(idx0) + norm.getZ(idx1);
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(idx0, nx / len, ny / len, nz / len);
    norm.setXYZ(idx1, nx / len, ny / len, nz / len);
  }
  norm.needsUpdate = true;
}
