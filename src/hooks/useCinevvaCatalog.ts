import { useEffect, useState } from 'react';
import {
  getCinevvaCatalog,
  loadCinevvaCatalogBrowser,
  type CinevvaClipInfo,
} from '../engine/animation/cinevva';

export function useCinevvaCatalog(): {
  clips: readonly CinevvaClipInfo[];
  loading: boolean;
} {
  const [clips, setClips] = useState<readonly CinevvaClipInfo[]>(() => getCinevvaCatalog());
  const [loading, setLoading] = useState<boolean>(() => getCinevvaCatalog().length === 0);

  useEffect(() => {
    if (clips.length > 0) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void loadCinevvaCatalogBrowser()
      .then((loaded) => {
        if (!active) return;
        setClips(loaded);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clips.length]);

  return { clips, loading };
}
