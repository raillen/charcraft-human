import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DEFAULT_CREATURE_PARAMS,
  computeCreatureGeometrySignature,
  normalizeCreatureParams,
  resolveCreaturePresetPatch,
  shouldSuppressBottomWardrobe,
  shouldSuppressFootwearWardrobe,
  shouldSuppressWardrobeSlot,
} from './creatureConfig';
import {
  HM08_CREATURE_FACE_VERTICES,
  applyCreatureHm08Sculpting,
  computeLevel2WaistCutY,
} from './creatureFaceSculpt';
import {
  computeCreatureAnkleStumps,
  computeCreatureDeletedGlobalVerts,
  computeCreatureTailSpinePoints,
  mergeDeletedGlobalVerts,
} from './creatureHybridBody';
import {
  applyCreatureSkinPattern,
  evaluateCreaturePatternField,
  parseHexColorRgb,
} from './creatureSkinOverlay';
import { evaluateTailSegmentWave } from './creatureMotion';

test('normalizeCreatureParams clamps out-of-range values and falls back on invalid enums', () => {
  const normalized = normalizeCreatureParams({
    morphology: 'dragon' as never,
    legType: 'wheels' as never,
    tailType: 'serpent',
    tailLength: 99,
    tailThickness: -2,
    tailCoil: 3,
    finScale: -1,
    snoutLength: 5,
    snoutWidth: 0.1,
    fangSize: Number.NaN,
    hornStyle: 'bull',
    hornSize: 10,
    hornColor: '',
    beastEarStyle: 'invalid' as never,
    pupilShape: 'slit_vertical',
    skinPattern: 'scales',
    skinPatternColor: '   ',
    skinPatternIntensity: 2,
  });

  assert.equal(normalized.morphology, 'humanoid');
  assert.equal(normalized.legType, 'human');
  assert.equal(normalized.tailType, 'serpent');
  assert.equal(normalized.tailLength, 1.6);
  assert.equal(normalized.tailThickness, 0.6);
  assert.equal(normalized.tailCoil, 1);
  assert.equal(normalized.finScale, 0);
  assert.equal(normalized.snoutLength, 1);
  assert.equal(normalized.snoutWidth, 0.7);
  assert.equal(normalized.fangSize, DEFAULT_CREATURE_PARAMS.fangSize);
  assert.equal(normalized.hornStyle, 'bull');
  assert.equal(normalized.hornSize, 1.6);
  assert.equal(normalized.hornColor, DEFAULT_CREATURE_PARAMS.hornColor);
  assert.equal(normalized.beastEarStyle, 'human');
  assert.equal(normalized.pupilShape, 'slit_vertical');
  assert.equal(normalized.skinPatternColor, DEFAULT_CREATURE_PARAMS.skinPatternColor);
  assert.equal(normalized.skinPatternIntensity, 1);
});

test('resolveCreaturePresetPatch produces distinct valid Level 1 and Level 2 archetypes', () => {
  const minotaur = normalizeCreatureParams(resolveCreaturePresetPatch('minotaur'));
  assert.equal(minotaur.legType, 'hoofed');
  assert.equal(minotaur.tailType, 'bovine');
  assert.equal(minotaur.hornStyle, 'bull');
  assert.equal(shouldSuppressBottomWardrobe(minotaur), false);
  assert.equal(shouldSuppressFootwearWardrobe(minotaur), true);

  const werewolf = normalizeCreatureParams(resolveCreaturePresetPatch('werewolf'));
  assert.equal(werewolf.legType, 'pawed');
  assert.equal(werewolf.tailType, 'lupine');
  assert.equal(shouldSuppressFootwearWardrobe(werewolf), true);

  const naga = normalizeCreatureParams(resolveCreaturePresetPatch('naga'));
  assert.equal(naga.tailType, 'serpent');
  assert.equal(shouldSuppressBottomWardrobe(naga), true);
  assert.equal(shouldSuppressFootwearWardrobe(naga), true);
  assert.equal(shouldSuppressWardrobeSlot('top', naga), false);
  assert.equal(shouldSuppressWardrobeSlot('bottom', naga), true);
  assert.equal(shouldSuppressWardrobeSlot('underwear', naga), true);
  assert.equal(shouldSuppressWardrobeSlot('dress', naga), true);
  assert.equal(shouldSuppressWardrobeSlot('suit', naga), true);
  assert.equal(shouldSuppressWardrobeSlot('footwear', naga), true);

  const mermaid = normalizeCreatureParams(resolveCreaturePresetPatch('mermaid'));
  assert.equal(mermaid.tailType, 'mermaid');
  assert.equal(shouldSuppressBottomWardrobe(mermaid), true);
  assert.equal(shouldSuppressFootwearWardrobe(mermaid), true);

  assert.notEqual(
    computeCreatureGeometrySignature(minotaur),
    computeCreatureGeometrySignature(naga)
  );
});

test('applyCreatureHm08Sculpting pushes snout forward, protects eyes, and shapes digitigrade legs', () => {
  const fullVerts = 13380;
  const fullPositions = new Float32Array(fullVerts * 3);
  const putFull = (gi: number, x: number, y: number, z: number) => {
    fullPositions[gi * 3] = x;
    fullPositions[gi * 3 + 1] = y;
    fullPositions[gi * 3 + 2] = z;
  };
  putFull(HM08_CREATURE_FACE_VERTICES.noseBridge, 0, 1.62, 0.085);
  putFull(HM08_CREATURE_FACE_VERTICES.noseTip, 0, 1.59, 0.11);
  putFull(HM08_CREATURE_FACE_VERTICES.mouthCenter, 0, 1.55, 0.092);
  putFull(HM08_CREATURE_FACE_VERTICES.chinTip, 0, 1.51, 0.088);
  putFull(HM08_CREATURE_FACE_VERTICES.browL, 0.032, 1.64, 0.085);
  putFull(HM08_CREATURE_FACE_VERTICES.browR, -0.032, 1.64, 0.085);
  putFull(HM08_CREATURE_FACE_VERTICES.earL, 0.082, 1.61, 0.0);
  putFull(HM08_CREATURE_FACE_VERTICES.earR, -0.082, 1.61, 0.0);
  putFull(HM08_CREATURE_FACE_VERTICES.jawL, 0.048, 1.54, 0.02);
  putFull(HM08_CREATURE_FACE_VERTICES.jawR, -0.048, 1.54, 0.02);

  // Compact layout:
  // 0: nose tip, 1: left eye socket center, 2: right knee, 3: right hock/ankle, 4-11: waist ring
  const compactPositions = new Float32Array([
    0, 1.59, 0.11,
    0.031, 1.62, 0.072,
    0.1, 0.50, 0.02,
    0.1, 0.14, -0.01,
    -0.13, 0.98, 0.0,
    0.13, 0.98, 0.0,
    0.0, 0.98, 0.09,
    0.0, 0.98, -0.09,
    -0.10, 0.99, 0.06,
    0.10, 0.99, 0.06,
    -0.10, 0.99, -0.06,
    0.10, 0.99, -0.06,
  ]);
  const headInf = new Float32Array([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const thighInf = new Float32Array([0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const shinInf = new Float32Array([0, 0, 0.4, 0.7, 0, 0, 0, 0, 0, 0, 0, 0]);
  const footInf = new Float32Array([0, 0, 0, 0.3, 0, 0, 0, 0, 0, 0, 0, 0]);

  const creature = normalizeCreatureParams(resolveCreaturePresetPatch('werewolf'));
  const before = new Float32Array(compactPositions);
  const res = applyCreatureHm08Sculpting({
    compactPositions,
    fullPositions,
    headInfluence: headInf,
    thighInfluence: thighInf,
    shinInfluence: shinInf,
    footInfluence: footInf,
    eyeL: [0.031, 1.62, 0.072],
    eyeR: [-0.031, 1.62, 0.072],
    hipY: 0.90,
    kneeY: 0.50,
    ankleY: 0.09,
    neckY: 1.44,
    creature,
  });

  // Every output coordinate stays finite
  for (let i = 0; i < compactPositions.length; i++) {
    assert.ok(Number.isFinite(compactPositions[i]), `coord ${i} is not finite`);
  }
  // Snout tip protrudes strictly forward (+Z)
  assert.ok(compactPositions[2] > before[2] + 0.02, 'snout tip did not protrude forward');
  // Eye socket center protected from snout distortion
  assert.ok(
    Math.abs(compactPositions[5] - before[5]) < 0.005,
    'eye socket center moved too much'
  );
  // Digitigrade knee pushed forward (+Z), hock swept backward (-Z) and lifted (+Y)
  assert.ok(compactPositions[8] > before[8] + 0.02, 'digitigrade knee did not move forward');
  assert.ok(compactPositions[11] < before[11] - 0.02, 'digitigrade hock did not sweep backward');
  assert.ok(compactPositions[10] > before[10] + 0.01, 'digitigrade hock did not lift');
  assert.ok(res.waistCutY > 0.90 && res.waistCutY < 1.44);
});

test('computeCreatureTailSpinePoints stays finite and grounded for all tail types', () => {
  const hipsPos = new THREE.Vector3(0, 0.92, 0);
  const waistRim = {
    waistCutY: computeLevel2WaistCutY(0.92, 1.44),
    waistRimRx: 0.14,
    waistRimRz: 0.10,
    waistRimCenterX: 0,
    waistRimCenterZ: 0,
  };

  for (const morph of ['minotaur', 'werewolf', 'naga', 'mermaid'] as const) {
    const creature = normalizeCreatureParams(resolveCreaturePresetPatch(morph));
    const { points, radiiX, radiiY } = computeCreatureTailSpinePoints(hipsPos, waistRim, creature, 7);
    assert.equal(points.length, 8);
    assert.equal(radiiX.length, 8);
    assert.equal(radiiY.length, 8);
    for (let i = 0; i < points.length; i++) {
      assert.ok(Number.isFinite(points[i].x) && Number.isFinite(points[i].y) && Number.isFinite(points[i].z));
      assert.ok(points[i].y >= 0, `${morph} tail point ${i} dipped underground: ${points[i].y}`);
      assert.ok(radiiX[i] > 0 && radiiY[i] > 0);
    }
  }
});

test('computeCreatureDeletedGlobalVerts hides pelvis/legs for Level 2 while preserving arms', () => {
  const compactPositions = new Float32Array([
    0, 0.60, 0,   // pelvis/thigh below waist
    0.45, 0.72, 0, // hand lowered below waist but arm weight = 1
    0, 1.25, 0,   // upper chest
  ]);
  const compactToGlobal = new Int32Array([10, 20, 30]);
  const legFootWeights = new Float32Array([1, 0, 0]);
  const armWeights = new Float32Array([0, 1, 0]);
  const naga = normalizeCreatureParams(resolveCreaturePresetPatch('naga'));
  const mask = computeCreatureDeletedGlobalVerts(
    compactPositions,
    compactToGlobal,
    50,
    legFootWeights,
    armWeights,
    0.98,
    0.09,
    naga
  );
  assert.ok(mask !== null);
  assert.equal(mask[10], 1);
  assert.equal(mask[20], 0); // arm/hand protected!
  assert.equal(mask[30], 0);

  const other = new Uint8Array(50);
  other[30] = 1;
  const merged = mergeDeletedGlobalVerts(mask, other);
  assert.ok(merged !== null);
  assert.equal(merged[10], 1);
  assert.equal(merged[20], 0);
  assert.equal(merged[30], 1);
  assert.equal(mask[30], 0); // inputs not mutated
});

test('skin pattern overlay parses hex colors, leaves none unchanged, and clamps RGB cleanly', () => {
  assert.deepEqual(parseHexColorRgb('#0f0'), [0, 255, 0]);
  assert.deepEqual(parseHexColorRgb('#1B4D3E'), [27, 77, 62]);

  const base = applyCreatureSkinPattern(200, 160, 120, 0.05, 0.6, 0.08, DEFAULT_CREATURE_PARAMS);
  assert.deepEqual(base, [200, 160, 120]);

  for (const pattern of ['scales', 'fur', 'stripes', 'spots', 'chitin'] as const) {
    const creature = normalizeCreatureParams({
      skinPattern: pattern,
      skinPatternColor: '#1B4D3E',
      skinPatternIntensity: 0.85,
    });
    let changed = false;
    for (let s = 0; s < 12; s++) {
      const y = 0.25 + s * 0.055;
      const x = Math.sin(s) * 0.11;
      const z = Math.cos(s) * 0.09;
      const field = evaluateCreaturePatternField(x, y, z, creature);
      assert.ok(field.mix >= 0 && field.mix <= 1);
      assert.ok(Number.isFinite(field.shade));
      const [r, g, b] = applyCreatureSkinPattern(210, 175, 145, x, y, z, creature);
      assert.ok(r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255);
      if (Math.abs(r - 210) > 1 || Math.abs(g - 175) > 1 || Math.abs(b - 145) > 1) {
        changed = true;
      }
    }
    assert.ok(changed, `pattern ${pattern} did not modulate skin pixels`);
  }
});

test('evaluateTailSegmentWave stops when paused and propagates phase across segments when playing', () => {
  const naga = normalizeCreatureParams(resolveCreaturePresetPatch('naga'));
  const paused = evaluateTailSegmentWave(4, 7, 1.5, naga, 'idle', false);
  assert.equal(paused.yaw, 0);
  assert.equal(paused.pitch, 0);
  assert.equal(paused.roll, 0);

  const root = evaluateTailSegmentWave(0, 7, 0.9, naga, 'walk', true);
  const mid = evaluateTailSegmentWave(3, 7, 0.9, naga, 'walk', true);
  const tip = evaluateTailSegmentWave(6, 7, 0.9, naga, 'walk', true);
  assert.equal(root.yaw, 0); // coiled root stays locked near waist
  assert.ok(Number.isFinite(mid.yaw) && Number.isFinite(tip.yaw));
  assert.notEqual(mid.yaw, tip.yaw);
});

test('computeCreatureAnkleStumps separates left and right sculpted ankle stumps accurately', () => {
  const minotaur = normalizeCreatureParams(resolveCreaturePresetPatch('minotaur'));
  const compact = new Float32Array([
    0.14, 0.175, -0.05,
    0.18, 0.175, -0.05,
    0.16, 0.185, -0.03,
    0.16, 0.185, -0.07,
    -0.14, 0.175, -0.05,
    -0.18, 0.175, -0.05,
    -0.16, 0.185, -0.03,
    -0.16, 0.185, -0.07,
  ]);
  const footW = new Float32Array(8).fill(0.5);
  const stumps = computeCreatureAnkleStumps(compact, footW, 0.09, minotaur);
  assert.ok(stumps?.L && stumps?.R);
  assert.ok(Math.abs(stumps.L.x - 0.16) < 0.001);
  assert.ok(Math.abs(stumps.R.x + 0.16) < 0.001);
  assert.ok(Math.abs(stumps.L.z + 0.05) < 0.001);
  assert.ok(Math.abs(stumps.R.z + 0.05) < 0.001);
});

test('filterCreatureCleanCutIndices strictly removes ANY triangle touching a deleted vertex', async () => {
  const { filterCreatureCleanCutIndices } = await import('./creatureMeshWeld');
  const indices = new Uint32Array([0, 1, 2, 1, 2, 3]);
  const r2c = new Int32Array([0, 1, 2, 3]);
  const c2g = new Int32Array([10, 11, 12, 13]);
  const deleted = new Uint8Array(20);
  deleted[10] = 1; // Only vertex 0 is deleted -> triangle [0,1,2] MUST be gone!
  const out = filterCreatureCleanCutIndices(indices, r2c, c2g, deleted);
  assert.deepEqual(Array.from(out), [1, 2, 3]);
});

test('buildAnatomicalClovenHoofGeometry & BeastPaw produce grounded watertight normalized skinned meshes', async () => {
  const { DEFAULT_CHARACTER_CONFIG } = await import('../../core/catalog');
  const { buildAnatomicalClovenHoofGeometry, buildAnatomicalBeastPawGeometry } = await import('./creatureMeshWeld');

  const minoConfig = {
    ...DEFAULT_CHARACTER_CONFIG,
    creature: normalizeCreatureParams(resolveCreaturePresetPatch('minotaur')),
  };
  const hoofGeo = buildAnatomicalClovenHoofGeometry(
    { cx: 0.14, cy: 0.175, cz: -0.04, rx: 0.05, rz: 0.05, side: 1 },
    minoConfig,
    10,
    9
  );
  const hPos = hoofGeo.getAttribute('position') as THREE.BufferAttribute;
  const hSw = hoofGeo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const hCol = hoofGeo.getAttribute('color') as THREE.BufferAttribute;
  assert.ok(hPos.count > 200);
  assert.ok(hCol.count === hPos.count);
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  for (let i = 0; i < hPos.count; i++) {
    const y = hPos.getY(i);
    assert.ok(Number.isFinite(y));
    hMinY = Math.min(hMinY, y);
    hMaxY = Math.max(hMaxY, y);
    const wSum = hSw.getX(i) + hSw.getY(i) + hSw.getZ(i) + hSw.getW(i);
    assert.ok(Math.abs(wSum - 1) < 1e-3, `hoof skin weight sum ${wSum} != 1`);
  }
  assert.ok(hMinY >= -0.001 && hMinY <= 0.005, `hoof should sit flush on ground, got minY=${hMinY}`);
  assert.ok(hMaxY >= 0.175, `hoof must weld up to ankle ring >= 0.175, got maxY=${hMaxY}`);

  const wolfConfig = {
    ...DEFAULT_CHARACTER_CONFIG,
    creature: normalizeCreatureParams(resolveCreaturePresetPatch('werewolf')),
  };
  const pawGeo = buildAnatomicalBeastPawGeometry(
    { cx: -0.14, cy: 0.16, cz: -0.04, rx: 0.046, rz: 0.048, side: -1 },
    wolfConfig,
    10,
    9
  );
  const pPos = pawGeo.getAttribute('position') as THREE.BufferAttribute;
  const pSw = pawGeo.getAttribute('skinWeight') as THREE.BufferAttribute;
  assert.ok(pPos.count > 400);
  let pMinY = Infinity;
  let pMaxY = -Infinity;
  for (let i = 0; i < pPos.count; i++) {
    pMinY = Math.min(pMinY, pPos.getY(i));
    pMaxY = Math.max(pMaxY, pPos.getY(i));
    const wSum = pSw.getX(i) + pSw.getY(i) + pSw.getZ(i) + pSw.getW(i);
    assert.ok(Math.abs(wSum - 1) < 1e-3, `paw skin weight sum ${wSum} != 1`);
  }
  assert.ok(pMinY >= -0.005 && pMinY <= 0.01, `paw should rest flat on ground, got minY=${pMinY}`);
  assert.ok(pMaxY >= 0.16, `paw must weld seamlessly up to ankle ring >= 0.16, got maxY=${pMaxY}`);

  hoofGeo.dispose();
  pawGeo.dispose();
});

test('proceduralTextures fields are deterministic, bounded [0..1], and have meaningful contrast', async () => {
  const { generateFurStrandField, generateKeratinHeightField, generateVoronoiField } = await import(
    './proceduralTextures'
  );
  const k1 = generateKeratinHeightField(32, 13);
  const k2 = generateKeratinHeightField(32, 13);
  assert.deepEqual(Array.from(k1), Array.from(k2));

  for (const field of [k1, generateVoronoiField(32, 6, 6, 7), generateFurStrandField(32, 41)]) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < field.length; i++) {
      assert.ok(Number.isFinite(field[i]) && field[i] >= 0 && field[i] <= 1);
      min = Math.min(min, field[i]);
      max = Math.max(max, field[i]);
    }
    assert.ok(max - min > 0.25, `procedural field lacks contrast (range=${max - min})`);
  }
});

test('resolveCreatureShellFurProfile tunes adaptive shell counts and avoids black shadow crush', async () => {
  const { resolveCreatureShellFurProfile } = await import('./shellFurSystem');
  const wolf = normalizeCreatureParams(resolveCreaturePresetPatch('werewolf'));
  const mino = normalizeCreatureParams(resolveCreaturePresetPatch('minotaur'));
  const naga = normalizeCreatureParams(resolveCreaturePresetPatch('naga'));
  const wolfLow = resolveCreatureShellFurProfile(wolf, '#565F6D', 0.6);
  const wolfHigh = resolveCreatureShellFurProfile(wolf, '#565F6D', 1.4);
  const minoFur = resolveCreatureShellFurProfile(mino, '#7C4B30', 1.0);
  const nagaFur = resolveCreatureShellFurProfile(naga, '#76A888', 1.0);
  assert.equal(wolfLow.enabled, true);
  assert.equal(wolfHigh.enabled, true);
  assert.ok(wolfHigh.shellCount > wolfLow.shellCount);
  assert.equal(nagaFur.enabled, false);

  for (const prof of [wolfLow, wolfHigh, minoFur]) {
    const baseHsl = { h: 0, s: 0, l: 0 };
    const tipHsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(prof.baseColor).getHSL(baseHsl);
    new THREE.Color(prof.tipColor).getHSL(tipHsl);
    assert.ok(baseHsl.l >= 0.16, `fur baseColor too dark (${prof.baseColor}, l=${baseHsl.l})`);
    assert.ok(tipHsl.l >= 0.28, `fur tipColor too dark (${prof.tipColor}, l=${tipHsl.l})`);
  }
});

test('hoof and paw geometries have positive outward signed volume (no inverted inside-out normals)', async () => {
  const { DEFAULT_CHARACTER_CONFIG, BUILTIN_PRESETS } = await import('../../core/catalog');
  const { buildAnatomicalClovenHoofGeometry, buildAnatomicalBeastPawGeometry } = await import('./creatureMeshWeld');

  const signedVolume = (geo: THREE.BufferGeometry): number => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const idx = geo.getIndex();
    assert.ok(idx, 'geometry must be indexed');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cross = new THREE.Vector3();
    let vol = 0;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      cross.crossVectors(b, c);
      vol += a.dot(cross) / 6;
    }
    return vol;
  };

  const minoConfig = {
    ...DEFAULT_CHARACTER_CONFIG,
    creature: normalizeCreatureParams(resolveCreaturePresetPatch('minotaur')),
  };
  const hoofGeo = buildAnatomicalClovenHoofGeometry(
    { cx: 0.14, cy: 0.175, cz: -0.04, rx: 0.05, rz: 0.05, side: 1 },
    minoConfig,
    10,
    9
  );
  const hoofVol = signedVolume(hoofGeo);
  assert.ok(hoofVol > 0, `hoof signed volume must be > 0 (outward normals), got ${hoofVol}`);
  hoofGeo.dispose();

  const wolfConfig = {
    ...DEFAULT_CHARACTER_CONFIG,
    creature: normalizeCreatureParams(resolveCreaturePresetPatch('werewolf')),
  };
  const pawGeo = buildAnatomicalBeastPawGeometry(
    { cx: -0.14, cy: 0.16, cz: -0.04, rx: 0.046, rz: 0.048, side: -1 },
    wolfConfig,
    10,
    9
  );
  const pawVol = signedVolume(pawGeo);
  assert.ok(pawVol > 0, `paw signed volume must be > 0 (outward normals), got ${pawVol}`);
  pawGeo.dispose();

  // Ensure Minotaur and Werewolf presets don't equip modern denim shorts and Mermaid uses seashell bodice
  const minoPreset = BUILTIN_PRESETS.find((p) => p.id === 'preset_creature_minotaur');
  const wolfPreset = BUILTIN_PRESETS.find((p) => p.id === 'preset_creature_werewolf');
  const mermaidPreset = BUILTIN_PRESETS.find((p) => p.id === 'preset_creature_mermaid');
  assert.equal(minoPreset?.config.mhpacks.bottomId, null);
  assert.equal(minoPreset?.config.mhpacks.eyebrowsId, null);
  assert.equal(wolfPreset?.config.mhpacks.bottomId, null);
  assert.equal(mermaidPreset?.config.mhpacks.topId, null);
});

test('hasSculptedBeastSnout activates only for true beast morphologies with long snouts and builds finite meshes', async () => {
  const { DEFAULT_CHARACTER_CONFIG } = await import('../../core/catalog');
  const { hasSculptedBeastSnout, buildSculptedBeastSnout } = await import('./creatureSnout');

  const mino = normalizeCreatureParams(resolveCreaturePresetPatch('minotaur'));
  const wolf = normalizeCreatureParams(resolveCreaturePresetPatch('werewolf'));
  const naga = normalizeCreatureParams(resolveCreaturePresetPatch('naga'));
  const faun = normalizeCreatureParams(resolveCreaturePresetPatch('faun'));
  const orc = normalizeCreatureParams({ ...wolf, snoutLength: 0.42 });

  assert.equal(hasSculptedBeastSnout(mino), true);
  assert.equal(hasSculptedBeastSnout(wolf), true);
  assert.equal(hasSculptedBeastSnout(naga), false);
  assert.equal(hasSculptedBeastSnout(faun), false);
  assert.equal(hasSculptedBeastSnout(orc), false);

  const mockLm: any = {
    noseBridge: { position: new THREE.Vector3(0, 0.04, 0.09) },
    noseTip: { position: new THREE.Vector3(0, 0.015, 0.115) },
    mouthCenter: { position: new THREE.Vector3(0, -0.025, 0.095) },
    chinTip: { position: new THREE.Vector3(0, -0.075, 0.088) },
  };
  for (const creature of [mino, wolf]) {
    const group = buildSculptedBeastSnout(
      { ...DEFAULT_CHARACTER_CONFIG, creature },
      mockLm,
      0.16
    );
    assert.ok(group && group.children.length >= 4, `expected rich sculpted snout group for ${creature.morphology}`);
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const pos = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
        assert.ok(pos && pos.count > 0);
        for (let i = 0; i < pos.count; i++) {
          assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
        }
        obj.geometry.dispose();
      }
    });
  }
});

test('computeMpfb2TargetStack clamps stacked broad/muscular shoulder weights to prevent coat-hanger shelves', async () => {
  const { DEFAULT_CHARACTER_CONFIG } = await import('../../core/catalog');
  const { computeMpfb2TargetStack } = await import('../styles/mpfb2/targetMapping');
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.body.shoulderWidth = 1.32;
  cfg.body.build = 0.95;
  cfg.body.torsoShape = 'broad';
  cfg.body.musculature = 0.98;
  cfg.body.muscleDefinition = 0.95;
  cfg.body.bodyFat = 0.08;

  const stack = computeMpfb2TargetStack(cfg, {
    macrotargets: {},
    macrodetails: {},
  } as any);
  const byPath = new Map(stack.map((e) => [e.path, e.weight]));
  assert.ok((byPath.get('torso/measure-shoulder-dist-incr.target.gz') ?? 0) <= 1.051);
  assert.ok((byPath.get('torso/torso-scale-horiz-incr.target.gz') ?? 0) <= 0.881);
  assert.ok((byPath.get('arms/l-upperarm-shoulder-muscle-incr.target.gz') ?? 0) > 0.35);
  assert.ok((byPath.get('arms/l-upperarm-muscle-incr.target.gz') ?? 0) > 0.25);
});

test('buildSculptedBeastSnout lofted muzzles have positive outward signed volume (no inside-out winding)', async () => {
  const { DEFAULT_CHARACTER_CONFIG } = await import('../../core/catalog');
  const { buildSculptedBeastSnout } = await import('./creatureSnout');

  const signedVolume = (geo: THREE.BufferGeometry): number => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const idx = geo.getIndex();
    assert.ok(idx, 'geometry must be indexed');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cross = new THREE.Vector3();
    let vol = 0;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      cross.crossVectors(b, c);
      vol += a.dot(cross) / 6;
    }
    return vol;
  };

  const mockLm: any = {
    noseBridge: { position: new THREE.Vector3(0, 0.04, 0.09) },
    noseTip: { position: new THREE.Vector3(0, 0.015, 0.115) },
    mouthCenter: { position: new THREE.Vector3(0, -0.025, 0.095) },
    chinTip: { position: new THREE.Vector3(0, -0.075, 0.088) },
  };
  const checkedNames = new Set([
    'MinotaurMuzzleBridge',
    'MinotaurRhinarium',
    'MinotaurLowerJaw',
    'MinotaurLips',
    'WerewolfUpperMuzzle',
    'WerewolfUpperFlews',
    'WerewolfRhinarium',
    'WerewolfLowerJaw',
  ]);
  let checkedCount = 0;

  for (const morph of ['minotaur', 'werewolf'] as const) {
    const creature = normalizeCreatureParams(resolveCreaturePresetPatch(morph));
    const group = buildSculptedBeastSnout({ ...DEFAULT_CHARACTER_CONFIG, creature }, mockLm, 0.16);
    assert.ok(group);
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (checkedNames.has(obj.name)) {
          const vol = signedVolume(obj.geometry);
          assert.ok(vol > 0, `${obj.name} signed volume must be > 0 (outward CCW), got ${vol}`);
          checkedCount++;
        }
        obj.geometry.dispose();
      }
    });
  }
  assert.equal(checkedCount, checkedNames.size);
});

test('MPFB2 and LowPolyRes skinWeights split shoulder01.L/R 30% clavicle / 70% UpperArmRoll', async () => {
  const { accumulateCanonicalGlobalWeights } = await import('../styles/mpfb2/skinWeights');
  const { accumulateLowPolyGlobalWeights } = await import('../styles/lowpolyres/skinWeights');

  const boneNames = ['Hips', 'Shoulder_L', 'UpperArm_L', 'UpperArmRoll_L', 'Shoulder_R', 'UpperArm_R', 'UpperArmRoll_R'];
  const weights: Record<string, Array<[number, number]>> = {
    'shoulder01.L': [[0, 1.0]],
    'shoulder01.R': [[1, 1.0]],
  };

  const mpfb2 = accumulateCanonicalGlobalWeights('default', 2, weights, boneNames);
  assert.ok(Math.abs((mpfb2[0].get(1) ?? 0) - 0.30) < 1e-6);
  assert.ok(Math.abs((mpfb2[0].get(3) ?? 0) - 0.70) < 1e-6);
  assert.ok(Math.abs((mpfb2[1].get(4) ?? 0) - 0.30) < 1e-6);
  assert.ok(Math.abs((mpfb2[1].get(6) ?? 0) - 0.70) < 1e-6);

  const lowPoly = accumulateLowPolyGlobalWeights(2, weights, boneNames);
  assert.ok(Math.abs((lowPoly[0].get(1) ?? 0) - 0.30) < 1e-6);
  assert.ok(Math.abs((lowPoly[0].get(3) ?? 0) - 0.70) < 1e-6);
  assert.ok(Math.abs((lowPoly[1].get(4) ?? 0) - 0.30) < 1e-6);
  assert.ok(Math.abs((lowPoly[1].get(6) ?? 0) - 0.70) < 1e-6);
});



