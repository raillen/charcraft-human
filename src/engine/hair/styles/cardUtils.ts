import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HairStyleContext } from './context';

export function addMergedCards(
  ctx: HairStyleContext,
  geometries: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
  castShadow = true
): THREE.Mesh | null {
  if (geometries.length === 0) return null;
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.noOutline = true;
  ctx.hairGroup.add(mesh);
  return mesh;
}
