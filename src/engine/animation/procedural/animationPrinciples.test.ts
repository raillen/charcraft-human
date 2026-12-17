import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  easeInOutCubic,
  easeOutQuint,
  phaseLag,
  sampleJumpArcProfile,
  sampleLocomotionWeightCycle,
  samplePendulumArmArc,
  sampleStrikeEnvelope,
} from './animationPrinciples';

describe('12 Principles of Animation & Endless Reference Biomechanics', () => {
  it('phaseLag and easing functions stay bounded and monotonic', () => {
    assert.ok(Math.abs(phaseLag(0.05, 0.1) - 0.95) < 1e-9);
    assert.ok(Math.abs(phaseLag(0.95, -0.1) - 0.05) < 1e-9);
    assert.equal(easeInOutCubic(0), 0);
    assert.equal(easeInOutCubic(0.5), 0.5);
    assert.equal(easeInOutCubic(1), 1);
    assert.ok(easeOutQuint(0.25) > easeInOutCubic(0.25), 'whip easeOutQuint must accelerate faster than cubic');
  });

  it('sampleStrikeEnvelope exhibits Anticipation coil, explosive whip peak, and clean settle', () => {
    assert.equal(sampleStrikeEnvelope(0.01, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1), 0);
    assert.equal(sampleStrikeEnvelope(0.75, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1), 0);

    const antic = sampleStrikeEnvelope(0.14, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1);
    assert.ok(antic < -0.15, `expected clear negative anticipation recoil, got ${antic}`);

    const peak = sampleStrikeEnvelope(0.279, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1);
    assert.ok(peak > 0.95 && peak <= 1.001, `expected explosive peak near 1.0, got ${peak}`);

    const midWhip = sampleStrikeEnvelope(0.2, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1);
    assert.ok(midWhip > 0.4, `expected fast whip acceleration early in strike, got ${midWhip}`);

    const recoil = sampleStrikeEnvelope(0.44, 0.05, 0.15, 0.28, 0.5, 0.24, 0.1);
    assert.ok(recoil <= 0.02 && recoil >= -0.15, `expected subtle negative follow-through recoil, got ${recoil}`);
  });

  it('sampleLocomotionWeightCycle models 4-pose Contact/Down/Passing/Up and stance CoG shift', () => {
    const downPose = sampleLocomotionWeightCycle(0.11, false);
    const passingPose = sampleLocomotionWeightCycle(0.25, false);
    const upPose = sampleLocomotionWeightCycle(0.38, false);
    const rightStance = sampleLocomotionWeightCycle(0.75, false);

    assert.ok(
      downPose.verticalWave < -0.65,
      `Down impact pose (u=0.11) should be a CoG valley, got ${downPose.verticalWave.toFixed(3)}`
    );
    assert.ok(
      upPose.verticalWave > 0.65,
      `Up push-off pose (u=0.38) should be a CoG peak, got ${upPose.verticalWave.toFixed(3)}`
    );
    assert.ok(
      passingPose.lateralWeightShift > 0.75,
      `Left stance passing (u=0.25) must shift CoG toward +X left foot, got ${passingPose.lateralWeightShift.toFixed(3)}`
    );
    assert.ok(
      rightStance.lateralWeightShift < -0.75,
      `Right stance passing (u=0.75) must shift CoG toward -X right foot, got ${rightStance.lateralWeightShift.toFixed(3)}`
    );

    // Chest yaw counter-rotates pelvis with overlapping phase lag (not exact mirror at u=0)
    const contact = sampleLocomotionWeightCycle(0.0, false);
    assert.ok(contact.pelvicYaw < -0.9 && contact.chestYaw > 0.7);
    assert.ok(
      Math.abs(contact.chestYaw + contact.pelvicYaw) > 0.02,
      'expected overlapping phase lag between pelvicYaw and chestYaw'
    );
  });

  it('sampleJumpArcProfile executes 5 seamless phases with squash, stretch, and parabolic apex', () => {
    const antic = sampleJumpArcProfile(0.2);
    const takeoff = sampleJumpArcProfile(0.29);
    const apex = sampleJumpArcProfile(0.53);
    const land = sampleJumpArcProfile(0.8);
    const recov = sampleJumpArcProfile(0.99);

    assert.equal(antic.phase, 'anticipation');
    assert.ok(antic.hipDropSquash < -0.8, 'anticipation must crouch deeply');
    assert.ok(antic.armSwingZ < -0.6, 'arms must coil backward during anticipation');

    assert.equal(takeoff.phase, 'takeoff');
    assert.ok(takeoff.stretchFactor > 0.5, 'takeoff must stretch explosively');

    assert.equal(apex.phase, 'airborne');
    assert.ok(apex.airHeight > 0.9, `expected parabolic airborne apex > 0.9, got ${apex.airHeight}`);
    assert.ok(apex.kneeTuckL > apex.kneeTuckR, 'airborne legs should have athletic staggered tuck');

    assert.equal(land.phase, 'landing');
    assert.ok(land.hipDropSquash < -0.6, 'landing must cushion impact with squash');

    assert.equal(recov.phase, 'recovery');
    assert.ok(Math.abs(recov.hipDropSquash) < 0.05 && recov.airHeight === 0, 'recovery must settle cleanly to rest');
  });

  it('samplePendulumArmArc traces a bounded shoulder-centered arc with overlapping forearm bend', () => {
    const shY = 1.42;
    const shZ = 0.0;
    const armLen = 0.56;
    const baseHandX = 0.24;
    const fwd = samplePendulumArmArc(1, 0.85, 1, shY, shZ, armLen, baseHandX, 0.5, 0.96, 0.08, 0.03, 0.04, new THREE.Vector3());
    const back = samplePendulumArmArc(-1, -0.85, 1, shY, shZ, armLen, baseHandX, 0.5, 0.96, 0.08, 0.03, 0.04, new THREE.Vector3());

    assert.ok(fwd.z > back.z + 0.35, `expected clear fore-aft pendulum travel, got fwdZ=${fwd.z.toFixed(3)}, backZ=${back.z.toFixed(3)}`);
    assert.ok(fwd.x > 0.18 && back.x >= baseHandX - 1e-4, 'arm arc must stay safely clear of torso');

    const shPos = new THREE.Vector3(0.18, shY, shZ);
    assert.ok(fwd.distanceTo(shPos) <= armLen + 0.03, 'forward arc target must stay within anatomical arm reach');
    assert.ok(back.distanceTo(shPos) <= armLen + 0.03, 'backward arc target must stay within anatomical arm reach');
  });
});
