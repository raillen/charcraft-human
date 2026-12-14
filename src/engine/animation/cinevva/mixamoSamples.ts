/**
 * Mixamo test clips, used to check the retarget against a second, widely used
 * source rig (Mixamo bone names, centimetre units under a 0.01 armature, other
 * facing conventions) next to the Cinevva/UAL library.
 *
 * The clips come from the three.js example characters (Xbot, Soldier,
 * Michelle). Mixamo's terms do not allow redistributing the raw files, so they
 * are NOT committed here: the browser fetches them from the three.js
 * repository pinned to tag r170, and Node tests/tools read an optional local
 * cache filled by tools/fetch_mixamo_samples.ts (gitignored).
 */
import type { CinevvaClipInfo } from './catalog';

/** Remote folder holding the sample characters (immutable tag). */
export const MIXAMO_SAMPLE_REMOTE_BASE = 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf';
/** Local cache directory used by Node tests and tools. */
export const MIXAMO_SAMPLE_CACHE_DIR = '.cache/mixamo-samples';
/** Pack ids are prefixed so they never collide with the Cinevva packs. */
export const MIXAMO_PACK_PREFIX = 'mixamo/';

export const MIXAMO_SAMPLE_FILES = ['Xbot.glb', 'Soldier.glb', 'Michelle.glb'] as const;

function sample(
  id: string,
  file: (typeof MIXAMO_SAMPLE_FILES)[number],
  source: string,
  label: string,
  duration: number,
): CinevvaClipInfo {
  return {
    id,
    source,
    label,
    pack: `${MIXAMO_PACK_PREFIX}${file}`,
    group: 'mixamo',
    kind: 'motion',
    loop: true,
    rootMotion: false,
    grounded: true,
    duration,
  };
}

// Xbot's sneak_pose/sad_pose are additive layers in three.js (relative to a
// base clip); played absolute they equal the idle stance, so they are omitted.
export const MIXAMO_SAMPLE_CLIPS: readonly CinevvaClipInfo[] = [
  sample('mx-xbot-idle', 'Xbot.glb', 'idle', 'Mixamo Idle (Xbot)', 2.5),
  sample('mx-xbot-walk', 'Xbot.glb', 'walk', 'Mixamo Walk (Xbot)', 0.9667),
  sample('mx-xbot-run', 'Xbot.glb', 'run', 'Mixamo Run (Xbot)', 0.7),
  sample('mx-xbot-agree', 'Xbot.glb', 'agree', 'Mixamo Agree (Xbot)', 1.8333),
  sample('mx-xbot-head-shake', 'Xbot.glb', 'headShake', 'Mixamo Head Shake (Xbot)', 2.5667),
  sample('mx-soldier-idle', 'Soldier.glb', 'Idle', 'Mixamo Idle (Soldier)', 1.9667),
  sample('mx-soldier-walk', 'Soldier.glb', 'Walk', 'Mixamo Walk (Soldier)', 1.0333),
  sample('mx-soldier-run', 'Soldier.glb', 'Run', 'Mixamo Run (Soldier)', 0.7),
  sample('mx-michelle-samba', 'Michelle.glb', 'SambaDance', 'Mixamo Samba (Michelle)', 18.2333),
];

export function isMixamoSamplePack(file: string): boolean {
  return file.startsWith(MIXAMO_PACK_PREFIX);
}

/** Remote URL for a Mixamo sample pack id, e.g. 'mixamo/Xbot.glb'. */
export function mixamoSampleUrl(file: string): string {
  return `${MIXAMO_SAMPLE_REMOTE_BASE}/${file.slice(MIXAMO_PACK_PREFIX.length)}`;
}
