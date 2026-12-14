/**
 * Downloads the Mixamo test characters (three.js examples, tag r170) into the
 * gitignored cache used by Node tests and tools:
 *
 *   npx tsx tools/fetch_mixamo_samples.ts
 *
 * The files are not committed: Mixamo's terms do not allow redistributing
 * them. The browser fetches the same pinned URLs at runtime.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import {
  MIXAMO_SAMPLE_CACHE_DIR,
  MIXAMO_SAMPLE_FILES,
  MIXAMO_SAMPLE_REMOTE_BASE,
} from '../src/engine/animation/cinevva/mixamoSamples';

mkdirSync(MIXAMO_SAMPLE_CACHE_DIR, { recursive: true });
for (const file of MIXAMO_SAMPLE_FILES) {
  const target = `${MIXAMO_SAMPLE_CACHE_DIR}/${file}`;
  if (existsSync(target)) {
    console.log(`${file}: cached`);
    continue;
  }
  const res = await fetch(`${MIXAMO_SAMPLE_REMOTE_BASE}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  writeFileSync(target, bytes);
  console.log(`${file}: ${bytes.byteLength} bytes`);
}
