import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import {
  createCohesiveAfroGeometry,
  createConformingHairCapGeometry,
  evaluateHairlineNy,
} from '../scalp';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { blendHex, resolveLockGradient, shadeHex } from '../palette';
import { addMergedCards } from './cardUtils';


function addRecessedRootShadow(
  ctx: HairStyleContext,
  hairlineInset: number,
  depthShade: number
): void {
  const { r, fw, vol, hatScale, segs, config, surfaceParams, primary, secondary, hairGroup } = ctx;
  const shadowGeo = createConformingHairCapGeometry({
    radius: r,
    faceWidth: fw,
    volume: Math.min(vol, 1.0),
    hatScale,
    segments: Math.max(16, Math.round(segs * 0.85)),
    sidePart: config.hair.sidePart,
    surfaceParams,
    primaryColor: shadeHex(primary, 0.45),
    secondaryColor: secondary,
    highlights: 0,
    variant: ctx.hs === 'mohawk' ? 'mohawk_base' : 'standard',
    hairlineInset,
    depthShade,
    baseOffset: ctx.fit.coverElevation !== null ? r * 0.035 : r * 0.032,
  });
  const mesh = new THREE.Mesh(shadowGeo, ctx.hairShadowMat);
  mesh.name = 'Hair_Root_Shadow';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.noOutline = true;
  hairGroup.add(mesh);
}


function addRadiatingCrownCards(ctx: HairStyleContext): void {
  const { config, hs, style, r, vol, fit, hatScale, primary, secondary, hl, hTex, poly, rng, sampleSkull } = ctx;
  const isCurly = hs === 'short_curly' || hs === 'long_curly' || hTex === 'curly' || hTex === 'coily';
  const isUndercut = hs === 'undercut';
  const isShaggy = hs === 'shag' || hs === 'wolf_cut' || hs === 'spiky';
  const partX = config.hair.sidePart * 0.26;
  const partSign = config.hair.sidePart >= 0 ? 1 : -1;
  const density = THREE.MathUtils.clamp(config.hair.strandDensity, 0.7, 1.45);
  const underHat = fit.suppressTopLocks;

  const innerGeos: THREE.BufferGeometry[] = [];
  const outerGeos: THREE.BufferGeometry[] = [];

  const rings = [
    { count: Math.round(26 * density), startEl: 1.24, pad: underHat ? 0.058 : 0.068, width: 0.5, tipW: 0.26, shade: 0.72, target: innerGeos },
    { count: Math.round(22 * density), startEl: 1.44, pad: underHat ? 0.066 : 0.086, width: 0.46, tipW: 0.2, shade: 0.94, target: outerGeos },
    ...(underHat ? [] : [
      { count: Math.round(14 * density), startEl: 1.5, pad: 0.106, width: 0.36, tipW: 0.14, shade: 1.03, target: outerGeos },
      { count: Math.round(12 * density), startEl: 1.55, pad: 0.09, width: 0.4, tipW: 0.22, shade: 0.9, target: outerGeos },
    ]),
  ];

  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    for (let i = 0; i < ring.count; i++) {
      const frac = (i + ri * 0.37) / ring.count;
      const az = -Math.PI + frac * Math.PI * 2 + rng.range(-0.04, 0.04);
      const nx = Math.sin(az);
      const nz = Math.cos(az);
      const frontness = Math.max(0, nz);
      const hairlineNy = evaluateHairlineNy(nx, nz, config.hair.sidePart, 'standard');
      const endElBase = Math.asin(THREE.MathUtils.clamp(hairlineNy - 0.01, -0.65, 0.72));

      const sweepFront = frontness > 0.35 ? partSign * 0.18 * frontness : 0;
      const endAz = az + sweepFront + (isUndercut && Math.abs(nx) > 0.45 ? 0 : rng.range(-0.05, 0.05));
      const endEl = ri === 2
        ? THREE.MathUtils.lerp(ring.startEl, endElBase + 0.16, 0.68)
        : ri === 3
          ? 1.02
          : endElBase + (frontness > 0.45 ? -0.12 : -0.1);

      const startAz = az + (ri > 0 ? -partX * 0.22 : 0);
      const coverEl = fit.coverElevation;
      if (coverEl !== null && endEl >= coverEl - 0.04) continue;
      const rawStartEl = THREE.MathUtils.clamp(ring.startEl + rng.range(-0.03, 0.03), 0.78, 1.54);
      const startEl = coverEl !== null ? Math.min(rawStartEl, coverEl + 0.08) : rawStartEl;

      const undercutMul = isUndercut
        ? (ri === 0 && Math.abs(nx) > 0.55 ? 0.8 : 1.18)
        : 1.0;
      const liftMul = (underHat ? 0.94 : isCurly ? 1.14 : isShaggy ? 1.08 : 1.0) * undercutMul;
      const pad = r * ring.pad * THREE.MathUtils.lerp(0.88, vol, 0.46) * liftMul * hatScale;

      const pts: THREE.Vector3[] = [];
      let rootNormal = new THREE.Vector3(0, 1, 0);
      for (let s = 0; s <= 3; s++) {
        const t = s / 3;
        const curAz = THREE.MathUtils.lerp(startAz, endAz, Math.pow(t, 0.86));
        const curEl = THREE.MathUtils.lerp(startEl, endEl, Math.pow(t, 0.92));
        const anchor = sampleSkull(curAz, THREE.MathUtils.clamp(curEl, -0.65, 1.55));
        if (s === 0) rootNormal = anchor.normal.clone();
        const insideHat = coverEl !== null && (s === 0 || curEl > coverEl - 0.04);
        const arch = insideHat ? 0.48 : 0.88 + Math.sin(t * Math.PI) * (underHat ? 0.12 : 0.34);
        pts.push(anchor.position.clone().addScaledVector(anchor.normal, pad * arch));
      }

      // Solid, rounded, densely-overlapping sculpted clumps (reference style), not thin
      // alpha cards: thick cross-section + pointed tip + two-tone gradient fully cover
      // the interior shell so no scalp shows from any angle.
      const twoTone = ri >= 1 ? Math.max(0.2, config.hair.gradient) : config.hair.gradient * 0.3;
      let grad = resolveLockGradient(primary, secondary, hl, i % 3 === 0 ? twoTone : twoTone * 0.4);
      const streakEvery = Math.max(2, Math.round(7 - config.hair.streakAmount * 5));
      if (config.hair.streakAmount > 0.02 && i % streakEvery === 0) {
        grad = { rootColor: grad.rootColor, midColor: blendHex(primary, config.hair.streakColor, 0.55), tipColor: config.hair.streakColor };
      }
      const shade = ring.shade;
      ring.target.push(createParallelTransportHairLockGeometry({
        points: pts,
        baseWidth: r * ring.width * THREE.MathUtils.lerp(0.9, vol, 0.4),
        tipWidth: r * 0.05,
        style,
        polyDensity: poly,
        thicknessRatio: isCurly ? 0.62 : 0.5,
        initialNormal: rootNormal,
        rootTaper: 0.35,
        hairTexture: hTex,
        waveAmount: isCurly ? 0.28 : Math.min(0.22, config.hair.waveAmount * 0.35),
        curlAmount: isCurly ? 0.38 : 0,
        wavePhase: rng.range(0, Math.PI * 2),
        strandScale: config.hair.strandThickness,
        rootColor: shadeHex(grad.rootColor, shade),
        midColor: shadeHex(grad.midColor, shade),
        tipColor: shadeHex(grad.tipColor, shade),
      }));
    }
  }

  for (const side of [-1, 1] as const) {
    const earAnchor = side > 0 ? ctx.landmarks.leftEar : ctx.landmarks.rightEar;
    const templeAnchor = side > 0 ? ctx.landmarks.leftTemple : ctx.landmarks.rightTemple;
    const p0 = templeAnchor.position.clone().add(new THREE.Vector3(side * r * 0.03, r * 0.14, -r * 0.1));
    const p1 = earAnchor.position.clone().add(new THREE.Vector3(side * r * 0.04, r * 0.08, r * 0.18));
    const p2 = earAnchor.position.clone().add(new THREE.Vector3(side * r * 0.01, -r * 0.14, r * 0.14));
    const grad = resolveLockGradient(primary, secondary, hl, 0.12);
    outerGeos.push(createParallelTransportHairLockGeometry({
      points: [p0, p1, p2],
      baseWidth: r * 0.15 * THREE.MathUtils.lerp(0.9, vol, 0.45),
      tipWidth: r * 0.03,
      style,
      polyDensity: poly * 0.85,
      thicknessRatio: 0.5,
      initialNormal: new THREE.Vector3(side, 0, 0.3).normalize(),
      rootTaper: 0.4,
      hairTexture: hTex,
      waveAmount: 0.06,
      curlAmount: 0,
      strandScale: config.hair.strandThickness,
      ...grad,
    }));
  }

  addMergedCards(ctx, innerGeos, ctx.hairVertMat, 'Crown_Cards_Inner');
  addMergedCards(ctx, outerGeos, ctx.hairVertMat, 'Crown_Cards_Outer');
}

function addAfroCrownCards(ctx: HairStyleContext): void {
  const { config, style, r, vol, fit, primary, secondary, hl, poly, rng } = ctx;
  const innerGeos: THREE.BufferGeometry[] = [];
  const outerGeos: THREE.BufferGeometry[] = [];
  const density = THREE.MathUtils.clamp(config.hair.strandDensity, 0.8, 1.4);
  const shellRadius = r * (1.09 + vol * 0.11) * fit.afroScale;
  const center = new THREE.Vector3(0, ctx.cy + r * 0.02 * fit.afroScale, ctx.cz - r * 0.01);
  const coverSy = fit.coverElevation !== null ? Math.sin(fit.coverElevation + 0.03) : 2.0;

  const layers = [
    { count: Math.round(96 * density), pad: 0, width: 0.5, tipW: 0.3, spanMul: 0.3, shade: 0.78, target: innerGeos },
    { count: Math.round(84 * density), pad: 0.05, width: 0.42, tipW: 0.24, spanMul: 0.3, shade: 1.0, target: outerGeos },
  ];
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));

  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let i = 0; i < layer.count; i++) {
      // Uniform Fibonacci-sphere tiling so the afro halo has no bald gaps.
      const y = 0.985 - ((i + 0.5) / layer.count) * 1.43;
      const rad = Math.sqrt(Math.max(0.015, 1 - y * y));
      const theta = i * GOLDEN + li * 0.7 + rng.range(-0.05, 0.05);
      const out = new THREE.Vector3(Math.sin(theta) * rad, y, Math.cos(theta) * rad).normalize();
      // Frame forehead cleanly above brows without blocking eyes
      if (out.z > 0.62 && out.y < 0.3) continue;
      if (out.y > coverSy) continue;

      const tangent = new THREE.Vector3().crossVectors(out, new THREE.Vector3(0, 1, 0));
      if (tangent.lengthSq() < 1e-4) tangent.set(1, 0, 0);
      else tangent.normalize();
      if ((i + li) % 2 === 1) tangent.negate();

      const start = center.clone().addScaledVector(out, shellRadius + r * layer.pad * fit.afroScale);
      const span = r * (layer.spanMul + vol * 0.08) * fit.afroScale;
      // Smoothly curved curly tufts wrapping the afro halo with zero spiky zig-zags
      const p0 = start.clone().addScaledVector(tangent, -span * 0.28);
      const p1 = start.clone().addScaledVector(out, span * 0.36).addScaledVector(tangent, span * 0.24);
      const p2 = start.clone().addScaledVector(out, span * 0.12).addScaledVector(tangent, span * 0.72).add(new THREE.Vector3(0, -r * 0.03, 0));
      const grad = resolveLockGradient(primary, secondary, hl, li === 1 && i % 4 === 0 ? 0.4 : 0.1);
      const shade = i % 2 === 0 ? layer.shade : layer.shade * 0.86;
      layer.target.push(createParallelTransportHairLockGeometry({
        points: [p0, p1, p2],
        baseWidth: r * layer.width * vol * fit.afroScale,
        tipWidth: r * 0.06 * vol * fit.afroScale,
        style,
        polyDensity: poly * 0.85,
        thicknessRatio: 0.66,
        initialNormal: out,
        rootTaper: 0.3,
        hairTexture: 'coily',
        waveAmount: 0.1,
        curlAmount: 0.22,
        wavePhase: rng.range(0, Math.PI * 2),
        strandScale: config.hair.strandThickness,
        rootColor: shadeHex(grad.rootColor, shade),
        midColor: shadeHex(grad.midColor, shade),
        tipColor: shadeHex(grad.tipColor, shade),
      }));
    }
  }

  addMergedCards(ctx, innerGeos, ctx.hairVertMat, 'Afro_Crown_Cards_Inner');
  addMergedCards(ctx, outerGeos, ctx.hairVertMat, 'Afro_Crown_Cards');
}

export function addScalpMass(ctx: HairStyleContext): void {
  const { config, surfaceParams, hs, style, r, fw, vol, len, cy, fit, hatScale, hairGroup, primary, secondary, hTex, hairSolidMat } = ctx;

  if (getStyleRules(style).blocky) {
    if (hs !== 'mohawk' && hs !== 'curly_afro') {
      const topW = r * 2.12 * fw * THREE.MathUtils.lerp(1.0, vol, 0.35) * hatScale;
      const topH = r * 0.64 * THREE.MathUtils.lerp(1.0, vol, 0.45) * hatScale;
      const topD = r * 2.12 * THREE.MathUtils.lerp(1.0, vol, 0.35) * hatScale;
      const capGeo = new THREE.BoxGeometry(topW, topH, topD);
      capGeo.translate(0, cy + r * 0.78 * hatScale, -r * 0.04);
      const capMesh = new THREE.Mesh(capGeo, hairSolidMat);
      capMesh.castShadow = true;
      hairGroup.add(capMesh);

      const backGeo = new THREE.BoxGeometry(topW * 0.99, r * 1.32, r * 0.52);
      const backMesh = new THREE.Mesh(backGeo, hairSolidMat);
      backMesh.position.set(0, cy + r * 0.02, -r * 0.84 * hatScale);
      backMesh.castShadow = true;
      hairGroup.add(backMesh);
    }
    return;
  }

  if (hs === 'curly_afro') {
    const afroGeo = createCohesiveAfroGeometry({
      surfaceParams,
      volume: vol,
      length: len,
      hatScale,
      afroScale: fit.afroScale * 0.08,
      polyDensity: ctx.poly,
      seed: config.seed,
      primaryColor: shadeHex(primary, 0.36),
      secondaryColor: secondary,
      highlights: 0,
      hairTexture: hTex,
      coverElevation: fit.coverElevation,
    });
    const afroMesh = new THREE.Mesh(afroGeo, ctx.hairShadowMat);
    afroMesh.castShadow = true;
    afroMesh.receiveShadow = true;
    afroMesh.userData.noOutline = true;
    hairGroup.add(afroMesh);

    addAfroCrownCards(ctx);
    return;
  }

  if (hs === 'mohawk') {
    addRecessedRootShadow(ctx, 0.0, 0.5);
    return;
  }

  if (hs === 'buzz_cut') {
    addRecessedRootShadow(ctx, 0.0, 0.62);
    return;
  }

  if (hs === 'cornrows') {
    addRecessedRootShadow(ctx, 0.0, 0.5);
    return;
  }

  // Full-hairline hair-textured base (the tutorial's painted scalp layer). It conforms to
  // every head shape down to the natural hairline so NO skin/bald patch can show through
  // gaps between the outer alpha cards; the cards above supply the broken silhouette.
  addRecessedRootShadow(ctx, 0.02, 0.55);

  // Every style (including pulled-back) gets the dense broken radiating crown so the
  // top of the head never reads as a smooth scalp fan; tails/buns are added on top.
  addRadiatingCrownCards(ctx);
}
