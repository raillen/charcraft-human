import * as THREE from 'three';

const textureCache = new Map<string, THREE.Texture>();
const retiredTextures: THREE.Texture[] = [];
const MAX_CACHE_SIZE = 72;
const MAX_RETIRED_TEXTURES = 48;

export function getOrCreateTexture(
  key: string,
  size: number,
  filter: 'nearest' | 'linear',
  isColor: boolean,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void
): THREE.Texture {
  const fullKey = `${key}|${size}|${filter}|${isColor ? 'c' : 'd'}`;
  const cached = textureCache.get(fullKey);
  if (cached) {
    // Refresh insertion order so frequently used textures are evicted last.
    textureCache.delete(fullKey);
    textureCache.set(fullKey, cached);
    return cached;
  }

  if (textureCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = textureCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = textureCache.get(oldestKey);
      textureCache.delete(oldestKey);
      if (oldest) {
        // Do not dispose immediately: the texture may still be bound to a live
        // material. Retire it and free it once the cache is cleared.
        retiredTextures.push(oldest);
        if (retiredTextures.length > MAX_RETIRED_TEXTURES) {
          retiredTextures.shift()?.dispose();
        }
      }
    }
  }

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    fallback.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    fallback.needsUpdate = true;
    textureCache.set(fullKey, fallback);
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = filter !== 'nearest';
  draw(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = filter === 'nearest' ? 1 : 4;
  if (filter === 'nearest') {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  } else {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
  }
  tex.needsUpdate = true;
  textureCache.set(fullKey, tex);
  return tex;
}

export function disposeTextureCache(): void {
  for (const texture of textureCache.values()) {
    texture.dispose();
  }
  textureCache.clear();
  for (const texture of retiredTextures) {
    texture.dispose();
  }
  retiredTextures.length = 0;
}
