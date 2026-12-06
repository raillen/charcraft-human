import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { shiftHex } from '../../colorUtils';
import { areEarringsVisible } from '../../accessories/placement';
export function buildEarrings(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const style = ctx.style;
const acc = config.accessories;
const r = ctx.radius;
const lm = ctx.landmarks;
    // 4. EARRINGS (Anchored directly to leftEarLobe / rightEarLobe landmarks + earSize!)
    if (acc.earrings !== 'none' && areEarringsVisible(acc.headwear)) {
      const erGrp = new THREE.Group();
      erGrp.userData.accessoryPart = 'earrings';
      const erMat = ctx.makeMat(
        { color: acc.earringsColor, roughness: 0.24, metalness: 0.82 },
        config,
        wireframe
      );
      const gemMat = ctx.makeMat(
        { color: shiftHex(acc.earringsColor, -0.18), roughness: 0.2, metalness: 0.45 },
        config,
        wireframe
      );
      const lobePairs: Array<[-1 | 1, typeof lm.rightEarLobe]> = [
        [-1, lm.rightEarLobe],
        [1, lm.leftEarLobe],
      ];
      const hasCurtainHair =
        config.hair.style === 'bob' ||
        config.hair.style === 'long_straight' ||
        config.hair.style === 'wavy_shoulder' ||
        config.hair.style === 'curly_afro';
      const earOutOffset =
        r *
        (getStyleRules(style).blocky
          ? 0.1
          : 0.075 * config.head.earSize + (hasCurtainHair ? 0.032 : 0));

      for (const [side, lobeAnchor] of lobePairs) {
        const lobePos = lobeAnchor.position.clone().addScaledVector(lobeAnchor.normal, earOutOffset);
        if (acc.earrings === 'studs') {
          const stud = new THREE.Mesh(new THREE.SphereGeometry(r * 0.068, 10, 8), erMat);
          stud.position.copy(lobePos);
          stud.userData.noOutline = true;
          erGrp.add(stud);
        } else if (acc.earrings === 'hoops') {
          const hoop = new THREE.Mesh(new THREE.TorusGeometry(r * 0.135, r * 0.022, 8, 18), erMat);
          hoop.rotation.y = Math.PI / 2 - side * 0.22;
          hoop.position.set(lobePos.x + side * r * 0.028, lobePos.y - r * 0.09, lobePos.z);
          hoop.userData.noOutline = true;
          erGrp.add(hoop);
        } else {
          const topStud = new THREE.Mesh(new THREE.SphereGeometry(r * 0.052, 8, 6), erMat);
          topStud.position.copy(lobePos);
          topStud.userData.noOutline = true;
          erGrp.add(topStud);
          const drop = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.088, 1), gemMat);
          drop.scale.set(0.75, 1.42, 0.75);
          drop.position.set(lobePos.x + side * r * 0.024, lobePos.y - r * 0.15, lobePos.z);
          drop.userData.noOutline = true;
          erGrp.add(drop);
        }
      }
      ctx.register(ctx.rig.head, erGrp);
    }
}
