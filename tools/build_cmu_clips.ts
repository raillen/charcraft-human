/**
 * Cuts the bundled CMU motion-capture clips (public/assets/animations/cmu/).
 *
 * Source: the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu) in
 * Bruce Hahne's cgspeed BVH conversion. Each output keeps frame 0 (the T-pose
 * the conversion adds, used as rest pose) followed by one seamless cycle found
 * with findBvhLoop, decimated from 120 fps to 30 fps and rounded to 0.01.
 *
 *   npx tsx tools/build_cmu_clips.ts <path to cmu-mocap/data> [clip-id...]
 *
 * Prints the clip durations for src/engine/animation/cinevva/mocapLibraries.ts.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBvhLoop, parseBvh } from '../src/engine/animation/cinevva/bvh';
import { CMU_UNIT_SCALE } from '../src/engine/animation/cinevva/mocapLibraries';

interface Cut {
  minSeconds: number;
  maxSeconds: number;
  fromSeconds?: number;
  toSeconds?: number;
  minSpeed?: number;
  maxYawSpreadDeg?: number;
}

/** Output id (matches mocapLibraries.ts) -> CMU take and loop search window. */
const CMU_CLIP_SPECS: Array<{ id: string; take: string; cut: Cut }> = [
  { id: 'walk', take: '02_01', cut: { minSeconds: 0.9, maxSeconds: 1.4, maxYawSpreadDeg: 30 } },
  { id: 'run', take: '09_01', cut: { minSeconds: 0.5, maxSeconds: 0.9, maxYawSpreadDeg: 30 } },
  { id: 'jog', take: '16_35', cut: { minSeconds: 0.55, maxSeconds: 1.0, maxYawSpreadDeg: 30 } },
  { id: 'sad-walk', take: '91_13', cut: { minSeconds: 1.0, maxSeconds: 2.6, maxYawSpreadDeg: 30, minSpeed: 1 } },
  { id: 'happy-walk', take: '82_12', cut: { minSeconds: 0.8, maxSeconds: 1.6, maxYawSpreadDeg: 30, minSpeed: 1 } },
  { id: 'drunk-walk', take: '91_09', cut: { minSeconds: 2.0, maxSeconds: 4.5, maxYawSpreadDeg: 45, minSpeed: 1 } },
  { id: 'zombie-march', take: '20_08', cut: { minSeconds: 0.9, maxSeconds: 1.6, maxYawSpreadDeg: 30 } },
  { id: 'idle', take: '77_02', cut: { minSeconds: 2.5, maxSeconds: 6 } },
  { id: 'wait', take: '40_10', cut: { minSeconds: 4, maxSeconds: 9, maxYawSpreadDeg: 40 } },
  { id: 'wave', take: '143_25', cut: { minSeconds: 4.2, maxSeconds: 4.9, fromSeconds: 0.25, toSeconds: 5.45 } },
  { id: 'sit-stand', take: '13_01', cut: { minSeconds: 7, maxSeconds: 9, fromSeconds: 1.5, toSeconds: 11 } },
  { id: 'jumping-jacks', take: '13_29', cut: { minSeconds: 0.8, maxSeconds: 2.4, fromSeconds: 12.5, toSeconds: 16.5, minSpeed: 1 } },
  { id: 'boxing', take: '13_17', cut: { minSeconds: 2, maxSeconds: 4.5, maxYawSpreadDeg: 40, minSpeed: 1 } },
  // 60_14 stays upright; 60_01 has a deep dip that lifts the floor reference.
  { id: 'salsa', take: '60_14', cut: { minSeconds: 1.5, maxSeconds: 6, minSpeed: 1 } },
  { id: 'chicken-dance', take: '18_15', cut: { minSeconds: 3, maxSeconds: 8, minSpeed: 1 } },
];

const STEP = 4; // 120 fps -> 30 fps
const DEG = Math.PI / 180;
const dataDir = process.argv[2];
if (!dataDir) {
  console.error('usage: npx tsx tools/build_cmu_clips.ts <cmu-mocap/data> [clip-id...]');
  process.exit(1);
}
const outDir = join(process.cwd(), 'public/assets/animations/cmu');
mkdirSync(outDir, { recursive: true });

function round(line: string): string {
  return line.trim().split(/\s+/).map((v) => {
    const r = Math.round(Number(v) * 100) / 100;
    return Object.is(r, -0) ? '0' : String(r);
  }).join(' ');
}

// Optional clip ids after the data dir rebuild only those clips.
const only = new Set(process.argv.slice(3));
for (const spec of CMU_CLIP_SPECS) {
  if (only.size > 0 && !only.has(spec.id)) continue;
  const subject = spec.take.split('_')[0].padStart(3, '0');
  const text = readFileSync(join(dataDir, subject, `${spec.take}.bvh`), 'utf8');
  const doc = parseBvh(text);
  const lines = text.split(/\r?\n/);
  const motionLine = lines.findIndex((l) => l.trim() === 'MOTION');
  const firstFrameLine = motionLine + 3;
  const cut = spec.cut;
  const loop = findBvhLoop(doc, {
    unitScale: CMU_UNIT_SCALE,
    minSeconds: cut.minSeconds,
    maxSeconds: cut.maxSeconds,
    from: Math.round((cut.fromSeconds ?? 0) / doc.frameTime),
    to: cut.toSeconds !== undefined ? Math.round(cut.toSeconds / doc.frameTime) : undefined,
    step: STEP,
    minSpeed: cut.minSpeed,
    maxYawSpread: cut.maxYawSpreadDeg !== undefined ? cut.maxYawSpreadDeg * DEG : undefined,
  });
  if (!Number.isFinite(loop.cost)) throw new Error(`${spec.take}: no loop found`);
  const kept = [lines[firstFrameLine]];
  for (let f = loop.start; f <= loop.end; f += STEP) kept.push(lines[firstFrameLine + f]);
  const out = [
    ...lines.slice(0, motionLine + 1),
    `Frames: ${kept.length}`,
    `Frame Time: ${(doc.frameTime * STEP).toFixed(7)}`,
    ...kept.map(round),
    '',
  ].join('\n');
  writeFileSync(join(outDir, `${spec.id}.bvh`), out);
  const duration = (kept.length - 2) * doc.frameTime * STEP;
  console.log(
    `${spec.id.padEnd(22)} ${spec.take.padEnd(7)} frames ${loop.start}-${loop.end}`
    + ` cost ${loop.cost.toFixed(4)} speed ${loop.speed.toFixed(2)} duration ${duration.toFixed(4)} size ${(out.length / 1024).toFixed(0)}KB`,
  );
}
