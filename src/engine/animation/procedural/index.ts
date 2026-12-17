export {
  DEFAULT_PROCEDURAL_IK_SETTINGS,
  type BendySpineInput,
  type FootOrientationTarget,
  type LimbIkTarget,
  type ProceduralAnimCategory,
  type ProceduralAnimationId,
  type ProceduralClipMeta,
  type ProceduralIkSettings,
  type ProceduralPoseFrame,
} from './types';

export {
  PROCEDURAL_ANIMATION_CATALOG,
  PROCEDURAL_ANIMATION_IDS,
  PROCEDURAL_CATEGORIES,
  getProceduralClipMeta,
  isValidAnimationId,
} from './catalog';

export {
  applyClavicleFollow,
  applyHeadLookAt,
  applyWorldFootOrientation,
  computeAnatomicalArmPole,
  computeAnatomicalLegPole,
  extractRigRestMetrics,
  softClampDistance,
  solveTwoBoneIK,
  type RigRestMetrics,
  type TwoBoneIkOptions,
} from './ikSolver';

export {
  applyBendySpine,
  createBendySpineInput,
  hermiteScalar,
  sampleBendySpineAngles,
} from './bendyRibbon';

export {
  evaluateProceduralAnimation,
  sampleProceduralPoseFrame,
} from './evaluator';

export {
  ANIMATION_CHECK_REGIONS,
  applyAnimationRegionMask,
  evaluateAnimationCheckCalibration,
  hasAnyCheckedRegion,
  isAnimationCheckActive,
  measureRigIkTelemetry,
  type AnimationCheckRegionMeta,
} from './animationCheck';

export {
  easeInCubic,
  easeInOutCubic,
  easeOutBack,
  easeOutQuint,
  phaseLag,
  sampleJumpArcProfile,
  sampleLocomotionWeightCycle,
  samplePendulumArmArc,
  sampleStrikeEnvelope,
  wrap01,
  type JumpArcProfile,
  type JumpPhaseId,
  type LocomotionWeightSample,
} from './animationPrinciples';
