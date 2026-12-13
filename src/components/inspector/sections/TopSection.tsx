import React, { useMemo, useState } from 'react';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { MhPacksParams, TopClothingParams } from '../../../types/character';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { LockProps, SliceSectionProps } from '../types';
import {
  EquippedClothingBar,
  getCombinedClothingSelection,
  toggleCombinedClothingItem,
  updateCombinedClothingMaterial,
} from './EquippedClothingBar';

interface TopSectionProps extends SliceSectionProps<TopClothingParams>, LockProps {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  multiLayer?: boolean;
  onToggleMultiLayer?: () => void;
}

type TopCategory = 'top' | 'dress' | 'suit';

export const TopSection: React.FC<TopSectionProps> = ({
  mhpacks,
  onPatchMhPacks,
  multiLayer: controlledMultiLayer,
  onToggleMultiLayer,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [category, setCategory] = useState<TopCategory>(() =>
    mhpacks.suitId ? 'suit' : mhpacks.dressId ? 'dress' : 'top'
  );
  const [localMultiLayer, setLocalMultiLayer] = useState(true);
  const multiLayer = controlledMultiLayer ?? localMultiLayer;
  const toggleMultiLayer = onToggleMultiLayer ?? (() => setLocalMultiLayer((v) => !v));

  const items = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === category) : []),
    [catalog, category]
  );

  const counts = catalog?.counts.slots ?? {};

  const selectedId =
    category === 'top' ? mhpacks.topId : category === 'dress' ? mhpacks.dressId : mhpacks.suitId;
  const selectedMaterialId =
    category === 'top'
      ? mhpacks.topMaterialId
      : category === 'dress'
        ? mhpacks.dressMaterialId
        : mhpacks.suitMaterialId;

  const { selectedIds, materialsById } = useMemo(
    () => getCombinedClothingSelection(mhpacks, category, items),
    [mhpacks, category, items]
  );

  const handleSelect = (id: string | null, defaultMat?: string | null) => {
    const nextMat = id ? (defaultMat ?? null) : null;
    if (category === 'top') {
      onPatchMhPacks({ topId: id, topMaterialId: nextMat });
    } else if (category === 'dress') {
      onPatchMhPacks({ dressId: id, dressMaterialId: nextMat });
    } else {
      onPatchMhPacks({ suitId: id, suitMaterialId: nextMat });
    }
  };

  const handleSelectMaterial = (matId: string | null) => {
    if (category === 'top') onPatchMhPacks({ topMaterialId: matId });
    else if (category === 'dress') onPatchMhPacks({ dressMaterialId: matId });
    else onPatchMhPacks({ suitMaterialId: matId });
  };

  return (
    <div className="space-y-2.5">
      <EquippedClothingBar
        catalog={catalog}
        mhpacks={mhpacks}
        multiLayer={multiLayer}
        onToggleMultiLayer={toggleMultiLayer}
        onPatchMhPacks={onPatchMhPacks}
      />

      <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-white/5 p-0.5 rounded-lg">
        {(
          [
            ['top', `Blusas (${counts.top ?? 43})`],
            ['dress', `Vestidos (${counts.dress ?? 62})`],
            ['suit', `Trajes (${counts.suit ?? 49})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setCategory(id)}
            className={`py-1 text-[10.5px] font-medium rounded-md transition-colors ${
              category === id
                ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {multiLayer ? (
        <MhPackAssetPicker
          label={
            category === 'top'
              ? 'Peças superiores (camadas livres)'
              : category === 'dress'
                ? 'Vestidos (camadas livres)'
                : 'Trajes (camadas livres)'
          }
          items={items}
          selectedId={null}
          multiSelectedIds={selectedIds}
          multiMaterials={materialsById}
          loading={loading}
          onSelect={() => {}}
          onToggleMulti={(item) =>
            onPatchMhPacks(toggleCombinedClothingItem(mhpacks, category, items, item))
          }
          onSelectMultiMaterial={(id, matId) =>
            onPatchMhPacks(updateCombinedClothingMaterial(mhpacks, category, id, matId))
          }
        />
      ) : (
        <MhPackAssetPicker
          label={category === 'top' ? 'Peça superior' : category === 'dress' ? 'Vestido' : 'Traje completo'}
          items={items}
          selectedId={selectedId}
          selectedMaterialId={selectedMaterialId}
          nullable
          nullLabel="Nenhuma peça"
          loading={loading}
          onSelect={handleSelect}
          onSelectMaterial={handleSelectMaterial}
        />
      )}
    </div>
  );
};
