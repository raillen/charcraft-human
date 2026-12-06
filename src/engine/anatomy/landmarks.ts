import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import {
  CharacterConfig,
  EyesAndExpressionParams,
  FaceExpression,
  MouthStyle,
} from '../../types/character';
import {
  HeadSurfaceParams,
  SurfaceAnchor,
  getHeadFeatureAngles,
  sampleHeadSurface,
  sphericalAnglesToUnitDir,
} from './faceSurface';

export type { SurfaceAnchor };

export interface FaceLandmarks {
  leftEye: SurfaceAnchor;
  rightEye: SurfaceAnchor;
  leftBrow: SurfaceAnchor;
  rightBrow: SurfaceAnchor;
  noseBridge: SurfaceAnchor;
  noseTip: SurfaceAnchor;
  mouthCenter: SurfaceAnchor;
  leftMouthCorner: SurfaceAnchor;
  rightMouthCorner: SurfaceAnchor;
  leftEar: SurfaceAnchor;
  rightEar: SurfaceAnchor;
  leftEarLobe: SurfaceAnchor;
  rightEarLobe: SurfaceAnchor;
  chinTip: SurfaceAnchor;
  foreheadCenter: SurfaceAnchor;
  crownTop: SurfaceAnchor;
  napeCenter: SurfaceAnchor;
  leftTemple: SurfaceAnchor;
  rightTemple: SurfaceAnchor;
  jawLeft: SurfaceAnchor;
  jawRight: SurfaceAnchor;
}

export interface FaceRenderPlan {
  drawEyesOnTexture: boolean;
  drawBrowsOnTexture: boolean;
  drawMouthOnTexture: boolean;
  build3DEyes: boolean;
  build3DBrows: boolean;
  build3DMouth: boolean;
}

export interface ExpressionRigState {
  effectiveMouthStyle: MouthStyle;
  /** Local Z rotation (radians) around each brow's own pivot */
  leftBrowTilt: number;
  rightBrowTilt: number;
  /** Vertical offset in headRadius units along the brow's local up axis */
  browLiftL: number;
  browLiftR: number;
  /** 0 = neutral open, positive = lid drops lower (squint/sleepy), negative = wide surprised */
  upperLidDropL: number;
  upperLidDropR: number;
  /** Local Z tilt of upper eyelid (radians) */
  upperLidTiltL: number;
  upperLidTiltR: number;
  /** Lower lid gentle cheek-squint lift (0..1) */
  lowerLidLift: number;
  /** Smile curvature (-1 frown .. 0 neutral .. +1 broad smile) for 3D mouth */
  mouthSmileCurve: number;
  /** Mouth vertical openness (0 closed .. 1 wide open) for 3D mouth */
  mouthOpenness: number;
}

/**
 * Determines which facial features are drawn on the texture vs sculpted in 3D geometry.
 * Strictly guarantees zero duplication between texture and 3D geometry in every mode!
 */
export function resolveFaceRenderPlan(config: CharacterConfig): FaceRenderPlan {
  const { artStyle, face, eyes } = config;

  // Voxel & explicit pixel eyes always render crisply on texture only
  if (getStyleRules(artStyle).blocky || eyes.eyeStyle === 'pixel') {
    return {
      drawEyesOnTexture: true,
      drawBrowsOnTexture: true,
      drawMouthOnTexture: true,
      build3DEyes: false,
      build3DBrows: false,
      build3DMouth: false,
    };
  }

  if (face.technique === 'texture' || face.technique === 'decal') {
    return {
      drawEyesOnTexture: true,
      drawBrowsOnTexture: true,
      drawMouthOnTexture: true,
      build3DEyes: false,
      build3DBrows: false,
      build3DMouth: false,
    };
  }

  if (face.technique === 'geometry') {
    return {
      drawEyesOnTexture: false,
      drawBrowsOnTexture: false,
      drawMouthOnTexture: false,
      build3DEyes: true,
      build3DBrows: true,
      build3DMouth: true,
    };
  }

  // 'auto' and 'hybrid' in HQ mode:
  // Fitted 3D eyes + curved eyelids + 3D brows in orbital sockets; expressive painted mouth on sculpted lip mound!
  return {
    drawEyesOnTexture: false,
    drawBrowsOnTexture: false,
    drawMouthOnTexture: true,
    build3DEyes: true,
    build3DBrows: true,
    build3DMouth: false,
  };
}

/**
 * Computes coordinated eyebrow, eyelid, and mouth transforms for the active expression,
 * eyebrow style, and eye style. All rotations apply around each feature's local pivot.
 */
export function computeExpressionRigState(
  eyes: EyesAndExpressionParams
): ExpressionRigState {
  const expr: FaceExpression = eyes.expression;

  // Base eyebrow tilt from eyebrowStyle (+Z rotates left brow outer corner UP)
  let baseBrowTiltL = 0;
  let baseBrowTiltR = 0;
  let browLiftL = 0;
  let browLiftR = 0;

  if (eyes.eyebrowStyle === 'angry') {
    baseBrowTiltL = 0.24;
    baseBrowTiltR = -0.24;
    browLiftL = -0.025;
    browLiftR = -0.025;
  } else if (eyes.eyebrowStyle === 'worried') {
    baseBrowTiltL = -0.22;
    baseBrowTiltR = 0.22;
    browLiftL = 0.02;
    browLiftR = 0.02;
  } else if (eyes.eyebrowStyle === 'arched') {
    browLiftL = 0.024;
    browLiftR = 0.024;
  }

  // Base eyelid posture from eyeStyle
  let upperLidDropL = eyes.eyeStyle === 'half_closed' ? 0.36 : eyes.eyeStyle === 'determined' ? 0.22 : 0.0;
  let upperLidDropR = upperLidDropL;
  let upperLidTiltL = eyes.eyeStyle === 'determined' ? 0.16 : 0;
  let upperLidTiltR = eyes.eyeStyle === 'determined' ? -0.16 : 0;
  let lowerLidLift = 0;

  // Coordinate expression modifiers across brows, eyelids, and mouth
  if (expr === 'happy') {
    browLiftL += 0.025;
    browLiftR += 0.025;
    lowerLidLift = 0.35;
  } else if (expr === 'confident') {
    baseBrowTiltL += 0.08;
    baseBrowTiltR -= 0.04;
    browLiftR += 0.032;
    upperLidDropL = Math.max(upperLidDropL, 0.16);
    upperLidDropR = Math.max(upperLidDropR, 0.12);
  } else if (expr === 'surprised') {
    browLiftL += 0.068;
    browLiftR += 0.068;
    baseBrowTiltL *= 0.25;
    baseBrowTiltR *= 0.25;
    upperLidDropL = -0.22;
    upperLidDropR = -0.22;
  } else if (expr === 'angry') {
    baseBrowTiltL = Math.max(baseBrowTiltL, 0.28);
    baseBrowTiltR = Math.min(baseBrowTiltR, -0.28);
    browLiftL -= 0.035;
    browLiftR -= 0.035;
    upperLidDropL = Math.max(upperLidDropL, 0.24);
    upperLidDropR = Math.max(upperLidDropR, 0.24);
    upperLidTiltL = Math.max(upperLidTiltL, 0.22);
    upperLidTiltR = Math.min(upperLidTiltR, -0.22);
  } else if (expr === 'sad') {
    baseBrowTiltL = Math.min(baseBrowTiltL, -0.24);
    baseBrowTiltR = Math.max(baseBrowTiltR, 0.24);
    browLiftL += 0.015;
    browLiftR += 0.015;
    upperLidDropL = Math.max(upperLidDropL, 0.2);
    upperLidDropR = Math.max(upperLidDropR, 0.2);
    upperLidTiltL = -0.15;
    upperLidTiltR = 0.15;
  } else if (expr === 'playful') {
    browLiftL += 0.038;
    browLiftR -= 0.015;
    baseBrowTiltR -= 0.08;
    upperLidDropR = Math.max(upperLidDropR, 0.38);
    lowerLidLift = 0.28;
  }

  // Coordinate mouthStyle when user picked an expression without overriding a default smile
  let effectiveMouthStyle: MouthStyle = eyes.mouthStyle;
  if (expr === 'angry' && eyes.mouthStyle === 'smile') {
    effectiveMouthStyle = 'angry';
  } else if (expr === 'sad' && eyes.mouthStyle === 'smile') {
    effectiveMouthStyle = 'sad';
  } else if (expr === 'surprised' && eyes.mouthStyle === 'smile') {
    effectiveMouthStyle = 'surprised';
  } else if (expr === 'confident' && eyes.mouthStyle === 'smile') {
    effectiveMouthStyle = 'smirk';
  }

  let mouthSmileCurve = 0.45;
  let mouthOpenness = 0.0;
  switch (effectiveMouthStyle) {
    case 'smile':
      mouthSmileCurve = 0.65;
      mouthOpenness = 0.0;
      break;
    case 'grin':
      mouthSmileCurve = 0.85;
      mouthOpenness = 0.42;
      break;
    case 'open_happy':
      mouthSmileCurve = 0.9;
      mouthOpenness = 0.72;
      break;
    case 'smirk':
      mouthSmileCurve = 0.38;
      mouthOpenness = 0.0;
      break;
    case 'neutral':
      mouthSmileCurve = 0.04;
      mouthOpenness = 0.0;
      break;
    case 'sad':
      mouthSmileCurve = -0.58;
      mouthOpenness = 0.0;
      break;
    case 'angry':
      mouthSmileCurve = -0.62;
      mouthOpenness = 0.35;
      break;
    case 'surprised':
    case 'comic_o':
      mouthSmileCurve = 0.0;
      mouthOpenness = effectiveMouthStyle === 'comic_o' ? 0.95 : 0.75;
      break;
  }

  return {
    effectiveMouthStyle,
    leftBrowTilt: baseBrowTiltL,
    rightBrowTilt: baseBrowTiltR,
    browLiftL,
    browLiftR,
    upperLidDropL,
    upperLidDropR,
    upperLidTiltL,
    upperLidTiltR,
    lowerLidLift,
    mouthSmileCurve,
    mouthOpenness,
  };
}

/**
 * Computes all shared FaceLandmarks directly from the parametric head surface so
 * face texture UV coordinates, 3D eyes/brows/nose/ears/beard, eyewear, facewear,
 * earrings, and cranial hairlines share a single geometric source of truth.
 */
export function computeFaceLandmarks(
  config: Pick<CharacterConfig, 'artStyle' | 'body' | 'head' | 'eyes'>,
  headRadius: number
): FaceLandmarks {
  const surfaceParams: HeadSurfaceParams = {
    style: config.artStyle,
    radius: headRadius,
    head: config.head,
    gender: config.body.gender,
    eyes: config.eyes,
  };

  const angles = getHeadFeatureAngles(config.head, config.eyes);
  const browPitch = THREE.MathUtils.clamp(
    angles.eyePitch + 0.175 + 0.035 * config.eyes.eyeScale,
    0.08,
    0.48
  );

  // Convention: +X is character's LEFT side, -X is character's RIGHT side (facing +Z)
  const sample = (yaw: number, pitch: number): SurfaceAnchor =>
    sampleHeadSurface(sphericalAnglesToUnitDir(yaw, pitch), surfaceParams);

  const leftEye = sample(angles.eyeYaw, angles.eyePitch);
  const rightEye = sample(-angles.eyeYaw, angles.eyePitch);
  const leftBrow = sample(angles.eyeYaw, browPitch);
  const rightBrow = sample(-angles.eyeYaw, browPitch);

  const noseBridge = sample(0, angles.noseBridgePitch);
  const noseTip = sample(0, angles.noseTipPitch);

  const mouthCenter = sample(0, angles.mouthPitch);
  const leftMouthCorner = sample(angles.mouthHalfYaw, angles.mouthPitch + 0.015);
  const rightMouthCorner = sample(-angles.mouthHalfYaw, angles.mouthPitch + 0.015);

  // Ears sit just behind the coronal midline (yaw = ±1.62 rad)
  const earPitch = -0.05;
  const earLobePitch = -0.21;
  const leftEar = sample(1.62, earPitch);
  const rightEar = sample(-1.62, earPitch);
  const leftEarLobe = sample(1.62, earLobePitch);
  const rightEarLobe = sample(-1.62, earLobePitch);

  const chinTip = sample(0, -0.92);
  const foreheadCenter = sample(0, 0.56);
  const crownTop = sample(0, Math.PI * 0.495);
  const napeCenter = sample(Math.PI, -0.32);

  const leftTemple = sample(1.18, 0.24);
  const rightTemple = sample(-1.18, 0.24);
  const jawLeft = sample(1.06, -0.44);
  const jawRight = sample(-1.06, -0.44);

  return {
    leftEye,
    rightEye,
    leftBrow,
    rightBrow,
    noseBridge,
    noseTip,
    mouthCenter,
    leftMouthCorner,
    rightMouthCorner,
    leftEar,
    rightEar,
    leftEarLobe,
    rightEarLobe,
    chinTip,
    foreheadCenter,
    crownTop,
    napeCenter,
    leftTemple,
    rightTemple,
    jawLeft,
    jawRight,
  };
}
