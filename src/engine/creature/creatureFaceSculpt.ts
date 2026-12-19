import { clamp } from '../../core/math';
import { CreatureParams } from '../../types/character';
import { isLevel2ContinuousBody } from './creatureConfig';

export const HM08_CREATURE_FACE_VERTICES = {
  noseBridge: 136,
  noseTip: 5054,
  mouthCenter: 468,
  mouthCornerL: 10406,
  mouthCornerR: 3738,
  browL: 6996,
  browR: 222,
  earL: 12018,
  earR: 5419,
  earLobeL: 12030,
  earLobeR: 5431,
  chinTip: 5225,
  forehead: 251,
  crown: 879,
  jawL: 7459,
  jawR: 739,
} as const;

export interface CreatureSculptInput {
  compactPositions: Float32Array;
  fullPositions: Float32Array;
  headInfluence: Float32Array;
  thighInfluence: Float32Array;
  shinInfluence: Float32Array;
  footInfluence: Float32Array;
  armInfluence?: Float32Array;
  eyeL: [number, number, number];
  eyeR: [number, number, number];
  hipY: number;
  kneeY: number;
  ankleY: number;
  neckY: number;
  creature: CreatureParams;
}

export interface RegularizedAnkleRing {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  side: 1 | -1;
}

export interface CreatureSculptResult {
  waistCutY: number;
  waistRimRx: number;
  waistRimRz: number;
  waistRimCenterX: number;
  waistRimCenterZ: number;
  ankleCutY?: number;
  ankleRingL?: RegularizedAnkleRing;
  ankleRingR?: RegularizedAnkleRing;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Canonical waist-cut plane Y for Level 2 Continuous Lower Body hybrids (`naga`, `mermaid`),
 * placed cleanly above pelvic/gluteal cleft so the upper human torso remains clean and sealed.
 */
export function computeLevel2WaistCutY(hipY: number, neckY: number): number {
  const torsoSpan = Math.max(0.16, neckY - hipY);
  return hipY + torsoSpan * 0.14;
}

/**
 * Applies animal/monster facial morphology (snout, brow flare, jaw/fang volume,
 * pointed or tucked ears), Level 1 digitigrade leg/hock/toe sculpting, and Level 2
 * elliptical waist-rim shaping directly onto MakeHuman `hm08` compact vertices.
 *
 * Works identically for both `mpfb2` and `lowpolyres` without altering vertex count.
 */
export function applyCreatureHm08Sculpting(input: CreatureSculptInput): CreatureSculptResult {
  const {
    compactPositions: pos,
    fullPositions: full,
    headInfluence,
    thighInfluence,
    shinInfluence,
    footInfluence,
    armInfluence,
    eyeL,
    eyeR,
    hipY,
    ankleY,
    neckY,
    creature,
  } = input;

  const vertCount = pos.length / 3;
  const pt = (gi: number): [number, number, number] => {
    const o = gi * 3;
    return [full[o], full[o + 1], full[o + 2]];
  };

  const noseTip = pt(HM08_CREATURE_FACE_VERTICES.noseTip);
  const noseBridge = pt(HM08_CREATURE_FACE_VERTICES.noseBridge);
  const mouthCenter = pt(HM08_CREATURE_FACE_VERTICES.mouthCenter);
  const chinTip = pt(HM08_CREATURE_FACE_VERTICES.chinTip);
  const earL = pt(HM08_CREATURE_FACE_VERTICES.earL);
  const earR = pt(HM08_CREATURE_FACE_VERTICES.earR);
  const browL = pt(HM08_CREATURE_FACE_VERTICES.browL);
  const browR = pt(HM08_CREATURE_FACE_VERTICES.browR);
  const jawL = pt(HM08_CREATURE_FACE_VERTICES.jawL);
  const jawR = pt(HM08_CREATURE_FACE_VERTICES.jawR);

  const snoutLength = clamp(creature.snoutLength, 0, 1);
  const snoutWidth = clamp(creature.snoutWidth, 0.5, 1.8);
  const fangSize = clamp(creature.fangSize, 0, 1);
  const beastEars = creature.beastEarStyle;
  const isMonsterBiped =
    creature.morphology === 'minotaur' ||
    creature.morphology === 'werewolf' ||
    creature.morphology === 'faun' ||
    creature.morphology === 'naga' ||
    creature.morphology === 'mermaid';

  const doFaceSculpt =
    snoutLength > 0.01 ||
    Math.abs(snoutWidth - 1) > 0.01 ||
    fangSize > 0.05 ||
    beastEars !== 'human' ||
    isMonsterBiped;

  const muzzleCy = noseTip[1] * 0.45 + mouthCenter[1] * 0.55;
  const muzzleCz = noseTip[2] * 0.5 + mouthCenter[2] * 0.5;
  const browY = (browL[1] + browR[1]) * 0.5;
  const browZ = (browL[2] + browR[2]) * 0.5;
  const earCy = (earL[1] + earR[1]) * 0.5;
  const earSpanX = Math.max(0.05, Math.abs(earL[0]) + Math.abs(earR[0])) * 0.5;
  const jawWidthBias = Math.max(0, (jawL[0] - jawR[0]) * 0.5);

  const isBovineMuzzle = creature.morphology === 'minotaur';
  const isReptileMuzzle = creature.morphology === 'naga';
  const isFullLupine = creature.morphology === 'werewolf' && snoutLength >= 0.55;
  const isOrcBestial = creature.morphology === 'werewolf' && snoutLength < 0.55;

  // --- 1. Facial Snout / Muzzle / Brow / Jaw / Beast-Ear Morphs ---
  if (doFaceSculpt) {
    const browFlareStrength =
      creature.morphology === 'minotaur'
        ? 0.025
        : isFullLupine
          ? 0.020
          : isOrcBestial
            ? 0.019
            : creature.morphology === 'naga'
              ? 0.011
              : snoutLength * 0.011;

    for (let ci = 0; ci < vertCount; ci++) {
      const wh = headInfluence[ci];
      if (wh <= 0.08) continue;

      const o = ci * 3;
      let x = pos[o];
      let y = pos[o + 1];
      let z = pos[o + 2];

      // Protect eyeball cavities strictly so 3D eyes remain recessed & visible
      const dEyeL = Math.hypot(x - eyeL[0], y - eyeL[1], z - eyeL[2]);
      const dEyeR = Math.hypot(x - eyeR[0], y - eyeR[1], z - eyeR[2]);
      const dEyeMin = Math.min(dEyeL, dEyeR);
      const eyeGuard = smoothstep(0.017, 0.036, dEyeMin);

      // Muzzle & Snout envelope (nose tip, bridge, upper lip, mouth, chin)
      if (snoutLength > 0.01 || Math.abs(snoutWidth - 1) > 0.01) {
        const dyMuzzle = (y - muzzleCy) / (isBovineMuzzle ? 0.050 : 0.046);
        const dxMuzzle = x / (isBovineMuzzle ? 0.058 : 0.048);
        const r2 = dxMuzzle * dxMuzzle + dyMuzzle * dyMuzzle;
        const frontMask = smoothstep(noseBridge[2] - 0.035, muzzleCz - 0.004, z);
        const radialMask = Math.exp(-r2 * (isReptileMuzzle ? 1.15 : 0.85));
        const belowBrows = smoothstep(browY + 0.008, noseBridge[1] - 0.005, y);
        const wMuzzle = wh * eyeGuard * frontMask * radialMask * belowBrows;

        if (wMuzzle > 0.004) {
          const tipWeight = isBovineMuzzle
            ? 0.88 + 0.24 * smoothstep(mouthCenter[1] - 0.015, noseTip[1], y)
            : 0.76 + 0.36 * Math.exp(-Math.pow((y - noseTip[1]) / 0.025, 2));
          const pushScale = isBovineMuzzle ? 0.022 : isFullLupine ? 0.026 : isOrcBestial ? 0.036 : 0.068;
          const pushZ = snoutLength * pushScale * tipWeight * wMuzzle;
          z += pushZ;

          if (!isReptileMuzzle) {
            y -= snoutLength * 0.010 * wMuzzle * smoothstep(chinTip[1], noseTip[1], y);
          } else {
            x *= 1 - snoutLength * 0.14 * wMuzzle;
          }

          const wBias = (snoutWidth - 1) * 0.68 * wMuzzle;
          x += x * wBias;
        }
      }

      // Beast sloping forehead / receding cranial vault for Minotaur & Werewolf
      if ((isBovineMuzzle || isFullLupine) && y > browY + 0.006 && z > browZ - 0.05) {
        const fhUp = smoothstep(browY + 0.006, browY + 0.068, y);
        const fhFront = smoothstep(browZ - 0.045, browZ + 0.01, z);
        const fhW = wh * fhUp * fhFront;
        if (fhW > 0.005) {
          // Recede the human-looking rounded upper forehead back & slightly down for animal skull slope
          z -= (isBovineMuzzle ? 0.022 : 0.020) * fhW;
          y -= (isBovineMuzzle ? 0.012 : 0.010) * fhW;
          if (isBovineMuzzle) {
            // Broaden bull cranium sides into the horn base
            x *= 1 + 0.09 * fhW;
          }
        }
      }

      // Supraorbital beast brow ridge & fierce predator cantilever
      if (browFlareStrength > 0.002) {
        const browDx = Math.abs(x) / 0.058;
        const browDy = (y - browY) / 0.019;
        const browMask =
          wh *
          smoothstep(0.013, 0.025, dEyeMin) *
          smoothstep(browZ - 0.028, browZ - 0.002, z) *
          Math.exp(-(browDx * browDx * 0.72 + browDy * browDy * 1.35));
        if (browMask > 0.01) {
          z += browFlareStrength * browMask;
          // Inner brow dips deeply for fierce predator scowl while outer ridge flares
          y += browFlareStrength * browMask * (Math.abs(x) < 0.018 ? -0.44 : 0.22);
        }
      }

      // Heavy jaw/cheekbone/tusk bolster for beasts & orcs
      if ((fangSize > 0.05 || isBovineMuzzle || isFullLupine || isOrcBestial) && jawWidthBias > 0.01) {
        const jawDy = (y - (mouthCenter[1] - 0.010)) / 0.032;
        const jawDx = (Math.abs(x) - 0.028) / 0.028;
        const jawMask =
          wh *
          smoothstep(muzzleCz - 0.065, muzzleCz - 0.005, z) *
          Math.exp(-(jawDx * jawDx * 0.75 + jawDy * jawDy));
        if (jawMask > 0.01) {
          const widen = (isBovineMuzzle ? 0.016 : isOrcBestial ? 0.015 : 0.010) + fangSize * 0.008;
          x += Math.sign(x || 1) * widen * jawMask;
          z += (isOrcBestial ? 0.014 : 0.009) * Math.max(0.4, fangSize) * jawMask;
        }
      }

      // Pointed Elven / Sylvan ears OR full human ear collapse behind 3D beast/fin ears
      if (beastEars === 'pointed_elf') {
        const side = x >= 0 ? 1 : -1;
        const earRefX = side > 0 ? earL[0] : earR[0];
        const earRefZ = side > 0 ? earL[2] : earR[2];
        const dEar = Math.hypot(x - earRefX, y - earCy, z - earRefZ);
        if (dEar < 0.036 && Math.abs(x) > earSpanX * 0.78) {
          const wEar = wh * Math.pow(clamp(1 - dEar / 0.036, 0, 1), 1.4);
          x += side * 0.024 * wEar;
          y += 0.032 * wEar;
          z -= 0.018 * wEar;
        }
      } else if (beastEars !== 'human') {
        // Fully collapse human ear auricle into skull contour so ZERO human ear shows in front of wolf/bull/faun/fin ears
        const side = x >= 0 ? 1 : -1;
        const earRefX = side > 0 ? earL[0] : earR[0];
        const earRefZ = side > 0 ? earL[2] : earR[2];
        const dEar = Math.hypot(x - earRefX, (y - earCy) * 0.82, z - earRefZ);
        if (dEar < 0.040 && Math.abs(x) > earSpanX * 0.74) {
          const wEar = wh * smoothstep(0.040, 0.008, dEar);
          const targetEarX = side * earSpanX * 0.79;
          x += (targetEarX - x) * clamp(wEar * 0.92, 0, 0.92);
          z -= 0.007 * wEar;
        }
      }

      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 2] = z;
    }
  }

  // --- 1b. Cranial Horn-Pedicle Ridge Bulge (skin literally swells around embedded horn roots) ---
  if (creature.hornStyle === 'bull' || creature.hornStyle === 'ram' || creature.hornStyle === 'devil') {
    const hs = clamp(creature.hornSize, 0.4, 1.8);
    const pedStrength = (creature.hornStyle === 'bull' ? 0.011 : 0.008) * hs;
    for (let ci = 0; ci < vertCount; ci++) {
      if (headInfluence[ci] < 0.35) continue;
      const o = ci * 3;
      const x = pos[o];
      const y = pos[o + 1];
      const z = pos[o + 2];
      if (y < browY + 0.012) continue;
      const side = x >= 0 ? 1 : -1;
      const targetX = side * (creature.hornStyle === 'bull' ? 0.048 : 0.042);
      const targetY = browY + (creature.hornStyle === 'bull' ? 0.052 : 0.048);
      const targetZ = browZ - 0.018;
      const d = Math.hypot(x - targetX, y - targetY, z - targetZ);
      if (d < 0.036) {
        const w = headInfluence[ci] * smoothstep(0.036, 0.006, d);
        pos[o] += side * pedStrength * w * 0.65;
        pos[o + 1] += pedStrength * w * 0.62;
        pos[o + 2] += pedStrength * w * 0.32;
      }
    }
  }

  // --- 1c. Deep Monster Body Composition (Minotaur Heavy Bull Bulk / Werewolf Hunched Apex Predator) ---
  const torsoSpanAll = Math.max(0.18, neckY - hipY);
  if (creature.morphology === 'minotaur') {
    for (let ci = 0; ci < vertCount; ci++) {
      const wHead = headInfluence[ci];
      if (wHead > 0.78) continue;
      const headDrop = 1 - smoothstep(0.18, 0.72, wHead);
      const o = ci * 3;
      let x = pos[o];
      let y = pos[o + 1];
      let z = pos[o + 2];
      const wArm = armInfluence ? armInfluence[ci] : 0;
      const armBlend = smoothstep(0.08, 0.72, wArm);
      const wLeg = clamp(thighInfluence[ci] + shinInfluence[ci], 0, 1);

      // Continuous vertical torso envelope (ZERO hard horizontal cutoff across traps/shoulders!)
      const botEnv = smoothstep(hipY - 0.10, hipY + 0.05, y);
      const topEnv = 1 - smoothstep(neckY - 0.04, neckY + 0.13, y);
      const torsoEnv = botEnv * topEnv * headDrop;
      if (torsoEnv > 0.005) {
        const tTorso = clamp((y - hipY) / torsoSpanAll, 0, 1.25);
        const upperBulk = smoothstep(0.12, 0.80, tTorso);
        const latFlare = Math.exp(-Math.pow((tTorso - 0.74) / 0.28, 2));
        const chestBarrel = Math.exp(-Math.pow((tTorso - 0.66) / 0.30, 2));
        const bullHump = Math.exp(-Math.pow((tTorso - 0.86) / 0.22, 2)) * smoothstep(0.04, -0.09, z);
        const waistBulk = Math.exp(-Math.pow((tTorso - 0.16) / 0.28, 2));
        const trapSlope = Math.exp(-Math.pow((tTorso - 0.88) / 0.24, 2)) * smoothstep(0.28, 0.02, Math.abs(x));

        x *= 1 + (0.11 * latFlare + 0.05 * upperBulk + 0.09 * waistBulk) * torsoEnv * (1 - armBlend * 0.52);
        z *= 1 + (0.14 * chestBarrel + 0.08 * waistBulk) * torsoEnv * (1 - armBlend * 0.62);
        y += (0.032 * bullHump + 0.024 * trapSlope) * torsoEnv * (1 - armBlend * 0.85);
        z -= 0.030 * bullHump * torsoEnv * (1 - armBlend * 0.82);

        const neckMask = smoothstep(neckY - 0.07, neckY + 0.02, y) * (1 - smoothstep(neckY + 0.06, neckY + 0.13, y)) * headDrop;
        x *= 1 + 0.24 * neckMask;
        z *= 1 + 0.20 * neckMask;
      }

      // Smooth heavy powerful arms (even muscle distribution from delts through athletic forearms)
      if (armBlend > 0.02) {
        const armEnv = smoothstep(hipY - 0.22, hipY + 0.08, y) * (1 - smoothstep(neckY - 0.02, neckY + 0.08, y));
        const radialBoost = 0.019 * armBlend * armEnv;
        const side = Math.sign(x || 1);
        x += side * radialBoost * 0.92;
        z += Math.sign(z || 1) * radialBoost * 0.68;
      }

      // Thick muscular bull thighs & heavy powerful calves
      if (wLeg > 0.15) {
        const legEnv = smoothstep(ankleY + 0.06, hipY - 0.04, y) * (1 - smoothstep(hipY + 0.02, hipY + 0.10, y));
        if (legEnv > 0.005) {
          const legCx = Math.sign(x || 1) * 0.10;
          const dx = x - legCx;
          const legThick = 0.21 * wLeg * legEnv;
          x = legCx + dx * (1 + legThick);
          z *= 1 + legThick * 0.92;
        }
      }

      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 2] = z;
    }
  } else if (creature.morphology === 'werewolf') {
    for (let ci = 0; ci < vertCount; ci++) {
      const wHead = headInfluence[ci];
      if (wHead > 0.78) continue;
      const headDrop = 1 - smoothstep(0.18, 0.72, wHead);
      const o = ci * 3;
      let x = pos[o];
      let y = pos[o + 1];
      let z = pos[o + 2];
      const wArm = armInfluence ? armInfluence[ci] : 0;
      const armBlend = smoothstep(0.08, 0.72, wArm);
      const wLeg = clamp(thighInfluence[ci] + shinInfluence[ci], 0, 1);

      // Continuous vertical torso envelope (eliminates flat horizontal shoulder-pad shelf!)
      const botEnv = smoothstep(hipY - 0.10, hipY + 0.05, y);
      const topEnv = 1 - smoothstep(neckY - 0.04, neckY + 0.12, y);
      const torsoEnv = botEnv * topEnv * headDrop;
      if (torsoEnv > 0.005) {
        const tTorso = clamp((y - hipY) / torsoSpanAll, 0, 1.25);
        const chestFlare = Math.exp(-Math.pow((tTorso - 0.72) / 0.28, 2));
        const waistPinch = Math.exp(-Math.pow((tTorso - 0.24) / 0.20, 2));
        const predatorHunch = smoothstep(0.28, 0.92, tTorso);
        const dorsalArch = Math.exp(-Math.pow((tTorso - 0.84) / 0.22, 2)) * smoothstep(0.03, -0.09, z);
        const trapSlope = Math.exp(-Math.pow((tTorso - 0.88) / 0.22, 2)) * smoothstep(0.26, 0.02, Math.abs(x));

        x *= 1 + (0.12 * chestFlare - 0.02 * waistPinch) * torsoEnv * (1 - armBlend * 0.48);
        z *= 1 + (0.12 * chestFlare - 0.01 * waistPinch) * torsoEnv * (1 - armBlend * 0.56);
        z += 0.026 * predatorHunch * torsoEnv * (1 - armBlend * 0.45);
        y += (0.018 * dorsalArch + 0.014 * trapSlope) * torsoEnv * (1 - armBlend * 0.85);
        z -= 0.020 * dorsalArch * torsoEnv * (1 - armBlend * 0.82);
      }

      // Savage thick forearms & athletic gripping arms
      if (armBlend > 0.02) {
        const armEnv = smoothstep(hipY - 0.22, hipY + 0.06, y) * (1 - smoothstep(neckY - 0.02, neckY + 0.08, y));
        const side = Math.sign(x || 1);
        x += side * 0.014 * armBlend * armEnv;
        z += Math.sign(z || 1) * 0.011 * armBlend * armEnv;
      }

      // Strong muscular wolf thighs flaring into athletic digitigrade hocks
      if (wLeg > 0.15) {
        const legEnv = smoothstep(ankleY + 0.12, hipY - 0.05, y) * (1 - smoothstep(hipY + 0.01, hipY + 0.09, y));
        if (legEnv > 0.005) {
          const legCx = Math.sign(x || 1) * 0.098;
          const dx = x - legCx;
          const thighMuscle = 0.13 * wLeg * legEnv;
          x = legCx + dx * (1 + thighMuscle);
          z *= 1 + thighMuscle * 0.88;
        }
      }

      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 2] = z;
    }
  }

  // --- 2. Level 1 Digitigrade / Hoofed / Pawed Legs + Smooth Ankle Boundary Ring Weld ---
  let ankleCutY: number | undefined;
  let ankleRingL: RegularizedAnkleRing | undefined;
  let ankleRingR: RegularizedAnkleRing | undefined;

  if (!isLevel2ContinuousBody(creature) && creature.legType !== 'human') {
    const legSpan = Math.max(0.25, hipY - ankleY);
    const hideToesForCap = creature.legType === 'hoofed' || creature.legType === 'pawed';
    const isPaw = creature.legType === 'pawed';
    const isHeavyBull = creature.morphology === 'minotaur';

    let ankZSum = 0;
    let ankCnt = 0;
    for (let ci = 0; ci < vertCount; ci++) {
      if (footInfluence[ci] > 0.35 && Math.abs(pos[ci * 3 + 1] - ankleY) < 0.045) {
        ankZSum += pos[ci * 3 + 2];
        ankCnt++;
      }
    }
    const ankleCenterZ = ankCnt > 0 ? ankZSum / ankCnt : 0;

    for (let ci = 0; ci < vertCount; ci++) {
      const wLeg = clamp(thighInfluence[ci] + shinInfluence[ci] + footInfluence[ci], 0, 1);
      if (wLeg <= 0.04) continue;

      const o = ci * 3;
      let x = pos[o];
      let y = pos[o + 1];
      let z = pos[o + 2];

      const tHip = clamp((hipY - y) / legSpan, 0, 1.15);
      const legMask = wLeg * smoothstep(hipY + 0.02, hipY - 0.09, y);
      if (legMask <= 0.005) continue;

      // Stronger athletic forward knee & swept-back hock tendon profile
      const kneeBulge = Math.exp(-Math.pow((tHip - 0.48) / 0.21, 2));
      const hockBack = Math.exp(-Math.pow((tHip - 0.82) / 0.16, 2));
      const hockLift = Math.exp(-Math.pow((tHip - 0.88) / 0.15, 2));
      const hockAmp = isHeavyBull ? 0.072 : isPaw ? 0.092 : 0.082;

      z += (0.068 * kneeBulge - hockAmp * hockBack) * legMask;
      y += 0.056 * hockLift * legMask;

      // Tuck residual human foot vertices cleanly below the strict ankle cut plane
      if (hideToesForCap) {
        const toeMask = legMask * smoothstep(0.115, 0.025, y);
        if (toeMask > 0.01) {
          const targetZ = ankleCenterZ - 0.02;
          z = z * (1 - toeMask * 0.78) + targetZ * (toeMask * 0.78);
          x *= 1 - toeMask * 0.38;
          y = y * (1 - toeMask * 0.35) + 0.048 * (toeMask * 0.35);
        }
      }

      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 2] = z;
    }

    // Measure & regularize smooth elliptical ankle cut rings for L & R so welded hooves/paws
    // join seamlessly onto `hm08` shins with ZERO sawtooth overhang or gap!
    if (hideToesForCap) {
      // Pick clean cut strictly above the hock/instep bend so cross-section is near-circular
      const cutY = Math.max(isHeavyBull ? 0.175 : 0.155, ankleY + 0.068);
      ankleCutY = cutY;

      const buildRing = (side: 1 | -1): RegularizedAnkleRing | undefined => {
        const bandLo = cutY - 0.028;
        const bandHi = cutY + 0.042;
        let sx = 0, sz = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, cnt = 0;
        for (let ci = 0; ci < vertCount; ci++) {
          const o = ci * 3;
          const x = pos[o];
          const y = pos[o + 1];
          if (x * side <= 0.01) continue;
          if (y < bandLo || y > bandHi) continue;
          if (shinInfluence[ci] + footInfluence[ci] < 0.25) continue;
          sx += x;
          sz += pos[o + 2];
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, pos[o + 2]);
          maxZ = Math.max(maxZ, pos[o + 2]);
          cnt++;
        }
        if (cnt < 4) return undefined;

        const cx = sx / cnt;
        const cz = sz / cnt;
        const rx = clamp((maxX - minX) * 0.5, 0.036, isHeavyBull ? 0.068 : 0.056);
        const rz = clamp((maxZ - minZ) * 0.5, 0.036, isHeavyBull ? 0.072 : 0.060);

        // Smoothly pull vertices inside `[cutY - 0.028, cutY + 0.055]` onto the exact elliptical contour
        // so the welded hoof/paw shaft matches `hm08` seamlessly around 360°!
        for (let ci = 0; ci < vertCount; ci++) {
          const o = ci * 3;
          const x = pos[o];
          const y = pos[o + 1];
          if (x * side <= 0.01) continue;
          if (y < cutY - 0.032 || y > cutY + 0.055) continue;
          if (shinInfluence[ci] + footInfluence[ci] < 0.22) continue;
          const w = smoothstep(cutY + 0.055, cutY, y);
          const ang = Math.atan2(pos[o + 2] - cz, x - cx);
          const targetX = cx + Math.cos(ang) * rx;
          const targetZ = cz + Math.sin(ang) * rz;
          const blend = w * 0.72;
          pos[o] = x * (1 - blend) + targetX * blend;
          pos[o + 2] = pos[o + 2] * (1 - blend) + targetZ * blend;
        }
        return { cx, cy: cutY, cz, rx, rz, side };
      };

      ankleRingL = buildRing(1);
      ankleRingR = buildRing(-1);
    }
  }

  // --- 3. Level 2 Continuous Lower Body Waist Rim Shaping ---
  const waistCutY = computeLevel2WaistCutY(hipY, neckY);
  let waistRimRx = 0.14;
  let waistRimRz = 0.105;
  let waistRimCenterX = 0;
  let waistRimCenterZ = 0;

  const isLevel2 = isLevel2ContinuousBody(creature);
  if (
    isLevel2 ||
    creature.morphology === 'minotaur' ||
    creature.morphology === 'werewolf'
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumZ = 0;
    let cnt = 0;
    for (let ci = 0; ci < vertCount; ci++) {
      const o = ci * 3;
      const y = pos[o + 1];
      if (y < waistCutY - 0.025 || y > waistCutY + 0.048) continue;
      if (armInfluence && armInfluence[ci] > 0.2) continue;
      if (Math.abs(pos[o]) > 0.30) continue;
      minX = Math.min(minX, pos[o]);
      maxX = Math.max(maxX, pos[o]);
      minZ = Math.min(minZ, pos[o + 2]);
      maxZ = Math.max(maxZ, pos[o + 2]);
      sumZ += pos[o + 2];
      cnt++;
    }

    if (cnt >= 6) {
      waistRimCenterX = (minX + maxX) * 0.5;
      waistRimCenterZ = sumZ / cnt;
      waistRimRx = Math.max(0.08, (maxX - minX) * 0.5);
      waistRimRz = Math.max(0.065, (maxZ - minZ) * 0.5);
    }

    if (isLevel2) {
      for (let ci = 0; ci < vertCount; ci++) {
        if (armInfluence && armInfluence[ci] > 0.2) continue;
        const o = ci * 3;
        const y = pos[o + 1];
        if (y < waistCutY - 0.045 || y > waistCutY + 0.065) continue;
        if (Math.abs(pos[o]) > 0.26) continue;

        const bandW = smoothstep(waistCutY + 0.065, waistCutY - 0.005, y);
        const dx = pos[o] - waistRimCenterX;
        const dz = pos[o + 2] - waistRimCenterZ;
        const ang = Math.atan2(dz, dx);
        const subTuck = y < waistCutY ? 0.96 : 0.985;
        const targetX = waistRimCenterX + Math.cos(ang) * waistRimRx * subTuck;
        const targetZ = waistRimCenterZ + Math.sin(ang) * waistRimRz * subTuck;
        const blend = bandW * 0.55;
        pos[o] = pos[o] * (1 - blend) + targetX * blend;
        pos[o + 2] = pos[o + 2] * (1 - blend) + targetZ * blend;
      }
    }
  }

  return {
    waistCutY,
    waistRimRx,
    waistRimRz,
    waistRimCenterX,
    waistRimCenterZ,
    ankleCutY,
    ankleRingL,
    ankleRingR,
  };
}
