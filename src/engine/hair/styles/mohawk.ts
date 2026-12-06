import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addMohawk(ctx: HairStyleContext): void {
  const { style, poly, r, vol, len, cy, fit, hatScale, hairGroup, primary, secondary, hl, hairCardLockMat, hairSolidMat, skullPt } = ctx;
  if (fit.suppressTopLocks) return;

  const finCount = getStyleRules(style).blocky ? 6 : 11;
  if (getStyleRules(style).blocky) {
    for (let i = 0; i < finCount; i++) {
      const t = i / (finCount - 1);
      const el = THREE.MathUtils.lerp(0.68, Math.PI - 0.22, t);
      const ny = Math.sin(el);
      const nz = Math.cos(el);
      const basePos = skullPt(0, ny, nz, -r * 0.04);
      const outDir = basePos.clone().sub(new THREE.Vector3(0, cy, 0)).normalize();
      const archProfile = Math.sin(Math.pow(t, 0.88) * Math.PI);
      const finHeight = r * (0.34 + archProfile * 0.56) * len * hatScale;
      const sweepBack = new THREE.Vector3(0, 0.12 * (1 - t), -0.32 - t * 0.18);
      const pMid = basePos.clone().addScaledVector(outDir, finHeight * 0.56).addScaledVector(sweepBack, finHeight * 0.22);
      const pTip = basePos.clone().addScaledVector(outDir, finHeight).addScaledVector(sweepBack, finHeight * 0.42);
      const grad = resolveLockGradient(primary, secondary, hl, THREE.MathUtils.lerp(0.45, 0.85, archProfile));
      const fin = new THREE.Mesh(
        createParallelTransportHairLockGeometry({
          points: [basePos, pMid, pTip],
          baseWidth: r * (0.16 + archProfile * 0.09) * vol,
          tipWidth: r * 0.032,
          style,
          polyDensity: poly,
          thicknessRatio: 0.62,
          initialNormal: new THREE.Vector3(1, 0, 0),
          rootTaper: 0.22,
          ...grad,
        }),
        hairSolidMat
      );
      fin.castShadow = true;
      hairGroup.add(fin);
    }
    return;
  }

  const cardGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < finCount; i++) {
    const t = i / (finCount - 1);
    const el = THREE.MathUtils.lerp(0.66, Math.PI - 0.24, t);
    const ny = Math.sin(el);
    const nz = Math.cos(el);
    const sideShift = (i % 2 === 0 ? -1 : 1) * 0.045;
    const basePos = skullPt(sideShift, ny, nz, r * 0.065);
    const outDir = basePos.clone().sub(new THREE.Vector3(0, cy, 0)).normalize();
    const archProfile = Math.sin(Math.pow(t, 0.88) * Math.PI);
    const finHeight = r * (0.34 + archProfile * 0.56) * len * hatScale;
    const sweepBack = new THREE.Vector3(0, 0.12 * (1 - t), -0.32 - t * 0.18);

    const pMid = basePos.clone().addScaledVector(outDir, finHeight * 0.56).addScaledVector(sweepBack, finHeight * 0.22);
    const pTip = basePos.clone().addScaledVector(outDir, finHeight).addScaledVector(sweepBack, finHeight * 0.42);
    const grad = resolveLockGradient(primary, secondary, hl, THREE.MathUtils.lerp(0.45, 0.85, archProfile));

    cardGeos.push(createHairCardGeometry({
      points: [basePos, pMid, pTip],
      baseWidth: r * (0.24 + archProfile * 0.1) * vol,
      tipWidth: r * 0.075,
      initialNormal: new THREE.Vector3(1, 0, 0),
      camber: 0.3,
      polyDensity: poly,
      hairTexture: 'straight',
      waveAmount: 0,
      curlAmount: 0,
      strandScale: ctx.config.hair.strandThickness,
      depthShade: i % 2 === 0 ? 1.02 : 0.84,
      widthSegs: 4,
      lengthSegs: 5,
      ...grad,
    }));
  }
  addMergedCards(ctx, cardGeos, hairCardLockMat, 'Mohawk_Cards');
}
