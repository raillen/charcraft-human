import { parseGlbPack, type ParsedClip, type ParsedPack } from './glb';
import { parseBvhToPack } from './bvh';
import {
  CINEVVA_DEFAULT_BASE_URL,
  getCinevvaClipInfo,
  getCinevvaClipInfoBySource,
  registerCinevvaCatalog,
} from './catalog';
import type { CinevvaClipInfo, CinevvaManifest } from './catalog';
import {
  isMixamoSamplePack,
  MIXAMO_SAMPLE_CACHE_DIR,
  MIXAMO_SAMPLE_CLIPS,
  MIXAMO_SAMPLE_FILES,
  MIXAMO_PACK_PREFIX,
  mixamoSampleUrl,
} from './mixamoSamples';
import {
  BANDAI_CACHE_DIR,
  BANDAI_CLIPS,
  bandaiUrl,
  CMU_CLIPS,
  isBandaiPack,
  mocapBvhOptions,
} from './mocapLibraries';

/**
 * Loaded-pack registry. Browser loads packs lazily over fetch; Node tests use
 * the synchronous disk loader below (no static node: imports, so this module
 * stays browser-safe).
 */

export interface LoadedCinevvaClip {
  info: CinevvaClipInfo;
  clip: ParsedClip;
  pack: ParsedPack;
}

const loadedPacks = new Map<string, ParsedPack>();
const loadingPacks = new Map<string, Promise<ParsedPack>>();

export function registerCinevvaPack(pack: ParsedPack): ParsedPack {
  loadedPacks.set(pack.file, pack);
  return pack;
}

export function loadCinevvaPackFromBuffer(file: string, data: ArrayBuffer): ParsedPack {
  return registerCinevvaPack(parseGlbPack(file, data));
}

/**
 * Parses a BVH mocap pack (CMU / Bandai). Each BVH file holds one take, which
 * becomes a single clip named after the catalog entry's `source`.
 */
export function loadMocapPackFromText(file: string, text: string): ParsedPack {
  const options = mocapBvhOptions(file);
  const info = [...CMU_CLIPS, ...BANDAI_CLIPS].find((c) => c.pack === file);
  if (!options || !info) throw new Error(`unknown mocap pack '${file}'`);
  return registerCinevvaPack(parseBvhToPack(file, info.source, text, options));
}

export function getLoadedCinevvaPack(file: string): ParsedPack | undefined {
  return loadedPacks.get(file);
}

export function getLoadedCinevvaClip(id: string): LoadedCinevvaClip | undefined {
  const info = getCinevvaClipInfo(id);
  if (!info) return undefined;
  const pack = loadedPacks.get(info.pack);
  const clip = pack?.clips.get(info.source);
  if (!pack || !clip) return undefined;
  return { info, clip, pack };
}

export async function loadCinevvaPack(file: string, baseUrl = CINEVVA_DEFAULT_BASE_URL): Promise<ParsedPack> {
  const hit = loadedPacks.get(file);
  if (hit) return hit;
  const pending = loadingPacks.get(file);
  if (pending) return pending;
  const promise = (async () => {
    const url = isMixamoSamplePack(file)
      ? mixamoSampleUrl(file)
      : isBandaiPack(file)
        ? bandaiUrl(file)
        : `${baseUrl.replace(/\/+$/, '')}/${file}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`cinevva pack ${file} HTTP ${res.status}`);
    if (mocapBvhOptions(file)) return loadMocapPackFromText(file, await res.text());
    return loadCinevvaPackFromBuffer(file, await res.arrayBuffer());
  })();
  loadingPacks.set(file, promise);
  try {
    return await promise;
  } finally {
    loadingPacks.delete(file);
  }
}

export async function loadCinevvaClip(id: string, baseUrl = CINEVVA_DEFAULT_BASE_URL): Promise<LoadedCinevvaClip> {
  const info = getCinevvaClipInfo(id);
  if (!info) throw new Error(`unknown cinevva clip id '${id}' (catalog not loaded?)`);
  await loadCinevvaPack(info.pack, baseUrl);
  const loaded = getLoadedCinevvaClip(id);
  if (!loaded) throw new Error(`cinevva clip '${id}' missing from pack ${info.pack}`);
  return loaded;
}

// ---------------------------------------------------------------------------
// Node.js synchronous disk provider (tests / tooling only).
// ---------------------------------------------------------------------------

interface NodeFsLike {
  readFileSync(path: string): Buffer;
  existsSync(path: string): boolean;
}

function nodeFs(): NodeFsLike {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  const fs = proc?.getBuiltinModule?.('node:fs') as NodeFsLike | undefined;
  if (!fs) throw new Error('cinevva disk loader requires Node.js (node:fs unavailable)');
  return fs;
}

export function loadCinevvaCatalogFromDisk(dir = 'public/assets/animations'): CinevvaClipInfo[] {
  const text = nodeFs().readFileSync(`${dir.replace(/\/+$/, '')}/manifest.json`).toString('utf8');
  return registerCinevvaCatalog(JSON.parse(text) as CinevvaManifest);
}

export function loadCinevvaPackSyncFromDisk(file: string, dir = 'public/assets/animations'): ParsedPack {
  const buf = nodeFs().readFileSync(`${dir.replace(/\/+$/, '')}/${file}`);
  const copy = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return loadCinevvaPackFromBuffer(file, copy);
}

/** Loads catalog + all 3 packs synchronously from disk (tests). */
export function loadAllCinevvaFromDiskSync(dir = 'public/assets/animations'): LoadedCinevvaClip[] {
  loadCinevvaCatalogFromDisk(dir);
  for (const file of ['UAL1.glb', 'UAL2.glb', 'MakeHumanPoses.glb']) {
    loadCinevvaPackSyncFromDisk(file, dir);
  }
  const out: LoadedCinevvaClip[] = [];
  for (const pack of loadedPacks.values()) {
    for (const clip of pack.clips.values()) {
      const info = getCinevvaClipInfoBySource(pack.file, clip.name);
      if (info) out.push({ info, clip, pack });
    }
  }
  return out;
}

/**
 * Loads the Mixamo sample packs from the local cache (tools/fetch_mixamo_samples.ts).
 * Returns [] when the cache is absent, so tests can skip instead of failing.
 */
export function loadMixamoSamplesFromDiskSync(dir = MIXAMO_SAMPLE_CACHE_DIR): LoadedCinevvaClip[] {
  const fs = nodeFs();
  const root = dir.replace(/\/+$/, '');
  if (!MIXAMO_SAMPLE_FILES.every((f) => fs.existsSync(`${root}/${f}`))) return [];
  for (const f of MIXAMO_SAMPLE_FILES) {
    if (loadedPacks.has(`${MIXAMO_PACK_PREFIX}${f}`)) continue;
    const buf = fs.readFileSync(`${root}/${f}`);
    const copy = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    loadCinevvaPackFromBuffer(`${MIXAMO_PACK_PREFIX}${f}`, copy);
  }
  const out: LoadedCinevvaClip[] = [];
  for (const info of MIXAMO_SAMPLE_CLIPS) {
    const loaded = getLoadedCinevvaClip(info.id);
    if (loaded) out.push(loaded);
  }
  return out;
}

function loadMocapFromDir(clips: readonly CinevvaClipInfo[], root: string, strip: string): LoadedCinevvaClip[] {
  const fs = nodeFs();
  const dir = root.replace(/\/+$/, '');
  const out: LoadedCinevvaClip[] = [];
  for (const info of clips) {
    const path = `${dir}/${info.pack.slice(strip.length)}`;
    if (!loadedPacks.has(info.pack)) {
      if (!fs.existsSync(path)) continue;
      loadMocapPackFromText(info.pack, fs.readFileSync(path).toString('utf8'));
    }
    const loaded = getLoadedCinevvaClip(info.id);
    if (loaded) out.push(loaded);
  }
  return out;
}

/** Loads the bundled CMU cycles from disk (tests). */
export function loadCmuClipsFromDiskSync(dir = 'public/assets/animations/cmu'): LoadedCinevvaClip[] {
  return loadMocapFromDir(CMU_CLIPS, dir, 'cmu/');
}

/**
 * Loads the Bandai test clips from the local cache (tools/fetch_bandai_samples.ts).
 * Missing files are skipped, so tests can skip instead of failing.
 */
export function loadBandaiClipsFromDiskSync(dir = BANDAI_CACHE_DIR): LoadedCinevvaClip[] {
  return loadMocapFromDir(BANDAI_CLIPS, dir, 'bandai/');
}
