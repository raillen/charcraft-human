import { useEffect, useState } from 'react';
import { CINEVVA_DEFAULT_BASE_URL } from '../engine/animation/cinevva';
import type { ThumbnailFile } from '../engine/animation/cinevva/thumbnails';

let cached: ThumbnailFile | null = null;
let pending: Promise<ThumbnailFile | null> | null = null;

function loadThumbnails(): Promise<ThumbnailFile | null> {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = fetch(`${CINEVVA_DEFAULT_BASE_URL.replace(/\/+$/, '')}/thumbnails.json`)
      .then((res) => (res.ok ? (res.json() as Promise<ThumbnailFile>) : null))
      .then((file) => {
        cached = file;
        return file;
      })
      .catch(() => null);
  }
  return pending;
}

/** Baked stick-figure thumbnails for the clip library, fetched once on demand. */
export function useClipThumbnails(): ThumbnailFile | null {
  const [file, setFile] = useState<ThumbnailFile | null>(cached);
  useEffect(() => {
    if (file) return;
    let active = true;
    void loadThumbnails().then((loaded) => {
      if (active) setFile(loaded);
    });
    return () => {
      active = false;
    };
  }, [file]);
  return file;
}
