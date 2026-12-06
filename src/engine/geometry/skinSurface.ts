import * as THREE from 'three';
import { applySkinWeights } from '../riggedGeometry';
import type { SkinWeightSample } from '../anatomy/skinWeights';

type TriangleFilter = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => boolean;

export function blendWeights(a: SkinWeightSample, b: SkinWeightSample, t: number): SkinWeightSample {
  const totals = new Map<number, number>();
  for (const [sample, factor] of [[a, 1 - t], [b, t]] as const) {
    sample.weights.forEach((weight, i) => {
      if (weight > 0) totals.set(sample.indices[i], (totals.get(sample.indices[i]) ?? 0) + weight * factor);
    });
  }
  const entries = [...totals].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const result: SkinWeightSample = { indices: [0, 0, 0, 0], weights: [0, 0, 0, 0] };
  entries.forEach(([index, weight], i) => {
    result.indices[i] = index;
    result.weights[i] = weight;
  });
  return result;
}

export function rigidWeight(index: number): SkinWeightSample {
  return { indices: [index, 0, 0, 0], weights: [1, 0, 0, 0] };
}

/** Shared vertices keep both normals and skinning continuous across adjoining surfaces. */
export class SkinSurface {
  readonly points: THREE.Vector3[] = [];
  readonly weights: SkinWeightSample[] = [];
  private readonly triangles: number[] = [];
  private readonly visibleTriangles: number[] = [];

  vertex(point: THREE.Vector3, weight: SkinWeightSample): number {
    this.weights.push(weight);
    return this.points.push(point) - 1;
  }

  triangle(a: number, b: number, c: number, visible = true): void {
    this.triangles.push(a, b, c);
    if (visible) this.visibleTriangles.push(a, b, c);
  }

  /** Imports the side rows of an open loft, welding its longitudinal UV seam. */
  importLoft(
    geometry: THREE.BufferGeometry,
    segments: number,
    weight: (p: THREE.Vector3, i: number) => SkinWeightSample
  ): number[][] {
    const positions = geometry.getAttribute('position');
    const rows: number[][] = [];
    for (let row = 0; row < positions.count / (segments + 1); row++) {
      const loop: number[] = [];
      for (let j = 0; j < segments; j++) {
        const index = row * (segments + 1) + j;
        const point = new THREE.Vector3().fromBufferAttribute(positions, index);
        loop.push(this.vertex(point, weight(point, index)));
      }
      rows.push(loop);
    }
    geometry.dispose();
    return rows;
  }

  rows(loops: number[][], keep?: TriangleFilter, cut?: (row: number, column: number) => boolean): void {
    for (let i = 0; i < loops.length - 1; i++) {
      const lower = loops[i];
      const upper = loops[i + 1];
      for (let j = 0; j < lower.length; j++) {
        if (cut?.(i, j)) continue;
        const next = (j + 1) % lower.length;
        const [a, b, c, d] = [lower[j], lower[next], upper[j], upper[next]];
        this.triangle(a, c, b, keep?.(this.points[a], this.points[c], this.points[b]));
        this.triangle(b, c, d, keep?.(this.points[b], this.points[c], this.points[d]));
      }
    }
  }

  /** Stitches two oriented perimeter loops even when their vertex counts differ. */
  bridge(lower: number[], upper: number[], visible = true): void {
    // Choose the upper seam by comparing corresponding radial directions, allowing
    // offsets between loop centers without flipping a loop's winding.
    const center = (loop: number[]) => loop.reduce((sum, id) => sum.add(this.points[id]), new THREE.Vector3()).divideScalar(loop.length);
    const lc = center(lower);
    const uc = center(upper);
    let offset = 0;
    let best = Infinity;
    for (let shift = 0; shift < upper.length; shift++) {
      let cost = 0;
      for (let i = 0; i < lower.length; i++) {
        const a = this.points[lower[i]];
        const b = this.points[upper[(Math.round(i * upper.length / lower.length) + shift) % upper.length]];
        cost += (a.x - lc.x - b.x + uc.x) ** 2 + (a.y - lc.y - b.y + uc.y) ** 2 + (a.z - lc.z - b.z + uc.z) ** 2;
      }
      if (cost < best) {
        best = cost;
        offset = shift;
      }
    }
    let i = 0;
    let j = 0;
    while (i < lower.length || j < upper.length) {
      const a = lower[i % lower.length];
      const b = upper[(j + offset) % upper.length];
      if ((i + 1) * upper.length <= (j + 1) * lower.length) {
        this.triangle(a, b, lower[(++i) % lower.length], visible);
      } else {
        this.triangle(a, b, upper[(++j + offset) % upper.length], visible);
      }
    }
  }

  cap(loop: number[], top: boolean, visible = true): void {
    const center = loop.reduce((sum, id) => sum.add(this.points[id]), new THREE.Vector3()).divideScalar(loop.length);
    const middle = this.vertex(center, this.weights[loop[0]]);
    loop.forEach((id, i) => {
      const next = loop[(i + 1) % loop.length];
      if (top) this.triangle(middle, next, id, visible);
      else this.triangle(middle, id, next, visible);
    });
  }

  /** Relaxes junctions while retaining the authored contours outside the selected loops. */
  smoothArea(vertices: ReadonlySet<number>, passes: number, strength: number): void {
    const neighbors = new Map<number, Set<number>>();
    for (const id of vertices) neighbors.set(id, new Set());
    for (let i = 0; i < this.triangles.length; i += 3) {
      const a = this.triangles[i];
      const b = this.triangles[i + 1];
      const c = this.triangles[i + 2];
      neighbors.get(a)?.add(b).add(c);
      neighbors.get(b)?.add(a).add(c);
      neighbors.get(c)?.add(a).add(b);
    }
    const average = new THREE.Vector3();
    const updates = [...neighbors].map(([id, adjacent]) => ({ id, adjacent, point: new THREE.Vector3() }));
    for (let pass = 0; pass < passes; pass++) {
      // Alternate relaxation and inflation to ease ripples without shrinking the joint.
      const amount = pass % 2 === 0 ? strength : -strength * 0.55;
      for (const { id, adjacent, point } of updates) {
        average.set(0, 0, 0);
        for (const next of adjacent) average.add(this.points[next]);
        point.copy(this.points[id]);
        if (adjacent.size) point.lerp(average.divideScalar(adjacent.size), amount);
      }
      for (const { id, point } of updates) this.points[id].copy(point);
    }
  }

  finish(): THREE.BufferGeometry {
    const positions = new Float32Array(this.points.length * 3);
    const uvs = new Float32Array(this.points.length * 2);
    this.points.forEach((p, i) => {
      p.toArray(positions, i * 3);
      uvs[i * 2] = p.x + 0.5;
      uvs[i * 2 + 1] = p.y * 0.5;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(this.triangles);
    geometry.computeVertexNormals();
    const used = new Set(this.visibleTriangles);
    if (used.size === this.points.length) {
      geometry.setIndex(this.visibleTriangles);
      applySkinWeights(geometry, (_, i) => this.weights[i]);
      return geometry;
    }

    const normals = geometry.getAttribute('normal').array;
    const remap = new Uint32Array(this.points.length);
    const outputPositions = new Float32Array(used.size * 3);
    const outputNormals = new Float32Array(used.size * 3);
    const outputUvs = new Float32Array(used.size * 2);
    const outputWeights: SkinWeightSample[] = [];
    for (const id of used) {
      const next = outputWeights.push(this.weights[id]) - 1;
      remap[id] = next;
      outputPositions.set(positions.subarray(id * 3, id * 3 + 3), next * 3);
      outputNormals.set(normals.subarray(id * 3, id * 3 + 3), next * 3);
      outputUvs.set(uvs.subarray(id * 2, id * 2 + 2), next * 2);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(outputPositions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(outputNormals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(outputUvs, 2));
    geometry.setIndex(this.visibleTriangles.map((id) => remap[id]));
    applySkinWeights(geometry, (_, i) => outputWeights[i]);
    return geometry;
  }
}

export function sideOpening(rows: number[][], from: number, to: number, center: number, half: number) {
  const count = rows[0].length;
  const col = (i: number) => (i + count) % count;
  const loop: number[] = [];
  for (let row = from; row < to; row++) loop.push(rows[row][col(center - half)]);
  for (let j = -half; j < half; j++) loop.push(rows[to][col(center + j)]);
  for (let row = to; row > from; row--) loop.push(rows[row][col(center + half)]);
  for (let j = half; j > -half; j--) loop.push(rows[from][col(center + j)]);
  return {
    loop,
    cuts: (row: number, j: number) => row >= from && row < to && col(j - center + half) < half * 2,
  };
}

/** Partitions the end of a loft into sibling sockets, sharing the webs between them. */
export function splitRim(rim: number[], frontCuts: number[]): number[][] {
  const last = rim.length;
  const loops: number[][] = [];
  let previous = 0;
  for (const cut of [...frontCuts, last / 2]) {
    const front = rim.slice(previous, cut + 1);
    const back = rim.slice(last - cut, previous === 0 ? last : last - previous + 1);
    if (cut === last / 2) back.shift();
    loops.push(front.concat(back));
    previous = cut;
  }
  return loops;
}
