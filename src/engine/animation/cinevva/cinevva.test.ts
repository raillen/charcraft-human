import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG, DEFAULT_CUSTOM_JOINTS } from '../../../core/catalog';
import type { CharacterConfig, Mpfb2RigPreset } from '../../../types/character';
import { buildExportAnimationClips, evaluateRigPose, type HumanoidRig } from '../../rigSystem';
import type { BodyMetrics } from '../../anatomy/bodyMetrics';
import { getStyleModule } from '../../styles/registry';
import { setRawProvider } from '../../styles/lowpolyres/data';
import { ensureMpfb2TestProvider } from '../../styles/mpfb2/testProvider';
import {
  createRetargetedExportClip,
  evaluateCinevvaClipOnRig,
  getCinevvaCatalog,
  getLoadedCinevvaClip,
  getCinevvaClipInfo,
  getRetargetContext,
  listCinevvaClips,
  loadAllCinevvaFromDiskSync,
  loadMixamoSamplesFromDiskSync,
  MIXAMO_SAMPLE_CLIPS,
} from './index';
import { sampleSourceClip } from './glb';
import { poseFloorShift } from './retarget';
import { computeClipThumbnail, THUMB_GRID, THUMB_JOINTS, type ThumbnailFile } from './thumbnails';

setRawProvider({
  base: () => readFileSync(join(process.cwd(), 'assets/makehuman/base.obj'), 'utf8'),
  target: (suffix) => {
    try {
      return readFileSync(join(process.cwd(), 'assets/makehuman/targets', suffix), 'utf8');
    } catch {
      return null;
    }
  },
  weights: () => readFileSync(join(process.cwd(), 'assets/makehuman/default_weights.mhw'), 'utf8'),
  skel: () => readFileSync(join(process.cwd(), 'assets/makehuman/default.mhskel'), 'utf8'),
});
ensureMpfb2TestProvider();

const loaded = loadAllCinevvaFromDiskSync();

function makePlacedRig(
  artStyle: 'mpfb2' | 'lowpolyres',
  mutate?: (cfg: CharacterConfig) => void,
): { rig: HumanoidRig; metrics: BodyMetrics; cfg: CharacterConfig } {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = artStyle;
  if (mutate) mutate(cfg);
  const mod = getStyleModule(artStyle);
  const metrics = mod.computeMetrics(cfg);
  const rig = mod.createRig();
  if (!mod.placeRig) throw new Error(`style ${artStyle} has no placeRig`);
  mod.placeRig(rig, metrics, cfg);
  rig.root.updateMatrixWorld(true);
  return { rig, metrics, cfg };
}

const worldPos = (bone: THREE.Bone) => bone.getWorldPosition(new THREE.Vector3());
const worldQuat = (bone: THREE.Bone) => bone.getWorldQuaternion(new THREE.Quaternion());

function segmentDir(parent: THREE.Bone, child: THREE.Bone): THREE.Vector3 {
  return worldPos(child).sub(worldPos(parent)).normalize();
}

/** Signed bend: cross(dirA, dirB) projected on the body's right axis. */
function signedBend(parent: THREE.Bone, joint: THREE.Bone, child: THREE.Bone, right: THREE.Vector3): number {
  const a = segmentDir(parent, joint);
  const b = segmentDir(joint, child);
  return new THREE.Vector3().crossVectors(a, b).dot(right);
}

function assertFiniteRig(rig: HumanoidRig, label: string): void {
  for (const bone of rig.allBones) {
    const q = bone.quaternion;
    assert.ok(
      Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w),
      `${label}: finite quaternion for ${bone.name}`,
    );
    const n = Math.hypot(q.x, q.y, q.z, q.w);
    assert.ok(Math.abs(n - 1) < 1e-3, `${label}: unit quaternion for ${bone.name} (got ${n})`);
  }
  assert.ok(Number.isFinite(rig.hips.position.y), `${label}: finite hips`);
}

test('catalog integrity: 359 clips (260 motions + 99 poses), all load and map to pack animations', () => {
  const catalog = getCinevvaCatalog();
  assert.equal(catalog.length, 359);
  assert.equal(listCinevvaClips({ kind: 'motion' }).length, 260);
  assert.equal(listCinevvaClips({ kind: 'pose' }).length, 99);
  assert.equal(new Set(catalog.map((c) => c.id)).size, 359, 'ids unique');
  for (const info of catalog) {
    assert.ok(info.duration > 0 && Number.isFinite(info.duration), `${info.id} duration`);
    assert.ok(info.label.length > 0 && info.group.length > 0, `${info.id} label/group`);
    const got = getLoadedCinevvaClip(info.id);
    assert.ok(got, `${info.id} (${info.pack}:${info.source}) loaded`);
    assert.equal(got!.clip.name, info.source);
    assert.ok(Math.abs(got!.clip.duration - info.duration) < 0.01, `${info.id} duration matches pack`);
  }
  assert.equal(loaded.length, 359);
});

test('finite outputs for every clip at start and mid-time (mpfb2 adult)', () => {
  const { rig, metrics } = makePlacedRig('mpfb2');
  for (const info of getCinevvaCatalog()) {
    evaluateCinevvaClipOnRig(rig, metrics, info.id, 0);
    assertFiniteRig(rig, `${info.id}@0`);
    evaluateCinevvaClipOnRig(rig, metrics, info.id, info.duration / 2);
    assertFiniteRig(rig, `${info.id}@mid`);
  }
});

test('elbow/knee flexion never bends backwards (signed bend sanity) on locomotion + punch clips', () => {
  const { rig, metrics } = makePlacedRig('mpfb2');
  const clips = ['idle-loop', 'walk-loop', 'jog-fwd-loop', 'sprint-loop', 'punch-jab', 'crouch-fwd-loop'];
  for (const id of clips) {
    const info = getCinevvaCatalog().find((c) => c.id === id)!;
    assert.ok(info, `clip ${id} exists`);
    for (let step = 0; step <= 8; step++) {
      const t = (step / 8) * info.duration;
      evaluateCinevvaClipOnRig(rig, metrics, id, t);
      const hipsQ = worldQuat(rig.hips);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hipsQ);
      for (const side of ['L', 'R'] as const) {
        const upper = rig[`upperArm${side}` as 'upperArmL' | 'upperArmR'];
        const fore = rig[`forearm${side}` as 'forearmL' | 'forearmR'];
        const hand = rig[`hand${side}` as 'handL' | 'handR'];
        const thigh = rig[`thigh${side}` as 'thighL' | 'thighR'];
        const shin = rig[`shin${side}` as 'shinL' | 'shinR'];
        const foot = rig[`foot${side}` as 'footL' | 'footR'];
        const elbow = signedBend(upper, fore, hand, right);
        const knee = signedBend(thigh, shin, foot, right);
        assert.ok(elbow < 0.12, `${id}@${t.toFixed(2)} elbow${side} bends forward (signed ${elbow.toFixed(3)})`);
        assert.ok(knee > -0.12, `${id}@${t.toFixed(2)} knee${side} bends backward-correct (signed ${knee.toFixed(3)})`);
        assert.ok(elbow > -1.01 && knee < 1.01, `${id}@${t.toFixed(2)} no folded-back joint ${side}`);
      }
    }
  }
});

test('retargeted limb directions match source world directions (walk-loop mid-swing)', async () => {
  const { rig, metrics } = makePlacedRig('mpfb2');
  const got = getLoadedCinevvaClip('walk-loop')!;
  const t = got.clip.duration / 2;
  evaluateCinevvaClipOnRig(rig, metrics, 'walk-loop', t);
  const { sampleSourceClip } = await import('./glb');
  const pos = got.pack.skeleton.bones.map(() => new THREE.Vector3());
  const quat = got.pack.skeleton.bones.map(() => new THREE.Quaternion());
  sampleSourceClip(got.pack.skeleton, got.clip, t, pos, quat);
  const srcDir = (bone: string, child: string) => {
    const a = pos[got.pack.skeleton.indexByName.get(bone)!];
    const b = pos[got.pack.skeleton.indexByName.get(child)!];
    return b.clone().sub(a).normalize();
  };
  const pairs: Array<[THREE.Bone, THREE.Bone, string, string]> = [
    [rig.upperArmL, rig.forearmL, 'upperarm_l', 'lowerarm_l'],
    [rig.forearmL, rig.handL, 'lowerarm_l', 'hand_l'],
    [rig.thighL, rig.shinL, 'thigh_l', 'calf_l'],
    [rig.thighR, rig.shinR, 'thigh_r', 'calf_r'],
    [rig.spine, rig.chest, 'spine_01', 'spine_02'],
  ];
  for (const [parent, child, sParent, sChild] of pairs) {
    const target = segmentDir(parent, child);
    const source = srcDir(sParent, sChild);
    assert.ok(
      target.dot(source) > 0.9,
      `${parent.name}->${child.name} direction matches source (dot ${target.dot(source).toFixed(3)})`,
    );
  }
});

test('grounded clips keep feet at floor on adult mpfb2 and lowpolyres; baby hips scale down', () => {
  const groundedIds = ['idle-loop', 'walk-loop', 'jog-fwd-loop', 'sprint-loop', 'crouch-idle-loop', 'walk-fwd-loop'];
  for (const artStyle of ['mpfb2', 'lowpolyres'] as const) {
    const { rig, metrics } = makePlacedRig(artStyle);
    const restAnkleY = Math.min(worldPos(rig.footL).y, worldPos(rig.footR).y);
    for (const id of groundedIds) {
      const info = getCinevvaCatalog().find((c) => c.id === id)!;
      let worst = Infinity;
      for (let step = 0; step <= 6; step++) {
        evaluateCinevvaClipOnRig(rig, metrics, id, (step / 6) * info.duration);
        worst = Math.min(worst, worldPos(rig.footL).y, worldPos(rig.footR).y);
      }
      assert.ok(
        worst >= restAnkleY - 0.06,
        `${artStyle} ${id}: lowest ankle ${worst.toFixed(3)} vs rest ${restAnkleY.toFixed(3)}`,
      );
    }
  }

  const baby = makePlacedRig('mpfb2', (cfg) => {
    cfg.body.age = 'baby';
  });
  const adult = makePlacedRig('mpfb2');
  evaluateCinevvaClipOnRig(baby.rig, baby.metrics, 'walk-loop', 0.3);
  evaluateCinevvaClipOnRig(adult.rig, adult.metrics, 'walk-loop', 0.3);
  assert.ok(
    baby.rig.hips.position.y < adult.rig.hips.position.y * 0.75,
    `baby hips ${baby.rig.hips.position.y.toFixed(3)} scale below adult ${adult.rig.hips.position.y.toFixed(3)}`,
  );
  assert.ok(
    Math.min(worldPos(baby.rig.footL).y, worldPos(baby.rig.footR).y) >= -0.05,
    'baby feet stay above floor',
  );
});

test('retarget parity across all 4 mpfb2 rig presets + lowpolyres', () => {
  const presets: Mpfb2RigPreset[] = ['default', 'game_engine', 'game_engine_with_breast', 'mixamo'];
  const clips = ['idle-loop', 'walk-loop', 'punch-jab', 'dance-loop'];
  const cases: Array<{ rig: HumanoidRig; metrics: BodyMetrics; name: string }> = [];
  for (const preset of presets) {
    const placed = makePlacedRig('mpfb2', (cfg) => {
      cfg.mpfb2.rigPreset = preset;
    });
    cases.push({ ...placed, name: `mpfb2:${preset}` });
  }
  const low = makePlacedRig('lowpolyres');
  cases.push({ ...low, name: 'lowpolyres' });

  for (const { rig, metrics, name } of cases) {
    const restHipsY = rig.restPositions.get(rig.hips)?.y ?? metrics.hipY;
    for (const id of clips) {
      const info = getCinevvaCatalog().find((c) => c.id === id)!;
      evaluateCinevvaClipOnRig(rig, metrics, id, info.duration * 0.4);
      assertFiniteRig(rig, `${name}/${id}`);
      assert.ok(
        Math.abs(rig.hips.position.y - restHipsY) < Math.max(0.12, restHipsY * 0.3),
        `${name}/${id}: hips ${rig.hips.position.y.toFixed(3)} near rest ${restHipsY.toFixed(3)}`,
      );
      const hipsQ = worldQuat(rig.hips);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hipsQ);
      const knee = signedBend(rig.thighL, rig.shinL, rig.footL, right);
      assert.ok(knee > -0.12, `${name}/${id}: knee sign sane (${knee.toFixed(3)})`);
    }
  }
});

test('static MakeHuman pose applies (standing-01 moves hands vs rest)', () => {
  const { rig, metrics } = makePlacedRig('lowpolyres');
  const restHand = worldPos(rig.handL).clone();
  evaluateCinevvaClipOnRig(rig, metrics, 'standing-01', 0);
  assertFiniteRig(rig, 'standing-01');
  const moved = worldPos(rig.handL).distanceTo(restHand);
  assert.ok(moved > 0.05, `pose moved left hand by ${moved.toFixed(3)}m`);
});

test('export clip: tracks, finite values, and rig restored afterwards', () => {
  const { rig, metrics } = makePlacedRig('lowpolyres');
  const before = rig.allBones.map((b) => b.quaternion.clone());
  const got = getLoadedCinevvaClip('walk-loop')!;
  const clip = createRetargetedExportClip(rig, metrics, got);
  assert.equal(clip.tracks.length, rig.skeleton.bones.length + 1);
  assert.ok(Math.abs(clip.duration - got.clip.duration) < 1e-6);
  for (const track of clip.tracks) {
    assert.ok(track.times.length > 1, `${track.name} has keys`);
    for (const v of track.values) assert.ok(Number.isFinite(v), `${track.name} finite`);
    for (let i = 1; i < track.times.length; i++) assert.ok(track.times[i] > track.times[i - 1], `${track.name} times increase`);
  }
  rig.allBones.forEach((bone, i) => {
    assert.ok(bone.quaternion.angleTo(before[i]) < 1e-6, `${bone.name} restored after export`);
  });
});

test('evaluateRigPose + buildExportAnimationClips honor externalClipId; unknown id falls back', () => {
  const { rig, metrics } = makePlacedRig('mpfb2');
  evaluateRigPose(rig, metrics, 'neutral', 'none', true, 0.5, 'upright', DEFAULT_CUSTOM_JOINTS, 0, { externalClipId: 'idle-loop' });
  assertFiniteRig(rig, 'external idle-loop via evaluateRigPose');

  // Unknown/unloaded clip: built-in path still runs without throwing.
  evaluateRigPose(rig, metrics, 'neutral', 'idle', true, 0.5, 'upright', DEFAULT_CUSTOM_JOINTS, 0, { externalClipId: 'no-such-clip' });
  assertFiniteRig(rig, 'fallback idle');

  const clips = buildExportAnimationClips(rig, metrics, { externalClipId: 'walk-loop' });
  assert.equal(clips.length, 1);
  assert.equal(clips[0].name, getLoadedCinevvaClip('walk-loop')!.info.label);
});

test('static poses rest their lowest contact on the floor (no floating, no sinking)', () => {
  const { rig, metrics } = makePlacedRig('mpfb2');
  const restAnkleY = Math.min(worldPos(rig.footL).y, worldPos(rig.footR).y);
  const poses = getCinevvaCatalog().filter((c) => c.kind === 'pose');
  assert.ok(poses.length > 50, 'pose catalog loaded');
  for (const info of poses) {
    evaluateCinevvaClipOnRig(rig, metrics, info.id, info.duration * 0.5);
    const shift = poseFloorShift(rig, restAnkleY);
    assert.ok(Math.abs(shift) < 0.005, `${info.id}: residual floor shift ${shift.toFixed(3)}`);
    const lowestAnkle = Math.min(worldPos(rig.footL).y, worldPos(rig.footR).y);
    assert.ok(lowestAnkle > restAnkleY * 0.3, `${info.id}: ankle ${lowestAnkle.toFixed(3)} not under floor`);
  }
});

test('baked clip thumbnails cover the catalog and stay inside the card grid', () => {
  const file = JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/animations/thumbnails.json'), 'utf8'),
  ) as ThumbnailFile;
  assert.deepEqual([...file.joints], [...THUMB_JOINTS]);
  for (const info of getCinevvaCatalog()) {
    const thumb = file.clips[info.id];
    assert.ok(thumb, `${info.id}: thumbnail baked (run tools/build_anim_thumbnails.ts)`);
    assert.equal(thumb.frames.length, info.kind === 'pose' ? 1 : 6, `${info.id}: frame count`);
    for (const frame of thumb.frames) {
      assert.equal(frame.length, THUMB_JOINTS.length * 3);
      assert.ok(frame.every((v) => Number.isInteger(v) && v >= 0 && v <= THUMB_GRID), `${info.id}: in grid`);
    }
  }
  // Fresh bake of a standing pose: head above pelvis above feet (y grows downward).
  const loaded = getLoadedCinevvaClip('idle-loop')!;
  const frame = computeClipThumbnail(loaded.pack.skeleton, loaded.clip, 1).frames[0];
  const y = (name: (typeof THUMB_JOINTS)[number]) => frame[THUMB_JOINTS.indexOf(name) * 3 + 1];
  assert.ok(y('Head') < y('pelvis') && y('pelvis') < y('foot_l'), 'idle thumbnail is upright');
});

// Mixamo test clips: optional local cache (npx tsx tools/fetch_mixamo_samples.ts).
const mixamoLoaded = loadMixamoSamplesFromDiskSync();
const mixamoSkip = mixamoLoaded.length === 0 ? 'Mixamo cache absent (run tools/fetch_mixamo_samples.ts)' : false;

test('mixamo samples resolve by id without being part of the Cinevva catalog', () => {
  assert.equal(getCinevvaCatalog().filter((c) => c.pack.startsWith('mixamo/')).length, 0);
  for (const info of MIXAMO_SAMPLE_CLIPS) {
    assert.equal(getCinevvaClipInfo(info.id), info, `${info.id} resolves`);
  }
});

test('mixamo rigs retarget exactly: bone directions match the facing-corrected source', { skip: mixamoSkip }, () => {
  assert.equal(mixamoLoaded.length, MIXAMO_SAMPLE_CLIPS.length, 'every sample maps to a pack animation');
  const { rig, metrics } = makePlacedRig('mpfb2');
  const restAnkleY = Math.min(worldPos(rig.footL).y, worldPos(rig.footR).y);
  const byName = (name: string) => rig.allBones.find((b) => b.name === name)!;
  const pairs: Array<[string, string, string, string]> = [
    ['Hips', 'Spine', 'Hips', 'Spine'], ['Chest', 'Neck', 'Spine2', 'Neck'], ['Neck', 'Head', 'Neck', 'Head'],
    ['Thigh_L', 'Shin_L', 'LeftUpLeg', 'LeftLeg'], ['Shin_L', 'Foot_L', 'LeftLeg', 'LeftFoot'],
    ['Thigh_R', 'Shin_R', 'RightUpLeg', 'RightLeg'], ['Shin_R', 'Foot_R', 'RightLeg', 'RightFoot'],
    ['UpperArm_L', 'Forearm_L', 'LeftArm', 'LeftForeArm'], ['Forearm_L', 'Hand_L', 'LeftForeArm', 'LeftHand'],
    ['UpperArm_R', 'Forearm_R', 'RightArm', 'RightForeArm'], ['Forearm_R', 'Hand_R', 'RightForeArm', 'RightHand'],
  ];
  for (const { info, clip, pack } of mixamoLoaded) {
    const sk = pack.skeleton;
    const ctx = getRetargetContext(rig, metrics, pack);
    assert.ok(ctx.entries.length >= 45, `${info.id}: body + finger bones mapped (${ctx.entries.length})`);
    const idx = (n: string) => sk.bones.findIndex((b) => b.name.replace(/^.*:/, '').replace(/^mixamorig\d*/, '') === n);
    const pos = sk.bones.map(() => new THREE.Vector3());
    const quat = sk.bones.map(() => new THREE.Quaternion());
    for (const f of [0.15, 0.6]) {
      const t = f * info.duration;
      evaluateCinevvaClipOnRig(rig, metrics, info.id, t);
      rig.root.updateMatrixWorld(true);
      assertFiniteRig(rig, info.id);
      sampleSourceClip(sk, clip, t, pos, quat);
      for (const [a, b, sa, sb] of pairs) {
        const target = segmentDir(byName(a), byName(b));
        const source = pos[idx(sb)].clone().sub(pos[idx(sa)]).applyQuaternion(ctx.facing).normalize();
        assert.ok(target.dot(source) > 0.999, `${info.id} ${a}->${b}: dot ${target.dot(source).toFixed(4)}`);
      }
      // Canonical convention after facing correction: left hip on +X, head up.
      assert.ok(worldPos(rig.thighL).x > worldPos(rig.thighR).x, `${info.id}: left thigh on +X`);
      assert.ok(worldPos(rig.head).y > worldPos(rig.hips).y, `${info.id}: upright`);
      if (info.grounded) {
        const low = Math.min(worldPos(rig.footL).y, worldPos(rig.footR).y);
        assert.ok(low >= restAnkleY - 0.06 && low <= restAnkleY + 0.2, `${info.id}: lowest ankle ${low.toFixed(3)} near rest ${restAnkleY.toFixed(3)}`);
      }
    }
  }
});
