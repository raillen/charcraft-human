import * as THREE from 'three';

const TAU = Math.PI * 2;

export function wrap01(v: number): number {
  const m = v % 1;
  return m < 0 ? m + 1 : m;
}

/**
 * Principle: Follow-Through & Overlapping Action.
 * Shifts a normalized cycle phase backward by `lagCycles` (in [0, 1)) so distal
 * body parts (chest, head, forearms, wrists) trail their driving root naturally.
 */
export function phaseLag(u: number, lagCycles: number): number {
  return wrap01(u - lagCycles);
}

/**
 * Principle: Slow In & Slow Out (C1 cubic ease-in-out).
 */
export function easeInOutCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Principle: Fast-out whip timing for strikes, kicks, and explosive push-offs.
 */
export function easeOutQuint(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 5);
}

/**
 * Principle: Accelerating slow-in for anticipation coils and gravitational drops.
 */
export function easeInCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * c;
}

/**
 * Principle: Overshoot / elastic settle (cubic back easing).
 */
export function easeOutBack(t: number, overshoot = 1.35): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  const c3 = overshoot + 1;
  const u = c - 1;
  return 1 + c3 * u * u * u + overshoot * u * u;
}

/**
 * Principles: Anticipation + Timing + Exaggeration + Follow-Through.
 * Evaluates a signed action envelope in `[-anticAmp, +1.0]`:
 *   - `[anticStart, strikeStart]`: coiled negative wind-up (`0 -> -anticAmp`)
 *   - `[strikeStart, strikePeak]`: explosive whip acceleration (`-anticAmp -> +1.0`)
 *   - `[strikePeak, settleEnd]`: follow-through recoil with subtle negative overshoot back to `0`
 */
export function sampleStrikeEnvelope(
  uRaw: number,
  anticStart: number,
  strikeStart: number,
  strikePeak: number,
  settleEnd: number,
  anticAmp = 0.24,
  overshootAmp = 0.1
): number {
  const u = wrap01(uRaw);
  if (u < anticStart || u > settleEnd) return 0;

  if (u < strikeStart) {
    const s = (u - anticStart) / Math.max(1e-4, strikeStart - anticStart);
    return -anticAmp * easeInOutCubic(s);
  }

  if (u < strikePeak) {
    const s = (u - strikeStart) / Math.max(1e-4, strikePeak - strikeStart);
    return THREE.MathUtils.lerp(-anticAmp, 1.0, easeOutQuint(s));
  }

  const s = (u - strikePeak) / Math.max(1e-4, settleEnd - strikePeak);
  // Smooth decay from +1.0 through 0 into a subtle negative recoil at s≈0.68, then cleanly to 0
  const baseReturn = 1 - easeInOutCubic(THREE.MathUtils.clamp(s / 0.65, 0, 1));
  const recoil = Math.sin(s * Math.PI) * Math.sin(Math.max(0, s - 0.35) * (Math.PI / 0.65));
  return baseReturn - overshootAmp * Math.max(0, recoil);
}

export interface LocomotionWeightSample {
  /** Vertical CoG wave in `[-1, +1]`: valley near Down (`u≈0.11/0.61`), peak near Up (`u≈0.38/0.88`). */
  verticalWave: number;
  /** Lateral weight shift in `[-1, +1]`: `+` shifts CoG over left stance foot, `-` over right stance foot. */
  lateralWeightShift: number;
  /** Pelvic coronal tilt (Trendelenburg list): lowers gently on the unsupported swing leg. */
  pelvicList: number;
  /** Pelvic yaw driving stride reach (`-` rotates right hip back / left hip forward at left heel-strike). */
  pelvicYaw: number;
  /** Thoracic counter-rotation with overlapping follow-through lag relative to the pelvis. */
  chestYaw: number;
  /** Overlapping sagittal bob wave in the upper spine/chest. */
  chestPitchWave: number;
}

/**
 * Endless Reference 4-Pose Locomotion Weight Cycle (Contact -> Down -> Passing -> Up).
 * Models true bipedal weight transfer instead of a naive symmetric sine wave:
 *   - Down (u ≈ 0.11, 0.61): impact squash valley
 *   - Passing (u ≈ 0.25, 0.75): maximum lateral CoG shift directly over the stance leg
 *   - Up (u ≈ 0.38, 0.88): highest push-off stretch peak before falling into the next Contact
 *   - Chest yaw & sagittal bob trail pelvis rotation by an overlapping phase lag.
 */
export function sampleLocomotionWeightCycle(
  uRaw: number,
  isRun: boolean
): LocomotionWeightSample {
  const u = wrap01(uRaw);
  const phase = u * TAU;
  const twoPhase = phase * 2;

  // Asymmetric 4-pose vertical CoG curve:
  // Valley around u = 0.11/0.61 (Down / impact absorption), peak around u = 0.38/0.88 (Up / push-off).
  const shift = isRun ? 0.04 : 0.09;
  const rawVert = -Math.sin(twoPhase + shift) - 0.12 * Math.sin(twoPhase * 2);
  const verticalWave = THREE.MathUtils.clamp(rawVert / 1.08, -1, 1);

  // Lateral CoG weight shift: peaks over left stance leg around u = 0.25 (sin(phase) = +1)
  // with slight stance-hold flattening (3rd harmonic) so weight clearly settles over each supporting foot.
  const lateralWeightShift = THREE.MathUtils.clamp(
    Math.sin(phase) + 0.14 * Math.sin(phase * 3),
    -1,
    1
  );

  // Pelvis tilts subtly downward on the swinging (unsupported) hip
  const pelvicList = Math.sin(phase - 0.18);

  // Pelvic yaw leads stride reach at heel strike (u = 0 -> left foot forward, u = 0.5 -> right foot forward)
  const pelvicYaw = -Math.cos(phase);

  // Chest counter-rotates with realistic overlapping lag (Follow-Through & Overlapping Action)
  const chestLagPhase = phaseLag(u, isRun ? 0.045 : 0.06) * TAU;
  const chestYaw = Math.cos(chestLagPhase);

  // Upper chest sagittal wave lags vertical impact slightly
  const pitchLagPhase = phaseLag(u, 0.07) * TAU;
  const chestPitchWave = -Math.sin(pitchLagPhase * 2 + shift);

  return {
    verticalWave,
    lateralWeightShift,
    pelvicList,
    pelvicYaw,
    chestYaw,
    chestPitchWave,
  };
}

export type JumpPhaseId = 'anticipation' | 'takeoff' | 'airborne' | 'landing' | 'recovery';

export interface JumpArcProfile {
  phase: JumpPhaseId;
  /** Negative crouch/landing squash factor in `[-1, 0]` (scaled by leg length). */
  hipDropSquash: number;
  /** Positive airborne parabolic height factor in `[0, 1]` (scaled by leg length). */
  airHeight: number;
  /** Takeoff push-off extension / stretch factor in `[0, 1]`. */
  stretchFactor: number;
  /** Torso pitch in radians (`+` forward lean in crouch/landing, `-` chest open at apex). */
  torsoPitch: number;
  /** Normalized arm fore-aft swing in `[-1, +1]` (`-` back-coil anticipation, `+` upward/forward drive). */
  armSwingZ: number;
  /** Normalized arm vertical lift in `[-0.2, +1.0]` with overlapping hang past apex. */
  armLiftY: number;
  /** Staggered athletic airborne knee tuck `[0, 1]` for left leg. */
  kneeTuckL: number;
  /** Staggered athletic airborne knee tuck `[0, 1]` for right leg. */
  kneeTuckR: number;
  /** Airborne/takeoff plantarflexion ankle pitch in radians. */
  anklePitch: number;
}

/**
 * Principles: Anticipation + Squash & Stretch + Slow In/Out Parabolic Arc + Follow-Through.
 * 5-stage seamless cyclic jump profile (`u = 0` and `u = 1` both meet at clean upright rest).
 */
export function sampleJumpArcProfile(uRaw: number): JumpArcProfile {
  const u = wrap01(uRaw);

  // 1. Anticipation crouch (0.00 -> 0.24): slow-in compression, arms coil behind torso
  if (u < 0.24) {
    const s = easeInOutCubic(u / 0.24);
    return {
      phase: 'anticipation',
      hipDropSquash: -s,
      airHeight: 0,
      stretchFactor: 0,
      torsoPitch: 0.3 * s,
      armSwingZ: -0.95 * s,
      armLiftY: -0.14 * s,
      kneeTuckL: 0,
      kneeTuckR: 0,
      anklePitch: -0.06 * s,
    };
  }

  // 2. Explosive takeoff stretch (0.24 -> 0.34): rapid extension + arms whip upward
  if (u < 0.34) {
    const s = (u - 0.24) / 0.1;
    const snap = easeOutQuint(s);
    const stretch = Math.sin(s * Math.PI);
    return {
      phase: 'takeoff',
      hipDropSquash: -(1 - snap),
      airHeight: easeInCubic(s) * 0.22,
      stretchFactor: stretch,
      torsoPitch: THREE.MathUtils.lerp(0.3, -0.08, snap),
      armSwingZ: THREE.MathUtils.lerp(-0.95, 0.72, snap),
      armLiftY: THREE.MathUtils.lerp(-0.14, 0.78, snap),
      kneeTuckL: easeInCubic(s) * 0.24,
      kneeTuckR: easeInCubic(s) * 0.14,
      anklePitch: 0.46 * snap,
    };
  }

  // 3. Parabolic airborne hang-time (0.34 -> 0.72): slow-in/slow-out apex + overlapping arm float
  if (u < 0.72) {
    const s = (u - 0.34) / 0.38;
    // Smooth parabola starting from takeoff height 0.22 -> apex 1.0 -> touchdown 0.0
    const parabola = 4 * s * (1 - s);
    const airHeight = THREE.MathUtils.lerp(0.22 * (1 - s), 1.0, parabola);
    // Arms trail hip apex by ~8% (Overlapping Action: float higher slightly after CoG turns downward)
    const armFloat = Math.sin(THREE.MathUtils.clamp((s + 0.08) / 1.08, 0, 1) * Math.PI);
    // Athletic staggered knee tuck peaks near apex, prepares legs for landing toward s -> 1
    const tuckEnv = Math.sin(Math.pow(s, 0.88) * Math.PI);
    return {
      phase: 'airborne',
      hipDropSquash: 0,
      airHeight,
      stretchFactor: (1 - parabola) * 0.35,
      torsoPitch: THREE.MathUtils.lerp(0.1, -0.14, parabola),
      armSwingZ: THREE.MathUtils.lerp(0.72, 0.2, s),
      armLiftY: THREE.MathUtils.lerp(0.32, 1.0, armFloat),
      kneeTuckL: tuckEnv,
      kneeTuckR: tuckEnv * 0.72,
      anklePitch: THREE.MathUtils.lerp(0.46, 0.14, s) * (0.45 + 0.55 * parabola),
    };
  }

  // 4. Cushioned landing squash (0.72 -> 0.89): heavy impact absorption + arm counterbalance
  if (u < 0.89) {
    const s = (u - 0.72) / 0.17;
    // Fast-in absorption (peaks at s≈0.42), slower rebound start
    const impact = Math.sin(Math.pow(s, 0.72) * Math.PI);
    return {
      phase: 'landing',
      hipDropSquash: -0.92 * impact,
      airHeight: 0,
      stretchFactor: 0,
      torsoPitch: 0.26 * impact,
      armSwingZ: THREE.MathUtils.lerp(0.2, 0.48, Math.sin(s * Math.PI * 0.85)),
      armLiftY: THREE.MathUtils.lerp(0.32, -0.12, easeOutQuint(Math.min(1, s * 1.4))),
      kneeTuckL: 0,
      kneeTuckR: 0,
      anklePitch: -0.08 * impact,
    };
  }

  // 5. Follow-through upright recovery (0.89 -> 1.00): smooth elastic settle to neutral
  const s = (u - 0.89) / 0.11;
  const settle = 1 - easeInOutCubic(s);
  return {
    phase: 'recovery',
    hipDropSquash: -0.06 * settle,
    airHeight: 0,
    stretchFactor: 0,
    torsoPitch: 0.03 * settle,
    armSwingZ: 0.08 * settle,
    armLiftY: -0.04 * settle,
    kneeTuckL: 0,
    kneeTuckR: 0,
    anklePitch: 0,
  };
}

/**
 * Principles: Arcs + Follow-Through & Overlapping Action.
 * Computes a shoulder-centered elliptical/pendulum hand target where forearm bend
 * (radial shortening) lags shoulder swing, keeping the hand on a smooth natural arc
 * outside the torso without linear chord-cutting through the hips.
 */
export function samplePendulumArmArc(
  swing: number,
  lagSwing: number,
  side: 1 | -1,
  shoulderY: number,
  shoulderZ: number,
  armLen: number,
  baseHandX: number,
  maxSwingAngle: number,
  baseHangRatio: number,
  forwardFlexAmount: number,
  forwardBiasZ: number,
  inwardSwingScale: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const angle = THREE.MathUtils.clamp(swing, -1, 1) * maxSwingAngle;
  // Forearm flexion lags shoulder angle (Overlapping Action): bends smoothly on forward drive,
  // opens slightly on backward follow-through for a natural figure-C wrist arc.
  const fwdFlex = Math.max(0, lagSwing) * forwardFlexAmount;
  const backLift = Math.max(0, -lagSwing) * (forwardFlexAmount * 0.28);
  const radius = armLen * THREE.MathUtils.clamp(baseHangRatio - fwdFlex - backLift * 0.35, 0.56, 0.982);

  // Gentle anatomical convergence on forward swing, while preserving generous torso clearance
  const x = side * (baseHandX - Math.max(0, swing) * armLen * inwardSwingScale);
  const y = shoulderY - Math.cos(angle) * radius + backLift * armLen * 0.12;
  const z = shoulderZ + Math.sin(angle) * radius + armLen * forwardBiasZ;

  return out.set(x, y, z);
}
