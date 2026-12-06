import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient } from '../palette';
import { addMergedCards } from './cardUtils';

export function addPonytail(ctx: HairStyleContext): void {
  const { style, poly, r, vol, len, hatScale, hairGroup, primary, secondary, hl, hTex, hairVertMat, hairCardLockMat, hairCardCurlMat, hairSolidMat, tieMat, skullPt } = ctx;
  const tieAnchor = skullPt(0, 0.38, -0.92, r * 0.085 * hatScale);
  const tie = new THREE.Mesh(new THREE.TorusGeometry(r * 0.18, r * 0.068, 10, 18), tieMat);
  tie.position.copy(tieAnchor);
  tie.rotation.x = 0.28;
  hairGroup.add(tie);

  const tailSpecs = [
    { dx: 0, dz: 0, w: r * 0.32, dropMul: 1.0, hlStr: 0.18 },
    { dx: -r * 0.15, dz: r * 0.03, w: r * 0.21, dropMul: 0.88, hlStr: 0.46 },
    { dx: r * 0.15, dz: r * 0.03, w: r * 0.21, dropMul: 0.92, hlStr: 0.32 },
    { dx: 0, dz: -r * 0.08, w: r * 0.24, dropMul: 0.96, hlStr: 0.26 },
  ];

  if (getStyleRules(style).blocky) {
    for (let ti = 0; ti < tailSpecs.length; ti++) {
      const ts = tailSpecs[ti];
      const grad = resolveLockGradient(primary, secondary, hl, ts.hlStr);
      const tailGeo = createParallelTransportHairLockGeometry({
        points: [
          tieAnchor.clone().add(new THREE.Vector3(ts.dx * 0.25, 0, r * 0.04)),
          tieAnchor.clone().add(new THREE.Vector3(ts.dx * 1.15, -r * 0.14, -r * 0.44 * vol + ts.dz)),
          tieAnchor.clone().add(new THREE.Vector3(ts.dx * 1.38, -r * 0.92 * len * ts.dropMul, -r * 0.56 * vol + ts.dz)),
          tieAnchor.clone().add(new THREE.Vector3(ts.dx * 0.82, -r * 1.66 * len * ts.dropMul, -r * 0.28 + ts.dz)),
        ],
        baseWidth: ts.w * vol,
        tipWidth: r * 0.045,
        style,
        polyDensity: poly,
        thicknessRatio: 0.52,
        initialNormal: new THREE.Vector3(0, 0.3, -1).normalize(),
        rootTaper: 0.45,
        ...grad,
      });
      const tail = new THREE.Mesh(tailGeo, hairSolidMat);
      tail.castShadow = true;
      hairGroup.add(tail);
    }
    return;
  }

  // Darker sculpted inner tail core so the ponytail has solid 3D volume from every angle
  const coreGrad = resolveLockGradient(primary, secondary, hl, 0.08);
  const coreGeo = createParallelTransportHairLockGeometry({
    points: [
      tieAnchor.clone().add(new THREE.Vector3(0, 0, r * 0.02)),
      tieAnchor.clone().add(new THREE.Vector3(0, -r * 0.14, -r * 0.42 * vol)),
      tieAnchor.clone().add(new THREE.Vector3(0, -r * 0.88 * len, -r * 0.52 * vol)),
      tieAnchor.clone().add(new THREE.Vector3(0, -r * 1.54 * len, -r * 0.28)),
    ],
    baseWidth: r * 0.22 * vol,
    tipWidth: r * 0.032,
    style,
    polyDensity: poly * 0.85,
    thicknessRatio: 0.6,
    initialNormal: new THREE.Vector3(0, 0.3, -1).normalize(),
    rootTaper: 0.42,
    hairTexture: hTex,
    waveAmount: ctx.config.hair.waveAmount * 0.45,
    curlAmount: ctx.config.hair.curlAmount * 0.35,
    strandScale: ctx.config.hair.strandThickness,
    ...coreGrad,
  });
  const coreMesh = new THREE.Mesh(coreGeo, hairVertMat);
  coreMesh.name = 'Ponytail_Core';
  coreMesh.castShadow = true;
  coreMesh.userData.noOutline = true;
  hairGroup.add(coreMesh);

  // Overlapping cascading alpha hair cards wrapping the ponytail silhouette
  const cardCount = 9;
  const cardGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cardCount; i++) {
    const angle = (i / cardCount) * Math.PI * 2;
    const ox = Math.cos(angle) * r * 0.11 * vol;
    const oz = Math.sin(angle) * r * 0.09 * vol;
    const dropMul = 0.82 + (i % 3) * 0.11;
    const normal = new THREE.Vector3(Math.cos(angle) * 0.7, 0.25, Math.sin(angle) * 0.7 - 0.6).normalize();
    const grad = resolveLockGradient(primary, secondary, hl, i % 3 === 0 ? 0.44 : 0.16);
    cardGeos.push(createHairCardGeometry({
      points: [
        tieAnchor.clone().add(new THREE.Vector3(ox * 0.3, 0, oz * 0.3)),
        tieAnchor.clone().add(new THREE.Vector3(ox * 1.35, -r * 0.16, -r * 0.46 * vol + oz)),
        tieAnchor.clone().add(new THREE.Vector3(ox * 1.65, -r * 0.94 * len * dropMul, -r * 0.58 * vol + oz * 1.2)),
        tieAnchor.clone().add(new THREE.Vector3(ox * 1.05, -r * 1.7 * len * dropMul, -r * 0.3 + oz)),
      ],
      baseWidth: r * 0.32 * vol,
      tipWidth: r * 0.09,
      initialNormal: normal,
      camber: 0.3,
      polyDensity: poly,
      hairTexture: hTex,
      wavePhase: i * 0.95,
      waveAmount: ctx.config.hair.waveAmount,
      curlAmount: ctx.config.hair.curlAmount,
      strandScale: ctx.config.hair.strandThickness,
      depthShade: i % 2 === 0 ? 1.02 : 0.82,
      widthSegs: 4,
      lengthSegs: 7,
      ...grad,
    }));
  }
  const cardMat = hTex === 'curly' || hTex === 'coily' ? hairCardCurlMat : hairCardLockMat;
  addMergedCards(ctx, cardGeos, cardMat, 'Ponytail_Cards');
}
