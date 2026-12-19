import * as THREE from 'three';
import { LEGACY_HAIR_TO_MHPACK } from '../../core/catalog';
import { CharacterConfig } from '../../types/character';
import { shouldSuppressWardrobeSlot } from '../creature/creatureConfig';
import type { LoadedCinevvaClip } from '../animation/cinevva/loader';
import { parseMpfb2TargetText } from '../styles/mpfb2/data';
import type { Mpfb2VertexDeltas } from '../styles/mpfb2/types';
import { bvhPoseToLoadedClip } from './bvhPose';
import { parseMhcloBinding } from './mhcloFitter';
import { parseMhPackObj } from './objParser';
import type {
  MhcloBindingData,
  MhPackCatalog,
  MhPackMaterial,
  MhPackMeshAsset,
  MhPackPoseAsset,
  MhPackProxyAsset,
  MhPackSkinAsset,
  MhPackTargetAsset,
  ParsedObjMesh,
} from './types';
import { resolveAssetBaseUrl } from '../assetBase';

function resolveMhPacksBaseUrl(): string {
  return `${resolveAssetBaseUrl()}mhpacks`;
}

export function resolveMhPackPublicUrl(relativePath: string): string {
  return `${resolveMhPacksBaseUrl()}/${relativePath}`;
}

interface NodeBuiltins {
  fs: typeof import('node:fs');
  path: typeof import('node:path');
  zlib: typeof import('node:zlib');
  cwd: string;
}

function getNodeBuiltins(): NodeBuiltins | null {
  const proc = (globalThis as {
    process?: { getBuiltinModule?: (id: string) => unknown; cwd?: () => string };
  }).process;
  const getter = proc?.getBuiltinModule;
  if (typeof getter !== 'function' || typeof proc?.cwd !== 'function') return null;
  try {
    return {
      fs: getter('node:fs') as typeof import('node:fs'),
      path: getter('node:path') as typeof import('node:path'),
      zlib: getter('node:zlib') as typeof import('node:zlib'),
      cwd: proc.cwd(),
    };
  } catch {
    return null;
  }
}

function readLocalAssetBytes(relativePath: string): Uint8Array | null {
  const node = getNodeBuiltins();
  if (!node) return null;
  const fullPath = node.path.join(node.cwd, 'public/assets/mhpacks', relativePath);
  if (!node.fs.existsSync(fullPath)) return null;
  const buf = node.fs.readFileSync(fullPath);
  const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  if (isGzip) {
    return new Uint8Array(node.zlib.gunzipSync(buf));
  }
  return new Uint8Array(buf);
}

async function decodePossiblyGzippedText(response: Response): Promise<string> {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) {
    return new TextDecoder().decode(bytes);
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream unavailable for MakeHuman .gz assets');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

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

async function fetchMhPackText(relativePath: string): Promise<string | null> {
  const local = readLocalAssetBytes(relativePath);
  if (local) return new TextDecoder().decode(local);
  if (typeof fetch === 'undefined') return null;
  try {
    const resp = await fetchWithRetry(resolveMhPackPublicUrl(relativePath));
    if (!resp.ok) return null;
    return decodePossiblyGzippedText(resp);
  } catch {
    return null;
  }
}

// --- Caches ---
let catalogCache: MhPackCatalog | null = null;
let meshByIdCache: Map<string, MhPackMeshAsset> | null = null;
let skinByIdCache: Map<string, MhPackSkinAsset> | null = null;
let targetByIdCache: Map<string, MhPackTargetAsset> | null = null;
let proxyByIdCache: Map<string, MhPackProxyAsset> | null = null;
let poseByIdCache: Map<string, MhPackPoseAsset> | null = null;

const objCache = new Map<string, ParsedObjMesh>();
const bindingCache = new Map<string, MhcloBindingData>();
const targetDeltasCache = new Map<string, Mpfb2VertexDeltas>();
const textureCache = new Map<string, THREE.Texture>();
const bvhClipCache = new Map<string, LoadedCinevvaClip>();
const inFlight = new Map<string, Promise<unknown>>();
let mhPacksAssetVersion = 0;

export function getMhPacksAssetVersion(): number {
  return mhPacksAssetVersion;
}

function indexCatalog(cat: MhPackCatalog): void {
  catalogCache = cat;
  meshByIdCache = new Map(cat.meshes.map((m) => [m.id, m]));
  skinByIdCache = new Map(cat.skins.map((s) => [s.id, s]));
  targetByIdCache = new Map(cat.targets.map((t) => [t.id, t]));
  proxyByIdCache = new Map(cat.proxies.map((p) => [p.id, p]));
  poseByIdCache = new Map(cat.poses.map((p) => [p.id, p]));
  mhPacksAssetVersion++;
}

export function getMhPackCatalogSync(): MhPackCatalog | null {
  if (catalogCache) return catalogCache;
  const local = readLocalAssetBytes('catalog.json');
  if (!local) return null;
  const parsed = JSON.parse(new TextDecoder().decode(local)) as MhPackCatalog;
  indexCatalog(parsed);
  return parsed;
}

export async function loadMhPackCatalog(): Promise<MhPackCatalog | null> {
  const sync = getMhPackCatalogSync();
  if (sync) return sync;
  const key = 'catalog';
  const existing = inFlight.get(key) as Promise<MhPackCatalog | null> | undefined;
  if (existing) return existing;

  const task = fetchMhPackText('catalog.json')
    .then((raw) => {
      if (!raw) return null;
      const parsed = JSON.parse(raw) as MhPackCatalog;
      indexCatalog(parsed);
      return parsed;
    })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, task);
  return task;
}

export function getMhPackMeshMeta(id: string): MhPackMeshAsset | null {
  getMhPackCatalogSync();
  return meshByIdCache?.get(id) ?? null;
}

export function getMhPackSkinMeta(id: string): MhPackSkinAsset | null {
  getMhPackCatalogSync();
  return skinByIdCache?.get(id) ?? null;
}

export function getMhPackTargetMeta(id: string): MhPackTargetAsset | null {
  getMhPackCatalogSync();
  return targetByIdCache?.get(id) ?? null;
}

export function getMhPackProxyMeta(id: string): MhPackProxyAsset | null {
  getMhPackCatalogSync();
  return proxyByIdCache?.get(id) ?? null;
}

export function getMhPackPoseMeta(id: string): MhPackPoseAsset | null {
  getMhPackCatalogSync();
  return poseByIdCache?.get(id) ?? null;
}

export function getLoadedMhPackObj(objPath: string): ParsedObjMesh | null {
  const cached = objCache.get(objPath);
  if (cached) return cached;
  const local = readLocalAssetBytes(objPath);
  if (!local) return null;
  const parsed = parseMhPackObj(new TextDecoder().decode(local));
  objCache.set(objPath, parsed);
  return parsed;
}

export function getLoadedMhPackBinding(bindingPath: string): MhcloBindingData | null {
  const cached = bindingCache.get(bindingPath);
  if (cached) return cached;
  const local = readLocalAssetBytes(bindingPath);
  if (!local) return null;
  const parsed = parseMhcloBinding(new TextDecoder().decode(local));
  bindingCache.set(bindingPath, parsed);
  return parsed;
}

export function getLoadedMhPackTarget(targetIdOrPath: string): Mpfb2VertexDeltas {
  const meta = getMhPackTargetMeta(targetIdOrPath);
  const relPath = meta ? meta.path : targetIdOrPath;
  const cached = targetDeltasCache.get(relPath);
  if (cached) return cached;
  const local = readLocalAssetBytes(relPath);
  if (!local) return new Map();
  const parsed = parseMpfb2TargetText(new TextDecoder().decode(local));
  targetDeltasCache.set(relPath, parsed);
  return parsed;
}

export function getLoadedMhPackTexture(texPath: string): THREE.Texture | null {
  return textureCache.get(texPath) ?? null;
}

export function getLoadedMhPackBvhPose(poseId: string): LoadedCinevvaClip | null {
  const cached = bvhClipCache.get(poseId);
  if (cached) return cached;
  const meta = getMhPackPoseMeta(poseId);
  if (!meta) return null;
  const local = readLocalAssetBytes(meta.path);
  if (!local) return null;
  const loaded = bvhPoseToLoadedClip(meta, new TextDecoder().decode(local));
  bvhClipCache.set(poseId, loaded);
  return loaded;
}

async function loadObjAsync(objPath: string): Promise<boolean> {
  if (getLoadedMhPackObj(objPath)) return false;
  const key = `obj:${objPath}`;
  if (inFlight.has(key)) {
    await inFlight.get(key);
    return false;
  }
  const task = fetchMhPackText(objPath)
    .then((raw) => {
      if (!raw) return;
      objCache.set(objPath, parseMhPackObj(raw));
      mhPacksAssetVersion++;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  await task;
  return objCache.has(objPath);
}

async function loadBindingAsync(bindingPath: string): Promise<boolean> {
  if (getLoadedMhPackBinding(bindingPath)) return false;
  const key = `bind:${bindingPath}`;
  if (inFlight.has(key)) {
    await inFlight.get(key);
    return false;
  }
  const task = fetchMhPackText(bindingPath)
    .then((raw) => {
      if (!raw) return;
      bindingCache.set(bindingPath, parseMhcloBinding(raw));
      mhPacksAssetVersion++;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  await task;
  return bindingCache.has(bindingPath);
}

async function loadTargetAsync(targetId: string): Promise<boolean> {
  const meta = getMhPackTargetMeta(targetId);
  const relPath = meta ? meta.path : targetId;
  if (targetDeltasCache.has(relPath)) return false;
  const local = readLocalAssetBytes(relPath);
  if (local) {
    targetDeltasCache.set(relPath, parseMpfb2TargetText(new TextDecoder().decode(local)));
    mhPacksAssetVersion++;
    return true;
  }
  const key = `tgt:${relPath}`;
  if (inFlight.has(key)) {
    await inFlight.get(key);
    return false;
  }
  const task = fetchMhPackText(relPath)
    .then((raw) => {
      targetDeltasCache.set(relPath, raw ? parseMpfb2TargetText(raw) : new Map());
      mhPacksAssetVersion++;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  await task;
  return targetDeltasCache.has(relPath);
}

const sharedTexLoader = typeof document !== 'undefined' ? new THREE.TextureLoader() : null;

// Bound texture-cache growth during long browsing sessions: evict oldest
// entries (GPU dispose + drop JS reference). Still-referenced textures held
// by live materials survive via the material; evicted ones reload on demand.
const MAX_CACHED_TEXTURES = 96;
function trimTextureCache(): void {
  while (textureCache.size > MAX_CACHED_TEXTURES) {
    const oldest = textureCache.keys().next().value as string | undefined;
    if (!oldest) break;
    const tex = textureCache.get(oldest);
    textureCache.delete(oldest);
    tex?.dispose();
  }
}

async function loadTextureAsync(texPath: string, srgb: boolean): Promise<boolean> {
  if (textureCache.has(texPath) || !sharedTexLoader) return false;
  const key = `tex:${texPath}`;
  if (inFlight.has(key)) {
    await inFlight.get(key);
    return false;
  }
  const task = sharedTexLoader
    .loadAsync(resolveMhPackPublicUrl(texPath))
    .then((tex) => {
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.flipY = true;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      // Cloth prints and weaves shimmer/smear at grazing angles while the body
      // animates without anisotropic filtering (three's default is 1). The
      // renderer clamps this to the GPU's maximum.
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      textureCache.set(texPath, tex);
      trimTextureCache();
      mhPacksAssetVersion++;
    })
    .catch(() => {})
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  await task;
  return textureCache.has(texPath);
}

async function loadBvhPoseAsync(poseId: string): Promise<boolean> {
  if (getLoadedMhPackBvhPose(poseId)) return false;
  const meta = getMhPackPoseMeta(poseId);
  if (!meta) return false;
  const key = `pose:${poseId}`;
  if (inFlight.has(key)) {
    await inFlight.get(key);
    return false;
  }
  const task = fetchMhPackText(meta.path)
    .then((raw) => {
      if (!raw) return;
      bvhClipCache.set(poseId, bvhPoseToLoadedClip(meta, raw));
      mhPacksAssetVersion++;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  await task;
  return bvhClipCache.has(poseId);
}

export interface ActiveMhPackSelection {
  mesh: MhPackMeshAsset;
  material: MhPackMaterial;
}

export function resolveEffectiveHairId(config: CharacterConfig): string | null {
  const raw = config.mhpacks.hairId;
  if (raw === 'none') return null;
  if (raw && raw.trim().length > 0) return raw;
  return LEGACY_HAIR_TO_MHPACK[config.hair.style] ?? null;
}

export function collectActiveMhPackMeshes(config: CharacterConfig): ActiveMhPackSelection[] {
  if (!config.mhpacks.enabled) return [];
  const cat = getMhPackCatalogSync();
  if (!cat) return [];

  const result: ActiveMhPackSelection[] = [];
  const seenMeshIds = new Set<string>();
  const pushMesh = (id: string | null, materialId: string | null | undefined) => {
    if (!id || id === 'none' || seenMeshIds.has(id)) return;
    const mesh = getMhPackMeshMeta(id);
    if (!mesh) return;
    const mat =
      (materialId ? mesh.materials.find((m) => m.id === materialId) : undefined) ??
      mesh.materials.find((m) => m.id === mesh.defaultMaterialId) ??
      mesh.materials[0];
    if (mat) {
      seenMeshIds.add(id);
      result.push({ mesh, material: mat });
    }
  };

  const baseMeshOnly = config.rig.showBaseMesh;

  // Facial hair, eyebrows, eyelashes, eyes, teeth, tongue belong to head anatomy
  pushMesh(config.mhpacks.eyebrowsId, config.mhpacks.eyebrowsMaterialId);
  pushMesh(config.mhpacks.eyelashesId, config.mhpacks.eyelashesMaterialId);
  pushMesh(config.mhpacks.eyesId, config.mhpacks.eyesMaterialId);
  pushMesh(config.mhpacks.teethId, config.mhpacks.teethMaterialId);
  pushMesh(config.mhpacks.tongueId, config.mhpacks.tongueMaterialId);
  pushMesh(config.mhpacks.facialhairId, config.mhpacks.facialhairMaterialId);

  if (!baseMeshOnly) {
    const cr = config.creature;
    pushMesh(resolveEffectiveHairId(config), config.mhpacks.hairMaterialId);
    if (!shouldSuppressWardrobeSlot('underwear', cr)) {
      pushMesh(config.mhpacks.underwearId, config.mhpacks.underwearMaterialId);
    }
    if (!shouldSuppressWardrobeSlot('bottom', cr)) {
      pushMesh(config.mhpacks.bottomId, config.mhpacks.bottomMaterialId);
    }
    pushMesh(config.mhpacks.topId, config.mhpacks.topMaterialId);
    if (!shouldSuppressWardrobeSlot('dress', cr)) {
      pushMesh(config.mhpacks.dressId, config.mhpacks.dressMaterialId);
    }
    if (!shouldSuppressWardrobeSlot('suit', cr)) {
      pushMesh(config.mhpacks.suitId, config.mhpacks.suitMaterialId);
    }
    if (!shouldSuppressWardrobeSlot('footwear', cr)) {
      pushMesh(config.mhpacks.footwearId, config.mhpacks.footwearMaterialId);
    }
    pushMesh(config.mhpacks.glovesId, config.mhpacks.glovesMaterialId);
    pushMesh(config.mhpacks.hatId, config.mhpacks.hatMaterialId);
    pushMesh(config.mhpacks.eyewearId, config.mhpacks.eyewearMaterialId);
    pushMesh(config.mhpacks.facewearId, config.mhpacks.facewearMaterialId);
    for (const cloth of config.mhpacks.extraClothes ?? []) {
      const meta = getMhPackMeshMeta(cloth.id);
      if (meta && shouldSuppressWardrobeSlot(meta.slot, cr)) continue;
      pushMesh(cloth.id, cloth.materialId);
    }
    for (const acc of config.mhpacks.accessories) {
      pushMesh(acc.id, acc.materialId);
    }
  }

  return result;
}

/**
 * Preloads catalog + all `.obj.gz`, `.mhclo.gz`, `.proxy.gz`, `.target.gz`,
 * `.bvh.gz`, and `.webp` textures required for `config`. Returns `true` if any
 * new asset arrived so callers can rebuild cleanly.
 */
export async function ensureMhPacksForConfig(config: CharacterConfig): Promise<boolean> {
  if (!config.mhpacks.enabled) return false;
  const hadCatalog = catalogCache !== null;
  const cat = await loadMhPackCatalog();
  if (!cat) return false;

  const jobs: Array<Promise<boolean>> = [];

  const active = collectActiveMhPackMeshes(config);
  for (const { mesh, material } of active) {
    jobs.push(loadObjAsync(mesh.obj));
    jobs.push(loadBindingAsync(mesh.mhclo));
    if (material.diffuseTexture) jobs.push(loadTextureAsync(material.diffuseTexture, true));
    if (material.normalTexture) jobs.push(loadTextureAsync(material.normalTexture, false));
    if (material.bumpTexture) jobs.push(loadTextureAsync(material.bumpTexture, false));
  }

  if (config.mhpacks.skinId) {
    const skin = getMhPackSkinMeta(config.mhpacks.skinId);
    if (skin) {
      if (skin.material.diffuseTexture) jobs.push(loadTextureAsync(skin.material.diffuseTexture, true));
      if (skin.material.normalTexture) jobs.push(loadTextureAsync(skin.material.normalTexture, false));
    }
  }

  if (config.mhpacks.proxyId) {
    const proxy = getMhPackProxyMeta(config.mhpacks.proxyId);
    if (proxy) {
      jobs.push(loadObjAsync(proxy.obj));
      jobs.push(loadBindingAsync(proxy.proxy));
    }
  }

  for (const [targetId, weight] of Object.entries(config.mhpacks.morphTargets)) {
    if (Math.abs(weight) > 1e-4) {
      jobs.push(loadTargetAsync(targetId));
    }
  }

  if (config.mhpacks.poseId) {
    jobs.push(loadBvhPoseAsync(config.mhpacks.poseId));
  }

  const results = await Promise.all(jobs);
  return !hadCatalog || results.some(Boolean);
}

export function clearMhPackCaches(): void {
  catalogCache = null;
  meshByIdCache = null;
  skinByIdCache = null;
  targetByIdCache = null;
  proxyByIdCache = null;
  poseByIdCache = null;
  objCache.clear();
  bindingCache.clear();
  targetDeltasCache.clear();
  for (const tex of textureCache.values()) tex.dispose();
  textureCache.clear();
  bvhClipCache.clear();
  mhPacksAssetVersion++;
}
