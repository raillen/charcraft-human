import * as THREE from 'three';
import { ModelStats } from '../types/character';

/**
 * Counts renderable meshes, triangles, vertices and unique materials under a
 * scene root. Outline clones are excluded because they are a rendering helper,
 * not part of the exported asset.
 */
export function computeMeshStats(root: THREE.Object3D, outlineEnabled: boolean): ModelStats {
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  const materialIds = new Set<string>();

  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.userData.isOutline) return;

    meshes++;
    const geometry = object.geometry;
    if (geometry.index) {
      triangles += Math.floor(geometry.index.count / 3);
    } else if (geometry.attributes.position) {
      triangles += Math.floor(geometry.attributes.position.count / 3);
    }
    if (geometry.attributes.position) {
      vertices += geometry.attributes.position.count;
    }

    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      materialIds.add(material.uuid);
    }
  });

  return {
    triangles,
    vertices,
    materials: materialIds.size,
    meshes,
    drawCalls: meshes + (outlineEnabled ? meshes : 0),
  };
}
