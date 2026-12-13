import React, { useMemo } from 'react';
import { Stack, X } from '@phosphor-icons/react';
import type { MhPackCatalog, MhPackMeshAsset } from '../../../engine/mhpacks';
import type { MhPacksAccessorySelection, MhPacksParams } from '../../../types/character';
import type { MhPackPickerItem } from '../../controls/MhPackAssetPicker';

export type ClothingPrimarySlot = 'top' | 'dress' | 'suit' | 'bottom' | 'underwear' | 'footwear';

const SLOT_LABELS: Record<ClothingPrimarySlot, string> = {
  top: 'Blusa',
  dress: 'Vestido',
  suit: 'Traje',
  bottom: 'Inferior',
  underwear: 'Íntima',
  footwear: 'Calçado',
};

function getPrimarySlotId(mhpacks: MhPacksParams, slot: ClothingPrimarySlot): string | null {
  switch (slot) {
    case 'top':
      return mhpacks.topId;
    case 'dress':
      return mhpacks.dressId;
    case 'suit':
      return mhpacks.suitId;
    case 'bottom':
      return mhpacks.bottomId;
    case 'underwear':
      return mhpacks.underwearId;
    case 'footwear':
      return mhpacks.footwearId;
  }
}

function clearPrimarySlotPatch(slot: ClothingPrimarySlot): Partial<MhPacksParams> {
  switch (slot) {
    case 'top':
      return { topId: null, topMaterialId: null };
    case 'dress':
      return { dressId: null, dressMaterialId: null };
    case 'suit':
      return { suitId: null, suitMaterialId: null };
    case 'bottom':
      return { bottomId: null, bottomMaterialId: null };
    case 'underwear':
      return { underwearId: null, underwearMaterialId: null };
    case 'footwear':
      return { footwearId: null, footwearMaterialId: null };
  }
}

function setPrimarySlotPatch(
  slot: ClothingPrimarySlot,
  id: string | null,
  materialId: string | null
): Partial<MhPacksParams> {
  switch (slot) {
    case 'top':
      return { topId: id, topMaterialId: materialId };
    case 'dress':
      return { dressId: id, dressMaterialId: materialId };
    case 'suit':
      return { suitId: id, suitMaterialId: materialId };
    case 'bottom':
      return { bottomId: id, bottomMaterialId: materialId };
    case 'underwear':
      return { underwearId: id, underwearMaterialId: materialId };
    case 'footwear':
      return { footwearId: id, footwearMaterialId: materialId };
  }
}

export function getCombinedClothingSelection(
  mhpacks: MhPacksParams,
  slot: ClothingPrimarySlot,
  slotItems: readonly MhPackMeshAsset[]
): {
  selectedIds: string[];
  materialsById: Record<string, string | null>;
} {
  const slotIdSet = new Set(slotItems.map((m) => m.id));
  const selectedIds: string[] = [];
  const materialsById: Record<string, string | null> = {};

  const primaryId = getPrimarySlotId(mhpacks, slot);
  const primaryMat =
    slot === 'top'
      ? mhpacks.topMaterialId
      : slot === 'dress'
        ? mhpacks.dressMaterialId
        : slot === 'suit'
          ? mhpacks.suitMaterialId
          : slot === 'bottom'
            ? mhpacks.bottomMaterialId
            : slot === 'underwear'
              ? mhpacks.underwearMaterialId
              : mhpacks.footwearMaterialId;

  if (primaryId) {
    selectedIds.push(primaryId);
    materialsById[primaryId] = primaryMat ?? null;
  }

  for (const extra of mhpacks.extraClothes ?? []) {
    if (slotIdSet.has(extra.id) && !selectedIds.includes(extra.id)) {
      selectedIds.push(extra.id);
      materialsById[extra.id] = extra.materialId ?? null;
    }
  }

  return { selectedIds, materialsById };
}

export function toggleCombinedClothingItem(
  mhpacks: MhPacksParams,
  slot: ClothingPrimarySlot,
  slotItems: readonly MhPackMeshAsset[],
  item: MhPackPickerItem
): Partial<MhPacksParams> {
  const primaryId = getPrimarySlotId(mhpacks, slot);
  const extras = [...(mhpacks.extraClothes ?? [])];
  const slotIdSet = new Set(slotItems.map((m) => m.id));

  if (primaryId === item.id) {
    // Promote the first compatible extra item into primary so nothing gets orphaned
    const promoteIdx = extras.findIndex((e) => slotIdSet.has(e.id));
    if (promoteIdx >= 0) {
      const [promoted] = extras.splice(promoteIdx, 1);
      return {
        ...setPrimarySlotPatch(slot, promoted.id, promoted.materialId ?? null),
        extraClothes: extras,
      };
    }
    return clearPrimarySlotPatch(slot);
  }

  const extraIdx = extras.findIndex((e) => e.id === item.id);
  if (extraIdx >= 0) {
    extras.splice(extraIdx, 1);
    return { extraClothes: extras };
  }

  if (!primaryId) {
    return setPrimarySlotPatch(slot, item.id, item.defaultMaterialId ?? null);
  }

  extras.push({ id: item.id, materialId: item.defaultMaterialId ?? null });
  return { extraClothes: extras };
}

export function updateCombinedClothingMaterial(
  mhpacks: MhPacksParams,
  slot: ClothingPrimarySlot,
  itemId: string,
  materialId: string | null
): Partial<MhPacksParams> {
  if (getPrimarySlotId(mhpacks, slot) === itemId) {
    return setPrimarySlotPatch(slot, itemId, materialId);
  }
  const nextExtras: MhPacksAccessorySelection[] = (mhpacks.extraClothes ?? []).map((entry) =>
    entry.id === itemId ? { ...entry, materialId } : entry
  );
  return { extraClothes: nextExtras };
}

interface EquippedClothingBarProps {
  catalog: MhPackCatalog | null;
  mhpacks: MhPacksParams;
  multiLayer: boolean;
  onToggleMultiLayer: () => void;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
}

export const EquippedClothingBar: React.FC<EquippedClothingBarProps> = ({
  catalog,
  mhpacks,
  multiLayer,
  onToggleMultiLayer,
  onPatchMhPacks,
}) => {
  const badges = useMemo(() => {
    const out: Array<{ key: string; label: string; remove: () => void }> = [];
    const nameOf = (id: string) => catalog?.meshes.find((m) => m.id === id)?.name ?? id;

    const slots: ClothingPrimarySlot[] = ['top', 'dress', 'suit', 'bottom', 'underwear', 'footwear'];
    for (const slot of slots) {
      const id = getPrimarySlotId(mhpacks, slot);
      if (id) {
        out.push({
          key: `slot:${slot}`,
          label: `${SLOT_LABELS[slot]}: ${nameOf(id)}`,
          remove: () => onPatchMhPacks(clearPrimarySlotPatch(slot)),
        });
      }
    }

    for (const extra of mhpacks.extraClothes ?? []) {
      out.push({
        key: `extra:${extra.id}`,
        label: `Camada: ${nameOf(extra.id)}`,
        remove: () =>
          onPatchMhPacks({
            extraClothes: (mhpacks.extraClothes ?? []).filter((c) => c.id !== extra.id),
          }),
      });
    }
    return out;
  }, [catalog, mhpacks, onPatchMhPacks]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleMultiLayer}
          aria-pressed={multiLayer}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-medium transition-colors ${
            multiLayer
              ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0f6858] dark:text-teal-300'
              : 'border-slate-200/90 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:border-[#0f6858]/50'
          }`}
          title="Permite acumular várias peças dentro da mesma categoria (ex.: camisa + jaqueta)"
        >
          <Stack size={12} />
          <span>{multiLayer ? 'Camadas livres: ON' : 'Combinar múltiplas peças'}</span>
        </button>

        {badges.length > 0 && (
          <button
            type="button"
            onClick={() =>
              onPatchMhPacks({
                topId: null,
                topMaterialId: null,
                dressId: null,
                dressMaterialId: null,
                suitId: null,
                suitMaterialId: null,
                bottomId: null,
                bottomMaterialId: null,
                underwearId: null,
                underwearMaterialId: null,
                footwearId: null,
                footwearMaterialId: null,
                extraClothes: [],
              })
            }
            className="text-[10px] text-slate-400 hover:text-rose-500"
          >
            Limpar roupas
          </button>
        )}
      </div>

      {badges.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {badges.map((b) => (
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
    </div>
  );
};
