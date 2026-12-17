import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSurfaceAccel,
  cloneSurfaceAccelForRefit,
  computeCompactSmoothNormals,
  computeCompactSmoothNormalsInto,
  createClosestSurfaceHit,
  queryClosestSurface,
  queryClosestSurfaceInto,
  refitSurfaceAccel,
} from './garmentClearance';

function createUnitCubeMesh(): { positions: Float32Array; triangles: Uint32Array } {
  const positions = new Float32Array([
    -0.5, -0.5, -0.5,
     0.5, -0.5, -0.5,
     0.5,  0.5, -0.5,
    -0.5,  0.5, -0.5,
    -0.5, -0.5,  0.5,
     0.5, -0.5,  0.5,
     0.5,  0.5,  0.5,
    -0.5,  0.5,  0.5,
  ]);
  const triangles = new Uint32Array([
    4, 5, 6, 4, 6, 7, // +Z
    1, 0, 3, 1, 3, 2, // -Z
    5, 1, 2, 5, 2, 6, // +X
    0, 4, 7, 0, 7, 3, // -X
    7, 6, 2, 7, 2, 3, // +Y
    0, 1, 5, 0, 5, 4, // -Y
  ]);
  return { positions, triangles };
}

test('computeCompactSmoothNormalsInto produces identical normals to computeCompactSmoothNormals', () => {
  const { positions, triangles } = createUnitCubeMesh();
  const expected = computeCompactSmoothNormals(positions, triangles);
  const actual = new Float32Array(positions.length);
  // Fill with garbage first to confirm zero-allocation buffer is cleanly reset
  actual.fill(999);
  computeCompactSmoothNormalsInto(positions, triangles, actual);

  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) < 1e-6, `mismatch at ${i}: ${actual[i]} vs ${expected[i]}`);
  }
});

test('queryClosestSurfaceInto matches queryClosestSurface for hits, normal preference, and root AABB misses', () => {
  const { positions, triangles } = createUnitCubeMesh();
  const accel = buildSurfaceAccel(positions, triangles);
  const reusableHit = createClosestSurfaceHit();

  const queries: Array<[number, number, number, number, number?, number?, number?]> = [
    [0.05, 0.1, 0.72, 0.5],
    [-0.65, 0.2, -0.1, 0.4],
    [0.1, 0.85, 0.1, 0.6, 0, 1, 0],
    [0.52, 0.52, 0.52, 0.3],
    // Far outside root AABB (fast reject)
    [4.0, 4.0, 4.0, 0.25],
    // Inside search radius but slightly beyond actual face distance
    [0.0, 0.0, 0.8, 0.2],
  ];

  for (const [px, py, pz, maxDist, pnx, pny, pnz] of queries) {
    const expected = queryClosestSurface(accel, px, py, pz, maxDist, undefined, undefined, pnx, pny, pnz);
    const found = queryClosestSurfaceInto(accel, px, py, pz, maxDist, reusableHit, pnx, pny, pnz);

    if (!expected) {
      assert.equal(found, false, `expected miss for (${px},${py},${pz})`);
      continue;
    }

    assert.equal(found, true, `expected hit for (${px},${py},${pz})`);
    assert.equal(reusableHit.triIndex, expected.triIndex);
    assert.ok(Math.abs(reusableHit.distSq - expected.distSq) < 1e-7);
    assert.ok(Math.abs(reusableHit.qx - expected.qx) < 1e-6);
    assert.ok(Math.abs(reusableHit.qy - expected.qy) < 1e-6);
    assert.ok(Math.abs(reusableHit.qz - expected.qz) < 1e-6);
    assert.ok(Math.abs(reusableHit.nx - expected.nx) < 1e-6);
    assert.ok(Math.abs(reusableHit.ny - expected.ny) < 1e-6);
    assert.ok(Math.abs(reusableHit.nz - expected.nz) < 1e-6);
  }
});

test('cloneSurfaceAccelForRefit and refitSurfaceAccel track deformed geometry without mutating template', () => {
  const { positions, triangles } = createUnitCubeMesh();
  const template = buildSurfaceAccel(positions, triangles);
  const templateRootMinX = template.bvh.nodeBounds[0];

  const cloned = cloneSurfaceAccelForRefit(template);
  const shifted = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    shifted[i] = positions[i] + 2.5;
    shifted[i + 1] = positions[i + 1] - 1.0;
    shifted[i + 2] = positions[i + 2] + 0.5;
  }

  refitSurfaceAccel(cloned, shifted);

  // Template must remain untouched at the origin
  assert.equal(template.bvh.nodeBounds[0], templateRootMinX);
  assert.ok(Math.abs(cloned.bvh.nodeBounds[0] - 2.0) < 1e-6);

  const hit = createClosestSurfaceHit();
  const foundAtNewPos = queryClosestSurfaceInto(cloned, 2.5, -1.0, 1.15, 0.3, hit);
  assert.equal(foundAtNewPos, true);
  assert.ok(Math.abs(hit.qz - 1.0) < 1e-5, `expected +Z face at z=1.0, got ${hit.qz}`);
  assert.ok(Math.abs(Math.sqrt(hit.distSq) - 0.15) < 1e-5);

  // Old origin should now miss
  const foundAtOldPos = queryClosestSurfaceInto(cloned, 0, 0, 0.65, 0.3, hit);
  assert.equal(foundAtOldPos, false);
});
