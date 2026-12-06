import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addPompadour(ctx: HairStyleContext): void {
  const { style, poly, r, vol, len, fit, hatScale, hairGroup, primary, secondary, hl, hairCardLockMat, hairSolidMat, skullPt } = ctx;
  if (fit.suppressTopLocks) return;

  if (getStyleRules(style).blocky) {
    for (let i = -1; i <= 1; i++) {
      const xFrac = i * 0.28;
      const hMul = i === 0 ? 1.0 : 0.85;
      const p0 = skullPt(xFrac * 0.85, 0.72, -0.68, r * 0.04 * hatScale);
      const p1 = skullPt(xFrac, 0.96, 0.14, r * (0.28 * vol * hMul) * hatScale);
      const p2 = skullPt(xFrac * 0.88, 0.72, 0.72, r * (0.34 * vol * hMul * len) * hatScale);
      const p3 = skullPt(xFrac * 0.66, 0.56, 0.84, r * (0.14 * vol * hMul) * hatScale);
      const grad = resolveLockGradient(primary, secondary, hl, i === 0 ? 0.38 : 0.22);
      const wave = new THREE.Mesh(
        createParallelTransportHairLockGeometry({
          points: [p0, p1, p2, p3],
          baseWidth: r * 0.29 * vol,
          tipWidth: r * 0.1,
          style,
          polyDensity: poly,
          thicknessRatio: 0.62,
          initialNormal: new THREE.Vector3(0, 1, 0.15).normalize(),
          rootTaper: 0.35,
          ...grad,
        }),
        hairSolidMat
      );
      wave.castShadow = true;
      hairGroup.add(wave);
    }
    return;
  }

  const cardGeos: THREE.BufferGeometry[] = [];
  for (let i = -2; i <= 2; i++) {
    const xFrac = i * 0.19;
    const hMul = 1.0 - Math.abs(i) * 0.11;
    const p0 = skullPt(xFrac * 0.8, 0.56, 0.84, r * 0.075 * hatScale);
    const p1 = skullPt(xFrac * 0.9, 0.74, 0.74, r * (0.32 * vol * hMul * len) * hatScale);
    const p2 = skullPt(xFrac, 0.96, 0.14, r * (0.28 * vol * hMul) * hatScale);
    const p3 = skullPt(xFrac * 0.85, 0.72, -0.68, r * 0.085 * hatScale);

    const grad = resolveLockGradient(primary, secondary, hl, i === 0 ? 0.42 : 0.18);
    cardGeos.push(createHairCardGeometry({
      points: [p0, p1, p2, p3],
      baseWidth: r * 0.32 * vol,
      tipWidth: r * 0.16 * vol,
      initialNormal: new THREE.Vector3(0, 1, 0.15).normalize(),
      camber: 0.34,
      polyDensity: poly,
      hairTexture: ctx.hTex,
      waveAmount: ctx.config.hair.waveAmount * 0.25,
      curlAmount: 0,
      strandScale: ctx.config.hair.strandThickness,
      depthShade: Math.abs(i) % 2 === 0 ? 1.02 : 0.86,
      widthSegs: 4,
      lengthSegs: 7,
      ...grad,
    }));
  }
  addMergedCards(ctx, cardGeos, hairCardLockMat, 'Pompadour_Cards');
}
