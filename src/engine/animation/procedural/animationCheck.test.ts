import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_ANIMATION_CHECK_STATE, DEFAULT_CHARACTER_CONFIG } from '../../../core/catalog';
import { computeBodyMetrics } from '../../anatomy/bodyMetrics';
import {
  createHumanoidRig,
  evaluateRigPose,
  resetRigToRestPose,
  updateRigProportions,
} from '../../rigSystem';
import {
  ANIMATION_CHECK_REGIONS,
  evaluateAnimationCheckCalibration,
  hasAnyCheckedRegion,
  measureRigIkTelemetry,
} from './animationCheck';

function makeRig() {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const metrics = computeBodyMetrics(cfg);
  const rig = createHumanoidRig();
  updateRigProportions(rig, metrics);
  for (const b of rig.allBones) {
    rig.restPositions.set(b, b.position.clone());
  }
  resetRigToRestPose(rig, metrics);
  return { rig, metrics, cfg };
}

describe('Standing posture & Animation Check Area', () => {
  it('standing Idle keeps upright spine and nearly straight knees (< 10 deg) across full cycle', () => {
    const { rig, metrics, cfg } = makeRig();

    for (const t of [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]) {
      evaluateRigPose(
        rig,
        metrics,
        'neutral',
        'idle',
        true,
        t,
        'upright',
        cfg.rig.customJoints,
        0,
        {
          gripLeft: 0,
          gripRight: 0,
          ikEnabled: true,
          footLocking: true,
          bendyStrength: 0.65,
          lookAtStrength: 0.6,
          collision: { enabled: true, clothing: false, margin: 0.012 },
        }
      );

      const telemetry = measureRigIkTelemetry(rig);
      assert.ok(
        telemetry.kneeLeftDeg < 10 && telemetry.kneeRightDeg < 10,
        `Idle standing knees must stay nearly straight (<10°) at t=${t}, got L=${telemetry.kneeLeftDeg.toFixed(1)}°, R=${telemetry.kneeRightDeg.toFixed(1)}°`
      );
      assert.ok(
        Math.abs(telemetry.spineTiltDeg) < 5,
        `Idle spine must stay upright (<5°) at t=${t}, got ${telemetry.spineTiltDeg.toFixed(1)}°`
      );
    }
  });

  it('calibration check isolates Head/Neck without moving knees or arms', () => {
    assert.equal(ANIMATION_CHECK_REGIONS.length, 6);
    assert.equal(hasAnyCheckedRegion(DEFAULT_ANIMATION_CHECK_STATE.regions), true);

    const { rig, metrics } = makeRig();
    const onlyHead = {
      headNeck: true,
      torso: false,
      arms: false,
      hands: false,
      legs: false,
      feet: false,
    };

    evaluateAnimationCheckCalibration(rig, metrics, 0.7, 'upright', 0, {}, onlyHead);
    const t = measureRigIkTelemetry(rig);

    assert.ok(Math.abs(t.headYawDeg) > 10, `Expected head yaw movement >10°, got ${t.headYawDeg.toFixed(1)}°`);
    assert.ok(t.kneeLeftDeg < 0.5 && t.kneeRightDeg < 0.5, `Knees must stay at rest (~0°), got L=${t.kneeLeftDeg.toFixed(2)}°`);
    assert.ok(t.elbowLeftDeg < 0.5 && t.elbowRightDeg < 0.5, `Elbows must stay at rest (~0°), got L=${t.elbowLeftDeg.toFixed(2)}°`);
  });

  it('calibration check allows inspecting multiple regions simultaneously (Arms + Legs)', () => {
    const { rig, metrics } = makeRig();
    const armsAndLegs = {
      headNeck: false,
      torso: false,
      arms: true,
      hands: false,
      legs: true,
      feet: false,
    };

    let maxElbow = 0;
    let maxKnee = 0;
    for (const time of [0.5, 1.0, 1.6, 2.1, 2.7, 3.4]) {
      evaluateAnimationCheckCalibration(rig, metrics, time, 'upright', 0, {}, armsAndLegs);
      const t = measureRigIkTelemetry(rig);
      maxElbow = Math.max(maxElbow, t.elbowLeftDeg, t.elbowRightDeg);
      maxKnee = Math.max(maxKnee, t.kneeLeftDeg, t.kneeRightDeg);
      assert.ok(Math.abs(t.headYawDeg) < 0.5, `Unchecked head must stay neutral, got ${t.headYawDeg.toFixed(2)}°`);
    }

    assert.ok(maxElbow > 20, `Expected active arm IK elbow bend >20°, got ${maxElbow.toFixed(1)}°`);
    assert.ok(maxKnee > 20, `Expected active leg IK knee bend >20°, got ${maxKnee.toFixed(1)}°`);
  });

  it('arms calibration sweeps clean full range (~15°..115°) with anatomical elbow plane and zero clipping', () => {
    const { rig, metrics, cfg } = makeRig();
    const onlyArms = {
      headNeck: false,
      torso: false,
      arms: true,
      hands: false,
      legs: false,
      feet: false,
    };

    let minElbow = 180;
    let maxElbow = 0;
    const shL = new THREE.Vector3();
    const elL = new THREE.Vector3();
    const handL = new THREE.Vector3();
    const handR = new THREE.Vector3();

    for (let i = 0; i <= 24; i++) {
      const time = (i / 24) * 4.2;
      evaluateRigPose(
        rig,
        metrics,
        'neutral',
        'idle',
        true,
        time,
        'upright',
        cfg.rig.customJoints,
        0,
        {
          ikEnabled: true,
          footLocking: true,
          bendyStrength: 0.65,
          lookAtStrength: 0.6,
          collision: { enabled: true, clothing: false, margin: 0.012 },
          animationCheck: { enabled: true, mode: 'calibrate', regions: onlyArms },
        }
      );

      const t = measureRigIkTelemetry(rig);
      minElbow = Math.min(minElbow, t.elbowLeftDeg, t.elbowRightDeg);
      maxElbow = Math.max(maxElbow, t.elbowLeftDeg, t.elbowRightDeg);

      // Symmetry & anatomical range
      assert.ok(
        Math.abs(t.elbowLeftDeg - t.elbowRightDeg) < 3.0,
        `Arms calibration should be symmetric at t=${time.toFixed(2)}, got L=${t.elbowLeftDeg}°, R=${t.elbowRightDeg}°`
      );
      assert.ok(
        t.elbowLeftDeg <= 135 && t.elbowRightDeg <= 135,
        `Elbows must never crush past 135° at t=${time.toFixed(2)}, got L=${t.elbowLeftDeg}°`
      );

      // Unchecked regions strictly locked
      assert.ok(t.kneeLeftDeg < 0.5 && t.kneeRightDeg < 0.5, `Unchecked knees drifted at t=${time.toFixed(2)}`);
      assert.ok(Math.abs(t.spineTiltDeg) < 0.5, `Unchecked spine drifted at t=${time.toFixed(2)}`);
      assert.ok(Math.abs(t.headYawDeg) < 0.5, `Unchecked head drifted at t=${time.toFixed(2)}`);

      // Clearance from centerline
      rig.upperArmL.getWorldPosition(shL);
      rig.forearmL.getWorldPosition(elL);
      rig.handL.getWorldPosition(handL);
      rig.handR.getWorldPosition(handR);
      assert.ok(handL.x > 0.08 && handR.x < -0.08, `Hands clipped torso centerline at t=${time.toFixed(2)}`);

      // During Phase 1 forward elevation peak (t ≈ 0.71s), elbows must point downward, NOT flare sideways (no goalpost pose)
      if (Math.abs(time - 0.71) < 0.22) {
        assert.ok(
          elL.x < shL.x + 0.14,
          `During forward elevation elbow must not flare sideways (goalpost), shX=${shL.x.toFixed(3)}, elX=${elL.x.toFixed(3)}`
        );
      }

      // During peak bicep curl (Phase 2 center, t ≈ 2.1s), elbow must point down/back, NOT flared sideways (chicken-wing)
      if (Math.abs(time - 2.1) < 0.25) {
        assert.ok(
          elL.y < shL.y - 0.12,
          `During bicep curl elbow should hang below shoulder (no chicken-wing), shY=${shL.y.toFixed(3)}, elY=${elL.y.toFixed(3)}`
        );
        assert.ok(
          elL.x < shL.x + 0.16,
          `During bicep curl elbow must not flare excessively outward, shX=${shL.x.toFixed(3)}, elX=${elL.x.toFixed(3)}`
        );
      }
    }

    assert.ok(minElbow < 28, `Arms calibration must reach near-extension (<28°), min was ${minElbow.toFixed(1)}°`);
    assert.ok(maxElbow > 85, `Arms calibration must reach deep curl (>85°), max was ${maxElbow.toFixed(1)}°`);
  });

  it('arms isolate mode keeps torso/legs locked and produces clean arm arcs across clips', () => {
    const { rig, metrics, cfg } = makeRig();
    const onlyArms = {
      headNeck: false,
      torso: false,
      arms: true,
      hands: false,
      legs: false,
      feet: false,
    };

    const evalIsolated = (anim: 'idle' | 'walk' | 'run' | 'wave' | 'punch_combo' | 'stretch' | 'celebrate' | 'dance_groove', time: number) => {
      evaluateRigPose(
        rig,
        metrics,
        'neutral',
        anim,
        true,
        time,
        'upright',
        cfg.rig.customJoints,
        0,
        {
          ikEnabled: true,
          footLocking: true,
          bendyStrength: 0.65,
          lookAtStrength: 0.6,
          collision: { enabled: true, clothing: false, margin: 0.012 },
          animationCheck: { enabled: true, mode: 'isolate', regions: onlyArms },
        }
      );
      const t = measureRigIkTelemetry(rig);
      assert.ok(t.kneeLeftDeg < 0.5 && t.kneeRightDeg < 0.5, `${anim} isolate: unchecked knees moved`);
      assert.ok(Math.abs(t.spineTiltDeg) < 0.5, `${anim} isolate: unchecked spine moved`);
      assert.ok(Math.abs(t.headYawDeg) < 0.5, `${anim} isolate: unchecked head moved`);
      assert.ok(t.elbowLeftDeg <= 135 && t.elbowRightDeg <= 135, `${anim} isolate: elbow over-bent at t=${time}`);
      return t;
    };

    // Idle: relaxed arms (< 24° elbow bend)
    for (const time of [0, 0.8, 1.6, 2.4]) {
      const t = evalIsolated('idle', time);
      assert.ok(
        t.elbowLeftDeg < 24 && t.elbowRightDeg < 24,
        `Isolated idle elbows must stay relaxed (<24°), got L=${t.elbowLeftDeg}°, R=${t.elbowRightDeg}°`
      );
    }

    // Stretch: smooth spherical overhead raise (elbows stay extended < 55°, never 131°–142°!)
    for (let i = 0; i <= 12; i++) {
      const t = evalIsolated('stretch', (i / 12) * 3.4);
      assert.ok(
        t.elbowLeftDeg < 55 && t.elbowRightDeg < 55,
        `Isolated stretch elbows must follow spherical arc (<55°), got L=${t.elbowLeftDeg}°, R=${t.elbowRightDeg}°`
      );
    }

    // Punch combo: fists stay cleanly in front of torso/chin (no parent-reset neck stab!)
    const handL = new THREE.Vector3();
    const handR = new THREE.Vector3();
    for (let i = 0; i <= 12; i++) {
      evalIsolated('punch_combo', (i / 12) * 1.45);
      rig.handL.getWorldPosition(handL);
      rig.handR.getWorldPosition(handR);
      assert.ok(
        handL.z > 0.14 && handR.z > 0.14,
        `Isolated punch_combo fists must stay forward of torso (z>0.14), got Lz=${handL.z.toFixed(3)}, Rz=${handR.z.toFixed(3)}`
      );
    }

    // Walk: clear fore-aft pendulum arm swing
    let minWalkZ = Infinity;
    let maxWalkZ = -Infinity;
    for (let i = 0; i <= 12; i++) {
      evalIsolated('walk', (i / 12) * 1.12);
      rig.handL.getWorldPosition(handL);
      minWalkZ = Math.min(minWalkZ, handL.z);
      maxWalkZ = Math.max(maxWalkZ, handL.z);
    }
    assert.ok(
      maxWalkZ - minWalkZ > 0.12,
      `Isolated walk must show clear fore-aft arm swing (>0.12m), got ${(maxWalkZ - minWalkZ).toFixed(3)}m`
    );

    // Smoke test remaining dynamic clips
    for (const clip of ['run', 'wave', 'celebrate', 'dance_groove'] as const) {
      evalIsolated(clip, 0.45);
      evalIsolated(clip, 0.95);
    }
  });

  it('isolate mode on Walk locks unchecked regions to rest while keeping checked legs animated', () => {
    const { rig, metrics, cfg } = makeRig();

    evaluateRigPose(
      rig,
      metrics,
      'neutral',
      'walk',
      true,
      0.25,
      'upright',
      cfg.rig.customJoints,
      0,
      {
        gripLeft: 0,
        gripRight: 0,
        ikEnabled: true,
        footLocking: true,
        bendyStrength: 0.65,
        lookAtStrength: 0.6,
        collision: { enabled: false, clothing: false, margin: 0 },
        animationCheck: {
          enabled: true,
          mode: 'isolate',
          regions: {
            headNeck: false,
            torso: false,
            arms: false,
            hands: false,
            legs: true,
            feet: true,
          },
        },
      }
    );

    const t = measureRigIkTelemetry(rig);
    const armAt025 = rig.upperArmL.quaternion.clone();
    assert.ok(t.elbowLeftDeg < 0.5 && t.elbowRightDeg < 0.5, `Unchecked elbows must stay neutral, got L=${t.elbowLeftDeg}`);
    assert.ok(Math.max(t.kneeLeftDeg, t.kneeRightDeg) > 5, 'Checked legs must remain animated during walk');

    evaluateRigPose(
      rig,
      metrics,
      'neutral',
      'walk',
      true,
      0.65,
      'upright',
      cfg.rig.customJoints,
      0,
      {
        gripLeft: 0,
        gripRight: 0,
        ikEnabled: true,
        footLocking: true,
        bendyStrength: 0.65,
        lookAtStrength: 0.6,
        collision: { enabled: false, clothing: false, margin: 0 },
        animationCheck: {
          enabled: true,
          mode: 'isolate',
          regions: {
            headNeck: false,
            torso: false,
            arms: false,
            hands: false,
            legs: true,
            feet: true,
          },
        },
      }
    );
    assert.ok(
      rig.upperArmL.quaternion.angleTo(armAt025) < 1e-5,
      'Unchecked arm must stay frozen across walk frames in isolate mode'
    );
  });
});
