import { resolveHeadCenterY } from '../../core/headProfiles';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { randomizeCharacter } from '../../core/prng';
import { CharacterConfig, HairStyleId } from '../../types/character';
import { ModularCharacterAssembly } from '../characterBuilder';
import { HeadSurfaceParams, sampleHeadSurface } from '../anatomy/faceSurface';
import { ensureLowPolyResTestProvider } from '../styles/lowpolyres/testProvider';
import { getBakedBody } from '../styles/lowpolyres/morph';
import { ensureMpfb2TestProvider } from '../styles/mpfb2/testProvider';
import { getBakedMpfb2Body } from '../styles/mpfb2/morph';

ensureMpfb2TestProvider();
ensureLowPolyResTestProvider();

const LONG_STYLES: HairStyleId[] = [
  'long_straight',
  'long_curly',
  'lob',
  'shag',
  'wolf_cut',
  'ponytail',
  'locs',
];

function assertHairClearance(config: CharacterConfig, label: string): void {
  const testConfig = { ...config, mhpacks: { ...config.mhpacks, enabled: false } };
  const assembly = new ModularCharacterAssembly(testConfig, false);
  try {
    const hair = assembly.rig.root.getObjectByName('Hair');
    assert.ok(hair, `${label}: missing Hair group`);
    const metrics = assembly.metrics;
    const landmarks = assembly.faceLandmarks;
    const baked = config.artStyle === 'mpfb2'
      ? getBakedMpfb2Body(config, metrics.totalHeight)
      : config.artStyle === 'lowpolyres'
        ? getBakedBody(config, metrics.totalHeight)
        : null;
    const cran = baked?.cranium;
    const cranRadius = cran
      ? (cran.radii[0] + cran.radii[1] + cran.radii[2]) / 3
      : metrics.headRadius;
    const surfaceParams: HeadSurfaceParams = {
      style: config.artStyle,
      radius: cranRadius,
      head: config.head,
      gender: config.body.gender,
      eyes: config.eyes,
      craniumFit: cran,
    };
    const center = cran
      ? new THREE.Vector3(cran.center[0], cran.center[1], cran.center[2])
      : new THREE.Vector3(0, resolveHeadCenterY(config.head, metrics.headRadius), 0);
    const headBoneY = metrics.hipY + metrics.torsoHeight + metrics.neckHeight;
    const shoulderY = metrics.shoulderY - headBoneY;
    const rawBrowY = Math.max(landmarks.leftBrow.position.y, landmarks.rightBrow.position.y);
    const browLocalY = rawBrowY > headBoneY * 0.6 ? rawBrowY - headBoneY : rawBrowY;
    const rawMouthY = landmarks.mouthCenter.position.y;
    const mouthY = rawMouthY > headBoneY * 0.6 ? rawMouthY - headBoneY : rawMouthY;
    const browClearY = browLocalY + surfaceParams.radius * 0.05;
    const eyeHalfWidth = Math.max(Math.abs(landmarks.leftEye.position.x), Math.abs(landmarks.rightEye.position.x)) * 1.08;
    const shoulderRadius = metrics.armRadius * 1.28 + 0.008;
    const chestClearX = metrics.chestW + 0.025 + config.top.fit * 0.016;
    const chestClearZ = metrics.torsoDepth + 0.03 + config.top.fit * 0.016;
    const skullClearance = surfaceParams.radius * 0.045;
    const vertex = new THREE.Vector3();
    const direction = new THREE.Vector3();
    hair.updateMatrixWorld(true);
    const hairInverse = new THREE.Matrix4().copy(hair.matrixWorld).invert();

    hair.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const position = object.geometry.attributes.position;
      const toHair = hairInverse.clone().multiply(object.matrixWorld);
      for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(toHair);
        direction.copy(vertex).sub(center);
        const distance = direction.length();
        if (distance > 1e-6) {
          direction.divideScalar(distance);
          const surface = sampleHeadSurface(direction, surfaceParams);
          const minimum = surface.position.distanceTo(center) + skullClearance - 0.004;
          assert.ok(
            distance >= minimum,
            `${label}: hair vertex ${i} penetrates the skull (${distance.toFixed(4)} < ${minimum.toFixed(4)})`
          );
        }
        if (
          vertex.y > mouthY &&
          vertex.y < browClearY &&
          Math.abs(vertex.x) < eyeHalfWidth &&
          vertex.z > metrics.headRadius * 0.35
        ) {
          assert.fail(`${label}: hair vertex ${i} covers the eye/mouth window`);
        }
        for (const side of [-1, 1] as const) {
          const shoulder = new THREE.Vector3(side * metrics.shoulderX, shoulderY, 0);
          assert.ok(
            vertex.distanceTo(shoulder) >= shoulderRadius - 0.003,
            `${label}: hair vertex ${i} penetrates a shoulder`
          );
        }
        if (
          vertex.y < shoulderY &&
          Math.abs(vertex.x) < chestClearX - 0.002 &&
          Math.abs(vertex.z) < chestClearZ - 0.002
        ) {
          assert.fail(`${label}: hair vertex ${i} penetrates the clothed torso`);
        }
      }
    });
  } finally {
    assembly.dispose();
  }
}

test('random long hairstyles clear the actual skull and clothed torso', () => {
  for (let i = 0; i < LONG_STYLES.length; i++) {
    const config = randomizeCharacter(
      structuredClone(DEFAULT_CHARACTER_CONFIG),
      `HAIR-CLEARANCE-${i}`,
      {}
    );
    config.hair.style = LONG_STYLES[i];
    config.top.style = i % 2 === 0 ? 'hoodie' : 'jacket';
    config.accessories.headwear = 'none';
    assertHairClearance(config, `${LONG_STYLES[i]}-${i}`);
  }
});
