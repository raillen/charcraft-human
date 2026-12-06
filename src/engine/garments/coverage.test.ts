import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { CharacterConfig } from '../../types/character';
import { ModularCharacterAssembly } from '../characterBuilder';
import { computeBodyMetrics } from '../anatomy/bodyMetrics';
import { createTorsoGeometry } from '../geometryHelpers';
import { resolveBottomLegCutoff } from './fitting';
import {
  areHandsCoveredByGloves,
  computeGarmentCoverage,
  filterLegBelowGarment,
  filterTorsoForGarment,
  isLegsCoveredByBottom,
  isRegionFullyCovered,
  isTorsoCoveredByTop,
} from './coverage';

function makeConfig(patch: (config: CharacterConfig) => void): CharacterConfig {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  patch(config);
  return config;
}

test('skirt coverage removes body-leg triangles above the shared hem', () => {
  const config = makeConfig((next) => {
    next.bottom.style = 'skirt_long';
    next.bottom.length = 1;
  });
  const metrics = computeBodyMetrics(config);
  const hemY = resolveBottomLegCutoff(config, metrics);
  assert.ok(hemY !== null);

  const geometry = new THREE.BoxGeometry(0.2, 1.2, 0.2);
  geometry.translate(0, metrics.hipY - 0.6, 0);
  const filtered = filterLegBelowGarment(geometry, hemY, 0.02);
  try {
    assert.ok(filtered.index);
    assert.ok(filtered.index.count < geometry.index!.count);
    const position = filtered.attributes.position;
    for (let i = 0; i < filtered.index.count; i += 3) {
      const a = filtered.index.getX(i);
      const b = filtered.index.getX(i + 1);
      const c = filtered.index.getX(i + 2);
      const centroidY = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
      assert.ok(centroidY <= hemY + 0.021);
    }
  } finally {
    geometry.dispose();
    if (filtered !== geometry) filtered.dispose();
  }
});

test('full-length trousers plus enclosed shoes cover the legs', () => {
  const config = makeConfig((next) => {
    next.bottom.style = 'pants';
    next.bottom.length = 1;
    next.footwear.style = 'sneakers';
  });
  assert.equal(isLegsCoveredByBottom(config), true);

  const coverage = computeGarmentCoverage(config);
  assert.equal(isRegionFullyCovered(coverage, 'thigh'), true);
  assert.equal(isRegionFullyCovered(coverage, 'shin'), true);
});

test('skirts, shorts, sandals and bare feet keep the body legs visible', () => {
  const cases: Array<(config: CharacterConfig) => void> = [
    (c) => {
      c.bottom.style = 'skirt_long';
      c.bottom.length = 1;
      c.footwear.style = 'boots';
    },
    (c) => {
      c.bottom.style = 'shorts';
      c.bottom.length = 1;
      c.footwear.style = 'sneakers';
    },
    (c) => {
      c.bottom.style = 'pants';
      c.bottom.length = 0.4;
      c.footwear.style = 'sneakers';
    },
    (c) => {
      c.bottom.style = 'pants';
      c.bottom.length = 1;
      c.footwear.style = 'sandals';
    },
    (c) => {
      c.bottom.style = 'jeans';
      c.bottom.length = 1;
      c.footwear.style = 'barefoot';
    },
  ];

  for (const patch of cases) {
    assert.equal(isLegsCoveredByBottom(makeConfig(patch)), false);
  }
});

test('closed tops report torso coverage while open and sleeveless cuts do not', () => {
  const closed = makeConfig((next) => {
    next.top.style = 'hoodie';
  });
  assert.equal(isTorsoCoveredByTop(closed), true);

  for (const style of ['jacket', 'coat', 'vest', 'tank'] as const) {
    const open = makeConfig((next) => {
      next.top.style = style;
    });
    assert.equal(isTorsoCoveredByTop(open), false, style);
  }
});

test('coverage entries use valid normalized ranges', () => {
  const config = makeConfig((next) => {
    next.bottom.style = 'cargo_pants';
    next.bottom.length = 1;
    next.footwear.style = 'combat_boots';
    next.top.style = 'shirt';
  });

  for (const entry of computeGarmentCoverage(config)) {
    assert.ok(entry.start >= 0 && entry.start <= 1);
    assert.ok(entry.end >= 0 && entry.end <= 1);
    assert.ok(entry.end >= entry.start);
  }
});

test('the assembly clips covered legs from the continuous skin', () => {
  const fullLength = makeConfig((next) => {
    next.bottom.style = 'pants';
    next.bottom.length = 1;
    next.footwear.style = 'sneakers';
  });
  const shortLength = makeConfig((next) => {
    next.bottom.style = 'pants';
    next.bottom.length = 0.85;
    next.footwear.style = 'sneakers';
  });

  const coveredAssembly = new ModularCharacterAssembly(fullLength, false);
  const visibleAssembly = new ModularCharacterAssembly(shortLength, false);
  try {
    const covered = coveredAssembly.rig.root.getObjectByName('Body_Skinned');
    const visible = visibleAssembly.rig.root.getObjectByName('Body_Skinned');
    assert.ok(covered instanceof THREE.SkinnedMesh);
    assert.ok(visible instanceof THREE.SkinnedMesh);
    assert.ok(covered.geometry.index!.count < visible.geometry.index!.count);
    assert.ok(covered.geometry.attributes.position.count < visible.geometry.attributes.position.count);
  } finally {
    coveredAssembly.dispose();
    visibleAssembly.dispose();
  }
});

test('filterTorsoForGarment removes hidden abdomen/pelvis triangles for closed tops', () => {
  const hoodie = makeConfig((next) => {
    next.top.style = 'hoodie';
  });
  const jacket = makeConfig((next) => {
    next.top.style = 'jacket';
  });

  const makeTorso = () =>
    createTorsoGeometry({
      style: 'highpoly',
      polyDensity: 1,
      height: 0.5,
      chestW: 0.2,
      waistW: 0.17,
      hipW: 0.2,
      depth: 0.12,
      neckRadius: 0.05,
      musculature: 0.4,
      torsoShape: 'balanced',
      gender: 'neutral',
    });

  const closedRaw = makeTorso();
  const closedFiltered = filterTorsoForGarment(closedRaw, 0.5, hoodie);
  const openRaw = makeTorso();
  const openFiltered = filterTorsoForGarment(openRaw, 0.5, jacket);

  try {
    assert.ok(closedFiltered.index, 'filtered torso must keep an index');
    assert.ok(openFiltered.index, 'open torso must keep an index');
    assert.ok(
      closedFiltered.index.count < openFiltered.index.count,
      'closed top should hide more torso triangles than an open jacket'
    );
    assert.equal(closedFiltered.index.count % 3, 0);
  } finally {
    closedRaw.dispose();
    if (closedFiltered !== closedRaw) closedFiltered.dispose();
    openRaw.dispose();
    if (openFiltered !== openRaw) openFiltered.dispose();
  }
});


test('full gloves cover the hands while fingerless gloves keep them visible', () => {
  for (const [hands, expected] of [
    ['gloves', true],
    ['fingerless', false],
    ['watch', false],
    ['bracelets', false],
    ['none', false],
  ] as const) {
    const config = makeConfig((next) => {
      next.accessories.hands = hands;
    });
    assert.equal(areHandsCoveredByGloves(config), expected, hands);
  }
});
