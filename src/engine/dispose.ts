import * as THREE from 'three';

/**
 * Resource cleanup helpers for Three.js objects.
 *
 * Materials are disposed together with their geometries, but textures are left
 * untouched by default: procedural textures are shared through a global cache,
 * so disposing one while another material still uses it would blank it out.
 * Call {@link disposeTextureCache} once, when the owning viewport is destroyed.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;

    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      material.dispose();
    }
  });
}

/** Disposes only materials created for an export clone (geometries are shared). */
export function disposeClonedMaterials(root: THREE.Object3D): void {
  const disposed = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (disposed.has(material)) continue;
      disposed.add(material);
      material.dispose();
    }
  });
}

/** Disposes a material and every texture attached directly to it. */
export function disposeMaterialAndTextures(material: THREE.Material): void {
  const textureSlots = [
    'map',
    'bumpMap',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'alphaMap',
    'emissiveMap',
    'aoMap',
    'lightMap',
    'displacementMap',
  ] as const;

  const materialRecord = material as unknown as Record<string, unknown>;
  for (const slot of textureSlots) {
    const texture = materialRecord[slot];
    if (texture instanceof THREE.Texture) {
      texture.dispose();
    }
  }
  material.dispose();
}
