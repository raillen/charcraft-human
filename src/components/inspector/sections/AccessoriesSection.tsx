import React, { useMemo, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { AccessoriesParams, MhPacksParams } from '../../../types/character';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';

interface AccessoriesSectionProps extends SliceSectionProps<AccessoriesParams> {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
}

type AccCategory = 'hat' | 'eyewear' | 'gloves' | 'facewear' | 'accessory';

export const AccessoriesSection: React.FC<AccessoriesSectionProps> = ({
  mhpacks,
  onPatchMhPacks,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [category, setCategory] = useState<AccCategory>('hat');

  const items = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === category) : []),
    [catalog, category]
  );

  const counts = catalog?.counts.slots ?? {};

  const equippedBadges = useMemo(() => {
    const out: Array<{ key: string; label: string; remove: () => void }> = [];
    const nameOf = (id: string | null) =>
      id ? catalog?.meshes.find((m) => m.id === id)?.name ?? id : null;
    if (mhpacks.hatId) {
      out.push({
        key: 'hat',
        label: `Chapéu: ${nameOf(mhpacks.hatId)}`,
        remove: () => onPatchMhPacks({ hatId: null, hatMaterialId: null }),
      });
    }
    if (mhpacks.eyewearId) {
      out.push({
        key: 'eyewear',
        label: `Óculos: ${nameOf(mhpacks.eyewearId)}`,
        remove: () => onPatchMhPacks({ eyewearId: null, eyewearMaterialId: null }),
      });
    }
    if (mhpacks.glovesId) {
      out.push({
        key: 'gloves',
        label: `Luvas: ${nameOf(mhpacks.glovesId)}`,
        remove: () => onPatchMhPacks({ glovesId: null, glovesMaterialId: null }),
      });
    }
    if (mhpacks.facewearId) {
      out.push({
        key: 'facewear',
        label: `Máscara: ${nameOf(mhpacks.facewearId)}`,
        remove: () => onPatchMhPacks({ facewearId: null, facewearMaterialId: null }),
      });
    }
    for (const acc of mhpacks.accessories) {
      out.push({
        key: `acc:${acc.id}`,
        label: nameOf(acc.id) ?? acc.id,
        remove: () =>
          onPatchMhPacks({
            accessories: mhpacks.accessories.filter((a) => a.id !== acc.id),
          }),
      });
    }
    return out;
  }, [catalog, mhpacks, onPatchMhPacks]);

  const multiIds = useMemo(() => mhpacks.accessories.map((a) => a.id), [mhpacks.accessories]);
  const multiMaterials = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const a of mhpacks.accessories) map[a.id] = a.materialId ?? null;
    return map;
  }, [mhpacks.accessories]);

  const singleId =
    category === 'hat'
      ? mhpacks.hatId
      : category === 'eyewear'
        ? mhpacks.eyewearId
        : category === 'gloves'
          ? mhpacks.glovesId
          : category === 'facewear'
            ? mhpacks.facewearId
            : null;
  const singleMatId =
    category === 'hat'
      ? mhpacks.hatMaterialId
      : category === 'eyewear'
        ? mhpacks.eyewearMaterialId
        : category === 'gloves'
          ? mhpacks.glovesMaterialId
          : category === 'facewear'
            ? mhpacks.facewearMaterialId
            : null;

  return (
    <div className="space-y-2.5">
      {equippedBadges.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {equippedBadges.map((b) => (
            <span
              key={b.key}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0f6858] dark:text-teal-300 text-[10px] font-medium"
            >
              <span className="max-w-36 truncate">{b.label}</span>
              <button
                type="button"
                onClick={b.remove}
                aria-label={`Remover ${b.label}`}
                className="hover:text-rose-500"
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-white/5 p-0.5 rounded-lg">
        {(
          [
            ['hat', `Chapéu (${counts.hat ?? 62})`],
            ['eyewear', `Óculos (${counts.eyewear ?? 15})`],
            ['gloves', `Luvas (${counts.gloves ?? 16})`],
            ['facewear', `Rosto (${counts.facewear ?? 2})`],
            ['accessory', `Extra (${counts.accessory ?? 43})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setCategory(id)}
            className={`py-1 px-0.5 text-[9.5px] font-medium rounded-md truncate transition-colors ${
              category === id
                ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {category === 'accessory' ? (
        <MhPackAssetPicker
          label="Acessórios (múltipla escolha)"
          items={items}
          selectedId={null}
          multiSelectedIds={multiIds}
          multiMaterials={multiMaterials}
          loading={loading}
          onSelect={() => {}}
          onToggleMulti={(item) => {
            const exists = mhpacks.accessories.some((a) => a.id === item.id);
            onPatchMhPacks({
              accessories: exists
                ? mhpacks.accessories.filter((a) => a.id !== item.id)
                : [...mhpacks.accessories, { id: item.id, materialId: item.defaultMaterialId ?? null }],
            });
          }}
          onSelectMultiMaterial={(id, matId) => {
            onPatchMhPacks({
              accessories: mhpacks.accessories.map((a) =>
                a.id === id ? { ...a, materialId: matId } : a
              ),
            });
          }}
        />
      ) : (
        <MhPackAssetPicker
          label={
            category === 'hat'
              ? 'Chapéu / Capacete'
              : category === 'eyewear'
                ? 'Óculos / Visor'
                : category === 'gloves'
                  ? 'Luvas'
                  : 'Máscara facial'
          }
          items={items}
          selectedId={singleId}
          selectedMaterialId={singleMatId}
          nullable
          nullLabel="Nenhum"
          loading={loading}
          onSelect={(id, mat) => {
            if (category === 'hat') onPatchMhPacks({ hatId: id, hatMaterialId: mat ?? null });
            else if (category === 'eyewear') onPatchMhPacks({ eyewearId: id, eyewearMaterialId: mat ?? null });
            else if (category === 'gloves') onPatchMhPacks({ glovesId: id, glovesMaterialId: mat ?? null });
            else onPatchMhPacks({ facewearId: id, facewearMaterialId: mat ?? null });
          }}
          onSelectMaterial={(mat) => {
            if (category === 'hat') onPatchMhPacks({ hatMaterialId: mat });
            else if (category === 'eyewear') onPatchMhPacks({ eyewearMaterialId: mat });
            else if (category === 'gloves') onPatchMhPacks({ glovesMaterialId: mat });
            else onPatchMhPacks({ facewearMaterialId: mat });
          }}
        />
      )}
    </div>
  );
};
