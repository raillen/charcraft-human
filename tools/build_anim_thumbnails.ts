/**
 * Bakes stick-figure thumbnails for every Cinevva clip into
 * public/assets/animations/thumbnails.json.
 *
 *   npx tsx tools/build_anim_thumbnails.ts
 *
 * Re-run after changing the GLB packs or manifest.json.
 */
import { writeFileSync } from 'node:fs';
import { loadAllCinevvaFromDiskSync } from '../src/engine/animation/cinevva';
import { computeClipThumbnail, THUMB_JOINTS, type ThumbnailFile } from '../src/engine/animation/cinevva/thumbnails';

const MOTION_FRAMES = 6;
const out: ThumbnailFile = { version: 1, joints: THUMB_JOINTS, clips: {} };
const loaded = loadAllCinevvaFromDiskSync();
for (const { info, clip, pack } of loaded) {
  out.clips[info.id] = computeClipThumbnail(pack.skeleton, clip, info.kind === 'pose' ? 1 : MOTION_FRAMES);
}
const file = 'public/assets/animations/thumbnails.json';
writeFileSync(file, JSON.stringify(out));
console.log(`${Object.keys(out.clips).length} thumbnails -> ${file}`);
