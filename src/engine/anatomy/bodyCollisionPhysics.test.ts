import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG, DEFAULT_CUSTOM_JOINTS } from '../../core/catalog';
import { computeBodyMetrics } from './bodyMetrics';
import {
  adaptIkTargetToBody,
  calibrateBodyColliders,
  closestPointsBetweenSegments,
  measureTorsoUpperLimbValidation,
  solveBodySelfCollisions,
  taperedCapsuleVsEllipsoid,
  taperedCapsuleVsTaperedCapsule,
  type CollisionContact,
} from './bodyCollisionPhysics';
import {
  createHumanoidRig,
  evaluateRigPose,
  resetRigToRestPose,
  updateRigProportions,
} from '../rigSystem';
import { PROCEDURAL_ANIMATION_CATALOG } from '../animation/procedural';

function makeTestRig(bodyPatch: Partial<typeof DEFAULT_CHARACTER_CONFIG.body> = {}) {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  Object.assign(config.body, bodyPatch);
  const metrics = computeBodyMetrics(config);
  const rig = createHumanoidRig();
  updateRigProportions(rig, metrics);
  for (const b of rig.allBones) {
    rig.restPositions.set(b, b.position.clone());
  }
  resetRigToRestPose(rig, metrics);
  rig.root.updateMatrixWorld(true);
  return { rig, metrics, config };
}

function makeContact(): CollisionContact {
  return {
    depth: 0,
    s: 0,
    t: 0,
    pointA: new THREE.Vector3(),
    pointB: new THREE.Vector3(),
    normal: new THREE.Vector3(),
  };
}

function assertAllFiniteUnitQuaternions(rig: ReturnType<typeof createHumanoidRig>, context: string) {
  for (const bone of rig.allBones) {
    const q = bone.quaternion;
    assert.ok(
      Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w),
      `${context}: non-finite quaternion on ${bone.name}`
    );
    const len = Math.hypot(q.x, q.y, q.z, q.w);
    assert.ok(Math.abs(len - 1) < 5e-3, `${context}: non-unit quaternion (${len}) on ${bone.name}`);
  }
}

test('closestPointsBetweenSegments handles skew, parallel, crossing, and degenerate segments', () => {
  const c1 = new THREE.Vector3();
  const c2 = new THREE.Vector3();

  // Skew perpendicular segments separated by 2 units along Z
  const skew = closestPointsBetweenSegments(
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, -1, 2),
    new THREE.Vector3(0, 1, 2),
    c1,
    c2
  );
  assert.ok(Math.abs(skew.distSq - 4) < 1e-6);
  assert.ok(Math.abs(skew.s - 0.5) < 1e-6);
  assert.ok(Math.abs(skew.t - 0.5) < 1e-6);
  assert.ok(c1.distanceTo(new THREE.Vector3(0, 0, 0)) < 1e-6);
  assert.ok(c2.distanceTo(new THREE.Vector3(0, 0, 2)) < 1e-6);

  // Parallel segments separated by 0.5 along X
  const par = closestPointsBetweenSegments(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 2, 0),
    new THREE.Vector3(0.5, 0.5, 0),
    new THREE.Vector3(0.5, 2.5, 0),
    c1,
    c2
  );
  assert.ok(Math.abs(Math.sqrt(par.distSq) - 0.5) < 1e-6);

  // Degenerate point vs point
  const deg = closestPointsBetweenSegments(
    new THREE.Vector3(1, 2, 3),
    new THREE.Vector3(1, 2, 3),
    new THREE.Vector3(1, 5, 3),
    new THREE.Vector3(1, 5, 3),
    c1,
    c2
  );
  assert.ok(Math.abs(Math.sqrt(deg.distSq) - 3) < 1e-6);
});

test('taperedCapsuleVsTaperedCapsule detects overlap and respects tapered cone radius', () => {
  const contact = makeContact();

  // Two vertical tapered capsules (wide at bottom r0=0.12, thin at top r1=0.04) separated by 0.16 along X
  const hit = taperedCapsuleVsTaperedCapsule(
    new THREE.Vector3(0.08, 0, 0),
    new THREE.Vector3(0.08, 1, 0),
    0.12,
    0.04,
    new THREE.Vector3(-0.08, 0, 0),
    new THREE.Vector3(-0.08, 1, 0),
    0.12,
    0.04,
    0,
    contact
  );
  assert.equal(hit, true, 'wide lower halves (0.12 + 0.12 = 0.24 > 0.16) must collide');
  assert.ok(contact.depth > 0.04, `expected meaningful penetration depth, got ${contact.depth}`);
  assert.ok(contact.normal.x > 0.9, `expected normal pointing +X (from B to A), got ${contact.normal.x}`);

  // Separated well beyond radius sum
  const miss = taperedCapsuleVsTaperedCapsule(
    new THREE.Vector3(0.5, 0, 0),
    new THREE.Vector3(0.5, 1, 0),
    0.12,
    0.04,
    new THREE.Vector3(-0.5, 0, 0),
    new THREE.Vector3(-0.5, 1, 0),
    0.12,
    0.04,
    0.01,
    contact
  );
  assert.equal(miss, false);
});

test('taperedCapsuleVsEllipsoid detects interior and grazing contacts accurately', () => {
  const contact = makeContact();
  const center = new THREE.Vector3(0, 1.0, 0);
  const radii = new THREE.Vector3(0.22, 0.28, 0.16);

  // Segment passing directly through the right side of the torso ellipsoid
  const hit = taperedCapsuleVsEllipsoid(
    new THREE.Vector3(0.14, 1.25, 0),
    new THREE.Vector3(0.10, 0.75, 0),
    0.05,
    0.04,
    center,
    radii,
    null,
    null,
    0.01,
    1,
    contact
  );
  assert.equal(hit, true);
  assert.ok(contact.depth > 0.08, `expected deep overlap, got ${contact.depth}`);
  assert.ok(contact.normal.x > 0.7, `expected outward +X normal, got ${contact.normal.toArray()}`);

  // Segment cleanly outside the ellipsoid
  const clear = taperedCapsuleVsEllipsoid(
    new THREE.Vector3(0.45, 1.25, 0),
    new THREE.Vector3(0.45, 0.75, 0),
    0.05,
    0.04,
    center,
    radii,
    null,
    null,
    0.01,
    1,
    contact
  );
  assert.equal(clear, false);
});

test('solveBodySelfCollisions pushes an arm forced into the torso cleanly outside', () => {
  const { rig, metrics } = makeTestRig();

  // Drive left arm inward directly through the chest/belly via custom joints
  const forcedJoints = structuredClone(DEFAULT_CUSTOM_JOINTS);
  forcedJoints.upperArmL = { x: -18, y: 0, z: -25 };
  forcedJoints.forearmL = { x: -75, y: 0, z: 0 };

  // Measure hand WITHOUT collision
  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', forcedJoints, 0, {
    collision: { enabled: false, clothing: true, margin: 0.012 },
  });
  const handNoCol = rig.handL.getWorldPosition(new THREE.Vector3());

  // Measure hand WITH collision enabled
  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', forcedJoints, 0, {
    collision: { enabled: true, clothing: true, margin: 0.012 },
  });
  const handWithCol = rig.handL.getWorldPosition(new THREE.Vector3());

  assertAllFiniteUnitQuaternions(rig, 'arm-vs-torso');
  const distFromCenterNoCol = Math.hypot(handNoCol.x, handNoCol.z);
  const distFromCenterWithCol = Math.hypot(handWithCol.x, handWithCol.z);
  assert.ok(
    distFromCenterWithCol > distFromCenterNoCol + 0.04,
    `expected arm pushed away from torso center (${distFromCenterNoCol.toFixed(3)} -> ${distFromCenterWithCol.toFixed(3)})`
  );
});

test('solveBodySelfCollisions prevents legs from crossing or interpenetrating each other', () => {
  const { rig, metrics } = makeTestRig();

  // Force both legs inward across the sagittal midline
  const crossedJoints = structuredClone(DEFAULT_CUSTOM_JOINTS);
  crossedJoints.thighL = { x: 0, y: 0, z: -26 };
  crossedJoints.thighR = { x: 0, y: 0, z: 26 };

  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', crossedJoints, 0, {
    collision: { enabled: true, clothing: false, margin: 0.01 },
  });

  assertAllFiniteUnitQuaternions(rig, 'leg-vs-leg');
  const kneeL = rig.shinL.getWorldPosition(new THREE.Vector3());
  const kneeR = rig.shinR.getWorldPosition(new THREE.Vector3());
  const footL = rig.footL.getWorldPosition(new THREE.Vector3());
  const footR = rig.footR.getWorldPosition(new THREE.Vector3());

  assert.ok(
    kneeL.x > kneeR.x + metrics.legRadius * 1.1,
    `left knee (x=${kneeL.x.toFixed(3)}) must stay separated on +X from right knee (x=${kneeR.x.toFixed(3)})`
  );
  assert.ok(
    footL.x > footR.x + metrics.legRadius * 0.6,
    `left foot (x=${footL.x.toFixed(3)}) must stay separated on +X from right foot (x=${footR.x.toFixed(3)})`
  );
});

test('solveBodySelfCollisions separates left and right arms when forced into each other', () => {
  const { rig, metrics } = makeTestRig();

  // Reach both arms forward and inward to the exact midline (arcsin(shoulderX/armLen) ≈ 20°) so hands overlap
  const clapJoints = structuredClone(DEFAULT_CUSTOM_JOINTS);
  clapJoints.upperArmL = { x: -85, y: 0, z: -20 };
  clapJoints.upperArmR = { x: -85, y: 0, z: 20 };

  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', clapJoints, 0, {
    collision: { enabled: false, clothing: false, margin: 0.01 },
  });
  const distNoCol = rig.handL
    .getWorldPosition(new THREE.Vector3())
    .distanceTo(rig.handR.getWorldPosition(new THREE.Vector3()));
  assert.ok(distNoCol < 0.06, `precondition: hands should deeply overlap before solver, got dist=${distNoCol.toFixed(3)}`);

  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', clapJoints, 0, {
    collision: { enabled: true, clothing: false, margin: 0.012 },
  });
  const distWithCol = rig.handL
    .getWorldPosition(new THREE.Vector3())
    .distanceTo(rig.handR.getWorldPosition(new THREE.Vector3()));

  assertAllFiniteUnitQuaternions(rig, 'arm-vs-arm');
  assert.ok(
    distWithCol > 0.095 && distWithCol > distNoCol + 0.04,
    `expected deeply colliding hands separated (${distNoCol.toFixed(3)} -> ${distWithCol.toFixed(3)})`
  );
});

test('solveBodySelfCollisions lifts hands/limbs above the ground plane when driven below y=0', () => {
  const { rig, metrics } = makeTestRig();

  // Drop hips very low so hanging arms reach below ground y=0
  rig.hips.position.y = 0.08;
  rig.upperArmL.rotation.set(0, 0, 0.05);
  rig.upperArmR.rotation.set(0, 0, -0.05);
  rig.root.updateMatrixWorld(true);

  const beforeY = rig.handL.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(beforeY < 0.02, `precondition: hand should start near/below ground, got ${beforeY.toFixed(3)}`);

  solveBodySelfCollisions(rig, metrics, { enabled: true, clothing: false, margin: 0.01, floorY: 0.02 });
  assertAllFiniteUnitQuaternions(rig, 'ground-plane');

  const afterY = rig.handL.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(afterY > beforeY + 0.02, `expected hand lifted above ground (${beforeY.toFixed(3)} -> ${afterY.toFixed(3)})`);
});

test('adaptIkTargetToBody projects an interior hand IK target cleanly outside the chest', () => {
  const { rig, metrics } = makeTestRig({ weight: 1.65, bodyFat: 0.85 });

  const chestPos = rig.chest.getWorldPosition(new THREE.Vector3());
  const target = new THREE.Vector3(0.05, chestPos.y, 0.04);
  const pole = new THREE.Vector3(0.3, chestPos.y - 0.15, -0.3);
  const beforeRadial = Math.hypot(target.x, target.z);

  adaptIkTargetToBody(rig, metrics, target, pole, 'arm', 1, 0.012, true);
  const afterRadial = Math.hypot(target.x, target.z);
  assert.ok(
    afterRadial > beforeRadial + 0.12 && afterRadial >= metrics.torsoDepth * 0.95,
    `expected hand IK target projected outside plus-size chest (before=${beforeRadial.toFixed(3)}, after=${afterRadial.toFixed(3)}, depth=${metrics.torsoDepth.toFixed(3)})`
  );
});

test('calibrateBodyColliders measures a synthetic skinned mesh and caches profile on rig', () => {
  const { rig, metrics } = makeTestRig();

  // Create a synthetic wide cylinder skinned to the chest bone (radius = 0.29m)
  const cyl = new THREE.CylinderGeometry(0.29, 0.29, 0.28, 24, 6);
  const chestPos = rig.chest.getWorldPosition(new THREE.Vector3());
  cyl.translate(chestPos.x, chestPos.y, chestPos.z);
  const count = cyl.attributes.position.count;
  const chestIdx = rig.skeleton.bones.indexOf(rig.chest);
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    skinIndices[i * 4] = chestIdx;
    skinWeights[i * 4] = 1;
  }
  cyl.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
  cyl.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
  const mesh = new THREE.SkinnedMesh(cyl, new THREE.MeshBasicMaterial());
  mesh.name = 'SyntheticBody';
  mesh.userData.moduleSlot = 'body';
  mesh.bind(rig.skeleton);
  rig.root.add(mesh);

  const profile = calibrateBodyColliders(rig, metrics, false);
  assert.ok(
    profile.core.chest.radii.x >= 0.25 && profile.core.chest.radii.x <= 0.34,
    `expected calibrated chest radius ~0.29m, got ${profile.core.chest.radii.x.toFixed(3)}m`
  );
  assert.equal(rig.root.userData.bodyColliderProfile, profile);
});

test('full-body collision solver stays finite, stable, and foot-locked across all 15 procedural clips and extreme body morphs', () => {
  const profiles = [
    { name: 'plus-size', weight: 1.75, bodyFat: 0.9, musculature: 0.25, height: 1.02 },
    { name: 'bodybuilder', weight: 1.45, bodyFat: 0.15, musculature: 1.0, height: 1.1 },
    { name: 'compact', weight: 0.72, bodyFat: 0.2, musculature: 0.3, height: 0.84 },
  ] as const;

  for (const p of profiles) {
    const { rig, metrics } = makeTestRig({
      weight: p.weight,
      bodyFat: p.bodyFat,
      musculature: p.musculature,
      height: p.height,
    });

    for (const clip of PROCEDURAL_ANIMATION_CATALOG) {
      for (const frac of [0, 0.25, 0.5, 0.75]) {
        evaluateRigPose(
          rig,
          metrics,
          'neutral',
          clip.id,
          true,
          clip.duration * frac,
          'upright',
          DEFAULT_CUSTOM_JOINTS,
          0,
          {
            ikEnabled: true,
            footLocking: true,
            bendyStrength: 0.65,
            lookAtStrength: 0.6,
            collision: { enabled: true, clothing: true, margin: 0.012 },
          }
        );
        assertAllFiniteUnitQuaternions(rig, `${p.name}/${clip.id}@${frac}`);
        if (p.name === 'plus-size' && clip.id === 'idle') {
          const footL = rig.footL.getWorldPosition(new THREE.Vector3());
          const footR = rig.footR.getWorldPosition(new THREE.Vector3());
          assert.ok(
            footL.y < 0.25 && footR.y < 0.25,
            `plus-size idle feet must stay grounded without leg kick (footL.y=${footL.y.toFixed(3)}, footR.y=${footR.y.toFixed(3)})`
          );
          assert.ok(
            footL.x > footR.x && footL.x - footR.x < metrics.hipW * 1.45,
            `plus-size idle legs must stay in natural stance without splits (spread=${(footL.x - footR.x).toFixed(3)})`
          );
        }
      }
    }
  }
});

test('measureTorsoUpperLimbValidation reports clear neutral stance, detects forced torso clipping, and tracks XPBD resolution', () => {
  const { rig, metrics } = makeTestRig();

  // 1. Neutral standing rest pose must be cleanly clear with valid overlay geometry
  evaluateRigPose(rig, metrics, 'neutral', 'idle', true, 0, 'upright', DEFAULT_CUSTOM_JOINTS, 0, {
    ikEnabled: true,
    collision: { enabled: true, clothing: true, margin: 0.012 },
  });
  const clearSnap = measureTorsoUpperLimbValidation(rig, metrics, true, 0.012);
  assert.equal(clearSnap.telemetry.overallStatus, 'clear');
  assert.ok(
    clearSnap.telemetry.minClearanceMm > 10,
    `expected clear standing clearance > 10mm, got ${clearSnap.telemetry.minClearanceMm}mm`
  );
  assert.equal(clearSnap.overlay.torsoEllipsoids.length, 3, 'overlay must expose pelvis, waist, and chest ellipsoids');
  assert.equal(clearSnap.overlay.armCapsules.length, 6, 'overlay must expose 6 upper-limb capsules (3 per arm)');
  assert.equal(clearSnap.overlay.witnesses.length, 2, 'overlay must expose L and R closest-point witness lines');

  // 2. Drive left arm directly into the chest with collision disabled -> must flag contact
  const clipJoints = structuredClone(DEFAULT_CUSTOM_JOINTS);
  clipJoints.upperArmL = { x: -20, y: 0, z: -26 };
  clipJoints.forearmL = { x: -78, y: 0, z: 0 };

  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', clipJoints, 0, {
    collision: { enabled: false, clothing: true, margin: 0.012 },
  });
  const beforeSnap = measureTorsoUpperLimbValidation(rig, metrics, true, 0.012);
  assert.equal(
    beforeSnap.telemetry.left.status,
    'contact',
    `expected left arm flagged as contact before solver, got ${beforeSnap.telemetry.left.status} (${beforeSnap.telemetry.left.clearanceMm}mm)`
  );
  assert.ok(beforeSnap.telemetry.left.clearanceMm <= 2);

  // 3. Re-evaluate with XPBD collision enabled -> clearance must improve markedly & report active corrections
  evaluateRigPose(rig, metrics, 'custom', 'none', false, 0, 'upright', clipJoints, 0, {
    collision: { enabled: true, clothing: true, margin: 0.012 },
  });
  const afterSnap = measureTorsoUpperLimbValidation(rig, metrics, true, 0.012);
  assert.ok(
    afterSnap.telemetry.left.clearanceMm > beforeSnap.telemetry.left.clearanceMm + 15,
    `expected XPBD solver to push left arm clear (${beforeSnap.telemetry.left.clearanceMm}mm -> ${afterSnap.telemetry.left.clearanceMm}mm)`
  );
  assert.ok(
    afterSnap.telemetry.left.correctedContacts > 0 && afterSnap.telemetry.activeCorrections > 0,
    `expected active torso-arm XPBD corrections > 0, got left=${afterSnap.telemetry.left.correctedContacts}, total=${afterSnap.telemetry.activeCorrections}`
  );
});

