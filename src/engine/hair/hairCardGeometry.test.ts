import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { ModularCharacterAssembly } from '../characterBuilder';
import { createHairCardGeometry } from './hairCardGeometry';
import { ensureLowPolyResTestProvider } from '../styles/lowpolyres/testProvider';
import { ensureMpfb2TestProvider } from '../styles/mpfb2/testProvider';

ensureMpfb2TestProvider();
ensureLowPolyResTestProvider();

function assertFinite(geometry: THREE.BufferGeometry, label: string): void {
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  assert.ok(positions && positions.count > 0, `${label}: positions`);
  assert.ok(normals && normals.count === positions.count, `${label}: normals`);
  assert.ok(geometry.attributes.uv, `${label}: UVs`);
  assert.ok(geometry.attributes.color, `${label}: vertex colors`);
  for (let i = 0; i < positions.count; i++) {
    assert.ok(
      Number.isFinite(positions.getX(i)) &&
      Number.isFinite(positions.getY(i)) &&
      Number.isFinite(positions.getZ(i)),
      `${label}: finite vertex ${i}`
    );
    const normalLength = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
    assert.ok(Number.isFinite(normalLength) && normalLength > 0.5, `${label}: normal ${i}`);
  }
}

test('hair cards are finite, alpha-ready, and orient roots to the top of the canvas texture', () => {
  const geometry = createHairCardGeometry({
    points: [
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0.02, 0.04, 0),
      new THREE.Vector3(-0.01, -0.18, 0),
    ],
    baseWidth: 0.08,
    tipWidth: 0.025,
    initialNormal: new THREE.Vector3(0, 0, 1),
    camber: 0.36,
    hairTexture: 'wavy',
    waveAmount: 0.4,
    curlAmount: 0.1,
    rootColor: '#24170f',
    midColor: '#5a3824',
    tipColor: '#a87548',
    lengthSegs: 8,
  });
  try {
    assertFinite(geometry, 'curvedHairCard');
    const uv = geometry.attributes.uv;
    const widthSegs = 4;
    const rootRow = 0;
    const tipRow = 8 * (widthSegs + 1);
    assert.equal(uv.getY(rootRow), 1, 'root must sample the canvas top (solid strand roots)');
    assert.equal(uv.getY(tipRow), 0, 'tip must sample the canvas bottom (jagged alpha prongs)');
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1, 'U stays inside the clamped card');
      assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1, 'V stays inside the clamped card');
    }
  } finally {
    geometry.dispose();
  }
});

test('hair card camber produces sculpted 3D volume instead of a flat paper plane', () => {
  const common = {
    points: [
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0, 0.02, 0),
      new THREE.Vector3(0, -0.18, 0),
    ],
    baseWidth: 0.08,
    tipWidth: 0.015,
    initialNormal: new THREE.Vector3(1, 0, 0),
    hairTexture: 'straight' as const,
    waveAmount: 0,
    curlAmount: 0,
    lengthSegs: 5,
  };
  const flat = createHairCardGeometry({ ...common, camber: 0 });
  const sculpted = createHairCardGeometry({ ...common, camber: 0.4 });
  try {
    assertFinite(flat, 'flatHairCard');
    assertFinite(sculpted, 'sculptedHairCard');
    flat.computeBoundingBox();
    sculpted.computeBoundingBox();
    const flatSpan = flat.boundingBox!.getSize(new THREE.Vector3()).x;
    const sculptedSpan = sculpted.boundingBox!.getSize(new THREE.Vector3()).x;
    assert.ok(sculptedSpan > flatSpan * 1.15, 'camber must add visible lock cross-section volume');
  } finally {
    flat.dispose();
    sculpted.dispose();
  }
});

test('HQ hairstyles expose layered alpha-tested cards and never outline a bald smooth cap', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.mhpacks.enabled = false;
  config.hair.style = 'short_crop';
  config.hair.bangs = 'none';
  config.hair.flyaways = 0;
  config.accessories.headwear = 'none';
  config.shader.outlineEnabled = true;
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    const hair = assembly.rig.root.getObjectByName('Hair');
    assert.ok(hair);
    const shadow = hair.getObjectByName('Hair_Root_Shadow');
    assert.ok(shadow instanceof THREE.Mesh);
    assert.equal(shadow.userData.noOutline, true, 'interior shadow base must never be outlined');
    assert.equal(shadow.castShadow, false, 'interior shadow base must not cast a rigid cap silhouette');

    // Coverage is now dense solid sculpted clumps (reference style) with vertex-color
    // gradients, layered inner/outer so the interior shell never shows as bald scalp.
    let coverage = 0;
    hair.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (!object.name.startsWith('Crown_Cards')) return;
      coverage++;
      assert.ok(object.geometry.attributes.color, `${object.name}: clumps need root→tip vertex gradients`);
      assert.ok(object.geometry.attributes.position.count > 200, `${object.name}: clumps must be dense solids`);
      assert.equal(object.userData.noOutline, true, 'coverage clumps must not be outlined as a cap');
    });
    assert.ok(coverage >= 2, 'crown needs layered inner/outer clump shells');
  } finally {
    assembly.dispose();
  }
});
