/**
 * Motion-capture libraries next to the Cinevva/UAL packs and Mixamo samples:
 *
 * - CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), cgspeed BVH
 *   conversion. Free for research and commercial use, so a set of trimmed
 *   cycles ships in public/assets/animations/cmu/ (tools/build_cmu_clips.ts).
 * - Bandai Namco Research Motion Dataset (github.com/BandaiNamcoResearchInc),
 *   CC BY-NC 4.0: non-commercial, so it is a test group only. Files are NOT
 *   committed; the browser fetches them from the repository pinned to a commit
 *   and Node tests/tools read an optional local cache.
 */
import type { CinevvaClipInfo } from './catalog';
import type { BvhPackOptions } from './bvh';

export const CMU_PACK_PREFIX = 'cmu/';
export const BANDAI_PACK_PREFIX = 'bandai/';

/** cgspeed CMU units: (1 / 0.45) inches per unit. */
export const CMU_UNIT_SCALE = (1 / 0.45) * 0.0254;

export const BANDAI_REMOTE_BASE = 'https://raw.githubusercontent.com/BandaiNamcoResearchInc/'
  + 'Bandai-Namco-Research-Motiondataset/74ead3ba1ae4696404e6086233779f60de8bf9ef/'
  + 'dataset/Bandai-Namco-Research-Motiondataset-1/data';
export const BANDAI_CACHE_DIR = '.cache/bandai-motion';

interface MocapClipInfo extends CinevvaClipInfo {
  /** How the BVH pack is turned into a retargetable clip. */
  bvh: BvhPackOptions;
}

function cmu(id: string, label: string, duration: number): MocapClipInfo {
  return {
    id: `cmu-${id}`,
    source: id,
    label: `CMU ${label}`,
    pack: `${CMU_PACK_PREFIX}${id}.bvh`,
    group: 'cmu',
    kind: 'motion',
    loop: true,
    rootMotion: false,
    grounded: true,
    duration,
    // Frame 0 is the T-pose added by the conversion; the cycle follows.
    bvh: { unitScale: CMU_UNIT_SCALE, restFrame: 0, range: [1, Infinity], facing: { left: 'LeftUpLeg', right: 'RightUpLeg' } },
  };
}

/**
 * Neutral standing rest for the Bandai dataset-1 skeleton (shared by every
 * file; only root offsets and end sites differ). Its zero-rotation pose lies
 * along local X and the walk files start mid-stride, so the rest is this fixed
 * table: local rotations of `dataset-1_byebye_normal_001.bvh` frame 0, the most
 * neutral stance found (straight legs, feet forward, upright torso).
 */
export const BANDAI_NEUTRAL_REST: Readonly<Record<string, readonly [number, number, number, number]>> = {
  joint_Root: [0, 0, 0, 1],
  Hips: [-0.02074, -0.02857, 0.69105, 0.72194],
  Spine: [0.70329, 0.02504, -0.06408, 0.70757],
  Chest: [-0.00715, 0.05688, 0.03443, 0.99776],
  Neck: [0.01277, 0.0174, 0.03282, 0.99923],
  Head: [0.02759, 0.0032, -0.00814, 0.99958],
  Shoulder_L: [-0.49196, -0.51015, -0.48794, 0.50955],
  UpperArm_L: [-0.09216, 0.11894, -0.65875, 0.73716],
  LowerArm_L: [0, -0.20478, 0, 0.97881],
  Hand_L: [0.28946, -0.03899, -0.02024, 0.95618],
  Shoulder_R: [0.51145, -0.49121, 0.50959, 0.48729],
  UpperArm_R: [-0.11513, 0.13099, -0.6249, 0.76098],
  LowerArm_R: [0, -0.20479, -0.00001, 0.97881],
  Hand_R: [0.29112, -0.02886, -0.05925, 0.95441],
  UpperLeg_L: [0.00988, -0.06616, -0.99727, 0.03125],
  LowerLeg_L: [0, 0.11457, 0, 0.99341],
  Foot_L: [-0.00715, -0.53313, -0.00922, 0.84595],
  Toes_L: [0, -0.1442, 0, 0.98955],
  UpperLeg_R: [0.9949, 0.051, -0.00822, -0.08668],
  LowerLeg_R: [0, 0.08121, 0, 0.9967],
  Foot_R: [0.00287, -0.49423, 0.03019, 0.8688],
  Toes_R: [0, -0.14417, 0, 0.98955],
};

/**
 * Bandai files: `dataset-1_<content>_<style>_001.bvh`, 30 fps, centimetres.
 * `range` holds a seamless cycle (found with findBvhLoop).
 */
function bandai(content: string, style: string, label: string, range: [number, number], loop = true): MocapClipInfo {
  const file = `dataset-1_${content}_${style}_001.bvh`;
  return {
    id: `bandai-${content}-${style}`,
    source: `${content}_${style}`,
    label: `Bandai ${label}`,
    pack: `${BANDAI_PACK_PREFIX}${file}`,
    group: 'bandai',
    kind: 'motion',
    loop,
    rootMotion: false,
    grounded: true,
    duration: (range[1] - range[0]) / 30,
    bvh: { unitScale: 0.01, restRotations: BANDAI_NEUTRAL_REST, range, facing: { left: 'UpperLeg_L', right: 'UpperLeg_R' } },
  };
}

// Durations as printed by tools/build_cmu_clips.ts (30 fps cycles).
export const CMU_CLIPS: readonly MocapClipInfo[] = [
  cmu('idle', 'Idle (standing)', 2.6),
  cmu('wait', 'Wait for Bus', 4.2),
  cmu('walk', 'Walk', 1.1),
  cmu('happy-walk', 'Happy Walk', 1.0667),
  cmu('sad-walk', 'Sad Walk', 1.0667),
  cmu('drunk-walk', 'Drunk Walk', 3.2667),
  cmu('zombie-march', 'Zombie March', 0.9333),
  cmu('jog', 'Jog', 0.7667),
  cmu('run', 'Run', 0.7333),
  cmu('wave', 'Wave', 4.8667),
  cmu('sit-stand', 'Sit on Stool & Stand Up', 7.5667),
  cmu('jumping-jacks', 'Jumping Jacks', 1.1333),
  cmu('boxing', 'Boxing', 2.0),
  cmu('salsa', 'Salsa', 5.7667),
  cmu('chicken-dance', 'Chicken Dance', 6.5667),
];

// Frame ranges from findBvhLoop (see tools/build_cmu_clips.ts for the method).
export const BANDAI_CLIPS: readonly MocapClipInfo[] = [
  bandai('walk', 'normal', 'Walk', [110, 142]),
  bandai('walk', 'happy', 'Walk (happy)', [86, 117]),
  bandai('walk', 'sad', 'Walk (sad)', [183, 233]),
  bandai('walk', 'proud', 'Walk (proud)', [194, 243]),
  bandai('walk', 'tired', 'Walk (tired)', [166, 203]),
  bandai('walk', 'old', 'Walk (old)', [124, 161]),
  bandai('byebye', 'normal', 'Wave Bye-bye', [2, 118]),
  bandai('bow', 'normal', 'Bow', [2, 135]),
  bandai('dance-short', 'normal', 'Dance', [299, 918]),
];

const BVH_OPTIONS = new Map<string, BvhPackOptions>(
  [...CMU_CLIPS, ...BANDAI_CLIPS].map((c) => [c.pack, c.bvh]),
);

export function isCmuPack(file: string): boolean {
  return file.startsWith(CMU_PACK_PREFIX);
}

export function isBandaiPack(file: string): boolean {
  return file.startsWith(BANDAI_PACK_PREFIX);
}

/** BVH parse options for a mocap pack id (undefined for non-BVH packs). */
export function mocapBvhOptions(file: string): BvhPackOptions | undefined {
  return BVH_OPTIONS.get(file);
}

/** Remote URL for a Bandai pack id, e.g. 'bandai/dataset-1_walk_normal_001.bvh'. */
export function bandaiUrl(file: string): string {
  return `${BANDAI_REMOTE_BASE}/${file.slice(BANDAI_PACK_PREFIX.length)}`;
}
