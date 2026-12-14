import { parseGlbPack, type ParsedClip, type ParsedPack } from './glb';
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
    const url = isMixamoSamplePack(file) ? mixamoSampleUrl(file) : `${baseUrl.replace(/\/+$/, '')}/${file}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`cinevva pack ${file} HTTP ${res.status}`);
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
