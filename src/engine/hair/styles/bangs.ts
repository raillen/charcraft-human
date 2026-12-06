import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addBangs(ctx: HairStyleContext): void {
  const { config, landmarks, hs, style, poly, r, fw, vol, fit, hairGroup, rng, primary, secondary, hl, hTex, hairCardLockMat, hairCardCurlMat, hairSolidMat, sampleSkull } = ctx;
  const allowBangs =
    config.hair.bangs !== 'none' &&
    !fit.suppressBangs &&
    hs !== 'mohawk' &&
    hs !== 'pompadour' &&
    hs !== 'curly_afro' &&
    !(getStyleRules(style).blocky && config.accessories.headwear !== 'none' && config.accessories.headwear !== 'headband' && config.accessories.headwear !== 'crown');

  if (!allowBangs) return;

  const bangsStyle = config.hair.bangs;
  const browClearY = Math.max(landmarks.leftBrow.position.y, landmarks.rightBrow.position.y) + r * 0.075;

  if (getStyleRules(style).blocky) {
    const bangW = r * 1.88 * fw;
    const bangH = bangsStyle === 'curtain' ? r * 0.34 : r * 0.28;
    const bangGeo = new THREE.BoxGeometry(bangW, bangH, r * 0.24);
    const bangMesh = new THREE.Mesh(bangGeo, hairSolidMat);
    bangMesh.position.set(0, landmarks.foreheadCenter.position.y + r * 0.1, landmarks.foreheadCenter.position.z + r * 0.08);
    bangMesh.castShadow = true;
    hairGroup.add(bangMesh);
    return;
  }

  const baseBangCount =
    bangsStyle === 'micro' ? 4
    : bangsStyle === 'curtain' || bangsStyle === 'parted' ? 6
    : bangsStyle === 'wispy' ? 8
    : bangsStyle === 'blunt' ? 7
    : 6;
  const bangCount = Math.max(4, Math.min(11, Math.round(baseBangCount * config.hair.strandDensity)));
  const tuck = fit.bangsTuck;
  const isCurly = hTex === 'curly' || hTex === 'coily';
  const cardGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < bangCount; i++) {
    let frac: number;
    if (bangsStyle === 'curtain' || bangsStyle === 'parted') {
      const leftCount = Math.ceil(bangCount / 2);
      frac = i < leftCount
        ? -0.16 - (i / Math.max(1, leftCount - 1)) * 0.56
        : 0.16 + ((i - leftCount) / Math.max(1, bangCount - leftCount - 1)) * 0.56;
    } else if (bangsStyle === 'micro') {
      frac = (i / (bangCount - 1) - 0.5) * 0.78;
    } else {
      frac = (i / (bangCount - 1) - 0.5) * 1.24;
    }

    const rootAz = frac * 0.62;
    const rawRootEl = 0.94 - Math.abs(frac) * 0.16;
    const rootEl = fit.coverElevation !== null
      ? Math.min(rawRootEl, fit.coverElevation + 0.08)
      : rawRootEl;
    const rootAnchor = sampleSkull(rootAz, rootEl);
    const layerPad = (i % 2) * r * (fit.coverElevation !== null ? 0.008 : 0.018);
    const pRoot = rootAnchor.position
      .clone()
      .addScaledVector(rootAnchor.normal, r * (fit.coverElevation !== null ? 0.048 : 0.068 + 0.025 * vol) * (1.0 - tuck * 0.45) + layerPad);

    const swayAz =
      bangsStyle === 'side_swept'
        ? config.hair.bangsSweep * 0.55
        : bangsStyle === 'curtain'
        ? Math.sign(frac) * 0.22
        : 0;
    const midAz = THREE.MathUtils.clamp(rootAz + swayAz * 0.55, -0.95, 0.95);
    const midEl = THREE.MathUtils.lerp(0.64, 0.52, Math.abs(frac)) - tuck * 0.06;
    const midAnchor = sampleSkull(midAz, midEl);
    const padMid = r * (0.092 + 0.042 * vol) * (1.0 - tuck * 0.45) + layerPad;
    const pMid = midAnchor.position.clone().addScaledVector(midAnchor.normal, padMid);

    const tipAz = THREE.MathUtils.clamp(rootAz + swayAz, -1.05, 1.05);
    const baseTipEl =
      bangsStyle === 'curtain'
        ? 0.3 - Math.abs(frac) * 0.12
        : bangsStyle === 'spiky' || bangsStyle === 'wispy'
        ? 0.44 + (i % 2) * 0.06
        : bangsStyle === 'micro'
        ? 0.58 - Math.abs(frac) * 0.08
        : bangsStyle === 'blunt'
        ? 0.36
        : bangsStyle === 'side_swept'
        ? 0.38 - frac * config.hair.bangsSweep * 0.06
        : 0.42;
    const tipEl = THREE.MathUtils.clamp(baseTipEl - (config.hair.bangsLength - 0.5) * 0.2, 0.18, 0.62);
    const tipAnchor = sampleSkull(tipAz, tipEl);
    const padTip = r * (0.068 + 0.03 * vol) * (1.0 - tuck * 0.5) + layerPad;
    const pTip = tipAnchor.position.clone().addScaledVector(tipAnchor.normal, padTip);

    if (Math.abs(frac) < 0.55 && pTip.y < browClearY) {
      pTip.y = browClearY + (bangsStyle === 'spiky' && i % 2 === 1 ? r * 0.04 : 0);
    }

    const isAccent = i === 1 || (bangsStyle === 'curtain' && i === 2);
    const grad = resolveLockGradient(primary, secondary, hl, isAccent ? 0.45 : 0.14);
    const baseW = r * (
      bangsStyle === 'micro' ? 0.22
      : bangsStyle === 'wispy' ? 0.19
      : bangsStyle === 'curtain' || bangsStyle === 'parted' ? 0.29
      : 0.27
    ) * THREE.MathUtils.lerp(0.86, vol, 0.45) / Math.sqrt(Math.max(0.65, config.hair.strandDensity));

    cardGeos.push(createHairCardGeometry({
      points: [pRoot, pMid, pTip],
      baseWidth: baseW,
      tipWidth: r * (bangsStyle === 'spiky' ? 0.05 : 0.11),
      initialNormal: midAnchor.normal,
      camber: 0.26,
      polyDensity: poly,
      hairTexture: hTex === 'coily' ? 'curly' : hTex,
      wavePhase: rng.range(0, Math.PI * 2),
      waveAmount: Math.min(0.22, config.hair.waveAmount * 0.4),
      curlAmount: isCurly ? 0.18 : 0,
      strandScale: config.hair.strandThickness,
      depthShade: i % 2 === 0 ? 1.0 : 0.86,
      widthSegs: 4,
      lengthSegs: 6,
      ...grad,
    }));
  }

  addMergedCards(ctx, cardGeos, isCurly ? hairCardCurlMat : hairCardLockMat, 'Bangs_Cards');
}
