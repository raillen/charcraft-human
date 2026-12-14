import { useEffect, useMemo, useState } from 'react';
import {
  getBandaiCatalog,
  getCinevvaCatalog,
  getCmuCatalog,
  getMixamoSampleCatalog,
  loadCinevvaCatalogBrowser,
  type CinevvaClipInfo,
} from '../engine/animation/cinevva';

/**
 * Cinevva CC0 catalog followed by the Mixamo test clips (group 'mixamo'; their
 * packs are fetched from the three.js examples only when one is selected), the
 * bundled CMU mocap cycles ('cmu') and the Bandai Namco test clips ('bandai',
 * fetched from GitHub on demand).
 */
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

  const merged = useMemo(() => [...clips, ...getMixamoSampleCatalog(), ...getCmuCatalog(), ...getBandaiCatalog()], [clips]);
  return { clips: merged, loading };
}
