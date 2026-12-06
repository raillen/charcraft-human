import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addSpiky(ctx: HairStyleContext): void {
  const { style, poly, r, vol, len, fit, hatScale, hairGroup, rng, primary, secondary, hl, hairCardLockMat, hairSolidMat, sampleSkull } = ctx;
  if (fit.suppressTopLocks) return;

  const layers = [
    { count: 10, el: 0.68, hMul: 0.58, wMul: 0.3 },
    { count: 7, el: 1.08, hMul: 0.68, wMul: 0.26 },
  ];

  if (getStyleRules(style).blocky) {
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      for (let i = 0; i < layer.count; i++) {
        const az = (i / layer.count) * Math.PI * 2 + (li === 1 ? 0.38 : 0) + rng.range(-0.1, 0.1);
        const anchor = sampleSkull(az, layer.el);
        const outN = anchor.normal;
        const sh = r * (layer.hMul + rng.range(-0.04, 0.14)) * len * hatScale;
        const pRoot = anchor.position.clone().addScaledVector(outN, -r * 0.06);
        const pMid = anchor.position.clone().addScaledVector(outN, sh * 0.5).add(new THREE.Vector3(0, sh * 0.18, 0));
        const pTip = anchor.position.clone().addScaledVector(outN, sh * 0.92)
          .add(new THREE.Vector3(Math.sin(az) * sh * 0.14, sh * 0.34, Math.cos(az) * sh * 0.12));
        const grad = resolveLockGradient(primary, secondary, hl, li === 1 ? 0.58 : 0.28);
        const spike = new THREE.Mesh(
          createParallelTransportHairLockGeometry({
            points: [pRoot, pMid, pTip],
            baseWidth: r * layer.wMul * vol,
            tipWidth: r * 0.028,
            style,
            polyDensity: poly,
            thicknessRatio: 0.56,
            initialNormal: anchor.tangent,
            rootTaper: 0.25,
            ...grad,
          }),
          hairSolidMat
        );
        spike.castShadow = true;
        hairGroup.add(spike);
      }
    }
    return;
  }

  const cardGeos: THREE.BufferGeometry[] = [];
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let i = 0; i < layer.count; i++) {
      const az = (i / layer.count) * Math.PI * 2 + (li === 1 ? 0.38 : 0) + rng.range(-0.1, 0.1);
      const anchor = sampleSkull(az, layer.el);
      const outN = anchor.normal;
      const sh = r * (layer.hMul + rng.range(-0.04, 0.14)) * len * hatScale;
      const pRoot = anchor.position.clone().addScaledVector(outN, r * 0.068);
      const pMid = anchor.position.clone().addScaledVector(outN, sh * 0.55).add(new THREE.Vector3(0, sh * 0.18, 0));
      const pTip = anchor.position.clone().addScaledVector(outN, sh * 0.95)
        .add(new THREE.Vector3(Math.sin(az) * sh * 0.16, sh * 0.36, Math.cos(az) * sh * 0.14));
      const grad = resolveLockGradient(primary, secondary, hl, li === 1 ? 0.56 : 0.24);
      cardGeos.push(createHairCardGeometry({
        points: [pRoot, pMid, pTip],
        baseWidth: r * layer.wMul * vol,
        tipWidth: r * 0.06,
        initialNormal: anchor.tangent,
        camber: 0.34,
        twist: 0.35,
        polyDensity: poly,
        hairTexture: 'straight',
        waveAmount: 0,
        curlAmount: 0,
        strandScale: ctx.config.hair.strandThickness,
        depthShade: li === 1 ? 1.04 : 0.84,
        widthSegs: 4,
        lengthSegs: 5,
        ...grad,
      }));
    }
  }
  addMergedCards(ctx, cardGeos, hairCardLockMat, 'Spiky_Cards');
}
