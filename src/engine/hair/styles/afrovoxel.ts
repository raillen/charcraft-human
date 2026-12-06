import * as THREE from 'three';
import { HairStyleContext } from './context';

export function addAfroVoxel(ctx: HairStyleContext): void {
  const { r, fw, vol, cy, fit, hatScale, hairGroup, hairSolidMat } = ctx;
    // Crisp iconic voxel blocky afro (cohesive silhouette, clears eyes/face cleanly)
    const voxelPuffs: Array<[number, number, number, number]> = [
      [0, cy + r * 0.96, -r * 0.08, 1.05],
      [-r * 0.86 * fw, cy + r * 0.72, -r * 0.06, 0.88],
      [r * 0.86 * fw, cy + r * 0.72, -r * 0.06, 0.88],
      [-r * 0.98 * fw, cy + r * 0.18, -r * 0.14, 0.84],
      [r * 0.98 * fw, cy + r * 0.18, -r * 0.14, 0.84],
      [0, cy + r * 0.36, -r * 0.96, 0.96],
      [-r * 0.64 * fw, cy + r * 0.2, -r * 0.84, 0.82],
      [r * 0.64 * fw, cy + r * 0.2, -r * 0.84, 0.82],
      [0, cy - r * 0.18, -r * 0.88, 0.78],
      [-r * 0.56 * fw, cy + r * 0.96, r * 0.42, 0.72],
      [r * 0.56 * fw, cy + r * 0.96, r * 0.42, 0.72],
    ];
    for (const [vx, vy, vz, sMul] of voxelPuffs) {
      const sz = r * 0.74 * sMul * THREE.MathUtils.lerp(0.85, vol, 0.55) * fit.afroScale;
      const box = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), hairSolidMat);
      box.position.set(vx * fit.afroScale, vy * hatScale + (1 - hatScale) * cy, vz * fit.afroScale);
      box.castShadow = true;
      hairGroup.add(box);
    }
}
