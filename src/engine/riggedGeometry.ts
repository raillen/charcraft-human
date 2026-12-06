import * as THREE from 'three';
import { HumanoidRig } from './rigSystem';
import { BONE_INDEX } from './anatomy/skinWeights';


export type SkinWeightResolver = (
  position: THREE.Vector3,
  vertexIndex: number
) => { indices: [number, number, number, number]; weights: [number, number, number, number] };

/**
 * Applies normalized linear-blend weights without changing the mesh's topology.
 * The caller owns coordinate conversion; all generated weights use the shared rig order.
 */
export function applySkinWeights(
  geometry: THREE.BufferGeometry,
  resolver: SkinWeightResolver
): void {
  const position = geometry.attributes.position;
  if (!position) return;
  const skinIndices = new Uint16Array(position.count * 4);
  const skinWeights = new Float32Array(position.count * 4);
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const sample = resolver(point, i);
    const offset = i * 4;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const weight = Number.isFinite(sample.weights[k]) ? Math.max(0, sample.weights[k]) : 0;
      skinIndices[offset + k] = sample.indices[k];
      skinWeights[offset + k] = weight;
      sum += weight;
    }
    for (let k = 0; k < 4; k++) skinWeights[offset + k] /= sum || 1;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/** Binds a geometry authored in a bone's local rest coordinates to the full skeleton. */
export function createRigidSkinnedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  rig: HumanoidRig,
  parent: THREE.Object3D,
  boneIndex: number
): THREE.SkinnedMesh {
  rig.root.updateMatrixWorld(true);
  parent.updateMatrixWorld(true);
  const localToRoot = new THREE.Matrix4().copy(rig.root.matrixWorld).invert().multiply(parent.matrixWorld);
  applySkinWeights(geometry, () => ({ indices: [boneIndex, 0, 0, 0], weights: [1, 0, 0, 0] }));
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.bind(rig.skeleton, localToRoot);
  return mesh;
}

/** Converts a rigid local-space subtree into world-rest skinned geometry. */
export function skinRigidGroup(
  group: THREE.Group,
  rig: HumanoidRig,
  boneIndex: number,
  sourceParent: THREE.Object3D = rig.root
): THREE.Group {
  if (!group.parent) sourceParent.add(group);
  rig.root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(rig.root.matrixWorld).invert();
  const skinned = new THREE.Group();
  skinned.name = group.name;
  skinned.userData = { ...group.userData };
  const originals: THREE.Mesh[] = [];
  const transforms: THREE.Matrix4[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && !object.userData.isOutline) {
      originals.push(object);
      transforms.push(rootInverse.clone().multiply(object.matrixWorld));
    }
  });
  for (let i = 0; i < originals.length; i++) {
    const original = originals[i];
    const geometry = original.geometry.clone().applyMatrix4(transforms[i]);
    const mesh = createRigidSkinnedMesh(geometry, original.material, rig, rig.root, boneIndex);
    mesh.name = original.name;
    mesh.castShadow = original.castShadow;
    mesh.receiveShadow = original.receiveShadow;
    mesh.userData = { ...original.userData };
    skinned.add(mesh);
  }
  group.removeFromParent();
  for (const original of originals) original.geometry.dispose();
  rig.root.add(skinned);
  return skinned;
}

/** Shared torso deformation: waist follows hips, chest follows chest, shoulders blend softly. */
export function applyTorsoSkinning(
  geometry: THREE.BufferGeometry,
  hipY: number,
  torsoHeight: number
): void {
  applySkinWeights(geometry, (point) => {
    const y = point.y - hipY;
    const t = THREE.MathUtils.clamp(y / Math.max(0.001, torsoHeight), 0, 1);
    const waist = THREE.MathUtils.smoothstep(t, 0.06, 0.43);
    const chest = THREE.MathUtils.smoothstep(t, 0.35, 0.8);
    const spine = waist * (1 - chest);
    return {
      indices: [BONE_INDEX.hips, BONE_INDEX.spine, BONE_INDEX.chest, BONE_INDEX.neck],
      weights: [1 - waist, spine, chest, 0],
    };
  });
}
