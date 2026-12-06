import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { createHairCardGeometry } from '../hairCardGeometry';
import { resolveLockGradient, shadeHex } from '../palette';
import { addMergedCards } from './cardUtils';

function addMergedFibers(
  ctx: HairStyleContext,
  geometries: THREE.BufferGeometry[],
  name: string
): void {
  if (geometries.length === 0) return;
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) return;
  const mesh = new THREE.Mesh(merged, ctx.hairVertMat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.noOutline = true;
  ctx.hairGroup.add(mesh);
}

function fiberOptions(ctx: HairStyleContext, phase: number) {
  return {
    style: ctx.style,
    polyDensity: ctx.poly,
    hairTexture: ctx.hTex,
    wavePhase: phase,
    waveAmount: ctx.config.hair.waveAmount,
    curlAmount: ctx.config.hair.curlAmount,
    strandScale: ctx.config.hair.strandThickness,
  };
}

/** Long layered hair-card clumps wrapping back and sides, plus 3D ringlets on long_curly. */
export function addLongStrands(ctx: HairStyleContext): void {
  const { config, r, vol, len, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const density = config.hair.strandDensity;
  const isCurly = ctx.hs === 'long_curly' || ctx.hTex === 'curly' || ctx.hTex === 'coily';
  const baseCount = isCurly ? 16 : ctx.hs === 'shag' || ctx.hs === 'wolf_cut' ? 14 : 12;
  const count = Math.max(8, Math.min(22, Math.round(baseCount * density)));
  const cardGeos: THREE.BufferGeometry[] = [];
  const ringletGeos: THREE.BufferGeometry[] = [];
  const dropBase =
    ctx.hs === 'long_curly' ? 1.5
    : ctx.hs === 'wavy_shoulder' ? 1.26
    : ctx.hs === 'lob' ? 1.12
    : ctx.hs === 'shag' ? 0.84
    : ctx.hs === 'wolf_cut' ? 1.04
    : ctx.hs === 'half_updo' ? 1.45
    : 1.85;

  for (let i = 0; i < count; i++) {
    const fraction = count === 1 ? 0.5 : i / (count - 1);
    const azimuth = 0.88 + fraction * (Math.PI * 2 - 1.76) + rng.range(-0.04, 0.04);
    const rawElevation = 0.46 + Math.sin(fraction * Math.PI) * 0.22 + rng.range(-0.04, 0.04);
    const elevation = ctx.fit.coverElevation !== null
      ? Math.min(rawElevation, ctx.fit.coverElevation + 0.04)
      : rawElevation;
    const root = sampleSkull(azimuth, elevation);
    const outward = root.normal.clone();
    const layered = ctx.hs === 'shag' || ctx.hs === 'wolf_cut'
      ? 0.68 + (i % 3 === 0 ? 0.14 : 0.36) * Math.abs(fraction - 0.5) * 1.4
      : 0.9 + Math.sin(fraction * Math.PI) * 0.12;
    const drop = r * dropBase * len * layered * rng.range(0.92, 1.08);
    const side = Math.sin(azimuth);
    const flare = side * r * (isCurly ? 0.16 : 0.11) * vol;
    const rootOffset = ctx.fit.coverElevation !== null
      ? r * 0.052 * vol
      : r * (0.075 + (i % 2) * 0.022) * vol;
    const rootPoint = root.position.clone().addScaledVector(outward, rootOffset);
    const points = [
      rootPoint,
      rootPoint.clone().addScaledVector(outward, r * 0.095 * vol).add(new THREE.Vector3(0, -r * 0.26, 0)),
      rootPoint.clone().add(new THREE.Vector3(flare * 0.55, -drop * 0.52, -r * 0.04 * vol)),
      rootPoint.clone().add(new THREE.Vector3(flare, -drop, r * 0.045 * vol)),
    ];
    const width = r * (isCurly ? 0.3 : 0.28) * vol /
      Math.sqrt(Math.max(0.65, density)) * (i % 4 === 0 ? 1.15 : 0.92);
    const gradient = resolveLockGradient(primary, secondary, hl, i % 4 === 0 ? 0.48 : 0.14);
    const phase = rng.range(0, Math.PI * 2);

    cardGeos.push(createHairCardGeometry({
      points,
      baseWidth: width,
      tipWidth: r * 0.1 * vol,
      initialNormal: outward,
      camber: isCurly ? 0.32 : 0.26,
      depthShade: i % 2 === 0 ? 0.96 : 0.78,
      ...fiberOptions(ctx, phase),
      ...gradient,
    }));

    if (ctx.hs === 'long_curly' && i % 2 === 0) {
      ringletGeos.push(createParallelTransportHairLockGeometry({
        points,
        baseWidth: r * 0.11 * vol / Math.sqrt(Math.max(0.7, density)),
        tipWidth: r * 0.032,
        thicknessRatio: 0.62,
        initialNormal: outward,
        rootTaper: 0.4,
        ...fiberOptions(ctx, phase + 0.5),
        ...gradient,
      }));
    }
  }

  addMergedCards(
    ctx,
    cardGeos,
    isCurly ? ctx.hairCardCurlMat : ctx.hairCardLockMat,
    'Long_Layered_Fibers'
  );
  if (ringletGeos.length > 0) {
    addMergedFibers(ctx, ringletGeos, 'Long_Curl_Ringlets');
  }
}

/** Short curly hair cards for short_curly and surface accents on cohesive afro volume. */
export function addShortCurls(ctx: HairStyleContext, surfaceAccent = false): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(14, Math.min(30, Math.round((surfaceAccent ? 20 : 22) * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = (i + 0.5) / count;
    const azimuth = fraction * Math.PI * 2 + rng.range(-0.08, 0.08);
    let start: THREE.Vector3;
    let outward: THREE.Vector3;
    let tangent: THREE.Vector3;
    let length: number;

    if (surfaceAccent) {
      const y = 0.92 - fraction * 1.12;
      const radial = Math.sqrt(Math.max(0.05, 1 - y * y));
      const theta = fraction * Math.PI * 2 * 2.39996 + rng.range(-0.05, 0.05);
      outward = new THREE.Vector3(Math.sin(theta) * radial, y, Math.cos(theta) * radial).normalize();
      if (outward.z > 0.45 && outward.y < 0.42) continue;
      if (ctx.fit.coverElevation !== null && outward.y > Math.sin(ctx.fit.coverElevation + 0.04)) continue;
      const shellRadius = r * (1.13 + vol * 0.12) * ctx.fit.afroScale;
      start = new THREE.Vector3(0, ctx.cy + r * 0.025 * ctx.fit.afroScale, ctx.cz - r * 0.015).addScaledVector(outward, shellRadius);
      tangent = new THREE.Vector3().crossVectors(outward, new THREE.Vector3(0, 1, 0)).normalize();
      length = r * (0.28 + vol * 0.08) * rng.range(0.9, 1.15);
    } else {
      const elevation = 0.42 + Math.sin(fraction * Math.PI * 5) * 0.28 + rng.range(-0.05, 0.05);
      if (ctx.fit.coverElevation !== null && elevation > ctx.fit.coverElevation + 0.05) continue;
      const root = sampleSkull(azimuth, elevation);
      outward = root.normal.clone();
      start = root.position.clone().addScaledVector(outward, r * (0.075 + (i % 2) * 0.018) * vol);
      tangent = new THREE.Vector3(Math.sin(azimuth) * 0.16, -0.95, Math.cos(azimuth) * 0.12).normalize();
      length = r * (0.28 + vol * 0.09) * rng.range(0.85, 1.15);
    }

    const points = [
      start,
      start.clone().addScaledVector(outward, length * 0.45).addScaledVector(tangent, length * 0.4),
      start.clone().addScaledVector(outward, length * 0.55).addScaledVector(tangent, length * 0.95),
    ];
    const gradient = resolveLockGradient(primary, secondary, hl, i % 4 === 0 ? 0.42 : 0.12);
    geometries.push(createHairCardGeometry({
      points,
      baseWidth: r * (surfaceAccent ? 0.22 : 0.22) * vol / Math.sqrt(Math.max(0.6, config.hair.strandDensity)),
      tipWidth: r * 0.09,
      initialNormal: outward,
      camber: 0.36,
      depthShade: i % 2 === 0 ? 1.0 : 0.78,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      curlAmount: Math.max(0.5, config.hair.curlAmount),
      ...gradient,
    }));
  }
  addMergedCards(
    ctx,
    geometries,
    ctx.hairCardCurlMat,
    surfaceAccent ? 'Afro_Surface_Curls' : 'Short_Helical_Fibers'
  );
}

/** Sparse wispy hair cards that break the outer silhouette without adding noise. */
export function addFlyawayFibers(ctx: HairStyleContext): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky || ctx.fit.suppressTopLocks || config.hair.flyaways <= 0.15 || ctx.hs === 'bald' || ctx.hs === 'mohawk') return;
  const count = 2 + Math.round(config.hair.flyaways * 4);
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const azimuth = side * rng.range(0.65, 1.55);
    const elevation = rng.range(0.62, 1.05);
    const root = sampleSkull(azimuth, elevation);
    const outward = root.normal.clone();
    const length = r * rng.range(0.24, 0.38) * (0.75 + config.hair.flyaways * 0.35);
    const start = root.position.clone().addScaledVector(outward, r * 0.075 * vol);
    const points = [
      start,
      start.clone().addScaledVector(outward, r * 0.025).add(new THREE.Vector3(side * length * 0.25, -length * 0.15, -length * 0.2)),
      start.clone().addScaledVector(outward, r * 0.015).add(new THREE.Vector3(side * length * 0.38, -length * 0.65, -length * 0.3)),
    ];
    const gradient = resolveLockGradient(primary, secondary, hl, 0.34);
    geometries.push(createHairCardGeometry({
      points,
      baseWidth: r * 0.075,
      tipWidth: r * 0.022,
      initialNormal: outward,
      camber: 0.25,
      depthShade: 1.05,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      waveAmount: config.hair.waveAmount * 0.4,
      curlAmount: config.hair.curlAmount * 0.25,
      widthSegs: 2,
      lengthSegs: 4,
      ...gradient,
    }));
  }
  addMergedCards(ctx, geometries, ctx.hairCardLockMat, 'Flyaway_Fibers', false);
}

/** Swept, layered pixie hair cards with a feathered crown and tapered side locks. */
export function addPixieLocks(ctx: HairStyleContext): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(8, Math.min(14, Math.round(10 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = i / (count - 1);
    const azimuth = -1.35 + fraction * 2.7;
    const elevation = 0.72 + Math.sin(fraction * Math.PI) * 0.32;
    const root = sampleSkull(azimuth, elevation);
    const outward = root.normal.clone();
    const sweep = config.hair.bangsSweep * r * 0.22;
    const length = r * (0.36 + (1 - Math.abs(fraction - 0.5) * 1.6) * 0.28) * vol;
    const start = root.position.clone().addScaledVector(outward, r * (0.078 + (i % 2) * 0.015) * vol);
    const points = [
      start,
      start.clone().addScaledVector(outward, r * 0.04).add(new THREE.Vector3(sweep * 0.35, r * 0.08, r * 0.04)),
      start.clone().add(new THREE.Vector3(sweep, -length, r * 0.08)),
    ];
    const gradient = resolveLockGradient(primary, secondary, hl, i % 3 === 0 ? 0.42 : 0.14);
    geometries.push(createHairCardGeometry({
      points,
      baseWidth: r * 0.22 * vol,
      tipWidth: r * 0.07,
      initialNormal: outward,
      camber: 0.28,
      depthShade: i % 2 === 0 ? 1.0 : 0.8,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      ...gradient,
    }));
  }
  addMergedCards(ctx, geometries, ctx.hairCardCrownMat, 'Pixie_Layered_Locks');
}

/** Short cropped layered stubble cards for buzz cuts so the hairline & crown aren't glossy plastic. */
export function addBuzzStubble(ctx: HairStyleContext): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(28, Math.min(46, Math.round(36 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = (i + 0.5) / count;
    const azimuth = -Math.PI + fraction * Math.PI * 2;
    const row = i % 3;
    const elevation = row === 0 ? 0.36 : row === 1 ? 0.8 : 1.22;
    if (ctx.fit.coverElevation !== null && elevation > ctx.fit.coverElevation + 0.04) continue;
    const root = sampleSkull(azimuth, elevation + rng.range(-0.04, 0.04));
    const end = sampleSkull(azimuth + 0.08, Math.max(0.1, elevation - 0.24));
    const outward = root.normal.clone();
    const pad = r * 0.062 * vol;
    const start = root.position.clone().addScaledVector(outward, pad);
    const mid = start.clone().lerp(end.position.clone().addScaledVector(end.normal, pad), 0.5)
      .addScaledVector(outward, r * 0.012);
    const tip = end.position.clone().addScaledVector(end.normal, pad * 0.92);
    const gradient = resolveLockGradient(primary, secondary, hl, 0.08);
    geometries.push(createHairCardGeometry({
      points: [start, mid, tip],
      baseWidth: r * 0.24 * vol,
      tipWidth: r * 0.14 * vol,
      initialNormal: outward,
      camber: 0.2,
      depthShade: row === 2 ? 0.96 : 0.78,
      polyDensity: ctx.poly * 0.7,
      hairTexture: 'straight',
      waveAmount: 0,
      curlAmount: 0,
      strandScale: config.hair.strandThickness,
      widthSegs: 3,
      lengthSegs: 3,
      ...gradient,
    }));
  }
  addMergedCards(ctx, geometries, ctx.hairCardCrownMat, 'Buzz_Stubble', false);
}

/** High swept front volume with layered quiff hair cards. */
export function addQuiffClumps(ctx: HairStyleContext): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(8, Math.min(14, Math.round(10 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = i / (count - 1);
    const azimuth = -0.82 + fraction * 1.64;
    const root = sampleSkull(azimuth, 0.78 + Math.sin(fraction * Math.PI) * 0.18);
    const outward = root.normal.clone();
    const start = root.position.clone().addScaledVector(outward, r * (0.075 + (i % 2) * 0.018) * vol);
    const sweep = config.hair.bangsSweep * r * 0.24;
    const height = r * (0.46 + Math.sin(fraction * Math.PI) * 0.24) * vol;
    const gradient = resolveLockGradient(primary, secondary, hl, i % 3 === 0 ? 0.42 : 0.14);
    geometries.push(createHairCardGeometry({
      points: [
        start,
        start.clone().add(new THREE.Vector3(sweep * 0.25, height * 0.56, r * 0.16)),
        start.clone().add(new THREE.Vector3(sweep, height, -r * 0.04)),
      ],
      baseWidth: r * 0.26 * vol,
      tipWidth: r * 0.085,
      initialNormal: outward,
      camber: 0.3,
      depthShade: i % 2 === 0 ? 1.02 : 0.8,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      hairTexture: 'straight',
      waveAmount: config.hair.waveAmount * 0.25,
      curlAmount: 0,
      ...gradient,
    }));
  }
  addMergedCards(ctx, geometries, ctx.hairCardLockMat, 'Quiff_Clumps');
  addPartLine(ctx);
}

/** Tall central fauxhawk crest made from overlapping layered hair cards. */
export function addFauxhawk(ctx: HairStyleContext): void {
  const { config, r, vol, skullPt, primary, secondary, hl } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(8, Math.min(12, Math.round(9 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const sideJitter = (i % 2 === 0 ? -1 : 1) * 0.06;
    const root = skullPt(sideJitter, 0.96 - t * 0.28, 0.62 - t * 1.18, r * 0.072 * vol);
    const height = r * (0.82 + Math.sin(t * Math.PI) * 0.28) * vol;
    const gradient = resolveLockGradient(primary, secondary, hl, i % 2 === 0 ? 0.38 : 0.12);
    geometries.push(createHairCardGeometry({
      points: [
        root,
        root.clone().add(new THREE.Vector3(sideJitter * r * 0.2, height * 0.54, -r * 0.04)),
        root.clone().add(new THREE.Vector3(sideJitter * r * 0.1, height, -r * 0.16)),
      ],
      baseWidth: r * 0.24 * vol,
      tipWidth: r * 0.07,
      initialNormal: new THREE.Vector3(1, 0, 0),
      camber: 0.3,
      depthShade: i % 2 === 0 ? 1.0 : 0.78,
      ...fiberOptions(ctx, 0),
      hairTexture: 'straight',
      waveAmount: 0,
      curlAmount: 0,
      ...gradient,
    }));
  }
  addMergedCards(ctx, geometries, ctx.hairCardLockMat, 'Fauxhawk_Crest');
}

/** Radial cornrows made from paired low-poly braided fibers plus edge hairline wisps. */
export function addCornrows(ctx: HairStyleContext): void {
  const { config, r, vol, sampleSkull, primary, secondary, hl } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const rowCount = Math.max(5, Math.min(9, Math.round(7 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let row = 0; row < rowCount; row++) {
    const fraction = (row + 0.5) / rowCount;
    for (const side of [-1, 1] as const) {
      const rootAz = config.hair.sidePart * 0.25;
      const endAz = rootAz + side * (0.35 + fraction * 1.45);
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const az = THREE.MathUtils.lerp(rootAz, endAz, t);
        const el = THREE.MathUtils.lerp(0.96, 0.34 + fraction * 0.18, t);
        const anchor = sampleSkull(az, el);
        const braid = Math.sin(t * Math.PI * 8) * r * 0.012 * vol;
        points.push(anchor.position.clone().addScaledVector(anchor.normal, r * 0.058 + braid));
      }
      for (const strand of [-1, 1] as const) {
        const twisted = points.map((point, index) => {
          const t = index / (points.length - 1);
          return point.clone().add(new THREE.Vector3(
            Math.cos(t * Math.PI * 8 + strand * Math.PI) * r * 0.01,
            0,
            Math.sin(t * Math.PI * 8 + strand * Math.PI) * r * 0.01
          ));
        });
        const gradient = resolveLockGradient(primary, secondary, hl, strand > 0 ? 0.28 : 0.08);
        geometries.push(createParallelTransportHairLockGeometry({
          points: twisted,
          baseWidth: r * 0.042 * vol * config.hair.strandThickness,
          tipWidth: r * 0.016,
          style: ctx.style,
          polyDensity: ctx.poly,
          thicknessRatio: 0.74,
          rootTaper: 0.25,
          hairTexture: 'straight',
          waveAmount: 0,
          curlAmount: 0,
          ...gradient,
        }));
      }
    }
  }
  addMergedFibers(ctx, geometries, 'Cornrow_Braids');
  addPartLine(ctx);
}

/** Thick segmented low-poly locs with irregular bends and tapered ends. */
export function addLocs(ctx: HairStyleContext): void {
  const { config, r, vol, len, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(10, Math.min(18, Math.round(12 * config.hair.strandDensity)));
  const geometries: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = i / (count - 1);
    const azimuth = 0.5 + fraction * (Math.PI * 2 - 1.0);
    const root = sampleSkull(azimuth, 0.5 + Math.sin(fraction * Math.PI) * 0.18);
    const outward = root.normal.clone();
    const start = root.position.clone().addScaledVector(outward, r * 0.075 * vol);
    const drop = r * (2.0 + rng.range(-0.2, 0.25)) * len * vol;
    const sway = rng.range(-0.12, 0.12) * r;
    const points = [
      start,
      start.clone().add(new THREE.Vector3(sway * 0.2, -drop * 0.32, -r * 0.05)),
      start.clone().add(new THREE.Vector3(sway * 0.7, -drop * 0.68, -r * 0.02)),
      start.clone().add(new THREE.Vector3(sway, -drop, r * 0.05)),
    ];
    const gradient = resolveLockGradient(primary, secondary, hl, i % 4 === 0 ? 0.38 : 0.1);
    geometries.push(createParallelTransportHairLockGeometry({
      points,
      baseWidth: r * 0.115 * vol * config.hair.strandThickness,
      tipWidth: r * 0.055,
      thicknessRatio: 0.86,
      initialNormal: outward,
      rootTaper: 0.3,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      hairTexture: 'straight',
      waveAmount: 0.03,
      curlAmount: 0.08,
      wavePhase: rng.range(0, Math.PI * 2),
      ...gradient,
    }));
  }
  addMergedFibers(ctx, geometries, 'LowPoly_Locs');
}

/** Mullet: short sculpted crown (from scalp mass) + a long layered back curtain. */
export function addMulletBack(ctx: HairStyleContext): void {
  const { config, r, vol, len, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const density = THREE.MathUtils.clamp(config.hair.strandDensity, 0.7, 1.4);
  const count = Math.max(7, Math.round(9 * density));
  const geos: THREE.BufferGeometry[] = [];
  const isCurly = ctx.hTex === 'curly' || ctx.hTex === 'coily';
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1);
    const az = 2.1 + frac * (Math.PI * 2 - 4.2) + rng.range(-0.04, 0.04);
    const root = sampleSkull(az, 0.5 + Math.sin(frac * Math.PI) * 0.16);
    const outward = root.normal.clone();
    const drop = r * (1.5 + Math.sin(frac * Math.PI) * 0.3) * len * rng.range(0.9, 1.08);
    const side = Math.sin(az);
    const p0 = root.position.clone().addScaledVector(outward, r * 0.07 * vol);
    const points = [
      p0,
      p0.clone().addScaledVector(outward, r * 0.08).add(new THREE.Vector3(0, -drop * 0.34, -r * 0.04)),
      p0.clone().add(new THREE.Vector3(side * r * 0.08, -drop * 0.7, -r * 0.05)),
      p0.clone().add(new THREE.Vector3(side * r * 0.12, -drop, r * 0.03)),
    ];
    const grad = resolveLockGradient(primary, secondary, hl, i % 3 === 0 ? 0.4 : 0.12);
    geos.push(createHairCardGeometry({
      points,
      baseWidth: r * 0.3 * vol / Math.sqrt(Math.max(0.7, density)),
      tipWidth: r * 0.1,
      initialNormal: outward,
      camber: 0.28,
      depthShade: i % 2 === 0 ? 0.95 : 0.78,
      ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
      ...grad,
    }));
  }
  addMergedCards(ctx, geos, isCurly ? ctx.hairCardCurlMat : ctx.hairCardLockMat, 'Mullet_Back_Cards');
}

/** Two-strand rope twists hanging from the sides/back (distinct from locs & braids). */
export function addTwists(ctx: HairStyleContext): void {
  const { config, r, vol, len, sampleSkull, primary, secondary, hl, rng } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const count = Math.max(8, Math.min(14, Math.round(10 * config.hair.strandDensity)));
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const frac = i / (count - 1);
    const az = 0.7 + frac * (Math.PI * 2 - 1.4);
    const root = sampleSkull(az, 0.5 + Math.sin(frac * Math.PI) * 0.16);
    const outward = root.normal.clone();
    const start = root.position.clone().addScaledVector(outward, r * 0.07 * vol);
    const drop = r * (1.6 + rng.range(-0.15, 0.2)) * len;
    const sway = rng.range(-0.1, 0.1) * r;
    for (const strand of [-1, 1] as const) {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 10; s++) {
        const t = s / 10;
        const angle = t * Math.PI * 5 + (strand > 0 ? Math.PI : 0);
        const rad = r * (0.05 - t * 0.016) * vol;
        pts.push(new THREE.Vector3(
          start.x + Math.cos(angle) * rad + sway * t,
          start.y - t * drop,
          start.z + Math.sin(angle) * rad * 0.8 - t * r * 0.06
        ));
      }
      const grad = resolveLockGradient(primary, secondary, hl, strand > 0 ? 0.34 : 0.1);
      geos.push(createParallelTransportHairLockGeometry({
        points: pts,
        baseWidth: r * 0.075 * vol * config.hair.strandThickness,
        tipWidth: r * 0.03,
        thicknessRatio: 0.8,
        initialNormal: outward,
        rootTaper: 0.3,
        ...fiberOptions(ctx, rng.range(0, Math.PI * 2)),
        hairTexture: 'coily',
        waveAmount: 0.04,
        curlAmount: 0.12,
        ...grad,
      }));
    }
  }
  addMergedFibers(ctx, geos, 'Rope_Twists');
}

/** A subtle dark part seated above the root liner. */
export function addPartLine(ctx: HairStyleContext): void {
  const { config, r, vol, skullPt, primary } = ctx;
  if (getStyleRules(ctx.style).blocky) return;
  const x = config.hair.sidePart * 0.28;
  const points = [
    skullPt(x, 0.96, 0.56, r * 0.068),
    skullPt(x * 0.92, 0.99, 0.05, r * 0.072),
    skullPt(x * 0.8, 0.9, -0.62, r * 0.068),
  ];
  const dark = shadeHex(primary, 0.36);
  const geometry = createParallelTransportHairLockGeometry({
    points,
    baseWidth: r * 0.014 * vol,
    tipWidth: r * 0.004,
    style: ctx.style,
    polyDensity: ctx.poly,
    thicknessRatio: 0.3,
    rootTaper: 0.2,
    hairTexture: 'straight',
    waveAmount: 0,
    curlAmount: 0,
    rootColor: dark,
    midColor: dark,
    tipColor: dark,
  });
  addMergedFibers(ctx, [geometry], 'Scalp_Part_Line');
}

/** One substantial three-strand braid down the back. */
export function addSingleBraid(ctx: HairStyleContext): void {
  const { style, poly, r, vol, len, landmarks, hairGroup, primary, secondary, hl, hairVertMat, tieMat } = ctx;
  if (getStyleRules(style).blocky) return;
  const start = landmarks.napeCenter.position.clone().add(new THREE.Vector3(0, -r * 0.04, -r * 0.14));
  const drop = r * 1.95 * len;
  for (let strand = -1; strand <= 1; strand++) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const angle = t * Math.PI * 6 + strand * (Math.PI * 2 / 3);
      const radius = r * (0.082 - t * 0.025) * vol;
      points.push(new THREE.Vector3(
        start.x + Math.cos(angle) * radius,
        start.y - t * drop,
        start.z - r * 0.08 - t * r * 0.12 + Math.sin(angle) * radius * 0.75
      ));
    }
    const gradient = resolveLockGradient(primary, secondary, hl, strand === 0 ? 0.4 : 0.12);
    const mesh = new THREE.Mesh(createParallelTransportHairLockGeometry({
      points,
      baseWidth: r * 0.105 * vol,
      tipWidth: r * 0.038,
      style,
      polyDensity: poly,
      thicknessRatio: 0.76,
      initialNormal: new THREE.Vector3(0, 0, -1),
      rootTaper: 0.32,
      hairTexture: 'straight',
      waveAmount: 0,
      curlAmount: 0,
      ...gradient,
    }), hairVertMat);
    mesh.castShadow = true;
    hairGroup.add(mesh);
  }
  const tie = new THREE.Mesh(new THREE.TorusGeometry(r * 0.1, r * 0.028, 6, 12), tieMat);
  tie.position.set(start.x, start.y - drop * 0.92, start.z - r * 0.18);
  tie.rotation.x = Math.PI / 2;
  hairGroup.add(tie);
}
