import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addCropSidePartUndercut(ctx: HairStyleContext): void {
  const { config, hs, style, poly, r, vol, cy, fit, hatScale, hairGroup, rng, primary, secondary, hl, hTex, hairCardLockMat, hairSolidMat, skullPt } = ctx;
  if (fit.suppressTopLocks) return;

  const partSign = config.hair.sidePart >= 0 ? 1 : -1;
  const partX = THREE.MathUtils.clamp(config.hair.sidePart * 0.34, -0.34, 0.34);
  const lockCount = hs === 'undercut' ? 7 : 6;
  const liftMul = hs === 'undercut' ? 0.26 : hs === 'side_part' ? 0.18 : 0.13;

  if (getStyleRules(style).blocky) {
    for (let i = 0; i < lockCount; i++) {
      const t = i / (lockCount - 1);
      const zN = THREE.MathUtils.lerp(0.54, -0.48, t);
      const yRootN = Math.sqrt(Math.max(0.2, 1.0 - partX * partX - zN * zN));
      const pRoot = skullPt(partX, yRootN, zN, r * 0.015 * hatScale);
      const midX = THREE.MathUtils.clamp(partX + partSign * 0.46, -0.82, 0.82);
      const midZ = THREE.MathUtils.clamp(zN + (1 - t) * 0.08, -0.78, 0.78);
      const midYN = Math.sqrt(Math.max(0.15, 1.0 - midX * midX - midZ * midZ));
      const pMid = skullPt(midX, midYN, midZ, r * (0.09 + liftMul * vol * (1.0 - t * 0.32)) * hatScale);
      const tipX = partSign * THREE.MathUtils.lerp(0.84, 0.74, t);
      const tipZ = THREE.MathUtils.clamp(zN - 0.06, -0.82, 0.62);
      const tipYN = Math.sqrt(Math.max(0.08, 1.0 - tipX * tipX - tipZ * tipZ)) * 0.62;
      const pTip = skullPt(tipX, tipYN, tipZ, r * (0.055 + 0.04 * vol) * hatScale);
      const outN = pMid.clone().sub(new THREE.Vector3(0, cy, ctx.cz)).normalize();
      const grad = resolveLockGradient(primary, secondary, hl, 0.2);
      const lock = new THREE.Mesh(
        createParallelTransportHairLockGeometry({
          points: [pRoot, pMid, pTip],
          baseWidth: r * 0.23 * vol,
          tipWidth: r * 0.055,
          style,
          polyDensity: poly,
          initialNormal: outN,
          ...grad,
        }),
        hairSolidMat
      );
      lock.castShadow = true;
      hairGroup.add(lock);
    }
    return;
  }

  const cardGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < lockCount; i++) {
    const t = i / (lockCount - 1);
    const zN = THREE.MathUtils.lerp(0.56, -0.5, t);
    const yRootN = Math.sqrt(Math.max(0.2, 1.0 - partX * partX - zN * zN));
    const pRoot = skullPt(partX, yRootN, zN, r * 0.072 * hatScale);

    const midX = THREE.MathUtils.clamp(partX + partSign * 0.46, -0.82, 0.82);
    const midZ = THREE.MathUtils.clamp(zN + (1 - t) * 0.08, -0.78, 0.78);
    const midYN = Math.sqrt(Math.max(0.15, 1.0 - midX * midX - midZ * midZ));
    const crestPad = r * (0.11 + liftMul * vol * (1.0 - t * 0.32)) * hatScale;
    const pMid = skullPt(midX, midYN, midZ, crestPad);

    const tipX = partSign * THREE.MathUtils.lerp(0.84, 0.74, t);
    const tipZ = THREE.MathUtils.clamp(zN - 0.06, -0.82, 0.62);
    const tipYN = Math.sqrt(Math.max(0.08, 1.0 - tipX * tipX - tipZ * tipZ)) * 0.62;
    const pTip = skullPt(tipX, tipYN, tipZ, r * (0.076 + 0.04 * vol) * hatScale);

    const outN = pMid.clone().sub(new THREE.Vector3(0, cy, ctx.cz)).normalize();
    const isAccent = i === 1 || (hs === 'undercut' && i === 2);
    const grad = resolveLockGradient(primary, secondary, hl, isAccent ? 0.5 : 0.16);

    cardGeos.push(createHairCardGeometry({
      points: [pRoot, pMid, pTip],
      baseWidth: r * (hs === 'undercut' ? 0.32 : 0.28) * THREE.MathUtils.lerp(0.86, vol, 0.5),
      tipWidth: r * 0.095,
      initialNormal: outN,
      camber: 0.28,
      polyDensity: poly,
      hairTexture: hTex,
      wavePhase: rng.range(0, Math.PI * 2),
      waveAmount: config.hair.waveAmount * 0.6,
      curlAmount: config.hair.curlAmount * 0.35,
      strandScale: config.hair.strandThickness,
      depthShade: i % 2 === 0 ? 1.04 : 0.86,
      widthSegs: 4,
      lengthSegs: 6,
      ...grad,
    }));
  }

  for (const side of [-1, 1] as const) {
    const bRoot = skullPt(side * 0.34, 0.72, -0.6, r * 0.072 * hatScale);
    const bMid = skullPt(side * 0.44, 0.26, -0.86, r * 0.098 * hatScale);
    const bTip = skullPt(side * 0.36, -0.26, -0.89, r * 0.068 * hatScale);
    const grad = resolveLockGradient(primary, secondary, hl, 0.14);
    cardGeos.push(createHairCardGeometry({
      points: [bRoot, bMid, bTip],
      baseWidth: r * 0.28 * vol,
      tipWidth: r * 0.1,
      initialNormal: new THREE.Vector3(side * 0.35, 0.2, -0.92).normalize(),
      camber: 0.25,
      polyDensity: poly * 0.85,
      hairTexture: hTex,
      waveAmount: config.hair.waveAmount * 0.45,
      curlAmount: config.hair.curlAmount * 0.3,
      strandScale: config.hair.strandThickness,
      depthShade: 0.88,
      widthSegs: 4,
      lengthSegs: 5,
      ...grad,
    }));
  }

  addMergedCards(ctx, cardGeos, hairCardLockMat, 'Top_Swept_Cards');
}
