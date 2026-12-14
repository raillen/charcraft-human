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
 * Bandai files: `dataset-1_<content>_<style>_001.bvh`, 30 fps, centimetres.
 * `range` holds a seamless cycle (found with findBvhLoop); its first frame
 * doubles as rest pose because the zero-rotation pose is not a usable stance.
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
    bvh: { unitScale: 0.01, restFrame: range[0], range, facing: { left: 'UpperLeg_L', right: 'UpperLeg_R' } },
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
