import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import {
  BangsStyle,
  HairStyleId,
  HeadShape,
  HeadwearId,
} from '../../types/character';
import { computeFaceLandmarks } from '../anatomy/landmarks';
import { HeadSurfaceParams } from '../anatomy/faceSurface';
import { ModularCharacterAssembly } from '../characterBuilder';
import {
  createCohesiveAfroGeometry,
  createConformingHairCapGeometry,
  getHairCrownEnvelope,
  getHeadwearHairFit,
} from './scalp';
import { createParallelTransportHairLockGeometry } from './hairLocks';

function assertFiniteGeometry(geo: THREE.BufferGeometry, label: string): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  assert.ok(pos && pos.count > 0, `${label}: missing positions`);
  assert.ok(norm && norm.count === pos.count, `${label}: missing/mismatched normals`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(
      Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)),
      `${label}: non-finite vertex at ${i}`
    );
    const nl = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Number.isFinite(nl) && nl > 0.5, `${label}: degenerate normal at ${i}`);
  }
  const idx = geo.index;
  if (idx) {
    assert.ok(idx.count >= 3 && idx.count % 3 === 0, `${label}: invalid index count`);
    for (let i = 0; i < idx.count; i++) {
      const vi = idx.getX(i);
      assert.ok(vi >= 0 && vi < pos.count, `${label}: index out of range`);
    }
  }
}

test('createConformingHairCapGeometry conforms cleanly across all 6 head shapes with finite normals', () => {
  const shapes: HeadShape[] = ['oval', 'round', 'square', 'diamond', 'heart', 'blocky'];
  for (const headShape of shapes) {
    const surfaceParams: HeadSurfaceParams = {
      style: 'highpoly',
      radius: 0.19,
      gender: 'neutral',
      head: { ...DEFAULT_CHARACTER_CONFIG.head, headShape, faceWidth: 1.05 },
    };
    const geo = createConformingHairCapGeometry({
      radius: 0.19,
      faceWidth: 1.05,
      volume: 1.08,
      hatScale: 1.0,
      segments: 24,
      sidePart: 0.3,
      surfaceParams,
      primaryColor: '#4A3423',
      secondaryColor: '#C98A4B',
      highlights: 0.4,
    });
    assertFiniteGeometry(geo, `cap_${headShape}`);
    assert.ok(geo.attributes.color, `cap_${headShape}: expected vertex color attribute`);
  }
});

test('createCohesiveAfroGeometry builds a single cohesive deterministic mesh clearing the eye/face zone', () => {
  const surfaceParams: HeadSurfaceParams = {
    style: 'highpoly',
    radius: 0.19,
    gender: 'feminine',
    head: { ...DEFAULT_CHARACTER_CONFIG.head, headShape: 'round' },
  };
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.head = surfaceParams.head;
  cfg.body.gender = 'feminine';
  const lm = computeFaceLandmarks(cfg, 0.19);

  const geoA = createCohesiveAfroGeometry({
    surfaceParams,
    volume: 1.15,
    length: 1.0,
    hatScale: 1.0,
    afroScale: 1.0,
    polyDensity: 1.0,
    seed: 'PF-FUE6-5JYZ',
    primaryColor: '#3B2314',
    secondaryColor: '#C97B3A',
    highlights: 0.35,
    hairTexture: 'coily',
  });
  const geoB = createCohesiveAfroGeometry({
    surfaceParams,
    volume: 1.15,
    length: 1.0,
    hatScale: 1.0,
    afroScale: 1.0,
    polyDensity: 1.0,
    seed: 'PF-FUE6-5JYZ',
    primaryColor: '#3B2314',
    secondaryColor: '#C97B3A',
    highlights: 0.35,
    hairTexture: 'coily',
  });

  assertFiniteGeometry(geoA, 'cohesiveAfro');
  assert.ok(geoA.attributes.color, 'cohesiveAfro: expected vertex colors');

  // Strict determinism for identical seed
  const posA = geoA.attributes.position;
  const posB = geoB.attributes.position;
  assert.equal(posA.count, posB.count);
  for (let i = 0; i < posA.count; i++) {
    assert.equal(posA.getX(i), posB.getX(i));
    assert.equal(posA.getY(i), posB.getY(i));
    assert.equal(posA.getZ(i), posB.getZ(i));
  }

  // Front eye/face cavity clearance: no afro vertex sits directly in front of the eyes!
  const eyeY = (lm.leftEye.position.y + lm.rightEye.position.y) * 0.5;
  const eyeZ = Math.max(lm.leftEye.position.z, lm.rightEye.position.z);
  const eyeSpanX = Math.abs(lm.leftEye.position.x) * 1.1;
  let invadingEyeVerts = 0;
  for (let i = 0; i < posA.count; i++) {
    const x = posA.getX(i);
    const y = posA.getY(i);
    const z = posA.getZ(i);
    if (Math.abs(x) < eyeSpanX && y < eyeY + 0.025 && y > eyeY - 0.04 && z > eyeZ * 0.8) {
      invadingEyeVerts++;
    }
  }
  assert.equal(invadingEyeVerts, 0, 'cohesiveAfro must not invade the eye region');
});

test('createParallelTransportHairLockGeometry produces twist-free finite meshes along vertical, horizontal, and curved paths', () => {
  const paths: Array<{ name: string; pts: THREE.Vector3[]; initN?: THREE.Vector3 }> = [
    {
      name: 'straight_up_Y',
      pts: [
        new THREE.Vector3(0, 0.2, 0),
        new THREE.Vector3(0, 0.32, 0),
        new THREE.Vector3(0, 0.45, 0),
      ],
      initN: new THREE.Vector3(1, 0, 0),
    },
    {
      name: 'sagittal_mohawk_arc',
      pts: [
        new THREE.Vector3(0, 0.36, 0.14),
        new THREE.Vector3(0, 0.44, 0.08),
        new THREE.Vector3(0, 0.48, -0.02),
      ],
      initN: new THREE.Vector3(1, 0, 0),
    },
    {
      name: 'wavy_cheek_drop',
      pts: [
        new THREE.Vector3(0.14, 0.3, 0.1),
        new THREE.Vector3(0.18, 0.18, 0.08),
        new THREE.Vector3(0.17, 0.04, 0.06),
        new THREE.Vector3(0.15, -0.08, 0.04),
      ],
      initN: new THREE.Vector3(0.85, 0.1, 0.5).normalize(),
    },
  ];

  for (const p of paths) {
    const geo = createParallelTransportHairLockGeometry({
      points: p.pts,
      baseWidth: 0.04,
      tipWidth: 0.008,
      style: 'highpoly',
      polyDensity: 1.0,
      initialNormal: p.initN,
      hairTexture: 'straight',
      waveAmount: 0,
      curlAmount: 0,
      rootColor: '#3B2314',
      midColor: '#5B3A23',
      tipColor: '#B8793E',
    });
    assertFiniteGeometry(geo, p.name);
    assert.ok(geo.attributes.color, `${p.name}: expected vertex color attribute`);

    // Verify strictly outward normal winding on straight vertical lock (axis x=0, z=0)
    if (p.name === 'straight_up_Y') {
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      let outward = 0;
      let inward = 0;
      for (let k = 8; k < pos.count - 10; k++) {
        const px = pos.getX(k);
        const pz = pos.getZ(k);
        const rad = Math.hypot(px, pz);
        if (rad < 1e-5) continue;
        const dot = (px * norm.getX(k) + pz * norm.getZ(k)) / rad;
        if (dot > 0.1) outward++;
        else if (dot < -0.1) inward++;
      }
      assert.ok(outward > 0 && inward === 0, `straight_up_Y normals must point strictly outward (out=${outward}, in=${inward})`);
    }
  }
});

test('wave and curl controls create real low-poly fiber deformation', () => {
  const points = [
    new THREE.Vector3(0, 0.2, 0),
    new THREE.Vector3(0, 0.02, 0),
    new THREE.Vector3(0, -0.18, 0),
  ];
  const make = (texture: 'straight' | 'wavy' | 'curly' | 'coily', curlAmount?: number) =>
    createParallelTransportHairLockGeometry({
      points,
      baseWidth: 0.04,
      tipWidth: 0.008,
      style: 'highpoly',
      polyDensity: 1,
      hairTexture: texture,
      curlAmount,
      rootColor: '#3B2314',
    });
  const straight = make('straight');
  const wavy = make('wavy');
  const curly = make('curly');
  const coily = make('coily');
  try {
    const width = (geometry: THREE.BufferGeometry) => {
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      return Math.max(size.x, size.z);
    };
    assert.ok(width(wavy) > width(straight) * 1.25, 'wavy fiber must bend beyond its ribbon width');
    assert.ok(width(curly) > width(straight) * 1.35, 'curly fiber must form a visible coil');
    assert.ok(coily.attributes.position.count > curly.attributes.position.count, 'coily fiber needs more coil segments');
    assertFiniteGeometry(wavy, 'wavy');
    assertFiniteGeometry(curly, 'curly');
    assertFiniteGeometry(coily, 'coily');
  } finally {
    straight.dispose();
    wavy.dispose();
    curly.dispose();
    coily.dispose();
  }
});

test('all hairstyles, bangs, and headwear combinations build cleanly and deterministically in HQ and Voxel', () => {
  const styles: HairStyleId[] = [
    'bald',
    'short_crop',
    'spiky',
    'side_part',
    'undercut',
    'bob',
    'long_straight',
    'long_curly',
    'lob',
    'shag',
    'wolf_cut',
    'buzz_cut',
    'quiff',
    'fauxhawk',
    'cornrows',
    'locs',
    'space_buns',
    'half_updo',
    'short_curly',
    'single_braid',
    'pixie',
    'wavy_shoulder',
    'curly_afro',
    'ponytail',
    'twin_buns',
    'high_bun',
    'braids',
    'mohawk',
    'pompadour',
    'mullet',
    'afro_puffs',
    'messy_bun',
    'twists',
    'bob_curly',
  ];
  const bangsList: BangsStyle[] = ['none', 'straight', 'side_swept', 'curtain', 'spiky'];
  const headwearList: HeadwearId[] = [
    'none',
    'cap',
    'beanie',
    'fedora',
    'beret',
    'wizard_hat',
    'helmet',
    'crown',
    'headband',
  ];

  const countTreeStats = (root: THREE.Object3D) => {
    let meshes = 0;
    let triangles = 0;
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !obj.userData.isOutline) {
        meshes++;
        const idx = obj.geometry.index;
        const pos = obj.geometry.attributes.position;
        if (idx) triangles += Math.floor(idx.count / 3);
        else if (pos) triangles += Math.floor(pos.count / 3);
      }
    });
    return { meshes, triangles };
  };

  const assembly = new ModularCharacterAssembly(DEFAULT_CHARACTER_CONFIG);
  let afroMeshCount = 0;

  for (let i = 0; i < styles.length; i++) {
    const hs = styles[i];
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.hair.style = hs;
    cfg.hair.bangs = bangsList[i % bangsList.length];
    cfg.accessories.headwear = headwearList[i % headwearList.length];
    cfg.seed = 'PF-PHASE4-TEST';
    assembly.syncConfig(cfg, false);
    const stats = countTreeStats(assembly.rig.root);
    assert.ok(stats.triangles > 0 && stats.meshes > 0, `HQ ${hs}: empty stats`);

    // Check cohesive afro has far fewer meshes than legacy 24-ball afro
    if (hs === 'curly_afro') {
      const cfgNoHat = structuredClone(cfg);
      cfgNoHat.accessories.headwear = 'none';
      cfgNoHat.hair.bangs = 'none';
      assembly.syncConfig(cfgNoHat, false);
      const afroStats = countTreeStats(assembly.rig.root);
      afroMeshCount = afroStats.meshes;

      // Verify determinism on rebuild
      const assembly2 = new ModularCharacterAssembly(cfgNoHat);
      assembly2.syncConfig(cfgNoHat, false);
      const afroStats2 = countTreeStats(assembly2.rig.root);
      assert.equal(afroStats.triangles, afroStats2.triangles, 'curly_afro triangles must be deterministic');
      assert.equal(afroStats.meshes, afroStats2.meshes, 'curly_afro meshes must be deterministic');
    }
  }

  // Verify cohesive afro uses cohesive surface (not 24 separate balls)
  const cfgBald = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfgBald.hair.style = 'bald';
  cfgBald.accessories.headwear = 'none';
  assembly.syncConfig(cfgBald, false);
  const baldMeshes = countTreeStats(assembly.rig.root).meshes;
  const afroExtraMeshes = afroMeshCount - baldMeshes;
  assert.ok(
    afroExtraMeshes > 0 && afroExtraMeshes <= 10,
    `Expected cohesive afro to add <= 10 meshes (1 volume + short accent wisps), got ${afroExtraMeshes}`
  );

  // Voxel parity check across flagship hairstyles + headwear
  for (const hs of ['short_crop', 'mohawk', 'curly_afro', 'bob', 'braids'] as HairStyleId[]) {
    const vCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    vCfg.artStyle = 'voxel';
    vCfg.hair.style = hs;
    vCfg.hair.bangs = 'spiky';
    vCfg.accessories.headwear = hs === 'short_crop' ? 'cap' : 'none';
    assembly.syncConfig(vCfg, false);
    const vStats = countTreeStats(assembly.rig.root);
    assert.ok(vStats.triangles > 0 && vStats.triangles < 5000, `Voxel ${hs}: unexpected polycount ${vStats.triangles}`);
  }

});

test('strand density changes layered fiber density without changing the hairstyle', () => {
  const triangles = (density: number) => {
    const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
    config.hair.style = 'long_straight';
    config.hair.texture = 'straight';
    config.hair.waveAmount = 0;
    config.hair.curlAmount = 0;
    config.hair.bangs = 'none';
    config.hair.flyaways = 0;
    config.hair.strandDensity = density;
    config.accessories.headwear = 'none';
    const assembly = new ModularCharacterAssembly(config, false);
    let count = 0;
    try {
      const fibers = assembly.rig.root.getObjectByName('Long_Layered_Fibers');
      assert.ok(fibers instanceof THREE.Mesh);
      const index = fibers.geometry.index;
      if (index) count += index.count / 3;
    } finally {
      assembly.dispose();
    }
    return count;
  };
  assert.ok(triangles(1.5) > triangles(0.6) * 1.2);
});

test('new haircut styles produce distinct procedural structures', () => {
  const cases: Array<[HairStyleId, string]> = [
    ['long_straight', 'Long_Layered_Fibers'],
    ['lob', 'Long_Layered_Fibers'],
    ['shag', 'Long_Layered_Fibers'],
    ['wolf_cut', 'Pixie_Layered_Locks'],
    ['buzz_cut', 'Buzz_Stubble'],
    ['quiff', 'Quiff_Clumps'],
    ['fauxhawk', 'Fauxhawk_Crest'],
    ['cornrows', 'Cornrow_Braids'],
    ['locs', 'LowPoly_Locs'],
  ];
  for (const [style, meshName] of cases) {
    const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
    config.hair.style = style;
    config.accessories.headwear = 'none';
    const assembly = new ModularCharacterAssembly(config, false);
    try {
      assert.ok(assembly.rig.root.getObjectByName(meshName), `${style}: missing ${meshName}`);
    } finally {
      assembly.dispose();
    }
  }
});

test('headwear fit envelope keeps crowns above voluminous hair', () => {
  // Headwear fit envelope sanity check: crown elevates cleanly over curly_afro
  const cfgAfroCrown = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfgAfroCrown.hair.style = 'curly_afro';
  cfgAfroCrown.accessories.headwear = 'crown';
  const surf: HeadSurfaceParams = {
    style: 'highpoly',
    radius: 0.19,
    head: cfgAfroCrown.head,
    gender: cfgAfroCrown.body.gender,
    eyes: cfgAfroCrown.eyes,
  };
  const lm = computeFaceLandmarks(cfgAfroCrown, 0.19);
  const envAfro = getHairCrownEnvelope(cfgAfroCrown, surf, lm);
  cfgAfroCrown.hair.style = 'bald';
  const envBald = getHairCrownEnvelope(cfgAfroCrown, surf, lm);
  assert.ok(envAfro.topY > envBald.topY + 0.04, 'Afro crown envelope must sit clearly above bald crown');
  assert.equal(getHeadwearHairFit('helmet').suppressAllHair, true);
  assert.equal(getHeadwearHairFit('beanie').suppressTopLocks, true);
});

test('headwear hides covered upper crown hair while keeping visible lower hair and bangs', () => {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.hair.style = 'long_straight';
  cfg.hair.bangs = 'curtain';
  cfg.accessories.headwear = 'none';
  const assembly = new ModularCharacterAssembly(cfg, false);
  const countHairTris = () => {
    const hair = assembly.rig.root.getObjectByName('Hair');
    let tris = 0;
    hair?.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry.index) {
        tris += obj.geometry.index.count / 3;
      }
    });
    return tris;
  };
  try {
    const openTris = countHairTris();
    for (const hat of ['cap', 'beanie', 'fedora'] as HeadwearId[]) {
      const hCfg = structuredClone(cfg);
      hCfg.accessories.headwear = hat;
      assembly.syncConfig(hCfg, false);
      const hatTris = countHairTris();
      assert.ok(hatTris > 0 && hatTris < openTris, `${hat}: expected covered crown stripped (${hatTris} < ${openTris})`);
      assert.ok(assembly.rig.root.getObjectByName('Bangs_Cards'), `${hat}: bangs below brim must stay visible`);
      assert.ok(assembly.rig.root.getObjectByName('Long_Layered_Fibers'), `${hat}: long hair below brim must stay visible`);
    }
  } finally {
    assembly.dispose();
  }
});
