import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../../core/catalog';
import { computeBodyMetrics } from '../../anatomy/bodyMetrics';
import {
  buildExportAnimationClips,
  createHumanoidRig,
  evaluateRigPose,
  resetRigToRestPose,
  updateRigProportions,
} from '../../rigSystem';
import { updateRigTwist } from '../../rigTwist';
import { measureTorsoUpperLimbValidation } from '../../anatomy/bodyCollisionPhysics';
import {
  PROCEDURAL_ANIMATION_CATALOG,
  computeAnatomicalLegPole,
  createBendySpineInput,
  evaluateProceduralAnimation,
  extractRigRestMetrics,
  isValidAnimationId,
  sampleBendySpineAngles,
  softClampDistance,
  solveTwoBoneIK,
} from './index';

function makeTestRig(bodyPatch: Partial<typeof DEFAULT_CHARACTER_CONFIG.body> = {}) {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  Object.assign(cfg.body, bodyPatch);
  const metrics = computeBodyMetrics(cfg);
  const rig = createHumanoidRig();
  updateRigProportions(rig, metrics);
  for (const b of rig.allBones) {
    rig.restPositions.set(b, b.position.clone());
  }
  resetRigToRestPose(rig, metrics);
  return { rig, metrics, cfg };
}

function assertFiniteUnitRig(rig: ReturnType<typeof createHumanoidRig>, context: string) {
  for (const bone of [...rig.allBones, ...rig.twist.map((t) => t.bone)]) {
    const p = bone.position;
    const q = bone.quaternion;
    assert.ok(
      Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
      `Non-finite position on ${bone.name} (${context})`
    );
    assert.ok(
      Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w),
      `Non-finite quaternion on ${bone.name} (${context})`
    );
    const len = q.length();
    assert.ok(Math.abs(len - 1) < 1e-3, `Non-unit quaternion (${len}) on ${bone.name} (${context})`);
  }
}

describe('Procedural IK & Bendy Bones math', () => {
  it('softClampDistance is exact below soft threshold, monotonic, and strictly bounded', () => {
    const l1 = 0.5;
    const l2 = 0.5;
    const maxDist = l1 + l2;
    const softRatio = 0.94;
    assert.equal(softClampDistance(0.5, l1, l2, softRatio), 0.5);
    assert.equal(softClampDistance(0.94, l1, l2, softRatio), 0.94);

    let prev = 0.94;
    for (const d of [0.95, 0.98, 1.0, 1.2, 2.5, 10]) {
      const clamped = softClampDistance(d, l1, l2, softRatio);
      assert.ok(Number.isFinite(clamped), `clamped(${d}) must be finite`);
      assert.ok(clamped >= prev - 1e-9, `monotonicity broken at ${d}: ${clamped} < ${prev}`);
      assert.ok(clamped < maxDist, `soft clamp must stay below maxDist at ${d}: ${clamped}`);
      prev = clamped;
    }
    assert.ok(softClampDistance(-1, l1, l2, softRatio) >= 0);
  });

  it('solveTwoBoneIK reaches in-range targets accurately and bends knee forward / elbow backward', () => {
    const { rig } = makeTestRig();
    const rest = extractRigRestMetrics(rig);

    // Leg IK: place foot slightly forward and lifted so knee must bend forward (+Z).
    const hipWorld = new THREE.Vector3();
    rig.thighL.getWorldPosition(hipWorld);
    const legTarget = new THREE.Vector3(hipWorld.x, hipWorld.y - rest.legLength * 0.78, hipWorld.z + 0.14);
    const legPole = new THREE.Vector3(hipWorld.x, hipWorld.y - rest.thighLen * 0.5, hipWorld.z + 1.0);

    solveTwoBoneIK(rig.thighL, rig.shinL, rig.footL, legTarget, legPole, {
      poleSign: 1,
      weight: 1,
      softRatio: 0.96,
    });
    rig.root.updateMatrixWorld(true);

    const footWorld = new THREE.Vector3();
    const kneeWorld = new THREE.Vector3();
    rig.footL.getWorldPosition(footWorld);
    rig.shinL.getWorldPosition(kneeWorld);

    const legErr = footWorld.distanceTo(legTarget);
    assert.ok(legErr < 2e-3, `Leg IK error too large: ${legErr}`);
    assert.ok(kneeWorld.z > hipWorld.z + 0.04, `Knee should bend forward (+Z), got kneeZ=${kneeWorld.z} vs hipZ=${hipWorld.z}`);

    // Arm IK: place hand forward in front of chest so elbow must bend backward (-Z).
    const shoulderWorld = new THREE.Vector3();
    rig.upperArmR.getWorldPosition(shoulderWorld);
    const handTarget = new THREE.Vector3(shoulderWorld.x - 0.05, shoulderWorld.y - rest.armLength * 0.35, shoulderWorld.z + rest.armLength * 0.52);
    const armPole = new THREE.Vector3(shoulderWorld.x - 0.3, shoulderWorld.y - 0.2, shoulderWorld.z - 1.0);

    solveTwoBoneIK(rig.upperArmR, rig.forearmR, rig.handR, handTarget, armPole, {
      poleSign: -1,
      weight: 1,
      softRatio: 0.96,
    });
    rig.root.updateMatrixWorld(true);

    const handWorld = new THREE.Vector3();
    const elbowWorld = new THREE.Vector3();
    rig.handR.getWorldPosition(handWorld);
    rig.forearmR.getWorldPosition(elbowWorld);

    const armErr = handWorld.distanceTo(handTarget);
    assert.ok(armErr < 2e-3, `Arm IK error too large: ${armErr}`);
    assert.ok(
      elbowWorld.z < (shoulderWorld.z + handTarget.z) * 0.5,
      `Elbow should bend backward (-Z), got elbowZ=${elbowWorld.z}`
    );

    // Over-reach test: target 3m away should never explode or exceed limb length.
    const farTarget = new THREE.Vector3(hipWorld.x, hipWorld.y - 3.0, hipWorld.z + 2.0);
    solveTwoBoneIK(rig.thighR, rig.shinR, rig.footR, farTarget, legPole, { poleSign: 1 });
    rig.root.updateMatrixWorld(true);
    const farFoot = new THREE.Vector3();
    const hipR = new THREE.Vector3();
    rig.thighR.getWorldPosition(hipR);
    rig.footR.getWorldPosition(farFoot);
    assert.ok(farFoot.distanceTo(hipR) <= rest.legLength + 1e-3, 'Over-reach foot exceeded leg length');
    assertFiniteUnitRig(rig, 'solveTwoBoneIK');
  });

  it('sampleBendySpineAngles distributes organic curvature and scales with bendyStrength', () => {
    const inputLow = createBendySpineInput('upright', 0);
    inputLow.chestPitch = 0.25;
    inputLow.waveAmpPitch = 0.1;
    inputLow.wavePhase = 0.8;

    const inputHigh = { ...inputLow, bendyStrength: 1.0 };

    const low = sampleBendySpineAngles(inputLow);
    const high = sampleBendySpineAngles(inputHigh);

    assert.ok(Number.isFinite(low.spine[0]) && Number.isFinite(high.spine[0]));
    assert.notEqual(
      Math.abs(high.spine[0] - low.spine[0]) + Math.abs(high.chest[0] - low.chest[0]),
      0,
      'bendyStrength should modulate traveling wave and Hermite curvature'
    );
  });
});

describe('Procedural IK Animation Catalog (all 15 clips)', () => {
  it('validates all catalog IDs and evaluates every clip without NaN across body proportions', () => {
    assert.equal(PROCEDURAL_ANIMATION_CATALOG.length, 15);
    assert.ok(isValidAnimationId('none'));
    assert.ok(!isValidAnimationId('nonexistent_clip'));

    const bodyProfiles = [
      { label: 'default', patch: {} },
      { label: 'compact', patch: { height: 1.15, legLength: 0.78, shoulders: 0.82 } },
      { label: 'tall_wide', patch: { height: 2.05, hips: 1.45, shoulders: 1.38, armLength: 1.18 } },
    ];

    for (const profile of bodyProfiles) {
      const { rig, metrics } = makeTestRig(profile.patch);
      for (const clip of PROCEDURAL_ANIMATION_CATALOG) {
        assert.ok(isValidAnimationId(clip.id));
        for (const frac of [0, 0.2, 0.5, 0.78, 1.0]) {
          const t = frac * clip.duration;
          const grip = evaluateProceduralAnimation(rig, metrics, clip.id, t, 'upright', 0.08, {
            ikEnabled: true,
            footLocking: true,
            bendyStrength: 0.75,
            lookAtStrength: 0.65,
          });
          assert.ok(Array.isArray(grip) && grip.length === 2, `Missing grip on ${clip.id}`);
          updateRigTwist(rig, false, 0.75);
          assertFiniteUnitRig(rig, `${profile.label}/${clip.id}@${frac}`);
        }

        // Also test FK comparison mode (ikEnabled: false).
        evaluateProceduralAnimation(rig, metrics, clip.id, clip.duration * 0.35, 'relaxed', 0, {
          ikEnabled: false,
          footLocking: false,
          bendyStrength: 0.5,
          lookAtStrength: 0.5,
        });
        assertFiniteUnitRig(rig, `${profile.label}/${clip.id}/FK`);
      }
    }
  });

  it('keeps stance feet locked at or above rest ankle height when Foot Locking is enabled', () => {
    const { rig, metrics } = makeTestRig();
    const rest = extractRigRestMetrics(rig);
    const footLPos = new THREE.Vector3();
    const footRPos = new THREE.Vector3();

    const groundedClips = ['idle', 'walk', 'crouch_idle', 'combat_idle', 'look_around'] as const;
    for (const animId of groundedClips) {
      for (let i = 0; i < 12; i++) {
        const t = i * 0.14;
        evaluateProceduralAnimation(rig, metrics, animId, t, 'upright', 0, {
          ikEnabled: true,
          footLocking: true,
          bendyStrength: 0.65,
          lookAtStrength: 0.6,
        });
        rig.footL.getWorldPosition(footLPos);
        rig.footR.getWorldPosition(footRPos);
        assert.ok(
          footLPos.y >= rest.ankleRestY - 0.015,
          `Left foot sank below floor in ${animId}@${t.toFixed(2)}s: ${footLPos.y.toFixed(4)} < ${rest.ankleRestY.toFixed(4)}`
        );
        assert.ok(
          footRPos.y >= rest.ankleRestY - 0.015,
          `Right foot sank below floor in ${animId}@${t.toFixed(2)}s: ${footRPos.y.toFixed(4)} < ${rest.ankleRestY.toFixed(4)}`
        );
      }
    }
  });

  it('updateRigTwist adds subtle Ribbon arc cushion when bendyStrength > 0 on flexed limbs', () => {
    const { rig, metrics } = makeTestRig();
    evaluateRigPose(rig, metrics, 'neutral', 'punch_combo', true, 0.35, 'upright', DEFAULT_CHARACTER_CONFIG.rig.customJoints, 0, {
      ikEnabled: true,
      bendyStrength: 0,
    });
    const elbowRoll = rig.twist.find((t) => t.bone.name === 'ElbowRoll_L')!.bone;
    const qZero = elbowRoll.quaternion.clone();

    evaluateRigPose(rig, metrics, 'neutral', 'punch_combo', true, 0.35, 'upright', DEFAULT_CHARACTER_CONFIG.rig.customJoints, 0, {
      ikEnabled: true,
      bendyStrength: 1,
    });
    const qFull = elbowRoll.quaternion.clone();
    assert.ok(Number.isFinite(qFull.w) && Math.abs(qFull.length() - 1) < 1e-4);
    assert.ok(qZero.angleTo(qFull) > 1e-4, 'Ribbon cushion should visibly modulate ElbowRoll when flexed');
  });

  it('buildExportAnimationClips bakes Idle, Walk, Run, Grip, and active custom procedural clip cleanly', () => {
    const { rig, metrics } = makeTestRig();
    const clips = buildExportAnimationClips(
      rig,
      metrics,
      {
        ikEnabled: true,
        footLocking: true,
        bendyStrength: 0.65,
        lookAtStrength: 0.6,
        activeAnimation: 'punch_combo',
      },
      'upright',
      0
    );

    const names = clips.map((c) => c.name);
    assert.deepEqual(names, ['Idle', 'Walk', 'Run', 'PunchCombo', 'Grip']);

    for (const clip of clips) {
      assert.ok(clip.duration > 0.2, `Clip ${clip.name} must have positive duration`);
      assert.ok(clip.tracks.length > 10, `Clip ${clip.name} should contain bone tracks`);
      for (const track of clip.tracks) {
        for (let i = 0; i < track.values.length; i++) {
          assert.ok(Number.isFinite(track.values[i]), `Non-finite keyframe in ${clip.name}/${track.name}`);
        }
      }
    }
  });

  it('computeAnatomicalLegPole points forward and anatomically outward across stance, crouch, and high kick', () => {
    const hipL = new THREE.Vector3(0.11, 0.94, 0);
    const legLen = 0.86;
    const targets = [
      { label: 'stance', pos: new THREE.Vector3(0.12, 0.08, 0.02), yaw: 0.08 },
      { label: 'crouch', pos: new THREE.Vector3(0.15, 0.28, 0.12), yaw: 0.18 },
      { label: 'high_kick', pos: new THREE.Vector3(0.08, 0.92, 0.72), yaw: 0.05 },
    ];
    for (const t of targets) {
      const pole = computeAnatomicalLegPole(hipL, t.pos, 1, legLen, t.yaw, new THREE.Vector3(), 0.12);
      assert.ok(Number.isFinite(pole.x) && Number.isFinite(pole.y) && Number.isFinite(pole.z));
      assert.ok(pole.z > hipL.z + 0.1, `${t.label}: left knee pole must stay forward (+Z), got z=${pole.z.toFixed(3)}`);
      assert.ok(pole.x >= hipL.x - 0.02, `${t.label}: left knee pole must not cave inward (valgus), got x=${pole.x.toFixed(3)}`);
    }
  });

  it('updateRigTwist saturates extreme limb twist smoothly without branch-cut flips', () => {
    const { rig } = makeTestRig();
    // Drive forearm close to ±180° twist; smooth tanh saturation must keep twist helper finite and bounded
    rig.forearmL.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.94);
    rig.upperArmL.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.92);
    updateRigTwist(rig, false, 0.8);

    for (const helper of rig.twist) {
      const q = helper.bone.quaternion;
      assert.ok(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w));
      const angle = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(q.w), 0, 1));
      assert.ok(
        angle < 1.55,
        `Twist helper ${helper.bone.name} exceeded smooth anatomical saturation bound: ${angle.toFixed(3)} rad`
      );
    }
  });

  it('keeps torso-arm collision validation clear of deep clipping across all 15 optimized clips', () => {
    const { rig, metrics } = makeTestRig();
    for (const clip of PROCEDURAL_ANIMATION_CATALOG) {
      for (let i = 0; i < 8; i++) {
        const t = (clip.duration * i) / 8;
        evaluateRigPose(
          rig,
          metrics,
          'neutral',
          clip.id,
          true,
          t,
          'upright',
          DEFAULT_CHARACTER_CONFIG.rig.customJoints,
          0,
          {
            ikEnabled: true,
            footLocking: true,
            bendyStrength: 0.7,
            lookAtStrength: 0.65,
            collision: { enabled: true, clothing: true, margin: 0.012 },
          }
        );
        const snap = measureTorsoUpperLimbValidation(rig, metrics, true, 0.012);
        assert.ok(
          snap.telemetry.minClearanceMm >= -2.5,
          `${clip.id}@${t.toFixed(2)}s had deep torso-arm clipping (${snap.telemetry.minClearanceMm}mm, L=${snap.telemetry.left.closestSegment}/${snap.telemetry.left.closestTorsoZone}, R=${snap.telemetry.right.closestSegment}/${snap.telemetry.right.closestTorsoZone})`
        );
      }
    }
  });
});

