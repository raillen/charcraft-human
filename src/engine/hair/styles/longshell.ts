import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { HairStyleContext } from './context';
import { createParallelTransportHairLockGeometry } from '../hairLocks';
import { blendHex, resolveLockGradient, shadeHex } from '../palette';
import { addMergedCards } from './cardUtils';

export function addLongShell(ctx: HairStyleContext): void {
  const { config, landmarks, hs, style, poly, r, fw, vol, len, cy, hatScale, hairGroup, rng, primary, secondary, hl, hTex, hairSolidMat, sampleSkull, skullPt } = ctx;
  const drop =
    hs === 'long_straight'
      ? r * 1.98 * len
      : hs === 'long_curly'
      ? r * 1.55 * len
      : hs === 'wavy_shoulder'
      ? r * 1.38 * len
      : hs === 'lob'
      ? r * 1.12 * len
      : r * 0.92 * len;
  const isWavy = hs === 'wavy_shoulder' || hs === 'bob_curly' || hTex === 'wavy' || hTex === 'curly';
  const isCurly = hs === 'bob_curly' || hTex === 'curly' || hTex === 'coily';

  if (!getStyleRules(style).blocky) {
    const density = THREE.MathUtils.clamp(config.hair.strandDensity, 0.6, 1.5);
    const startAz = 0.72;
    const endAz = Math.PI * 2 - 0.72;

    const tiers = [
      { count: Math.round(16 * density), pad: 0.068, width: 0.44, dropScale: 0.95, shade: 0.64, name: 'Curtain_Cards_Inner' },
      { count: Math.round(16 * density), pad: 0.098, width: 0.4, dropScale: 1.0, shade: 0.92, name: 'Curtain_Cards_Mid' },
      { count: Math.round(12 * density), pad: 0.125, width: 0.34, dropScale: 0.92, shade: 1.04, name: 'Curtain_Cards_Outer' },
    ];

    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti];
      const geos: THREE.BufferGeometry[] = [];
      for (let i = 0; i < tier.count; i++) {
        const frac = tier.count === 1 ? 0.5 : (i + ti * 0.33) / tier.count;
        const clampedFrac = THREE.MathUtils.clamp(frac, 0.02, 0.98);
        const az = THREE.MathUtils.lerp(startAz, endAz, clampedFrac) + rng.range(-0.03, 0.03);
        const rawRootEl = 0.62 + Math.sin(clampedFrac * Math.PI) * 0.18;
        const rootEl = ctx.fit.coverElevation !== null
          ? Math.min(rawRootEl, ctx.fit.coverElevation + 0.04)
          : rawRootEl;
        const root = sampleSkull(az, rootEl);
        const outward = root.normal.clone();
        const pad = r * tier.pad * THREE.MathUtils.lerp(0.88, vol, 0.5) * hatScale;
        const side = Math.sin(az);
        const backness = Math.max(0, -Math.cos(az));
        const tuck = hs === 'bob' ? -r * 0.06 : r * (0.04 + ti * 0.02);
        const curDrop = drop * tier.dropScale * (0.9 + Math.sin(clampedFrac * Math.PI) * 0.12) * rng.range(0.92, 1.06);

        const p0 = root.position.clone().addScaledVector(outward, pad * (ctx.fit.coverElevation !== null ? 0.62 : 0.85));
      const p1 = root.position.clone()
        .addScaledVector(outward, pad * 1.15)
        .add(new THREE.Vector3(side * r * 0.04 * vol, -curDrop * 0.34, -backness * r * 0.04));
      const p2 = root.position.clone()
        .addScaledVector(outward, pad * 1.08)
        .add(new THREE.Vector3(side * r * 0.08 * vol, -curDrop * 0.68, -backness * r * 0.05));
      const p3 = root.position.clone()
        .addScaledVector(outward, Math.max(r * 0.04, pad + tuck))
        .add(new THREE.Vector3(side * r * (hs === 'bob' ? 0.03 : 0.11) * vol, -curDrop, r * 0.02));

        const twoTone = ti >= 1 ? Math.max(0.2, config.hair.gradient) : config.hair.gradient * 0.3;
        let grad = resolveLockGradient(primary, secondary, hl, ti === 2 && i % 2 === 0 ? twoTone : twoTone * 0.5);
        const streakEvery = Math.max(2, Math.round(7 - config.hair.streakAmount * 5));
        if (config.hair.streakAmount > 0.02 && i % streakEvery === 0) {
          grad = { rootColor: grad.rootColor, midColor: blendHex(primary, config.hair.streakColor, 0.55), tipColor: config.hair.streakColor };
        }
        geos.push(createParallelTransportHairLockGeometry({
          points: [p0, p1, p2, p3],
          baseWidth: r * tier.width * THREE.MathUtils.lerp(0.88, vol, 0.45),
          tipWidth: r * 0.04,
          style,
          polyDensity: poly,
          thicknessRatio: isCurly ? 0.6 : 0.5,
          initialNormal: outward,
          rootTaper: 0.35,
          hairTexture: isWavy ? 'wavy' : hTex,
          waveAmount: isWavy ? Math.max(0.28, config.hair.waveAmount) : config.hair.waveAmount,
          curlAmount: config.hair.curlAmount,
          wavePhase: rng.range(0, Math.PI * 2),
          strandScale: config.hair.strandThickness,
          rootColor: shadeHex(grad.rootColor, tier.shade),
          midColor: shadeHex(grad.midColor, tier.shade),
          tipColor: shadeHex(grad.tipColor, tier.shade),
        }));
      }
      addMergedCards(ctx, geos, ctx.hairVertMat, tier.name);
    }

    // Layered face-framing cheek cards hugging temple & jaw silhouette
    const cheekGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      const temple = side > 0 ? landmarks.leftTemple : landmarks.rightTemple;
      const jaw = side > 0 ? landmarks.jawLeft : landmarks.jawRight;
      const wave = isWavy ? side * r * 0.065 : 0;

      const cheekNy = ctx.fit.coverElevation !== null
        ? Math.min(0.65, Math.sin(ctx.fit.coverElevation - 0.08))
        : 0.74;
      const p0 = skullPt(side * 0.52, cheekNy, 0.54, r * (ctx.fit.coverElevation !== null ? 0.046 : 0.074) * hatScale);
      const p1 = temple.position.clone().add(new THREE.Vector3(side * r * (ctx.fit.coverElevation !== null ? 0.032 : 0.055) * vol + wave * 0.4, -r * 0.16, r * 0.06));
      const p2 = jaw.position.clone().add(new THREE.Vector3(side * r * 0.085 * vol - wave * 0.5, -drop * 0.3, r * 0.05));
      const p3 = new THREE.Vector3(
        side * Math.max(Math.abs(jaw.position.x) * (hs === 'bob' ? 0.92 : 1.04), r * 0.72 * fw),
        cy - drop * 0.94,
        r * 0.24
      );
      const grad = resolveLockGradient(primary, secondary, hl, Math.max(0.2, config.hair.gradient));
      cheekGeos.push(createParallelTransportHairLockGeometry({
        points: [p0, p1, p2, p3],
        baseWidth: r * 0.26 * vol,
        tipWidth: r * 0.05,
        style,
        polyDensity: poly,
        thicknessRatio: 0.5,
        initialNormal: new THREE.Vector3(side * 0.85, 0.1, 0.52).normalize(),
        rootTaper: 0.4,
        hairTexture: isWavy ? 'wavy' : hTex,
        waveAmount: isWavy ? Math.max(0.24, config.hair.waveAmount) : config.hair.waveAmount,
        curlAmount: config.hair.curlAmount,
        wavePhase: side * 0.8,
        strandScale: config.hair.strandThickness,
        ...grad,
      }));
    }
    addMergedCards(ctx, cheekGeos, ctx.hairVertMat, 'Cheek_Framing_Cards');
  } else {
    const strands = 7;
    for (let i = 0; i < strands; i++) {
      const frac = i / (strands - 1);
      const angle = Math.PI + (frac - 0.5) * Math.PI * 1.34;
      const rad = r * 1.02 * THREE.MathUtils.lerp(1.0, vol, 0.4);
      const x = Math.sin(angle) * rad * fw;
      const z = Math.cos(angle) * rad;
      const lockGeo = createParallelTransportHairLockGeometry({
        points: [
          new THREE.Vector3(x * 0.84, cy + r * 0.54 * hatScale, z * 0.84),
          new THREE.Vector3(x * 1.04, cy, z * 1.04),
          new THREE.Vector3(x * 1.02, cy - drop, z * 1.02),
        ],
        baseWidth: r * 0.32 * vol,
        tipWidth: r * 0.14,
        style,
        polyDensity: poly,
        thicknessRatio: 0.55,
      });
      const strand = new THREE.Mesh(lockGeo, hairSolidMat);
      strand.castShadow = true;
      hairGroup.add(strand);
    }
  }
}
