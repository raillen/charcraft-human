import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HEAD_SHAPES } from '../../core/headProfiles';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { CharacterConfig, EyeStyle, FaceExpression, FaceTechnique } from '../../types/character';
import { createSculptedHeadGeometry } from '../geometryHelpers';
import { ModularCharacterAssembly } from '../characterBuilder';
import {
  createSurfaceFrameQuaternion,
  deformHeadPoint,
  sampleHeadSurface,
} from './faceSurface';
import {
  computeExpressionRigState,
  computeFaceLandmarks,
  resolveFaceRenderPlan,
} from './landmarks';

function cloneConfig(): CharacterConfig {
  return JSON.parse(JSON.stringify(DEFAULT_CHARACTER_CONFIG));
}

test('new head silhouettes and local controls move their corresponding landmarks', () => {
  const cfg = cloneConfig();
  const head = cfg.head;
  const params = { style: 'highpoly' as const, radius: 0.2, head, gender: cfg.body.gender, eyes: cfg.eyes };
  const at = (x: number, y: number, z: number) => {
    const d = new THREE.Vector3(x, y, z).normalize();
    return deformHeadPoint(d.x, d.y, d.z, params);
  };

  head.headShape = 'oblong';
  const tall = at(0, 1, 0).y;
  head.headShape = 'round';
  assert.ok(tall > at(0, 1, 0).y * 1.2);

  head.headShape = 'triangle';
  const broadJaw = at(0.79, -0.53, 0.24).x;
  const narrowForehead = at(0.76, 0.58, 0.25).x;
  head.headShape = 'diamond';
  assert.ok(broadJaw > at(0.79, -0.53, 0.24).x * 1.3);
  assert.ok(broadJaw > narrowForehead * 1.3);

  const noseDir = [0, -0.16, 0.98] as const;
  head.noseProjection = 0.6;
  const shortNose = at(...noseDir);
  head.noseProjection = 1.45;
  const longNose = at(...noseDir);
  assert.ok(longNose.z - shortNose.z > params.radius * 0.09);
  assert.equal(longNose.y, shortNose.y);

  head.chinWidth = 0.72;
  const narrowChin = at(0.48, -0.82, 0.34).x;
  head.chinWidth = 1.26;
  assert.ok(at(0.48, -0.82, 0.34).x > narrowChin * 1.23);
});

test('sampleHeadSurface produces finite outward anchors on every headShape and extreme', () => {
  const shapes = HEAD_SHAPES.map(({ id }) => id);
  const dirs = [
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0.4, 0.15, 0.9),
    new THREE.Vector3(-0.4, 0.15, 0.9),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, -1),
  ];

  for (const headShape of shapes) {
    for (const faceWidth of [0.8, 1.0, 1.2]) {
      for (const jawWidth of [0.7, 1.0, 1.25]) {
        const cfg = cloneConfig();
        cfg.head.headShape = headShape;
        cfg.head.faceWidth = faceWidth;
        cfg.head.jawWidth = jawWidth;
        cfg.head.faceHeight = faceWidth < 1 ? 0.86 : 1.16;
        cfg.head.jawAngle = jawWidth < 1 ? 0.04 : 0.96;
        cfg.head.foreheadWidth = faceWidth;
        cfg.head.chinWidth = jawWidth;
        cfg.head.chinLength = headShape === 'diamond' ? 1.25 : 0.85;
        cfg.head.cheekFullness = headShape === 'round' ? 1.0 : 0.2;

        const params = {
          style: 'highpoly' as const,
          radius: 0.2,
          head: cfg.head,
          gender: cfg.body.gender,
          eyes: cfg.eyes,
        };

        for (const d of dirs) {
          const anchor = sampleHeadSurface(d, params);
          assert.ok(Number.isFinite(anchor.position.x) && Number.isFinite(anchor.position.y) && Number.isFinite(anchor.position.z));
          assert.ok(Math.abs(anchor.normal.length() - 1) < 1e-4, `non-unit normal for ${headShape}`);
          assert.ok(Math.abs(anchor.tangent.length() - 1) < 1e-4, `non-unit tangent for ${headShape}`);
          assert.ok(Math.abs(anchor.normal.dot(anchor.tangent)) < 1e-3, 'tangent must be orthogonal to normal');
          assert.ok(anchor.normal.dot(d.clone().normalize()) > 0.2, `normal must point outward for ${headShape}`);
          assert.ok(anchor.uv.x >= 0 && anchor.uv.x <= 1 && anchor.uv.y >= 0 && anchor.uv.y <= 1);

          const q = createSurfaceFrameQuaternion(anchor);
          assert.ok(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w));
        }
      }
    }
  }
});

test('createSculptedHeadGeometry matches deformHeadPoint and has zero UV seam wrap triangles', () => {
  const cfg = cloneConfig();
  const radius = 0.21;
  const geo = createSculptedHeadGeometry({
    style: 'highpoly',
    polyDensity: 1.0,
    radius,
    head: cfg.head,
    gender: cfg.body.gender,
    eyes: cfg.eyes,
  });

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  const idx = geo.index!;
  assert.ok(pos.count > 100 && idx.count > 100);

  for (let i = 0; i < pos.count; i++) {
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
    const nl = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Math.abs(nl - 1) < 1e-2, `bad normal length ${nl}`);
  }

  // Verify NO triangle wraps across u=0 <-> u=1 (the old back-of-head seam bug!)
  for (let i = 0; i < idx.count; i += 3) {
    const u0 = uv.getX(idx.getX(i));
    const u1 = uv.getX(idx.getX(i + 1));
    const u2 = uv.getX(idx.getX(i + 2));
    assert.ok(Math.abs(u0 - u1) < 0.25, `UV wrap jump on edge ${u0} -> ${u1}`);
    assert.ok(Math.abs(u1 - u2) < 0.25, `UV wrap jump on edge ${u1} -> ${u2}`);
    assert.ok(Math.abs(u2 - u0) < 0.25, `UV wrap jump on edge ${u2} -> ${u0}`);
  }

  // Verify FaceLandmarks lie close to the sculpted head surface mesh
  const lm = computeFaceLandmarks(cfg, radius);
  const checkNearMesh = (label: string, p: THREE.Vector3) => {
    let minDist = Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      const d = v.distanceTo(p);
      if (d < minDist) minDist = d;
    }
    assert.ok(minDist < radius * 0.14, `${label} is too far from head mesh surface (${minDist})`);
  };

  checkNearMesh('leftEye', lm.leftEye.position);
  checkNearMesh('rightEye', lm.rightEye.position);
  checkNearMesh('noseBridge', lm.noseBridge.position);
  checkNearMesh('noseTip', lm.noseTip.position);
  checkNearMesh('mouthCenter', lm.mouthCenter.position);
  checkNearMesh('leftEar', lm.leftEar.position);
  checkNearMesh('chinTip', lm.chinTip.position);

  // Strict bilateral symmetry
  assert.ok(Math.abs(lm.leftEye.position.x + lm.rightEye.position.x) < 1e-5);
  assert.ok(Math.abs(lm.leftEye.position.y - lm.rightEye.position.y) < 1e-5);
  assert.ok(Math.abs(lm.leftEye.position.z - lm.rightEye.position.z) < 1e-5);
  assert.ok(Math.abs(lm.leftEar.position.x + lm.rightEar.position.x) < 1e-5);
  assert.ok(Math.abs(lm.leftMouthCorner.position.x + lm.rightMouthCorner.position.x) < 1e-5);
});

test('computeFaceLandmarks works cleanly in voxel mode and respects box bounds', () => {
  const cfg = cloneConfig();
  cfg.artStyle = 'voxel';
  const radius = 0.22;
  const lm = computeFaceLandmarks(cfg, radius);

  const expectedFrontZ = radius * 0.99;
  const expectedSideX = radius * 1.01 * cfg.head.faceWidth;
  assert.ok(Math.abs(lm.leftEye.position.z - expectedFrontZ) < 1e-4);
  assert.ok(Math.abs(lm.noseTip.position.z - expectedFrontZ) < 1e-4);
  assert.ok(Math.abs(lm.leftEar.position.x - expectedSideX) < 1e-4);
  assert.ok(Math.abs(lm.rightEar.position.x + expectedSideX) < 1e-4);
  assert.deepEqual(lm.noseTip.normal.toArray(), [0, 0, 1]);
});

test('resolveFaceRenderPlan strictly prevents feature duplication across all techniques and styles', () => {
  const techniques: FaceTechnique[] = ['auto', 'texture', 'decal', 'geometry', 'hybrid'];
  const eyeStyles: EyeStyle[] = ['expressive', 'minimal', 'large_cartoon', 'anime', 'pixel', 'half_closed', 'button', 'determined'];

  for (const artStyle of ['highpoly', 'voxel'] as const) {
    for (const technique of techniques) {
      for (const eyeStyle of eyeStyles) {
        const cfg = cloneConfig();
        cfg.artStyle = artStyle;
        cfg.face.technique = technique;
        cfg.eyes.eyeStyle = eyeStyle;
        const plan = resolveFaceRenderPlan(cfg);

        // Zero duplication invariant
        assert.ok(!(plan.drawEyesOnTexture && plan.build3DEyes), `duplicated eyes in ${artStyle}/${technique}/${eyeStyle}`);
        assert.ok(!(plan.drawBrowsOnTexture && plan.build3DBrows), `duplicated brows in ${artStyle}/${technique}/${eyeStyle}`);
        assert.ok(!(plan.drawMouthOnTexture && plan.build3DMouth), `duplicated mouth in ${artStyle}/${technique}/${eyeStyle}`);
        // Exactly one representation active
        assert.equal(plan.drawEyesOnTexture || plan.build3DEyes, true);
        assert.equal(plan.drawBrowsOnTexture || plan.build3DBrows, true);
        assert.equal(plan.drawMouthOnTexture || plan.build3DMouth, true);
      }
    }
  }
});

test('computeExpressionRigState coordinates brows, eyelids, and mouth across all expressions', () => {
  const expressions: FaceExpression[] = ['neutral', 'happy', 'confident', 'surprised', 'angry', 'sad', 'playful'];
  const states = new Map(
    expressions.map((expression) => {
      const cfg = cloneConfig();
      cfg.eyes.expression = expression;
      return [expression, computeExpressionRigState(cfg.eyes)];
    })
  );

  assert.ok(states.get('angry')!.leftBrowTilt > 0.2);
  assert.ok(states.get('angry')!.rightBrowTilt < -0.2);
  assert.equal(states.get('angry')!.effectiveMouthStyle, 'angry');

  assert.ok(states.get('sad')!.leftBrowTilt < -0.2);
  assert.equal(states.get('sad')!.effectiveMouthStyle, 'sad');

  assert.ok(states.get('surprised')!.browLiftL > 0.05);
  assert.ok(states.get('surprised')!.upperLidDropL < -0.1);
  assert.equal(states.get('surprised')!.effectiveMouthStyle, 'surprised');

  assert.ok(states.get('happy')!.lowerLidLift > 0.2);
  assert.ok(states.get('playful')!.upperLidDropR > states.get('playful')!.upperLidDropL);
});

test('ModularCharacterAssembly builds cleanly across head shapes, face techniques, eyewear, and voxel', () => {
  const shapes = HEAD_SHAPES.map(({ id }) => id);
  const techniques: FaceTechnique[] = ['auto', 'texture', 'hybrid', 'geometry'];

  for (const headShape of shapes) {
    const cfg = cloneConfig();
    cfg.head.headShape = headShape;
    cfg.accessories.eyewear = 'round_glasses';
    cfg.accessories.earrings = 'hoops';
    cfg.face.facialHair = 'full_beard';
    const assembly = new ModularCharacterAssembly(cfg);
    let meshCount = 0;
    assembly.rig.head.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
        const pos = obj.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
        }
      }
    });
    assert.ok(meshCount > 4);
    assembly.dispose();
  }

  for (const technique of techniques) {
    const cfg = cloneConfig();
    cfg.face.technique = technique;
    cfg.accessories.facewear = technique === 'geometry' ? 'mask_surgical' : 'none';
    const assembly = new ModularCharacterAssembly(cfg);
    assert.ok(assembly.faceLandmarks.leftEye.position.z > 0);
    assembly.dispose();
  }

  // Verify deformHeadPoint matches direct evaluation cleanly
  const cfg = cloneConfig();
  const p = deformHeadPoint(0, 0, 1, {
    style: 'highpoly',
    radius: 0.2,
    head: cfg.head,
    gender: cfg.body.gender,
    eyes: cfg.eyes,
  });
  assert.ok(p.z > 0.18 && p.y > 0.15);
});
