import { CharacterConfig, Mpfb2RigPreset } from '../../../types/character';
import {
  getMpfb2MacroConfig,
  hasMpfb2BaseAssets,
  hasMpfb2RigAssets,
  hasMpfb2SkinMasks,
  hasMpfb2Target,
  storeMpfb2BaseAssets,
  storeMpfb2RigAssets,
  storeMpfb2SkinMasks,
  storeMpfb2TargetText,
} from './data';
import { collectCommonInteractiveTargets, computeMpfb2TargetStack } from './targetMapping';
import { Mpfb2MaskBuffers } from './types';
import { resolveAssetBaseUrl } from '../../assetBase';

function resolveMpfb2BaseUrl(): string {
  return `${resolveAssetBaseUrl()}mpfb2`;
}

const inFlightRequests = new Map<string, Promise<void>>();
let commonTargetsWarmed = false;

async function fetchWithRetry(url: string, retries = 2): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url);
      if (resp.ok || (resp.status >= 400 && resp.status < 500 && resp.status !== 429)) {
        return resp;
      }
      if (attempt === retries) return resp;
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw err;
    }
    await new Promise((r) => setTimeout(r, 220 * (attempt + 1)));
  }
  throw lastError ?? new Error(`Failed to fetch ${url}`);
}

async function fetchText(url: string): Promise<string> {
  const response = await fetchWithRetry(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch MPFB2 asset ${url} (${response.status})`);
  }
  return response.text();
}

async function decodePossiblyGzippedText(response: Response): Promise<string> {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) {
    return new TextDecoder().decode(bytes);
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream unavailable for MPFB2 .target.gz assets');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

async function fetchTargetText(relativePath: string): Promise<string | null> {
  const url = `${resolveMpfb2BaseUrl()}/targets/${relativePath}`;
  try {
    const response = await fetchWithRetry(url);
    if (!response.ok) return null;
    return decodePossiblyGzippedText(response);
  } catch {
    return null;
  }
}

async function loadGrayChannel(url: string, targetSize: number): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetchWithRetry(url);
  } catch {
    return new Uint8Array(targetSize * targetSize);
  }
  if (!response.ok) {
    return new Uint8Array(targetSize * targetSize);
  }
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return new Uint8Array(targetSize * targetSize);
  }
  ctx.drawImage(bitmap, 0, 0, targetSize, targetSize);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, targetSize, targetSize).data;
  const gray = new Uint8Array(targetSize * targetSize);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = imgData[i * 4];
  }
  return gray;
}

async function preloadSkinMasks(): Promise<void> {
  if (hasMpfb2SkinMasks() || typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return;
  }
  const key = 'masks';
  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const task = (async () => {
    const base = resolveMpfb2BaseUrl();
    const maskSize = 1024;
    const [sss, lips, fingernails, toenails, eyelids, ears, face, aureolae] = await Promise.all([
      loadGrayChannel(`${base}/textures/sss.png`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_lips.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_fingernails.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_toenails.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_eyelids.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_ears.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_face.jpg`, maskSize),
      loadGrayChannel(`${base}/textures/mpfb_aureolae.jpg`, maskSize),
    ]);
    const masks: Mpfb2MaskBuffers = {
      size: maskSize,
      sss,
      lips,
      fingernails,
      toenails,
      eyelids,
      ears,
      face,
      aureolae,
    };
    storeMpfb2SkinMasks(masks);
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, task);
  return task;
}

async function preloadBaseAssets(): Promise<void> {
  if (hasMpfb2BaseAssets()) return;
  const key = 'base';
  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const task = (async () => {
    const base = resolveMpfb2BaseUrl();
    const [objText, vgJson, macroJson] = await Promise.all([
      fetchText(`${base}/3dobjs/base.obj`),
      fetchText(`${base}/mesh_metadata/basemesh_vertex_groups.json`),
      fetchText(`${base}/targets/macrodetails/macro.json`),
    ]);
    storeMpfb2BaseAssets(objText, vgJson, macroJson);
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, task);
  return task;
}

async function preloadRigAssets(preset: Mpfb2RigPreset): Promise<void> {
  if (hasMpfb2RigAssets(preset)) return;
  const key = `rig:${preset}`;
  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const task = (async () => {
    const base = resolveMpfb2BaseUrl();
    const [rigJson, weightsJson] = await Promise.all([
      fetchText(`${base}/rigs/standard/rig.${preset}.json`),
      fetchText(`${base}/rigs/standard/weights.${preset}.json`),
    ]);
    storeMpfb2RigAssets(preset, rigJson, weightsJson);
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, task);
  return task;
}

async function preloadTargets(paths: readonly string[]): Promise<boolean> {
  const missing = paths.filter((p) => !hasMpfb2Target(p));
  if (missing.length === 0) return false;

  const jobs = missing.map((relativePath) => {
    const key = `target:${relativePath}`;
    const existing = inFlightRequests.get(key);
    if (existing) return existing;

    const job = fetchTargetText(relativePath)
      .then((raw) => {
        storeMpfb2TargetText(relativePath, raw);
      })
      .catch(() => {
        storeMpfb2TargetText(relativePath, null);
      })
      .finally(() => {
        inFlightRequests.delete(key);
      });
    inFlightRequests.set(key, job);
    return job;
  });

  await Promise.all(jobs);
  return true;
}

/**
 * Ensures all MPFB2 assets required for `config` are loaded into memory.
 * Returns `true` when new assets were fetched so the caller knows to rebuild.
 */
export async function ensureMpfb2AssetsForConfig(config: CharacterConfig): Promise<boolean> {
  if (typeof fetch === 'undefined') return false;

  const hadBase = hasMpfb2BaseAssets();
  const hadRig = hasMpfb2RigAssets(config.mpfb2.rigPreset);
  const hadMasks = hasMpfb2SkinMasks();

  await Promise.all([
    preloadBaseAssets(),
    preloadRigAssets(config.mpfb2.rigPreset),
    preloadSkinMasks(),
  ]);

  const macroConfig = getMpfb2MacroConfig();
  const stack = computeMpfb2TargetStack(config, macroConfig);
  const targetPaths = stack.map((entry) => entry.path);
  const fetchedTargets = await preloadTargets(targetPaths);

  if (!commonTargetsWarmed) {
    commonTargetsWarmed = true;
    void preloadTargets(collectCommonInteractiveTargets());
  }

  return !hadBase || !hadRig || !hadMasks || fetchedTargets;
}
