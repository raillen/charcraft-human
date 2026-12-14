import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BUILTIN_PRESETS, DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { Mpfb2RigPreset } from '../../types/character';
import { validateSkinAttributes } from '../anatomy/skinWeights';
import { evaluateLoadedCinevvaClipOnRig } from '../animation/cinevva';
import { ModularCharacterAssembly } from '../characterBuilder';
import { buildConfigMorphDeltas, prepareExportScene } from '../exporters';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { evaluateRigPose, getExtraArmOutward, resetRigToRestPose } from '../rigSystem';
import {
  buildSurfaceAccel,
  queryClosestSurface,
  restoreFlippedTriangleVertices,
} from './garmentClearance';
import { ensureLowPolyResTestProvider } from '../styles/lowpolyres/testProvider';
import { getBakedBody } from '../styles/lowpolyres/morph';
import { ensureMpfb2TestProvider } from '../styles/mpfb2/testProvider';
import { getBakedMpfb2Body } from '../styles/mpfb2/morph';
import { getStyleModule } from '../styles/registry';
import {
  getLoadedMhPackBinding,
  getLoadedMhPackBvhPose,
  getMhPackCatalogSync,
  getMhPackMeshMeta,
  getMhPackSkinMeta,
  loadMhPackCatalog,
} from './index';

ensureMpfb2TestProvider();
ensureLowPolyResTestProvider();

const RIG_PRESETS: readonly Mpfb2RigPreset[] = [
  'default',
  'game_engine',
  'game_engine_with_breast',
  'mixamo',
];

function maxFloatDiff(a: Float32Array, b: Float32Array): number {
  assert.equal(a.length, b.length);
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > max) max = d;
  }
  return max;
}

function assertSkinnedMeshValid(mesh: THREE.SkinnedMesh, boneCount: number, label: string): THREE.Box3 {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  assert.ok(pos && pos.count > 0, `${label}: empty positions`);
  assert.ok(norm && norm.count === pos.count, `${label}: missing/mismatched normals`);
  assert.ok(uv && uv.count === pos.count, `${label}: missing/mismatched uvs`);

  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    assert.ok(
      Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z),
      `${label}: non-finite vertex at ${i}`
    );
    const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Number.isFinite(nLen) && Math.abs(nLen - 1) < 1e-2, `${label}: bad normal length ${nLen}`);
    box.expandByPoint(v);
  }
  const skinCheck = validateSkinAttributes(geo, boneCount);
  assert.equal(skinCheck.valid, true, `${label}: invalid skinning (${skinCheck.reason ?? ''})`);
  return box;
}

test('MakeHuman 65-pack catalog loads synchronously with full counts and built-in presets resolve', async () => {
  const cat = getMhPackCatalogSync() ?? (await loadMhPackCatalog());
  assert.ok(cat, 'catalog.json must load cleanly from public/assets/mhpacks');
  assert.equal(cat.packCount, 65);
  assert.equal(cat.packs.length, 65);
  assert.equal(cat.counts.meshes, 590);
  assert.equal(cat.meshes.length, 590);
  assert.equal(cat.counts.skins, 79);
  assert.equal(cat.skins.length, 79);
  assert.equal(cat.counts.targets, 160);
  assert.equal(cat.targets.length, 160);
  assert.equal(cat.counts.proxies, 7);
  assert.equal(cat.proxies.length, 7);
  assert.equal(cat.counts.poses, 41);
  assert.equal(cat.poses.length, 41);

  for (const preset of BUILTIN_PRESETS) {
    const mh = preset.config.mhpacks;
    if (!mh?.enabled) continue;
    for (const id of [
      mh.hairId,
      mh.topId,
      mh.bottomId,
      mh.dressId,
      mh.suitId,
      mh.underwearId,
      mh.footwearId,
      mh.eyebrowsId,
      mh.eyelashesId,
      mh.eyesId,
      mh.teethId,
      mh.facialhairId,
    ]) {
      if (!id || id === 'none') continue;
      assert.ok(getMhPackMeshMeta(id), `preset ${preset.id} references unknown mesh ${id}`);
    }
    if (mh.skinId) {
      assert.ok(getMhPackSkinMeta(mh.skinId), `preset ${preset.id} references unknown skin ${mh.skinId}`);
    }
  }
});

test('MakeHuman pack meshes fit and skin validly across MPFB2 (4 presets, L0/L1, baby/adult) and LowPolyRes', () => {
  const cat = getMhPackCatalogSync()!;
  const eyesId = cat.meshes.find((m) => m.slot === 'eyes')?.id ?? null;
  const teethId = cat.meshes.find((m) => m.slot === 'teeth')?.id ?? null;
  const hatId = cat.meshes.find((m) => m.slot === 'hat')?.id ?? null;
  const eyewearId = cat.meshes.find((m) => m.slot === 'eyewear')?.id ?? null;
  const glovesId = cat.meshes.find((m) => m.slot === 'gloves')?.id ?? null;

  const configureFullOutfit = (cfg: typeof DEFAULT_CHARACTER_CONFIG) => {
    cfg.mhpacks.enabled = true;
    cfg.mhpacks.hairId = 'hair/short04';
    cfg.mhpacks.topId = 'clothes/toigo_basic_tucked_t-shirt';
    cfg.mhpacks.bottomId = 'clothes/cortu_cargo_pants';
    cfg.mhpacks.footwearId = 'clothes/shoes01';
    cfg.mhpacks.eyebrowsId = 'eyebrows/eyebrow001';
    cfg.mhpacks.eyelashesId = 'eyelashes/eyelashes01';
    cfg.mhpacks.eyesId = eyesId;
    cfg.mhpacks.teethId = teethId;
    cfg.mhpacks.hatId = hatId;
    cfg.mhpacks.eyewearId = eyewearId;
    cfg.mhpacks.glovesId = glovesId;
  };

  for (const preset of RIG_PRESETS) {
    for (const subdiv of [0, 1] as const) {
      const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
      cfg.artStyle = 'mpfb2';
      cfg.mpfb2.rigPreset = preset;
      cfg.mpfb2.subdivisionLevel = subdiv;
      configureFullOutfit(cfg);

      const assembly = new ModularCharacterAssembly(cfg, false);
      try {
        const boneCount = assembly.rig.skeleton.bones.length;
        const skinned: THREE.SkinnedMesh[] = [];
        assembly.rig.root.traverse((obj) => {
          if (obj instanceof THREE.SkinnedMesh && !obj.userData.isOutline) {
            skinned.push(obj);
          }
        });
        assert.ok(
          skinned.some((m) => m.name.startsWith('MH_hair_')),
          `mpfb2 (${preset}, L${subdiv}): missing MH_hair skinned mesh`
        );
        assert.ok(
          skinned.some((m) => m.name.startsWith('MH_top_')),
          `mpfb2 (${preset}, L${subdiv}): missing MH_top skinned mesh`
        );
        assert.ok(
          skinned.some((m) => m.name.startsWith('MH_hat_')),
          `mpfb2 (${preset}, L${subdiv}): missing MH_hat skinned mesh`
        );
        for (const m of skinned) {
          assertSkinnedMeshValid(m, boneCount, `mpfb2:${preset}:L${subdiv}:${m.name}`);
        }
      } finally {
        assembly.dispose();
      }
    }
  }

  // Baby stature parity check between MPFB2 and LowPolyRes
  for (const artStyle of ['mpfb2', 'lowpolyres'] as const) {
    const babyCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    babyCfg.artStyle = artStyle;
    babyCfg.body.age = 'baby';
    configureFullOutfit(babyCfg);
    const assembly = new ModularCharacterAssembly(babyCfg, false);
    try {
      const boneCount = assembly.rig.skeleton.bones.length;
      const hair = assembly.rig.root
        .getObjectByName('MHPack_hair')
        ?.children.find((c): c is THREE.SkinnedMesh => c instanceof THREE.SkinnedMesh);
      assert.ok(hair, `${artStyle} baby: missing MHPack_hair SkinnedMesh`);
      const box = assertSkinnedMeshValid(hair, boneCount, `${artStyle}:baby:hair`);
      assert.ok(box.max.y < 1.05, `${artStyle} baby hair should scale to toddler height (${box.max.y})`);
    } finally {
      assembly.dispose();
    }
  }
});

test('delete_verts garment occlusion hides covered body faces on both L0 and L1 topologies', () => {
  const cat = getMhPackCatalogSync()!;
  let occludingMeshId: string | null = null;
  for (const mesh of cat.meshes) {
    if (!['suit', 'dress', 'top', 'bottom'].includes(mesh.slot)) continue;
    const binding = getLoadedMhPackBinding(mesh.mhclo);
    if (binding && binding.deleteVerts.length > 100) {
      occludingMeshId = mesh.id;
      break;
    }
  }
  assert.ok(occludingMeshId, 'catalog must contain at least one garment with delete_verts');
  const meshMeta = getMhPackMeshMeta(occludingMeshId)!;

  for (const [label, artStyle, subdiv] of [
    ['mpfb2-L1', 'mpfb2', 1],
    ['mpfb2-L0', 'mpfb2', 0],
    ['lowpolyres', 'lowpolyres', 0],
  ] as const) {
    const bareCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    bareCfg.artStyle = artStyle;
    bareCfg.mpfb2.subdivisionLevel = subdiv;
    bareCfg.mhpacks.hairId = 'none';
    bareCfg.mhpacks.topId = null;
    bareCfg.mhpacks.bottomId = null;
    bareCfg.mhpacks.suitId = null;
    bareCfg.mhpacks.dressId = null;
    bareCfg.mhpacks.footwearId = null;
    bareCfg.mhpacks.underwearId = null;

    const bareAssembly = new ModularCharacterAssembly(bareCfg, false);
    const bareBodyName = artStyle === 'mpfb2' ? 'MPFB2_Body' : 'LowPolyRes_Body';
    const bareBody = bareAssembly.rig.root.getObjectByName(bareBodyName) as THREE.SkinnedMesh;
    const bareTriCount = bareBody.geometry.index!.count / 3;
    bareAssembly.dispose();

    const clothedCfg = structuredClone(bareCfg);
    if (meshMeta.slot === 'suit') clothedCfg.mhpacks.suitId = meshMeta.id;
    else if (meshMeta.slot === 'dress') clothedCfg.mhpacks.dressId = meshMeta.id;
    else if (meshMeta.slot === 'top') clothedCfg.mhpacks.topId = meshMeta.id;
    else clothedCfg.mhpacks.bottomId = meshMeta.id;

    const clothedAssembly = new ModularCharacterAssembly(clothedCfg, false);
    try {
      const clothedBody = clothedAssembly.rig.root.getObjectByName(bareBodyName) as THREE.SkinnedMesh;
      const clothedTriCount = clothedBody.geometry.index!.count / 3;
      assert.ok(
        clothedTriCount < bareTriCount,
        `${label} (${meshMeta.id}): expected body triangles reduced (${clothedTriCount} < ${bareTriCount})`
      );
    } finally {
      clothedAssembly.dispose();
    }
  }
});

test('MakeHuman pack morph targets and proxy meshes deform both MPFB2 and LowPolyRes', () => {
  const cat = getMhPackCatalogSync()!;
  const morphTarget =
    cat.targets.find((t) => t.subdir === 'animal' || t.subdir === 'nose') ?? cat.targets[0];
  assert.ok(morphTarget, 'expected at least one morph target in catalog');

  const baseMpfb2 = structuredClone(DEFAULT_CHARACTER_CONFIG);
  baseMpfb2.artStyle = 'mpfb2';
  const morphedMpfb2 = structuredClone(baseMpfb2);
  morphedMpfb2.mhpacks.morphTargets = { [morphTarget.id]: 1.0 };
  const mpfbDiff = maxFloatDiff(
    getBakedMpfb2Body(baseMpfb2).compactPositions,
    getBakedMpfb2Body(morphedMpfb2).compactPositions
  );
  assert.ok(mpfbDiff > 0.002, `expected ${morphTarget.id} to deform MPFB2 vertices (diff=${mpfbDiff})`);

  const baseLowPoly = structuredClone(DEFAULT_CHARACTER_CONFIG);
  baseLowPoly.artStyle = 'lowpolyres';
  const morphedLowPoly = structuredClone(baseLowPoly);
  morphedLowPoly.mhpacks.morphTargets = { [morphTarget.id]: 1.0 };
  const lowPolyDiff = maxFloatDiff(
    getBakedBody(baseLowPoly).compactPositions,
    getBakedBody(morphedLowPoly).compactPositions
  );
  assert.ok(
    lowPolyDiff > 0.002,
    `expected ${morphTarget.id} to deform LowPolyRes vertices (diff=${lowPolyDiff})`
  );

  // Proxy body substitution
  const proxy = cat.proxies[0];
  assert.ok(proxy, 'expected at least one proxy mesh in catalog');
  for (const artStyle of ['mpfb2', 'lowpolyres'] as const) {
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.artStyle = artStyle;
    cfg.mhpacks.proxyId = proxy.id;
    const assembly = new ModularCharacterAssembly(cfg, false);
    try {
      const proxyMesh = assembly.rig.root.getObjectByName(`MHProxy_${proxy.slug}`);
      assert.ok(
        proxyMesh instanceof THREE.SkinnedMesh,
        `${artStyle}: expected MHProxy_${proxy.slug} SkinnedMesh`
      );
      assertSkinnedMeshValid(proxyMesh, assembly.rig.skeleton.bones.length, `${artStyle}:proxy:${proxy.slug}`);
    } finally {
      assembly.dispose();
    }
  }
});

test('restoreFlippedTriangleVertices un-folds clearance pushes that invert triangles', () => {
  // Two triangles sharing an edge; pushing vertex 2 across the shared edge flips both.
  const snapshot = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
  const triangles = new Uint32Array([0, 1, 2, 1, 3, 2]);
  const pushed = snapshot.slice();
  pushed[2 * 3] = 0.9;
  pushed[2 * 3 + 1] = -0.2;
  restoreFlippedTriangleVertices(pushed, triangles, snapshot);
  const normalOf = (pos: Float32Array, a: number, b: number, c: number) => {
    const ux = pos[b * 3] - pos[a * 3];
    const uy = pos[b * 3 + 1] - pos[a * 3 + 1];
    const vx = pos[c * 3] - pos[a * 3];
    const vy = pos[c * 3 + 1] - pos[a * 3 + 1];
    return ux * vy - uy * vx;
  };
  assert.ok(normalOf(pushed, 0, 1, 2) > 0, 'first triangle must keep its snapshot winding');
  assert.ok(normalOf(pushed, 1, 3, 2) > 0, 'second triangle must keep its snapshot winding');
});

function skinnedSurfacePositions(mesh: THREE.SkinnedMesh): { positions: Float32Array; normals: Float32Array } {
  mesh.skeleton.update();
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const idx = geo.index!;
  const positions = new Float32Array(posAttr.count * 3);
  const vertex = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    vertex.fromBufferAttribute(posAttr, i);
    mesh.applyBoneTransform(i, vertex);
    positions[i * 3] = vertex.x;
    positions[i * 3 + 1] = vertex.y;
    positions[i * 3 + 2] = vertex.z;
  }
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < idx.count; i += 3) {
    const ia = idx.getX(i) * 3;
    const ib = idx.getX(i + 1) * 3;
    const ic = idx.getX(i + 2) * 3;
    const ux = positions[ib] - positions[ia];
    const uy = positions[ib + 1] - positions[ia + 1];
    const uz = positions[ib + 2] - positions[ia + 2];
    const vx = positions[ic] - positions[ia];
    const vy = positions[ic + 1] - positions[ia + 1];
    const vz = positions[ic + 2] - positions[ia + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
    normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
    normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length > 1e-8) {
      normals[i] /= length;
      normals[i + 1] /= length;
      normals[i + 2] /= length;
    }
  }
  return { positions, normals };
}

/** Counts body vertices poking more than 3mm outside interior garment panels. */
function countSeverePokes(body: THREE.SkinnedMesh, garments: THREE.SkinnedMesh[], posed: boolean): number {
  const bodySurface = posed
    ? skinnedSurfacePositions(body)
    : {
        positions: body.geometry.attributes.position.array as Float32Array,
        normals: body.geometry.attributes.normal.array as Float32Array,
      };
  const bodyIndex = body.geometry.index!.array as Uint32Array;
  const visibleBodyVerts = new Set<number>();
  for (let i = 0; i < bodyIndex.length; i++) visibleBodyVerts.add(bodyIndex[i]);
  const skinIndex = body.geometry.attributes.skinIndex;
  const skinWeight = body.geometry.attributes.skinWeight;
  const bones = body.skeleton.bones;

  let severeCount = 0;
  for (const garment of garments) {
    const garmentSurface = posed
      ? skinnedSurfacePositions(garment)
      : { positions: garment.geometry.attributes.position.array as Float32Array };
    const garmentTriangles = garment.geometry.index!.array as Uint32Array;
    const garmentAccel = buildSurfaceAccel(
      garmentSurface.positions,
      garmentTriangles,
      undefined,
      0.032,
      true
    );
    const stamps = new Int32Array(garmentTriangles.length / 3);
    const token = { value: 0 };
    const boundarySurfaceDist = garmentAccel.boundarySurfaceDist!;
    for (const vertexIndex of visibleBodyVerts) {
      let externalWeight = 0;
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(vertexIndex, k);
        if (weight <= 0) continue;
        const boneName = bones[skinIndex.getComponent(vertexIndex, k)]?.name ?? '';
        if (/hand|wrist|finger|thumb|index|middle|ring|pinky|forearm|lowerarm|elbowroll|head|neck|jaw|eye/i.test(boneName)) {
          externalWeight += weight;
        }
      }
      if (externalWeight > 0.5) continue;
      const px = bodySurface.positions[vertexIndex * 3];
      const py = bodySurface.positions[vertexIndex * 3 + 1];
      const pz = bodySurface.positions[vertexIndex * 3 + 2];
      const bnx = bodySurface.normals[vertexIndex * 3];
      const bny = bodySurface.normals[vertexIndex * 3 + 1];
      const bnz = bodySurface.normals[vertexIndex * 3 + 2];
      const hit = queryClosestSurface(garmentAccel, px, py, pz, 0.022, stamps, token, bnx, bny, bnz);
      if (!hit) continue;
      if (hit.nx * bnx + hit.ny * bny + hit.nz * bnz < 0.35) continue;
      const signed = (px - hit.qx) * hit.nx + (py - hit.qy) * hit.ny + (pz - hit.qz) * hit.nz;
      const tangentSq = Math.max(0, hit.distSq - signed * signed);
      if (tangentSq > 0.004 * 0.004) continue;
      const ia = garmentTriangles[hit.triIndex * 3];
      const ib = garmentTriangles[hit.triIndex * 3 + 1];
      const ic = garmentTriangles[hit.triIndex * 3 + 2];
      const surfaceDist = hit.b0 * boundarySurfaceDist[ia] + hit.b1 * boundarySurfaceDist[ib] + hit.b2 * boundarySurfaceDist[ic];
      if (surfaceDist < 0.022) continue;
      if (signed > 0.003) severeCount++;
    }
  }
  return severeCount;
}

function collectGarmentMeshes(assembly: ModularCharacterAssembly): THREE.SkinnedMesh[] {
  const garments: THREE.SkinnedMesh[] = [];
  assembly.rig.root.traverse((obj) => {
    if (
      obj instanceof THREE.SkinnedMesh &&
      !obj.userData.isOutline &&
      obj.name.startsWith('MH_') &&
      !/hair|brow|lash/i.test(obj.name)
    ) {
      garments.push(obj);
    }
  });
  return garments;
}

test('garment fit keeps severe skin poke-through near zero in bind and rest pose', () => {
  // Bind thresholds guard the Iteration 9 gains (flip guard + weight smoothing +
  // subdivision); Iteration 8 measured 50+ severe verts in these same cases.
  const cases: Array<{ label: string; config: typeof DEFAULT_CHARACTER_CONFIG; bodyName: string; maxBindSevere: number; maxRestSevere: number }> = [
    {
      label: 'mpfb2-L1 default',
      config: structuredClone(DEFAULT_CHARACTER_CONFIG),
      bodyName: 'MPFB2_Body',
      maxBindSevere: 2,
      maxRestSevere: 10,
    },
    {
      label: 'mpfb2-L1 fem-casualsuit',
      config: structuredClone(BUILTIN_PRESETS.find((p) => p.id === 'preset_fem_casual')!.config),
      bodyName: 'MPFB2_Body',
      maxBindSevere: 3,
      maxRestSevere: 3,
    },
    {
      label: 'lowpolyres default',
      config: (() => {
        const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
        cfg.artStyle = 'lowpolyres';
        return cfg;
      })(),
      bodyName: 'LowPolyRes_Body',
      maxBindSevere: 2,
      maxRestSevere: 2,
    },
  ];

  for (const testCase of cases) {
    const assembly = new ModularCharacterAssembly(testCase.config, false);
    try {
      const body = assembly.rig.root.getObjectByName(testCase.bodyName) as THREE.SkinnedMesh;
      const garments = collectGarmentMeshes(assembly);
      assert.ok(garments.length > 0, `${testCase.label}: expected equipped garments`);
      const bindSevere = countSeverePokes(body, garments, false);
      assert.ok(
        bindSevere <= testCase.maxBindSevere,
        `${testCase.label}: bind severe pokes ${bindSevere} exceeds ${testCase.maxBindSevere}`
      );

      const extraArmOutward = getExtraArmOutward(testCase.config);
      evaluateRigPose(
        assembly.rig,
        assembly.metrics,
        'neutral',
        'none',
        false,
        0,
        testCase.config.body.posture,
        testCase.config.rig.customJoints,
        extraArmOutward,
        { collision: { enabled: testCase.config.rig.preventIntersections, clothing: true } }
      );
      const restSevere = countSeverePokes(body, garments, true);
      assert.ok(
        restSevere <= testCase.maxRestSevere,
        `${testCase.label}: rest-pose severe pokes ${restSevere} exceeds ${testCase.maxRestSevere}`
      );
    } finally {
      assembly.dispose();
    }
  }
});

test('MakeHuman BVH poses retarget cleanly onto both MPFB2 (all presets) and LowPolyRes', () => {
  const cat = getMhPackCatalogSync()!;
  const pose = cat.poses[0];
  assert.ok(pose, 'expected at least one BVH pose in catalog');
  const loaded = getLoadedMhPackBvhPose(pose.id);
  assert.ok(loaded, `BVH pose ${pose.id} must parse cleanly from disk`);

  for (const [label, artStyle, preset] of [
    ['mpfb2:default', 'mpfb2', 'default'],
    ['mpfb2:mixamo', 'mpfb2', 'mixamo'],
    ['lowpolyres', 'lowpolyres', 'default'],
  ] as const) {
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.artStyle = artStyle;
    cfg.mpfb2.rigPreset = preset;
    const styleMod = getStyleModule(artStyle);
    const rig = styleMod.createRig();
    const metrics = styleMod.computeMetrics(cfg);
    styleMod.placeRig?.(rig, metrics, cfg);
    resetRigToRestPose(rig, metrics);

    try {
      for (const bone of rig.allBones) bone.quaternion.identity();
      evaluateLoadedCinevvaClipOnRig(rig, metrics, loaded, 0, {
        rootMotion: 'in-place',
      });
      rig.root.updateMatrixWorld(true);

      const footLPos = new THREE.Vector3();
      const footRPos = new THREE.Vector3();
      rig.footL.getWorldPosition(footLPos);
      rig.footR.getWorldPosition(footRPos);
      const minFootY = Math.min(footLPos.y, footRPos.y);
      assert.ok(Number.isFinite(minFootY) && minFootY >= -0.08, `${label}: feet sank too low (${minFootY})`);

      let anyRotated = false;
      for (const bone of rig.allBones) {
        assert.ok(
          Number.isFinite(bone.quaternion.x) &&
            Number.isFinite(bone.quaternion.y) &&
            Number.isFinite(bone.quaternion.z) &&
            Number.isFinite(bone.quaternion.w),
          `${label}: non-finite bone quaternion on ${bone.name}`
        );
        if (Math.abs(bone.quaternion.w) < 0.999) anyRotated = true;
      }
      assert.ok(anyRotated, `${label}: expected BVH pose to rotate at least one bone`);
    } finally {
      rig.skeletonHelper.dispose();
    }
  }
});

test('exported GLB scene carries config morph deltas as body blendshapes', async () => {
  const cat = getMhPackCatalogSync()!;
  const morphTarget =
    cat.targets.find((t) => t.subdir === 'animal' || t.subdir === 'nose') ?? cat.targets[0];
  assert.ok(morphTarget, 'expected at least one mhpack morph target');
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'mpfb2';
  cfg.body.gender = 'feminine';
  cfg.mpfb2.breastCupSize = 0.8;
  cfg.mhpacks.morphTargets = { [morphTarget.id]: 0.7 };

  const deltas = buildConfigMorphDeltas(cfg);
  const cup = deltas.find((d) => d.name === 'breastCupSize');
  assert.ok(cup, 'expected breastCupSize morph delta');
  assert.equal(cup.influence, 0.8);
  assert.ok(
    deltas.some((d) => d.influence === 0.7),
    'expected mhpack morph target delta with influence 0.7'
  );
  let maxDelta = 0;
  for (const v of cup.delta) maxDelta = Math.max(maxDelta, Math.abs(v));
  assert.ok(maxDelta > 0.001, `breastCupSize delta too small (${maxDelta})`);

  const assembly = new ModularCharacterAssembly(cfg, false);
  try {
    const { scene } = prepareExportScene(
      assembly.rig.root,
      {
        format: 'glb',
        targetEngine: 'generic',
        includeRig: true,
        includeAnimations: false,
        includeTextures: false,
        mergeMeshes: false,
        consolidateMaterials: false,
        scale: 1,
        lodLevel: 'high',
        optimizeGeometry: false,
        pngTransparent: false,
        pngResolution: 1024,
        fileName: 'morph-test',
      },
      deltas
    );
    let body: THREE.SkinnedMesh | null = null;
    scene.traverse((obj) => {
      if (obj.name === 'MPFB2_Body' && obj instanceof THREE.SkinnedMesh) body = obj;
    });
    assert.ok(body, 'expected MPFB2_Body in export scene');
    const morphPositions = (body as THREE.SkinnedMesh).geometry.morphAttributes.position;
    assert.ok(morphPositions, 'expected morphAttributes.position on exported body geometry');
    assert.equal(morphPositions.length, deltas.length);
    assert.ok(
      (body as THREE.SkinnedMesh).morphTargetInfluences?.includes(0.8),
      'expected morphTargetInfluences to include breastCupSize influence'
    );

    // Round-trip-lite: exported glTF JSON actually carries the morph targets.
    if (typeof (globalThis as { FileReader?: unknown }).FileReader === 'undefined') {
      class FileReaderShim {
        result: unknown = null;
        onloadend: (() => void) | null = null;
        readAsArrayBuffer(blob: Blob): void {
          void blob.arrayBuffer().then((ab) => {
            this.result = ab;
            this.onloadend?.();
          });
        }
        readAsDataURL(blob: Blob): void {
          void blob.arrayBuffer().then((ab) => {
            const b64 = Buffer.from(ab).toString('base64');
            this.result = `data:${blob.type};base64,${b64}`;
            this.onloadend?.();
          });
        }
      }
      (globalThis as { FileReader?: unknown }).FileReader = FileReaderShim;
    }
    const gltfJson = (await new Promise<unknown>((resolve, reject) => {
      new GLTFExporter().parse(
        scene,
        (result) => resolve(result),
        (err) => reject(err),
        { binary: false }
      );
    })) as { meshes?: Array<{ extras?: { targetNames?: string[] } }> };
    const targetNames = (gltfJson.meshes ?? []).flatMap((m) => m.extras?.targetNames ?? []);
    assert.ok(targetNames.includes('breastCupSize'), `expected breastCupSize in GLB targetNames (got ${targetNames.join(',')})`);
  } finally {
    assembly.dispose();
  }
});

test('low LOD export decimates the skinned body and keeps skinning valid', () => {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'mpfb2';
  const assembly = new ModularCharacterAssembly(cfg, false);
  try {
    const baseOptions = {
      format: 'glb' as const,
      targetEngine: 'generic' as const,
      includeRig: true,
      includeAnimations: false,
      includeTextures: false,
      mergeMeshes: false,
      consolidateMaterials: false,
      scale: 1,
      optimizeGeometry: true,
      pngTransparent: false,
      pngResolution: 1024 as const,
      fileName: 'lod-test',
    };
    const findBody = (scene: THREE.Object3D): THREE.SkinnedMesh | null => {
      let found: THREE.SkinnedMesh | null = null;
      scene.traverse((obj) => {
        if (obj.name === 'MPFB2_Body' && obj instanceof THREE.SkinnedMesh) found = obj;
      });
      return found;
    };
    const high = prepareExportScene(assembly.rig.root, { ...baseOptions, lodLevel: 'high' });
    const highBody = findBody(high.scene);
    assert.ok(highBody, 'expected MPFB2_Body in high export');
    const highTris = (highBody as THREE.SkinnedMesh).geometry.index!.count / 3;

    const low = prepareExportScene(assembly.rig.root, { ...baseOptions, lodLevel: 'low' });
    const lowBody = findBody(low.scene);
    assert.ok(lowBody, 'expected MPFB2_Body in low export');
    const lowGeo = (lowBody as THREE.SkinnedMesh).geometry;
    const lowTris = lowGeo.index!.count / 3;
    assert.ok(
      lowTris < highTris * 0.7,
      `expected low LOD to cut triangles substantially (${lowTris} vs ${highTris})`
    );
    const skinCheck = validateSkinAttributes(lowGeo, assembly.rig.skeleton.bones.length);
    assert.equal(skinCheck.valid, true, `low LOD skinning invalid: ${skinCheck.reason ?? ''}`);
  } finally {
    assembly.dispose();
  }
});
