import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { createBeveledBox, createHairLockGeometry } from '../../geometryHelpers';
import { areEyewearVisible } from '../../accessories/placement';
export function buildEyewear(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const style = ctx.style;
const poly = ctx.poly;
const acc = config.accessories;
const r = ctx.radius;
const lm = ctx.landmarks;
    // 2. EYEWEAR (Landmark-anchored to leftEye, rightEye, noseBridge & leftEar/rightEar!)
    if (acc.eyewear !== 'none' && areEyewearVisible(acc.headwear)) {
      const ewGrp = new THREE.Group();
      ewGrp.userData.accessoryPart = 'eyewear';
      const ex = Math.max(r * 0.24, Math.abs(lm.leftEye.position.x));
      const ey = (lm.leftEye.position.y + lm.rightEye.position.y) * 0.5;
      const frontClearZ =
        Math.max(lm.leftEye.position.z, lm.noseBridge.position.z) +
        r * (getStyleRules(style).blocky ? 0.08 : 0.115);
      const ez = frontClearZ;
      const lensR = Math.min(ex * 0.72, r * 0.215 * THREE.MathUtils.lerp(1.0, config.eyes.eyeScale, 0.35));
      const frameMat = ctx.makeMat(
        {
          color: acc.eyewearColor,
          roughness: acc.eyewear === 'round_glasses' || acc.eyewear === 'monocle' ? 0.24 : 0.44,
          metalness: acc.eyewear === 'round_glasses' || acc.eyewear === 'monocle' ? 0.78 : 0.2,
        },
        config,
        wireframe
      );
      const isDarkLens = acc.eyewear === 'sunglasses' || acc.eyewear === 'visor';
      const glassMat = ctx.makeMat(
        {
          color: acc.eyewear === 'visor' ? acc.eyewearColor : isDarkLens ? '#0F172A' : '#E0F2FE',
          isGlass: true,
          opacity: acc.eyewear === 'visor' ? 0.76 : isDarkLens ? 0.84 : 0.26,
        },
        config,
        wireframe
      );

      if (acc.eyewear === 'visor') {
        const visorR = Math.max(frontClearZ, Math.abs(lm.leftTemple.position.x) + r * 0.07);
        const visor = new THREE.Mesh(
          new THREE.CylinderGeometry(visorR, visorR * 0.985, r * 0.34, 20, 1, true, -0.84, 1.68),
          glassMat
        );
        visor.position.set(0, ey, 0.0);
        visor.userData.noOutline = true;
        ewGrp.add(visor);
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(visorR * 0.995, r * 0.032, 8, 22, Math.PI * 0.86),
          ctx.makeMat({ color: '#1E293B', roughness: 0.35, metalness: 0.6 }, config, wireframe)
        );
        rim.rotation.x = Math.PI / 2;
        rim.rotation.z = Math.PI * 0.07;
        rim.position.set(0, ey + r * 0.17, 0);
        ewGrp.add(rim);
      } else {
        const sides = acc.eyewear === 'monocle' ? ([1] as const) : ([-1, 1] as const);
        const isRound =
          acc.eyewear === 'round_glasses' || acc.eyewear === 'monocle' || acc.eyewear === 'goggles';

        for (const side of sides) {
          if (isRound) {
            const rimThick = acc.eyewear === 'goggles' ? r * 0.05 : r * 0.025;
            const rim = new THREE.Mesh(new THREE.TorusGeometry(lensR, rimThick, 8, 20), frameMat);
            rim.position.set(side * ex, ey, ez);
            ewGrp.add(rim);
            const lens = new THREE.Mesh(new THREE.CircleGeometry(lensR * 0.94, 18), glassMat);
            lens.position.set(side * ex, ey, ez - 0.002);
            lens.userData.noOutline = true;
            ewGrp.add(lens);
          } else {
            const lw = lensR * 2.12;
            const lh = lensR * 1.48;
            const t = r * 0.03;
            const topBar = new THREE.Mesh(createBeveledBox(lw, t, t * 1.1, t * 0.25, style), frameMat);
            topBar.position.set(side * ex, ey + lh * 0.5, ez);
            ewGrp.add(topBar);
            const botBar = new THREE.Mesh(createBeveledBox(lw * 0.94, t * 0.85, t, t * 0.2, style), frameMat);
            botBar.position.set(side * ex, ey - lh * 0.5, ez);
            ewGrp.add(botBar);
            for (const bx of [-1, 1] as const) {
              const sBar = new THREE.Mesh(createBeveledBox(t * 0.9, lh, t, t * 0.2, style), frameMat);
              sBar.position.set(side * ex + bx * lw * 0.48, ey, ez);
              ewGrp.add(sBar);
            }
            const lens = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.92, lh * 0.9), glassMat);
            lens.position.set(side * ex, ey, ez - 0.002);
            lens.userData.noOutline = true;
            ewGrp.add(lens);
          }

          if (acc.eyewear !== 'monocle') {
            const earPos = side > 0 ? lm.leftEar.position : lm.rightEar.position;
            const templePos = side > 0 ? lm.leftTemple.position : lm.rightTemple.position;
            const templeClearX = side * (Math.max(Math.abs(templePos.x), Math.abs(earPos.x)) + r * 0.045);
            const arm = new THREE.Mesh(
              createHairLockGeometry(
                [
                  new THREE.Vector3(side * (ex + lensR * 1.02), ey + r * 0.035, ez),
                  new THREE.Vector3(templeClearX, ey + r * 0.035, Math.max(templePos.z, r * 0.4)),
                  new THREE.Vector3(earPos.x + side * r * 0.035, earPos.y + r * 0.14, earPos.z + r * 0.02),
                ],
                r * 0.022,
                r * 0.015,
                style,
                poly,
                0.8
              ),
              frameMat
            );
            arm.userData.noOutline = true;
            ewGrp.add(arm);
          }
        }

        if (acc.eyewear !== 'monocle') {
          const bridgeSpan = Math.max(r * 0.06, ex - lensR * 0.94);
          const bridge = new THREE.Mesh(
            new THREE.TorusGeometry(bridgeSpan, r * 0.02, 6, 12, Math.PI),
            frameMat
          );
          bridge.scale.set(1.0, 0.32, 1.0);
          bridge.position.set(0, Math.max(ey + r * 0.015, lm.noseBridge.position.y - r * 0.015), ez);
          ewGrp.add(bridge);
        }
      }

      ctx.addOutline(ewGrp, config, 0.65);
      ctx.register(ctx.rig.head, ewGrp);
    }
}
