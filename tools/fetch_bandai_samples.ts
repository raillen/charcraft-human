/**
 * Downloads the Bandai Namco Research Motion Dataset test clips (pinned commit)
 * into the gitignored cache used by Node tests and tools:
 *
 *   npx tsx tools/fetch_bandai_samples.ts
 *
 * The dataset is CC BY-NC 4.0, so the files are not committed. The browser
 * fetches the same pinned URLs at runtime when a Bandai clip is selected.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  BANDAI_CACHE_DIR,
  BANDAI_CLIPS,
  BANDAI_PACK_PREFIX,
  bandaiUrl,
} from '../src/engine/animation/cinevva/mocapLibraries';

mkdirSync(BANDAI_CACHE_DIR, { recursive: true });
for (const pack of new Set(BANDAI_CLIPS.map((c) => c.pack))) {
  const file = pack.slice(BANDAI_PACK_PREFIX.length);
  const target = `${BANDAI_CACHE_DIR}/${file}`;
  if (existsSync(target)) {
    console.log(`${file}: cached`);
    continue;
  }
  const res = await fetch(bandaiUrl(pack));
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const text = await res.text();
  writeFileSync(target, text);
  console.log(`${file}: ${text.length} bytes`);
}
