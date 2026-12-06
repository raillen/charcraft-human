import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { createBeveledBox, createLoftGeometry, createHairLockGeometry } from '../../geometryHelpers';
import { shiftHex } from '../../colorUtils';
export function buildNeckwear(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const m = ctx.metrics;
const style = ctx.style;
const poly = ctx.poly;
const acc = config.accessories;
const goldMetalMat = ctx.goldMetalMat;
    // 5. NECKWEAR (Properly colored with acc.neckwearColor!)
    if (acc.neckwear !== 'none') {
      const nwGrp = new THREE.Group();
      const neckR = m.headRadius * (config.body.gender === 'feminine' ? 0.31 : 0.35);
      const nwMain = ctx.makeMat(
        {
          color: acc.neckwearColor,
          roughness: acc.neckwear === 'necklace' ? 0.25 : 0.72,
          metalness: acc.neckwear === 'necklace' ? 0.78 : 0.05,
        },
        config,
        wireframe
      );
      const nwTrim = ctx.makeMat(
        { color: shiftHex(acc.neckwearColor, -0.14), roughness: 0.74, metalness: 0.04 },
        config,
        wireframe
      );

      if (acc.neckwear === 'scarf') {
        const chestSurfaceZ =
          m.torsoDepth +
          0.02 +
          config.top.fit * 0.02 +
          (config.body.gender === 'feminine' ? m.torsoDepth * 0.2 : config.body.musculature * 0.028);

        const loop1 = new THREE.Mesh(new THREE.TorusGeometry(neckR * 1.54, 0.044, 10, 20), nwMain);
        loop1.rotation.x = Math.PI / 2 + 0.1;
        loop1.position.set(0, 0.015, 0.005);
        loop1.castShadow = true;
        nwGrp.add(loop1);

        const loop2 = new THREE.Mesh(new THREE.TorusGeometry(neckR * 1.5, 0.036, 10, 20), nwTrim);
        loop2.rotation.x = Math.PI / 2 - 0.12;
        loop2.position.set(0, 0.044, 0.0);
        nwGrp.add(loop2);

        // Scarf tail drapes cleanly outside the jacket/bust surface on the right chest (ZERO clipping!)
        const tailGeo = createHairLockGeometry(
          [
            new THREE.Vector3(neckR * 0.78, 0.01, neckR * 1.44),
            new THREE.Vector3(neckR * 0.96, -0.11, chestSurfaceZ + 0.036),
            new THREE.Vector3(neckR * 0.9, -0.25, chestSurfaceZ + 0.032),
          ],
          0.048,
          0.042,
          style,
          poly,
          0.32
        );
        const tail = new THREE.Mesh(tailGeo, nwMain);
        tail.castShadow = true;
        nwGrp.add(tail);
      } else if (acc.neckwear === 'necklace' || acc.neckwear === 'choker') {
        const isChoker = acc.neckwear === 'choker';
        const chain = new THREE.Mesh(
          new THREE.TorusGeometry(neckR * (isChoker ? 1.18 : 1.44), isChoker ? 0.016 : 0.01, 8, 22),
          nwMain
        );
        chain.rotation.x = Math.PI / 2 + (isChoker ? 0.05 : 0.36);
        chain.position.set(0, isChoker ? m.neckHeight * 0.45 : -0.005, isChoker ? 0.002 : 0.025);
        nwGrp.add(chain);

        const pendant = new THREE.Mesh(
          new THREE.OctahedronGeometry(isChoker ? 0.022 : 0.032, 0),
          goldMetalMat
        );
        pendant.scale.set(1, 1.3, 0.55);
        pendant.position.set(0, isChoker ? m.neckHeight * 0.42 : -0.075, isChoker ? neckR * 1.24 : neckR * 1.65);
        pendant.userData.noOutline = true;
        nwGrp.add(pendant);
      } else if (acc.neckwear === 'tie') {
        const knot = new THREE.Mesh(createBeveledBox(0.042, 0.036, 0.032, 0.008, style), nwMain);
        knot.position.set(0, -0.01, neckR * 1.22);
        nwGrp.add(knot);

        const blade = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: -0.34, rx: 0.005, rz: 0.008, zOffset: m.torsoDepth + 0.042 },
              { y: -0.28, rx: 0.036, rz: 0.01, zOffset: m.torsoDepth + 0.048 },
              { y: -0.03, rx: 0.018, rz: 0.01, zOffset: neckR * 1.22 },
            ],
            8,
            true,
            true
          ),
          nwMain
        );
        nwGrp.add(blade);
      } else if (acc.neckwear === 'bandana') {
        const wrap = new THREE.Mesh(new THREE.TorusGeometry(neckR * 1.38, 0.032, 8, 18), nwMain);
        wrap.rotation.x = Math.PI / 2 + 0.2;
        wrap.position.set(0, 0.01, 0.006);
        nwGrp.add(wrap);

        const tri = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.16, 4), nwMain);
        tri.scale.set(1.15, 1, 0.35);
        tri.rotation.x = Math.PI - 0.12;
        tri.position.set(0, -0.085, neckR * 1.48);
        nwGrp.add(tri);
      }

      ctx.addOutline(nwGrp, config);
      ctx.register(ctx.rig.neck, nwGrp);
    }
}
