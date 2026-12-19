import {
  CharacterConfig,
  EarStyle,
  FaceExpression,
  HeadShape,
  MouthStyle,
  TorsoShape,
} from '../../../types/character';
import { clamp } from '../../../core/math';
import { hashSeed } from '../../../core/prng';
import { Mpfb2MacroConfig } from './types';
import { computeMpfb2MacroStack, resolveNormalizedAncestry, TargetWeightEntry } from './macroStack';

interface BipolarTargetRule {
  read: (config: CharacterConfig) => number;
  neutral: number;
  scale: number;
  negativeTargets: readonly string[];
  positiveTargets: readonly string[];
  maxWeight?: number;
}

const TARGET_CUTOFF = 0.005;

const BIPOLAR_TARGET_RULES: readonly BipolarTargetRule[] = [
  // --- Body / Torso / Pelvis / Stomach ---
  {
    read: (c) => c.body.shoulderWidth,
    neutral: 1.0,
    scale: 1.55,
    maxWeight: 0.92,
    negativeTargets: ['torso/measure-shoulder-dist-decr.target.gz', 'torso/torso-scale-horiz-decr.target.gz'],
    positiveTargets: [
      'torso/measure-shoulder-dist-incr.target.gz',
      'arms/l-upperarm-shoulder-muscle-incr.target.gz',
      'arms/r-upperarm-shoulder-muscle-incr.target.gz',
    ],
  },
  {
    read: (c) => c.body.shoulderSlope,
    neutral: 0.5,
    scale: 1.3,
    negativeTargets: ['torso/torso-vshape-incr.target.gz'],
    positiveTargets: ['torso/torso-vshape-decr.target.gz'],
  },
  {
    read: (c) => c.body.torsoLength,
    neutral: 1.0,
    scale: 3.0,
    negativeTargets: ['torso/torso-scale-vert-decr.target.gz', 'torso/measure-napetowaist-dist-decr.target.gz'],
    positiveTargets: ['torso/torso-scale-vert-incr.target.gz', 'torso/measure-napetowaist-dist-incr.target.gz'],
  },
  {
    read: (c) => c.body.chestDepth,
    neutral: 1.0,
    scale: 2.4,
    negativeTargets: ['torso/torso-scale-depth-decr.target.gz', 'torso/measure-frontchest-dist-decr.target.gz'],
    positiveTargets: ['torso/torso-scale-depth-incr.target.gz', 'torso/measure-frontchest-dist-incr.target.gz'],
  },
  {
    read: (c) => c.body.bustVolume,
    neutral: 0.42,
    scale: 1.4,
    negativeTargets: ['breast/breast-point-decr.target.gz', 'torso/torso-muscle-pectoral-decr.target.gz'],
    positiveTargets: ['breast/breast-point-incr.target.gz', 'torso/torso-muscle-pectoral-incr.target.gz'],
  },
  {
    read: (c) => c.body.waistWidth,
    neutral: 1.0,
    scale: 2.4,
    negativeTargets: ['torso/measure-waist-circ-decr.target.gz'],
    positiveTargets: ['torso/measure-waist-circ-incr.target.gz'],
  },
  {
    read: (c) => c.body.abdomenVolume,
    neutral: 0.22,
    scale: 1.0,
    negativeTargets: ['stomach/stomach-tone-incr.target.gz'],
    positiveTargets: ['stomach/stomach-pregnant-incr.target.gz'],
  },
  {
    read: (c) => c.body.hipWidth,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['hip/hip-scale-horiz-decr.target.gz', 'torso/measure-hips-circ-decr.target.gz'],
    positiveTargets: ['hip/hip-scale-horiz-incr.target.gz', 'torso/measure-hips-circ-incr.target.gz'],
  },
  {
    read: (c) => c.body.gluteVolume,
    neutral: 0.42,
    scale: 1.7,
    negativeTargets: ['buttocks/buttocks-volume-decr.target.gz'],
    positiveTargets: ['buttocks/buttocks-volume-incr.target.gz'],
  },
  {
    read: (c) => c.body.build,
    neutral: 0.5,
    scale: 0.9,
    negativeTargets: ['torso/torso-scale-horiz-decr.target.gz', 'hip/hip-scale-horiz-decr.target.gz'],
    positiveTargets: ['torso/torso-scale-horiz-incr.target.gz', 'hip/hip-scale-horiz-incr.target.gz'],
  },
  // --- Arms, Hands, Legs, Feet, Neck ---
  {
    read: (c) => c.body.armLength,
    neutral: 1.0,
    scale: 3.4,
    negativeTargets: ['arms/measure-upperarm-length-decr.target.gz', 'arms/measure-lowerarm-length-decr.target.gz'],
    positiveTargets: ['arms/measure-upperarm-length-incr.target.gz', 'arms/measure-lowerarm-length-incr.target.gz'],
  },
  {
    read: (c) => c.body.armThickness,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: [
      'arms/measure-upperarm-circ-decr.target.gz',
      'arms/l-lowerarm-scale-horiz-decr.target.gz',
      'arms/r-lowerarm-scale-horiz-decr.target.gz',
      'arms/l-lowerarm-scale-depth-decr.target.gz',
      'arms/r-lowerarm-scale-depth-decr.target.gz',
    ],
    positiveTargets: [
      'arms/measure-upperarm-circ-incr.target.gz',
      'arms/l-lowerarm-scale-horiz-incr.target.gz',
      'arms/r-lowerarm-scale-horiz-incr.target.gz',
      'arms/l-lowerarm-scale-depth-incr.target.gz',
      'arms/r-lowerarm-scale-depth-incr.target.gz',
    ],
  },
  {
    read: (c) => c.body.legLength,
    neutral: 1.0,
    scale: 3.4,
    negativeTargets: ['legs/measure-upperleg-height-decr.target.gz', 'legs/measure-lowerleg-height-decr.target.gz'],
    positiveTargets: ['legs/measure-upperleg-height-incr.target.gz', 'legs/measure-lowerleg-height-incr.target.gz'],
  },
  {
    read: (c) => c.body.thighThickness,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['legs/measure-thigh-circ-decr.target.gz'],
    positiveTargets: ['legs/measure-thigh-circ-incr.target.gz'],
  },
  {
    read: (c) => c.body.calfThickness,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['legs/measure-calf-circ-decr.target.gz'],
    positiveTargets: ['legs/measure-calf-circ-incr.target.gz'],
  },
  {
    read: (c) => c.body.neckLength,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['neck/measure-neck-height-decr.target.gz'],
    positiveTargets: ['neck/measure-neck-height-incr.target.gz'],
  },
  {
    read: (c) => c.body.neckWidth,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['neck/measure-neck-circ-decr.target.gz', 'neck/neck-scale-horiz-decr.target.gz'],
    positiveTargets: ['neck/measure-neck-circ-incr.target.gz', 'neck/neck-scale-horiz-incr.target.gz'],
  },
  {
    read: (c) => c.body.neckDefinition,
    neutral: 0.5,
    scale: 1.1,
    negativeTargets: ['neck/neck-double-incr.target.gz'],
    positiveTargets: ['neck/neck-double-decr.target.gz'],
  },
  {
    read: (c) => c.body.handSize,
    neutral: 1.0,
    scale: 2.4,
    negativeTargets: ['hands/l-hand-scale-decr.target.gz', 'hands/r-hand-scale-decr.target.gz'],
    positiveTargets: ['hands/l-hand-scale-incr.target.gz', 'hands/r-hand-scale-incr.target.gz'],
  },
  {
    read: (c) => c.body.fingerLength,
    neutral: 1.0,
    scale: 2.8,
    negativeTargets: ['hands/l-hand-fingers-length-decr.target.gz', 'hands/r-hand-fingers-length-decr.target.gz'],
    positiveTargets: ['hands/l-hand-fingers-length-incr.target.gz', 'hands/r-hand-fingers-length-incr.target.gz'],
  },
  {
    read: (c) => c.body.fingerThickness,
    neutral: 1.0,
    scale: 2.8,
    negativeTargets: ['hands/l-hand-fingers-diameter-decr.target.gz', 'hands/r-hand-fingers-diameter-decr.target.gz'],
    positiveTargets: ['hands/l-hand-fingers-diameter-incr.target.gz', 'hands/r-hand-fingers-diameter-incr.target.gz'],
  },
  {
    read: (c) => c.body.palmWidth,
    neutral: 1.0,
    scale: 2.6,
    negativeTargets: ['hands/l-hand-fingers-distance-decr.target.gz', 'hands/r-hand-fingers-distance-decr.target.gz'],
    positiveTargets: ['hands/l-hand-fingers-distance-incr.target.gz', 'hands/r-hand-fingers-distance-incr.target.gz'],
  },
  {
    read: (c) => c.body.footSize,
    neutral: 1.0,
    scale: 2.8,
    negativeTargets: ['feet/l-foot-scale-decr.target.gz', 'feet/r-foot-scale-decr.target.gz'],
    positiveTargets: ['feet/l-foot-scale-incr.target.gz', 'feet/r-foot-scale-incr.target.gz'],
  },
  // --- Head & Facial Anatomy ---
  {
    read: (c) => c.head.faceHeight,
    neutral: 1.0,
    scale: 3.4,
    negativeTargets: ['head/head-scale-vert-decr.target.gz'],
    positiveTargets: ['head/head-scale-vert-incr.target.gz'],
  },
  {
    read: (c) => c.head.faceWidth,
    neutral: 1.0,
    scale: 3.0,
    negativeTargets: ['head/head-scale-horiz-decr.target.gz'],
    positiveTargets: ['head/head-scale-horiz-incr.target.gz'],
  },
  {
    read: (c) => c.head.faceDepth,
    neutral: 1.0,
    scale: 3.4,
    negativeTargets: ['head/head-scale-depth-decr.target.gz'],
    positiveTargets: ['head/head-scale-depth-incr.target.gz'],
  },
  {
    read: (c) => c.head.foreheadWidth,
    neutral: 1.0,
    scale: 3.2,
    negativeTargets: ['forehead/forehead-temple-decr.target.gz'],
    positiveTargets: ['forehead/forehead-temple-incr.target.gz'],
  },
  {
    read: (c) => c.head.jawWidth,
    neutral: 0.96,
    scale: 2.4,
    negativeTargets: ['chin/chin-bones-decr.target.gz'],
    positiveTargets: ['chin/chin-bones-incr.target.gz'],
  },
  {
    read: (c) => c.head.jawAngle,
    neutral: 0.5,
    scale: 1.5,
    negativeTargets: ['chin/chin-jaw-drop-decr.target.gz'],
    positiveTargets: ['chin/chin-jaw-drop-incr.target.gz'],
  },
  {
    read: (c) => c.head.chinWidth,
    neutral: 1.0,
    scale: 2.6,
    negativeTargets: ['chin/chin-width-decr.target.gz'],
    positiveTargets: ['chin/chin-width-incr.target.gz'],
  },
  {
    read: (c) => c.head.chinLength,
    neutral: 1.0,
    scale: 2.8,
    negativeTargets: ['chin/chin-height-decr.target.gz'],
    positiveTargets: ['chin/chin-height-incr.target.gz'],
  },
  {
    read: (c) => c.head.chinProjection,
    neutral: 0.5,
    scale: 1.6,
    negativeTargets: ['chin/chin-prominent-decr.target.gz'],
    positiveTargets: ['chin/chin-prominent-incr.target.gz'],
  },
  {
    read: (c) => c.head.cheekbone,
    neutral: 0.45,
    scale: 1.6,
    negativeTargets: ['cheek/l-cheek-bones-decr.target.gz', 'cheek/r-cheek-bones-decr.target.gz'],
    positiveTargets: ['cheek/l-cheek-bones-incr.target.gz', 'cheek/r-cheek-bones-incr.target.gz'],
  },
  {
    read: (c) => c.head.cheekFullness,
    neutral: 0.42,
    scale: 1.5,
    negativeTargets: ['cheek/l-cheek-volume-decr.target.gz', 'cheek/r-cheek-volume-decr.target.gz'],
    positiveTargets: ['cheek/l-cheek-volume-incr.target.gz', 'cheek/r-cheek-volume-incr.target.gz'],
  },
  {
    read: (c) => c.head.browProminence,
    neutral: 0.45,
    scale: 1.5,
    negativeTargets: ['eyebrows/eyebrows-trans-backward.target.gz'],
    positiveTargets: ['eyebrows/eyebrows-trans-forward.target.gz'],
  },
  {
    read: (c) => c.head.eyeSocketDepth,
    neutral: 0.5,
    scale: 1.4,
    negativeTargets: ['eyes/l-eye-push1-out.target.gz', 'eyes/r-eye-push1-out.target.gz'],
    positiveTargets: ['eyes/l-eye-push1-in.target.gz', 'eyes/r-eye-push1-in.target.gz'],
  },
  {
    read: (c) => c.head.philtrum,
    neutral: 0.45,
    scale: 1.5,
    negativeTargets: ['mouth/mouth-philtrum-volume-decr.target.gz'],
    positiveTargets: ['mouth/mouth-philtrum-volume-incr.target.gz'],
  },
  {
    read: (c) => c.head.noseSize,
    neutral: 1.0,
    scale: 1.9,
    negativeTargets: ['nose/nose-volume-decr.target.gz'],
    positiveTargets: ['nose/nose-volume-incr.target.gz'],
  },
  {
    read: (c) => c.head.noseWidth,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['nose/nose-nostrils-width-decr.target.gz', 'nose/nose-width1-decr.target.gz'],
    positiveTargets: ['nose/nose-nostrils-width-incr.target.gz', 'nose/nose-width1-incr.target.gz'],
  },
  {
    read: (c) => c.head.noseProjection,
    neutral: 1.0,
    scale: 1.8,
    negativeTargets: ['nose/nose-scale-depth-decr.target.gz'],
    positiveTargets: ['nose/nose-scale-depth-incr.target.gz'],
  },
  {
    read: (c) => c.head.noseBridge,
    neutral: 0.5,
    scale: 1.5,
    negativeTargets: ['nose/nose-curve-concave.target.gz'],
    positiveTargets: ['nose/nose-hump-incr.target.gz'],
  },
  {
    read: (c) => c.head.earSize,
    neutral: 1.0,
    scale: 1.8,
    negativeTargets: ['ears/l-ear-scale-decr.target.gz', 'ears/r-ear-scale-decr.target.gz'],
    positiveTargets: ['ears/l-ear-scale-incr.target.gz', 'ears/r-ear-scale-incr.target.gz'],
  },
  {
    read: (c) => c.head.earTilt,
    neutral: 0,
    scale: 0.06,
    negativeTargets: ['ears/l-ear-rot-backward.target.gz', 'ears/r-ear-rot-backward.target.gz'],
    positiveTargets: ['ears/l-ear-rot-forward.target.gz', 'ears/r-ear-rot-forward.target.gz'],
  },
  {
    read: (c) => c.head.earForward,
    neutral: 0,
    scale: 0.9,
    negativeTargets: ['ears/l-ear-wing-decr.target.gz', 'ears/r-ear-wing-decr.target.gz'],
    positiveTargets: ['ears/l-ear-wing-incr.target.gz', 'ears/r-ear-wing-incr.target.gz'],
  },
  // --- Eyes & Mouth Morphs ---
  {
    read: (c) => c.eyes.eyeScale,
    neutral: 1.0,
    scale: 1.8,
    negativeTargets: ['eyes/l-eye-scale-decr.target.gz', 'eyes/r-eye-scale-decr.target.gz'],
    positiveTargets: ['eyes/l-eye-scale-incr.target.gz', 'eyes/r-eye-scale-incr.target.gz'],
  },
  {
    read: (c) => c.eyes.eyeSpacing,
    neutral: 1.0,
    scale: 2.2,
    negativeTargets: ['eyes/l-eye-trans-in.target.gz', 'eyes/r-eye-trans-in.target.gz'],
    positiveTargets: ['eyes/l-eye-trans-out.target.gz', 'eyes/r-eye-trans-out.target.gz'],
  },
  {
    read: (c) => c.eyes.eyeHeight,
    neutral: 0,
    scale: 4.5,
    negativeTargets: ['eyes/l-eye-trans-down.target.gz', 'eyes/r-eye-trans-down.target.gz'],
    positiveTargets: ['eyes/l-eye-trans-up.target.gz', 'eyes/r-eye-trans-up.target.gz'],
  },
  {
    read: (c) => c.eyes.eyeRoundness,
    neutral: 1.0,
    scale: 2.4,
    negativeTargets: ['eyes/l-eye-height2-decr.target.gz', 'eyes/r-eye-height2-decr.target.gz'],
    positiveTargets: ['eyes/l-eye-height2-incr.target.gz', 'eyes/r-eye-height2-incr.target.gz'],
  },
  {
    read: (c) => c.eyes.mouthScale,
    neutral: 1.0,
    scale: 1.8,
    negativeTargets: ['mouth/mouth-scale-horiz-decr.target.gz', 'mouth/mouth-scale-vert-decr.target.gz'],
    positiveTargets: ['mouth/mouth-scale-horiz-incr.target.gz', 'mouth/mouth-scale-vert-incr.target.gz'],
  },
  {
    read: (c) => c.eyes.mouthWidth,
    neutral: 1.0,
    scale: 3.2,
    negativeTargets: ['mouth/mouth-scale-horiz-decr.target.gz'],
    positiveTargets: ['mouth/mouth-scale-horiz-incr.target.gz'],
  },
  {
    read: (c) => c.eyes.mouthHeight,
    neutral: 0,
    scale: 4.5,
    negativeTargets: ['mouth/mouth-trans-down.target.gz'],
    positiveTargets: ['mouth/mouth-trans-up.target.gz'],
  },
  {
    read: (c) => c.eyes.lipFullness,
    neutral: 0.45,
    scale: 1.4,
    negativeTargets: ['mouth/mouth-upperlip-volume-decr.target.gz', 'mouth/mouth-lowerlip-volume-decr.target.gz'],
    positiveTargets: ['mouth/mouth-upperlip-volume-incr.target.gz', 'mouth/mouth-lowerlip-volume-incr.target.gz'],
  },
];

const HEAD_SHAPE_TARGET: Partial<Record<HeadShape, string>> = {
  oval: 'head/head-oval.target.gz',
  round: 'head/head-round.target.gz',
  square: 'head/head-square.target.gz',
  diamond: 'head/head-diamond.target.gz',
  heart: 'head/head-invertedtriangular.target.gz',
  rectangle: 'head/head-rectangular.target.gz',
  triangle: 'head/head-triangular.target.gz',
};

const EAR_STYLE_TARGETS: Partial<Record<EarStyle, readonly string[]>> = {
  round: ['ears/l-ear-shape-round.target.gz', 'ears/r-ear-shape-round.target.gz'],
  pointed: ['ears/l-ear-shape-pointed.target.gz', 'ears/r-ear-shape-pointed.target.gz'],
  large: ['ears/l-ear-scale-incr.target.gz', 'ears/r-ear-scale-incr.target.gz'],
  minimal: ['ears/l-ear-scale-decr.target.gz', 'ears/r-ear-scale-decr.target.gz'],
};

const TORSO_SHAPE_TARGETS: Record<TorsoShape, readonly TargetWeightEntry[]> = {
  balanced: [],
  athletic: [
    { path: 'torso/torso-vshape-incr.target.gz', weight: 0.45 },
    { path: 'torso/measure-waist-circ-decr.target.gz', weight: 0.25 },
  ],
  broad: [
    { path: 'torso/torso-scale-horiz-incr.target.gz', weight: 0.35 },
    { path: 'torso/measure-shoulder-dist-incr.target.gz', weight: 0.3 },
  ],
  pear: [
    { path: 'hip/hip-scale-horiz-incr.target.gz', weight: 0.4 },
    { path: 'buttocks/buttocks-volume-incr.target.gz', weight: 0.35 },
    { path: 'torso/measure-shoulder-dist-decr.target.gz', weight: 0.2 },
  ],
  compact: [
    { path: 'torso/torso-scale-vert-decr.target.gz', weight: 0.25 },
    { path: 'torso/torso-scale-depth-incr.target.gz', weight: 0.22 },
  ],
};

const EXPRESSION_UNIT_MAP: Record<FaceExpression, ReadonlyArray<[string, number]>> = {
  neutral: [],
  happy: [
    ['mouth-corner-puller', 0.65],
    ['eyebrows-left-up', 0.16],
    ['eyebrows-right-up', 0.16],
  ],
  confident: [
    ['mouth-corner-puller', 0.32],
    ['eyebrows-left-inner-up', 0.14],
  ],
  playful: [
    ['mouth-corner-puller', 0.55],
    ['mouth-open', 0.18],
    ['eye-left-slit', 0.18],
  ],
  surprised: [
    ['mouth-open', 0.55],
    ['eyebrows-left-up', 0.65],
    ['eyebrows-right-up', 0.65],
    ['eye-left-opened-up', 0.45],
    ['eye-right-opened-up', 0.45],
  ],
  angry: [
    ['eyebrows-left-down', 0.7],
    ['eyebrows-right-down', 0.7],
    ['mouth-compression', 0.45],
    ['nose-compression', 0.32],
  ],
  sad: [
    ['mouth-depression', 0.55],
    ['eyebrows-left-inner-up', 0.55],
    ['eyebrows-right-inner-up', 0.55],
  ],
};

const MOUTH_STYLE_TARGETS: Partial<Record<MouthStyle, ReadonlyArray<[string, number]>>> = {
  smile: [['mouth/mouth-angles-up.target.gz', 0.55]],
  grin: [['mouth/mouth-angles-up.target.gz', 0.72]],
  smirk: [['asym/asym-mouth-1-l.target.gz', 0.35], ['mouth/mouth-angles-up.target.gz', 0.25]],
  sad: [['mouth/mouth-angles-down.target.gz', 0.55]],
  angry: [['mouth/mouth-angles-down.target.gz', 0.35]],
};

const ASYMMETRY_POOL: readonly string[] = [
  'asym/asym-cheek-1-l.target.gz',
  'asym/asym-cheek-2-r.target.gz',
  'asym/asym-ear-1-l.target.gz',
  'asym/asym-eye-1-l.target.gz',
  'asym/asym-eye-2-r.target.gz',
  'asym/asym-jaw-1-l.target.gz',
  'asym/asym-nose-1-l.target.gz',
  'asym/asym-brown-1-r.target.gz',
];

function accumulate(map: Map<string, number>, path: string, weight: number): void {
  if (Math.abs(weight) <= TARGET_CUTOFF) return;
  map.set(path, (map.get(path) ?? 0) + weight);
}

/**
 * Computes the complete target stack (macro + anatomical/facial + expression + asymmetry)
 * for a given character configuration.
 */
export function computeMpfb2TargetStack(
  config: CharacterConfig,
  macroConfig: Mpfb2MacroConfig
): TargetWeightEntry[] {
  const weights = new Map<string, number>();

  for (const entry of computeMpfb2MacroStack(config, macroConfig)) {
    accumulate(weights, entry.path, entry.weight);
  }

  for (const rule of BIPOLAR_TARGET_RULES) {
    const delta = (rule.read(config) - rule.neutral) * rule.scale;
    const cap = rule.maxWeight ?? 1.0;
    if (delta < -TARGET_CUTOFF) {
      const mag = clamp(-delta, 0, cap);
      for (const path of rule.negativeTargets) accumulate(weights, path, mag);
    } else if (delta > TARGET_CUTOFF) {
      const mag = clamp(delta, 0, cap);
      for (const path of rule.positiveTargets) accumulate(weights, path, mag);
    }
  }

  // Muscle definition targets modulated by muscle level & leanness
  const defStrength = clamp(
    (config.body.muscleDefinition ?? 0.48) *
      (0.35 + config.body.musculature * 0.65) *
      (1 - config.body.bodyFat * 0.7),
    0,
    1
  );
  if (defStrength > 0.15) {
    const gain = (defStrength - 0.15) * 0.68;
    accumulate(weights, 'torso/torso-muscle-pectoral-incr.target.gz', gain);
    accumulate(weights, 'torso/torso-muscle-dorsi-incr.target.gz', gain);
    accumulate(weights, 'stomach/stomach-tone-incr.target.gz', gain * 0.8);
    accumulate(weights, 'arms/l-upperarm-shoulder-muscle-incr.target.gz', gain * 0.78);
    accumulate(weights, 'arms/r-upperarm-shoulder-muscle-incr.target.gz', gain * 0.78);
    accumulate(weights, 'arms/l-upperarm-muscle-incr.target.gz', gain * 0.65);
    accumulate(weights, 'arms/r-upperarm-muscle-incr.target.gz', gain * 0.65);
    accumulate(weights, 'arms/l-lowerarm-muscle-incr.target.gz', gain * 0.45);
    accumulate(weights, 'arms/r-lowerarm-muscle-incr.target.gz', gain * 0.45);
    accumulate(weights, 'neck/neck-back-scale-depth-incr.target.gz', gain * 0.42);
    accumulate(weights, 'neck/neck-scale-horiz-incr.target.gz', gain * 0.28);
  }

  // Torso shape preset
  for (const entry of TORSO_SHAPE_TARGETS[config.body.torsoShape]) {
    accumulate(weights, entry.path, entry.weight);
  }

  // Head shape
  const shapeTarget = HEAD_SHAPE_TARGET[config.head.headShape];
  if (shapeTarget && config.head.headShape !== 'oval') {
    accumulate(weights, shapeTarget, 0.55);
  }

  // Ear style
  const earTargets = EAR_STYLE_TARGETS[config.head.earStyle];
  if (earTargets) {
    const strength = config.head.earStyle === 'large' || config.head.earStyle === 'minimal' ? 0.35 : 0.6;
    for (const path of earTargets) accumulate(weights, path, strength);
  }

  // Facial morph expressions (ancestry-weighted expression units + mouth targets)
  if (config.mpfb2.facialMorphExpressions) {
    const race = resolveNormalizedAncestry(config);
    const units = EXPRESSION_UNIT_MAP[config.eyes.expression];
    for (const [unitName, strength] of units) {
      for (const [raceKey, raceWeight] of Object.entries(race)) {
        const w = strength * raceWeight;
        if (w > TARGET_CUTOFF) {
          accumulate(weights, `expression/units/${raceKey}/${unitName}.target.gz`, w);
        }
      }
    }
    const mouthTargets = MOUTH_STYLE_TARGETS[config.eyes.mouthStyle];
    if (mouthTargets && config.eyes.expression === 'neutral') {
      for (const [path, w] of mouthTargets) accumulate(weights, path, w);
    }
  }

  // Seeded facial asymmetry
  const asym = clamp(config.mpfb2.asymmetry, 0, 1);
  if (asym > 0.02) {
    const h = hashSeed(config.seed);
    const p1 = ASYMMETRY_POOL[h % ASYMMETRY_POOL.length];
    const p2 = ASYMMETRY_POOL[(h >>> 5) % ASYMMETRY_POOL.length];
    accumulate(weights, p1, asym * 0.35);
    if (p2 !== p1) accumulate(weights, p2, asym * 0.25);
  }

  // Clamp stacked shoulder/torso horizontal morphs so broad + athletic/muscular never produce flat coat-hanger shelves
  const SHOULDER_STACK_CAPS: Record<string, number> = {
    'torso/measure-shoulder-dist-incr.target.gz': 1.05,
    'torso/torso-scale-horiz-incr.target.gz': 0.88,
    'torso/torso-vshape-incr.target.gz': 1.05,
    'arms/l-upperarm-shoulder-muscle-incr.target.gz': 1.15,
    'arms/r-upperarm-shoulder-muscle-incr.target.gz': 1.15,
  };
  for (const [path, cap] of Object.entries(SHOULDER_STACK_CAPS)) {
    const cur = weights.get(path);
    if (cur !== undefined && cur > cap) {
      weights.set(path, cap);
    }
  }

  const out: TargetWeightEntry[] = [];
  for (const [path, weight] of weights.entries()) {
    if (weight > TARGET_CUTOFF) out.push({ path, weight });
  }
  return out;
}

/**
 * Returns the static list of anatomical, head, and expression target paths mapped
 * by studio sliders so the browser loader can warm them up in the background.
 */
export function collectCommonInteractiveTargets(): string[] {
  const paths = new Set<string>();
  for (const rule of BIPOLAR_TARGET_RULES) {
    for (const p of rule.negativeTargets) paths.add(p);
    for (const p of rule.positiveTargets) paths.add(p);
  }
  for (const list of Object.values(TORSO_SHAPE_TARGETS)) {
    for (const entry of list) paths.add(entry.path);
  }
  for (const p of Object.values(HEAD_SHAPE_TARGET)) {
    if (p) paths.add(p);
  }
  for (const list of Object.values(EAR_STYLE_TARGETS)) {
    if (list) for (const p of list) paths.add(p);
  }
  paths.add('torso/torso-muscle-pectoral-incr.target.gz');
  paths.add('torso/torso-muscle-dorsi-incr.target.gz');
  paths.add('stomach/stomach-tone-incr.target.gz');
  paths.add('arms/l-upperarm-shoulder-muscle-incr.target.gz');
  paths.add('arms/r-upperarm-shoulder-muscle-incr.target.gz');
  paths.add('arms/l-upperarm-muscle-incr.target.gz');
  paths.add('arms/r-upperarm-muscle-incr.target.gz');
  paths.add('arms/l-lowerarm-muscle-incr.target.gz');
  paths.add('arms/r-lowerarm-muscle-incr.target.gz');
  paths.add('neck/neck-back-scale-depth-incr.target.gz');
  paths.add('neck/neck-scale-horiz-incr.target.gz');
  return [...paths];
}
