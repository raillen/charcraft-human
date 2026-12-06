import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../core/catalog';
import { randomizeCharacter } from '../core/prng';
import { CharacterConfig } from '../types/character';
import { ModularCharacterAssembly } from './characterBuilder';
import { BONE_INDEX, validateSkinAttributes } from './anatomy/skinWeights';
import { resolveBottomLegCutoff } from './garments/fitting';
import { isLegsCoveredByBottom } from './garments/coverage';

const BOTTOMS: CharacterConfig['bottom']['style'][] = [
  'skirt_short',
  'skirt_long',
  'dress_skirt',
  'pants',
  'cargo_pants',
  'shorts',
];

function assertFinite(root: THREE.Object3D, label: string): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.attributes.position;
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      assert.ok(Number.isFinite(position.getX(i)), `${label}: X`);
      assert.ok(Number.isFinite(position.getY(i)), `${label}: Y`);
      assert.ok(Number.isFinite(position.getZ(i)), `${label}: Z`);
    }
  });
}

test('randomized character batch keeps torso, skirts and accessories coherent', () => {
  for (let i = 0; i < 48; i++) {
    const seed = `MOTION-QC-${String(i + 1).padStart(2, '0')}`;
    const config = randomizeCharacter(structuredClone(DEFAULT_CHARACTER_CONFIG), seed, {});
    config.bottom.style = BOTTOMS[i % BOTTOMS.length];
    config.rig.animation = i % 2 === 0 ? 'walk' : 'run';
    config.rig.isPlaying = true;
    const assembly = new ModularCharacterAssembly(config, false);
    try {
      assertFinite(assembly.rig.root, seed);
      assembly.rig.root.traverse((object) => {
        if (!(object instanceof THREE.SkinnedMesh)) return;
        const result = validateSkinAttributes(object.geometry, assembly.rig.allBones.length);
        assert.equal(result.valid, true, `${seed}: ${object.name}: ${result.reason ?? ''}`);
      });

      const top = assembly.rig.root.getObjectByName('Top_OuterTorso');
      if (top instanceof THREE.Mesh && config.artStyle !== 'voxel') {
        top.geometry.computeBoundingBox();
        assert.ok(
          top.geometry.boundingBox!.min.y >= assembly.metrics.hipY * 0.9,
          `${seed}: top torso escaped the chest/hip region`
        );
      }

      if (['skirt_short', 'skirt_long', 'dress_skirt'].includes(config.bottom.style)) {
        const skirt = assembly.rig.root.getObjectByName('Skirt_Skinned');
        assert.ok(skirt instanceof THREE.SkinnedMesh, `${seed}: missing skinned skirt`);
        const skirtMaterial = Array.isArray(skirt.material) ? skirt.material[0] : skirt.material;
        assert.equal(skirtMaterial.userData.clothLegCollision, true, `${seed}: skirt collision missing`);
      }

      const cutoffY = resolveBottomLegCutoff(config, assembly.metrics);
      if (cutoffY !== null && config.artStyle !== 'voxel') {
        const body = assembly.rig.root.getObjectByName('Body_Skinned');
        assert.ok(body instanceof THREE.SkinnedMesh, `${seed}: missing body surface`);
        const index = body.geometry.index!;
        const { position, skinIndex, skinWeight } = body.geometry.attributes;
        const isLegVertex = (vertex: number) => {
          for (let k = 0; k < 4; k++) {
            const bone = skinIndex.getComponent(vertex, k);
            if (bone >= BONE_INDEX.thighL && bone <= BONE_INDEX.footR && skinWeight.getComponent(vertex, k) > 0.25) {
              return true;
            }
          }
          return false;
        };
        let legTriangles = 0;
        for (let tri = 0; tri < index.count; tri += 3) {
          const vertices = [index.getX(tri), index.getX(tri + 1), index.getX(tri + 2)];
          if (!vertices.every(isLegVertex)) continue;
          legTriangles++;
          const centroidY = vertices.reduce((y, vertex) => y + position.getY(vertex), 0) / 3;
          assert.ok(centroidY <= cutoffY + 0.037, `${seed}: exposed skin above the garment hem`);
        }
        assert.equal(legTriangles === 0, isLegsCoveredByBottom(config), `${seed}: incorrect leg coverage`);
      }

      if (config.accessories.back === 'cape' && config.artStyle !== 'voxel') {
        const cape = assembly.rig.root.getObjectByName('Cape_Skinned');
        assert.ok(cape instanceof THREE.SkinnedMesh, `${seed}: cape must be skinned`);
        cape.geometry.computeBoundingBox();
        const box = cape.geometry.boundingBox!;
        assert.ok(box.min.z < -assembly.metrics.torsoDepth, `${seed}: cape must drape behind the body`);
        assert.ok(box.max.x - box.min.x > assembly.metrics.chestW, `${seed}: cape width collapsed`);
      }

      if (config.accessories.belt !== 'none' && config.artStyle !== 'voxel') {
        const belt = assembly.rig.root.getObjectByName('Belt');
        assert.ok(belt, `${seed}: missing fitted belt`);
        let skinnedParts = 0;
        belt.traverse((object) => {
          if (object instanceof THREE.SkinnedMesh) skinnedParts++;
        });
        assert.ok(skinnedParts > 0, `${seed}: belt must follow the torso`);
      }

      if (config.accessories.headwear !== 'none') {
        assert.ok(assembly.rig.root.getObjectByName('Headwear'), `${seed}: missing headwear`);
      }

      const satchel = assembly.rig.root.getObjectByName('satchel-bag');
      if (satchel) {
        assert.equal(satchel.userData.clearance, true, `${seed}: satchel intersects the rig`);
      }
    } finally {
      assembly.dispose();
    }
  }
});
