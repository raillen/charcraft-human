import { useEffect, useState } from 'react';
import {
  getMhPackCatalogSync,
  loadMhPackCatalog,
  type MhPackCatalog,
} from '../engine/mhpacks';

export function useMhPackCatalog(): {
  catalog: MhPackCatalog | null;
  loading: boolean;
} {
  const [catalog, setCatalog] = useState<MhPackCatalog | null>(() => getMhPackCatalogSync());
  const [loading, setLoading] = useState<boolean>(() => !getMhPackCatalogSync());

  useEffect(() => {
    if (catalog) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void loadMhPackCatalog().then((loaded) => {
      if (!active) return;
      if (loaded) setCatalog(loaded);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [catalog]);

  return { catalog, loading };
}
