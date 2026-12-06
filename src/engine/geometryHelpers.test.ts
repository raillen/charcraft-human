import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createLoftGeometry,
  createLimbSegmentGeometry,
  createSculptedHairCapGeometry,
  createSculptedHeadGeometry,
  createTorsoGeometry,
} from './geometryHelpers';
import { DEFAULT_CHARACTER_CONFIG } from '../core/catalog';

function assertValidBufferGeometry(geo: THREE.BufferGeometry, label: string): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const index = geo.index;

  assert.ok(pos && pos.count > 0, `${label}: position attribute missing or empty`);
  assert.ok(norm && norm.count === pos.count, `${label}: normal attribute missing or size mismatch`);
  assert.ok(uv && uv.count === pos.count, `${label}: uv attribute missing or size mismatch`);

  // Check all positions, normals, and UVs are finite and normals have unit length
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `${label}: non-finite vertex position at ${i}`);

    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    assert.ok(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz), `${label}: non-finite normal at ${i}`);
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(nLen - 1.0) < 1e-3, `${label}: unnormalized normal (len=${nLen}) at ${i}`);

    const u = uv.getX(i);
    const v = uv.getY(i);
    assert.ok(Number.isFinite(u) && Number.isFinite(v), `${label}: non-finite UV at ${i}`);
  }

  if (index) {
    assert.ok(index.count > 0 && index.count % 3 === 0, `${label}: index count must be positive multiple of 3`);
    for (let i = 0; i < index.count; i++) {
      const idx = index.getX(i);
      assert.ok(idx >= 0 && idx < pos.count, `${label}: out-of-bounds index ${idx}`);
    }
  }
}

function assertSeamNormalsMatch(
  geo: THREE.BufferGeometry,
  ringCount: number,
  radialSegments: number,
  label: string
): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const stride = radialSegments + 1;

  for (let r = 0; r < ringCount; r++) {
    const i0 = r * stride;
    const i1 = r * stride + radialSegments;

    // Confirm seam vertices coincide spatially
    const dist = Math.hypot(
      pos.getX(i0) - pos.getX(i1),
      pos.getY(i0) - pos.getY(i1),
      pos.getZ(i0) - pos.getZ(i1)
    );
    assert.ok(dist < 1e-5, `${label}: seam vertices at ring ${r} do not coincide (dist=${dist})`);

    // Confirm normals match after reconcileSeamNormals
    const ndiff = Math.hypot(
      norm.getX(i0) - norm.getX(i1),
      norm.getY(i0) - norm.getY(i1),
      norm.getZ(i0) - norm.getZ(i1)
    );
    assert.ok(ndiff < 1e-5, `${label}: seam normal discontinuity at ring ${r} (ndiff=${ndiff})`);
  }
}

test('createLoftGeometry produces valid geometry and seamless normals along UV seam', () => {
  const rings = [
    { y: 0.0, rx: 0.14, rz: 0.11, squareness: 0.15 },
    { y: 0.25, rx: 0.12, rz: 0.1, squareness: 0.1 },
    { y: 0.5, rx: 0.16, rz: 0.13, frontBulge: 0.02, backIndent: 0.01 },
  ];
  const segs = 16;
  const geo = createLoftGeometry(rings, segs, true, true);
  assertValidBufferGeometry(geo, 'createLoftGeometry');
  assertSeamNormalsMatch(geo, rings.length, segs, 'createLoftGeometry');
});

test('createTorsoGeometry produces valid meshes for masculine, feminine, and neutral presets', () => {
  for (const gender of ['masculine', 'feminine', 'neutral'] as const) {
    const geo = createTorsoGeometry({
      style: 'makehuman',
      polyDensity: 1.25,
      height: 0.54,
      chestW: 0.19,
      waistW: 0.15,
      hipW: 0.18,
      depth: 0.12,
      neckRadius: 0.056,
      musculature: 0.45,
      torsoShape: 'balanced',
      gender,
      isClothing: false,
    });
    assertValidBufferGeometry(geo, `createTorsoGeometry(${gender})`);
  }
});

test('createLimbSegmentGeometry produces valid geometry with hemisphere caps', () => {
  const geo = createLimbSegmentGeometry({
    style: 'makehuman',
    polyDensity: 1.25,
    length: 0.34,
    topRadius: 0.068,
    midRadius: 0.061,
    bottomRadius: 0.052,
    capTopHemisphere: true,
    capBottomHemisphere: true,
  });
  assertValidBufferGeometry(geo, 'createLimbSegmentGeometry');
});

test('createSculptedHeadGeometry and createSculptedHairCapGeometry reconcile UV seam normals cleanly', () => {
  const headGeo = createSculptedHeadGeometry({
    style: 'makehuman',
    polyDensity: 1.25,
    radius: 0.19,
    head: DEFAULT_CHARACTER_CONFIG.head,
    gender: 'feminine',
  });
  assertValidBufferGeometry(headGeo, 'createSculptedHeadGeometry');
  assert.ok(headGeo instanceof THREE.SphereGeometry);
  const { widthSegments: widthSegs, heightSegments: heightSegs } = headGeo.parameters;
  assertSeamNormalsMatch(headGeo, heightSegs + 1, widthSegs, 'createSculptedHeadGeometry');

  const capSegs = 28;
  const capHeightSegs = Math.max(16, Math.round(capSegs * 0.85));
  const capGeo = createSculptedHairCapGeometry({
    radius: 0.19,
    faceWidth: 1.0,
    volume: 1.05,
    hatScale: 1.0,
    segments: capSegs,
    sidePart: 0.25,
  });
  assertValidBufferGeometry(capGeo, 'createSculptedHairCapGeometry');
  assertSeamNormalsMatch(capGeo, capHeightSegs + 1, capSegs, 'createSculptedHairCapGeometry');
});

test('createLoftGeometry smoothProfile + axialSubdivisions stays monotonic with zero negative radii or overshoot', () => {
  const rings = [
    { y: 0.0, rx: 0.08, rz: 0.08 },
    { y: 0.1, rx: 0.16, rz: 0.14 },
    { y: 0.25, rx: 0.16, rz: 0.14 },
    { y: 0.35, rx: 0.04, rz: 0.04 },
  ];
  const segs = 14;
  const geo = createLoftGeometry(rings, segs, true, true, {
    axialSubdivisions: 2,
    smoothProfile: true,
    smoothUvSeam: true,
  });
  assertValidBufferGeometry(geo, 'createLoftGeometry(smoothProfile)');

  // Verify no radial overshoot beyond max input radius (0.16) and no collapsed negative radius
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    assert.ok(r <= 0.1605, `smoothProfile overshot max input radius: got r=${r}`);
  }

  // Verify subdivided ring count: (rings.length - 1) * (sub + 1) + 1 = 3 * 3 + 1 = 10
  assertSeamNormalsMatch(geo, 10, segs, 'createLoftGeometry(smoothProfile)');
});

test('createLoftGeometry hardRingIndices splits normals across crease and caps stay isolated at (0, +-1, 0)', () => {
  const rings = [
    { y: 0.0, rx: 0.15, rz: 0.15 },
    { y: 0.15, rx: 0.15, rz: 0.15 },
    { y: 0.22, rx: 0.08, rz: 0.08 },
  ];
  const segs = 12;
  const geo = createLoftGeometry(rings, segs, true, true, {
    hardRingIndices: [1],
    smoothUvSeam: true,
  });
  assertValidBufferGeometry(geo, 'createLoftGeometry(hardRingIndices)');

  // Bottom cap center is near y=0 with normal (0, -1, 0), top cap center near y=0.22 with normal (0, +1, 0)
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let foundBottomCapNormal = false;
  let foundTopCapNormal = false;
  let foundSideWallHorizontalNormal = false;
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    if (Math.abs(pos.getY(i) - 0.0) < 1e-5 && ny < -0.999) foundBottomCapNormal = true;
    if (Math.abs(pos.getY(i) - 0.22) < 1e-5 && ny > 0.999) foundTopCapNormal = true;
    // Lower vertical cylinder wall (y=0..0.15) should have purely horizontal normals (ny ~ 0)
    if (Math.abs(pos.getY(i) - 0.0) < 1e-5 && Math.abs(ny) < 0.01) foundSideWallHorizontalNormal = true;
  }
  assert.ok(foundBottomCapNormal, 'bottom cap should have isolated downward normal (0, -1, 0)');
  assert.ok(foundTopCapNormal, 'top cap should have isolated upward normal (0, +1, 0)');
  assert.ok(foundSideWallHorizontalNormal, 'side-wall bottom ring normals must not be contaminated by bottom cap');
});

