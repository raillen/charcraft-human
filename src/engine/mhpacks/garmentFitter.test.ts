import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { evaluateMhcloCompactPositions, parseMhcloBinding } from './mhcloFitter';
import {
  buildSurfaceAccel,
  effectiveLayerOrder,
  enforceMinimumSurfaceClearance,
  fairGarmentBoundaryEdges,
  queryClosestSurface,
  restoreFlippedTriangleVertices,
} from './garmentClearance';

test('evaluateMhcloCompactPositions prevents spikes on extreme extrapolated weights under morph & L1 delta', () => {
  // Construct a small hm08-like reference mesh with 6 vertices:
  // v0..v2 form a small triangle near the hip; v3..v5 serve as x/y/z scale reference pairs.
  const baseFull = new Float32Array([
    0.0, 1.0, 0.1,      // v0
    0.02, 1.0, 0.1,     // v1
    0.0, 1.02, 0.1,     // v2
    -0.5, 1.0, 0.0,     // v3 (x_scale v0)
    0.5, 1.0, 0.0,      // v4 (x_scale v1, dist = 1.0)
    0.0, 0.0, 0.0,      // v5 (y_scale v0)
    0.0, 2.0, 0.0,      // v6 (y_scale v1, dist = 2.0)
    0.0, 1.0, -0.5,     // v7 (z_scale v0)
    0.0, 1.0, 0.5,      // v8 (z_scale v1, dist = 1.0)
  ]);

  const mhcloText = [
    'x_scale 3 4 1.0',
    'y_scale 5 6 2.0',
    'z_scale 7 8 1.0',
    'verts 0',
    // Extreme extrapolated barycentric row (like grinsegold_mars_suit / culturalibre_suitcase)
    '0 1 2 125.0 -254.0 130.0 0.01 0.02 0.03',
  ].join('\n');
  const binding = parseMhcloBinding(mhcloText);

  // 1. On unmorphed base mesh (scaled 0.1x dm->m), stabilized and exact linear match cleanly
  const unmorphedMeters = new Float32Array(baseFull.length);
  for (let i = 0; i < baseFull.length; i++) unmorphedMeters[i] = baseFull[i] * 0.1;
  const exactRest = evaluateMhcloCompactPositions(binding, unmorphedMeters);
  const stableRest = evaluateMhcloCompactPositions(binding, unmorphedMeters, undefined, baseFull);
  for (let c = 0; c < 3; c++) {
    assert.ok(
      Math.abs(exactRest[c] - stableRest[c]) < 1e-4,
      `rest pose parity failed on axis ${c}: exact=${exactRest[c]} stable=${stableRest[c]}`
    );
  }

  // 2. Perturb v1 by just 1.5mm (e.g., morph or L1 Catmull-Clark smoothing delta):
  // Raw linear evaluation explodes by 254 * 1.5mm = 38cm (!); stabilized evaluation must stay < 1cm!
  const morphedMeters = new Float32Array(unmorphedMeters);
  morphedMeters[1 * 3 + 2] += 0.0015; // +1.5mm on v1.z
  const subPos = new Float32Array(morphedMeters);
  subPos[1 * 3 + 2] += 0.0012;
  const globalToCompact = new Int32Array(morphedMeters.length / 3);
  for (let i = 0; i < globalToCompact.length; i++) globalToCompact[i] = i;
  const subdivDelta = { subdividedOriginalPositions: subPos, globalToCompact };

  const rawSpiked = evaluateMhcloCompactPositions(binding, morphedMeters, subdivDelta);
  const stableMorphed = evaluateMhcloCompactPositions(binding, morphedMeters, subdivDelta, baseFull);

  const rawShift = Math.hypot(
    rawSpiked[0] - exactRest[0],
    rawSpiked[1] - exactRest[1],
    rawSpiked[2] - exactRest[2]
  );
  const stableShift = Math.hypot(
    stableMorphed[0] - stableRest[0],
    stableMorphed[1] - stableRest[1],
    stableMorphed[2] - stableRest[2]
  );
  assert.ok(rawShift > 0.3, `expected legacy raw evaluation to spike (got ${rawShift}m)`);
  assert.ok(
    stableShift < 0.01,
    `expected stabilized evaluation to remain spike-free under 1.5mm morph + L1 delta (got ${stableShift}m)`
  );
});

test('enforceMinimumSurfaceClearance auto-detects inverted garment winding and resolves penetration', () => {
  // Build a closed unit sphere body (radius 0.25m)
  const bodyGeo = new THREE.SphereGeometry(0.25, 20, 14);
  const bodyPos = new Float32Array(bodyGeo.attributes.position.array as Float32Array);
  const bodyIdx = new Uint32Array(bodyGeo.index!.array as Uint16Array | Uint32Array);
  const accel = buildSurfaceAccel(bodyPos, bodyIdx);

  // Build a tight garment sphere slightly INSIDE the body (radius 0.242m) with INVERTED winding!
  const gGeo = new THREE.SphereGeometry(0.242, 18, 12);
  const gPos = new Float32Array(gGeo.attributes.position.array as Float32Array);
  const gIdx = new Uint32Array(gGeo.index!.array as Uint16Array | Uint32Array);
  for (let i = 0; i < gIdx.length; i += 3) {
    const tmp = gIdx[i + 1];
    gIdx[i + 1] = gIdx[i + 2];
    gIdx[i + 2] = tmp;
  }

  enforceMinimumSurfaceClearance(gPos, gIdx, accel, 0.004, 0.03);

  let penetrating = 0;
  const vCount = gPos.length / 3;
  for (let i = 0; i < vCount; i++) {
    const px = gPos[i * 3], py = gPos[i * 3 + 1], pz = gPos[i * 3 + 2];
    const hit = queryClosestSurface(accel, px, py, pz, 0.04);
    assert.ok(hit, 'vertex should find nearest sphere surface');
    const sd = (px - hit!.qx) * hit!.nx + (py - hit!.qy) * hit!.ny + (pz - hit!.qz) * hit!.nz;
    if (sd < 0.001) penetrating++;
  }
  assert.equal(penetrating, 0, `expected all inverted-winding garment verts lifted outside body (left=${penetrating})`);
});

test('restoreFlippedTriangleVertices damps partial flips smoothly instead of collapsing straight back', () => {
  // Two triangles sharing an edge; move one vertex across the edge to invert triangle 1
  const snapshot = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    0, 1, 0,
    1, 1, 0,
  ]);
  const tris = new Uint32Array([0, 1, 2, 1, 3, 2]);
  const current = new Float32Array(snapshot);
  // Push v2 slightly past the edge (0,1)->(1,0) so triangle 0 flips
  current[2 * 3] = 0.6;
  current[2 * 3 + 1] = -0.3;

  restoreFlippedTriangleVertices(current, tris, snapshot);

  // Verify triangle 0 is restored to positive (+Z) orientation and remains finite
  const ux = current[3] - current[0], uy = current[4] - current[1];
  const vx = current[6] - current[0], vy = current[7] - current[1];
  const crossZ = ux * vy - uy * vx;
  assert.ok(crossZ > 0, `expected restored triangle to have positive winding (crossZ=${crossZ})`);
});

test('effectiveLayerOrder places untucked tops over bottoms while keeping tucked shirts inside waistbands', () => {
  const pantsOrder = effectiveLayerOrder('bottom', 50, 1, 'clothes/cortu_cargo_pants');
  const untuckedShirtOrder = effectiveLayerOrder('top', 47, 0, 'clothes/elvs_male_shirt_untucked_bd1');
  const tuckedTeeOrder = effectiveLayerOrder('top', 50, 0, 'clothes/toigo_basic_tucked_t-shirt');
  const jacketOrder = effectiveLayerOrder('top', 62, 2, 'clothes/elvs_hooded_sweat_jacket1');

  assert.ok(
    untuckedShirtOrder > pantsOrder,
    `untucked shirt (${untuckedShirtOrder}) must sort outside cargo pants (${pantsOrder})`
  );
  assert.ok(
    tuckedTeeOrder < pantsOrder,
    `tucked t-shirt (${tuckedTeeOrder}) must sort inside cargo pants (${pantsOrder})`
  );
  assert.ok(
    jacketOrder > untuckedShirtOrder,
    `outer jacket (${jacketOrder}) must remain outside untucked shirt (${untuckedShirtOrder})`
  );
});

test('enforceMinimumSurfaceClearance skips non-orthogonal open-edge overhang pulls (waistband below tucked hem)', () => {
  // Inner tucked shirt cylinder ending cleanly at y = 1.055 with outward+upward edge normal
  const innerPos = new Float32Array([
    0.15, 1.055, -0.04,
    0.15, 1.055, 0.04,
    0.145, 1.12, 0.04,
    0.145, 1.12, -0.04,
  ]);
  const innerTris = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const innerAccel = buildSurfaceAccel(innerPos, innerTris);

  // Outer pants waistband rim sitting 4.5cm BELOW the inner hem edge (y = 1.010, already wider at x = 0.158)
  const pantsPos = new Float32Array([
    0.158, 1.010, -0.04,
    0.158, 1.010, 0.04,
    0.160, 0.940, 0.04,
    0.160, 0.940, -0.04,
  ]);
  const pantsTris = new Uint32Array([0, 1, 2, 0, 2, 3]);

  enforceMinimumSurfaceClearance(pantsPos, pantsTris, innerAccel, 0.0055, 0.055, undefined, false, false, 0.016);

  // Waistband rim must NOT flare sideways out into a horn past x=0.165
  assert.ok(
    Math.abs(pantsPos[0] - 0.158) < 0.004 && Math.abs(pantsPos[3] - 0.158) < 0.004,
    `expected waistband top rim to stay seated cleanly instead of flaring (x0=${pantsPos[0]}, x1=${pantsPos[3]})`
  );
});

test('filterBodyIndicesByDeletedVerts preserves a 1-ring exposed border around L0 garment openings', async () => {
  const { filterBodyIndicesByDeletedVerts } = await import('./builder');

  // Build a 4x4 vertex grid (3x3 quads = 18 triangles). Global indices match compact 0..15.
  // Mark rows 1..3 (verts 4..15) as deleted (inside garment), leaving row 0 (verts 0..3) exposed.
  // Deepest row-2..3 triangles touch ONLY rows 2..3 (2+ rings away from row 0), while row-1..2
  // triangles touch row 1 (which touches exposed row 0..1 triangles).
  const indices: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const i0 = r * 4 + c;
      const i1 = i0 + 1;
      const i2 = i0 + 4;
      const i3 = i2 + 1;
      indices.push(i0, i1, i3, i0, i3, i2);
    }
  }
  const renderToCompact = Int32Array.from({ length: 16 }, (_, i) => i);
  const compactToGlobal = Int32Array.from({ length: 16 }, (_, i) => i);
  const deletedGlobal = new Uint8Array(16);
  for (let v = 4; v < 16; v++) deletedGlobal[v] = 1;

  const kept = filterBodyIndicesByDeletedVerts(
    new Uint32Array(indices),
    renderToCompact,
    compactToGlobal,
    deletedGlobal,
    0
  );

  // Row 0..1 (6 tris) have visible vertices -> kept.
  // Row 1..2 (6 tris) border row 1 (exposed to row 0..1) -> kept by 1-ring erosion!
  // Row 2..3 (6 tris) have NO exposed vertices -> safely hidden!
  assert.equal(kept.length / 3, 12, `expected 12 kept tris (6 visible + 6 1-ring border), got ${kept.length / 3}`);
});

test('computeConservativeGarmentOcclusion preserves collar rim skin on garments without delete_verts', async () => {
  const { buildBodySurfaceAccel, computeConservativeGarmentOcclusion } = await import('./garmentClearance');

  // Build an open cylinder strip representing neck+upper chest (radius 0.14m, y from 1.18 to 1.48)
  const segs = 12;
  const rows = 9;
  const bodyPos: number[] = [];
  const bodyTris: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = 1.18 + (r / (rows - 1)) * 0.30; // 1.18..1.48m
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      bodyPos.push(Math.cos(a) * 0.14, y, Math.sin(a) * 0.14);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + sNext;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + sNext;
      bodyTris.push(a, c, b, b, c, d);
    }
  }
  const bPosArr = new Float32Array(bodyPos);
  const bTriArr = new Uint32Array(bodyTris);
  const totalVerts = bPosArr.length / 3;
  const compactToGlobal = Int32Array.from({ length: totalVerts }, (_, i) => i);

  // Build a top garment cylinder ending at collar y = 1.41m (radius 0.1425m, 2.5mm outside body)
  const gPos: number[] = [];
  const gTris: number[] = [];
  for (let r = 0; r < 8; r++) {
    const y = 1.18 + (r / 7) * 0.23; // 1.18..1.41m
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      gPos.push(Math.cos(a) * 0.1425, y, Math.sin(a) * 0.1425);
    }
  }
  for (let r = 0; r < 7; r++) {
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + sNext;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + sNext;
      gTris.push(a, c, b, b, c, d);
    }
  }

  const support: any = {
    globalToCompact: compactToGlobal,
    bodySurface: {
      positions: bPosArr,
      triangles: bTriArr,
      compactWeights: [],
      compactToGlobal,
      subdivisionLevel: 0,
    },
  };
  const layer: any = {
    meshId: 'clothes/test_no_delete_verts_top',
    slot: 'top',
    mhSlot: 'top',
    zDepth: 50,
    binding: { deleteVerts: new Int32Array(0) },
    compactPos: new Float32Array(gPos),
    compactTriangles: new Uint32Array(gTris),
    renderToCompact: Int32Array.from({ length: gPos.length / 3 }, (_, i) => i),
    isOpaque: true,
    canOccludeBody: true,
  };
  buildBodySurfaceAccel(support.bodySurface);
  const deleted = computeConservativeGarmentOcclusion([layer], support, totalVerts);

  assert.ok(deleted, 'expected deep chest interior vertices to be conservatively occluded');
  // Rim row near y=1.405 (row 6: y=1.405m) must remain visible (deleted === 0)
  for (let s = 0; s < segs; s++) {
    const rimIdx = 6 * segs + s;
    assert.equal(deleted![rimIdx], 0, `expected collar rim vertex ${rimIdx} to stay visible`);
  }
  // Deep interior row (row 3: y=1.2925m, >11cm from collar and hem) should be occluded
  assert.equal(deleted![3 * segs], 1, 'expected deep chest interior vertex to be occluded');
});

test('fairGarmentBoundaryEdges smooths sawtooth collar zig-zags without collapsing ring radius', () => {
  const segs = 24;
  const rows = 4;
  const pos: number[] = [];
  const tris: number[] = [];
  for (let r = 0; r < rows; r++) {
    const baseY = 1.3 + r * 0.04;
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      // Inject an alternating +-7mm sawtooth zig-zag on the top collar border row!
      const zigY = r === rows - 1 ? (s % 2 === 0 ? 0.007 : -0.007) : 0;
      pos.push(Math.cos(a) * 0.14, baseY + zigY, Math.sin(a) * 0.14);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + sNext;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + sNext;
      tris.push(a, c, b, b, c, d);
    }
  }

  const compactPos = new Float32Array(pos);
  const compactTris = new Uint32Array(tris);

  const measureCollarZigZag = () => {
    let sumAbsDiff = 0;
    const base = (rows - 1) * segs;
    for (let s = 0; s < segs; s++) {
      const y0 = compactPos[(base + s) * 3 + 1];
      const y1 = compactPos[(base + ((s + 1) % segs)) * 3 + 1];
      sumAbsDiff += Math.abs(y1 - y0);
    }
    return sumAbsDiff / segs;
  };

  const beforeZig = measureCollarZigZag();
  fairGarmentBoundaryEdges(compactPos, compactTris, undefined, 0.003, undefined, 2);
  const afterZig = measureCollarZigZag();

  assert.ok(beforeZig > 0.012, `expected large initial sawtooth (${beforeZig})`);
  assert.ok(
    afterZig < beforeZig * 0.45,
    `expected fairGarmentBoundaryEdges to reduce sawtooth >55% (before=${beforeZig}, after=${afterZig})`
  );
  // Ring radius must stay >= 96% of original 0.14m
  const topBase = (rows - 1) * segs;
  const r0 = Math.hypot(compactPos[topBase * 3], compactPos[topBase * 3 + 2]);
  assert.ok(r0 > 0.134, `collar radius shrank too much: ${r0}`);
});



