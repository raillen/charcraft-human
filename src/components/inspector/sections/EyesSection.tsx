import React, { useMemo, useState } from 'react';
import { CREATURE_PUPIL_OPTIONS, EYEBROW_OPTIONS, EYE_OPTIONS, MOUTH_OPTIONS } from '../../../core/catalog';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { ArtStyleId, CreatureParams, EyesAndExpressionParams, FaceExpression, MhPacksParams, Mpfb2Params } from '../../../types/character';
import { ColorField, SelectField, SliderField, SwitchField, ThumbnailGridField } from '../../InspectorControls';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';

export interface EyesSectionProps extends SliceSectionProps<EyesAndExpressionParams> {
  artStyle: ArtStyleId;
  mpfb2: Mpfb2Params;
  mhpacks: MhPacksParams;
  creature: CreatureParams;
  onPatchMpfb2: (patch: Partial<Mpfb2Params>) => void;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  onPatchCreature: (patch: Partial<CreatureParams>) => void;
  onExpressionChange: (expression: FaceExpression) => void;
}

type PackFaceSlot = 'eyes' | 'eyebrows' | 'eyelashes' | 'teeth' | 'tongue';

export const EyesSection: React.FC<EyesSectionProps> = ({
  artStyle,
  value,
  mpfb2,
  mhpacks,
  creature,
  onPatch,
  onPatchMpfb2,
  onPatchMhPacks,
  onPatchCreature,
  onExpressionChange,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [packSlot, setPackSlot] = useState<PackFaceSlot>('eyes');

  const packItems = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === packSlot) : []),
    [catalog, packSlot]
  );
  const selectedId =
    packSlot === 'eyes'
      ? mhpacks.eyesId
      : packSlot === 'eyebrows'
        ? mhpacks.eyebrowsId
        : packSlot === 'eyelashes'
          ? mhpacks.eyelashesId
          : packSlot === 'teeth'
            ? mhpacks.teethId
            : mhpacks.tongueId;
  const selectedMatId =
    packSlot === 'eyes'
      ? mhpacks.eyesMaterialId
      : packSlot === 'eyebrows'
        ? mhpacks.eyebrowsMaterialId
        : packSlot === 'eyelashes'
          ? mhpacks.eyelashesMaterialId
          : packSlot === 'teeth'
            ? mhpacks.teethMaterialId
            : mhpacks.tongueMaterialId;

  return (
  <>
    <SelectField
      label="Expressão facial"
      value={value.expression}
      options={[
        { id: 'happy', label: 'Feliz' },
        { id: 'neutral', label: 'Neutra' },
        { id: 'confident', label: 'Confiante' },
        { id: 'playful', label: 'Divertida' },
        { id: 'surprised', label: 'Surpresa' },
        { id: 'angry', label: 'Irritada' },
        { id: 'sad', label: 'Triste' },
      ]}
      onChange={onExpressionChange}
    />
    {artStyle === 'mpfb2' && (
      <SwitchField
        label="Expressões faciais via morphs MPFB2"
        checked={mpfb2.facialMorphExpressions}
        onChange={(facialMorphExpressions) => onPatchMpfb2({ facialMorphExpressions })}
      />
    )}

    <div className="pt-2 pb-1 mt-1 border-t border-[#E2E5EA] dark:border-[#262B35] space-y-2">
      <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
        Olhos, Sobrancelhas, Cílios &amp; Boca (MakeHuman)
      </span>
      <div className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-white/5 p-0.5 rounded-lg">
        {(
          [
            ['eyes', 'Olhos'],
            ['eyebrows', 'Sobran.'],
            ['eyelashes', 'Cílios'],
            ['teeth', 'Dentes'],
            ['tongue', 'Língua'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPackSlot(id)}
            className={`py-1 px-0.5 text-[9.5px] font-medium rounded-md truncate transition-colors ${
              packSlot === id
                ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <MhPackAssetPicker
        label={
          packSlot === 'eyes'
            ? 'Olhos 3D & Íris (Pack)'
            : packSlot === 'eyebrows'
              ? 'Sobrancelhas (Pack)'
              : packSlot === 'eyelashes'
                ? 'Cílios (Pack)'
                : packSlot === 'teeth'
                  ? 'Arcada Dentária (Pack)'
                  : 'Língua (Pack)'
        }
        items={packItems}
        selectedId={selectedId}
        selectedMaterialId={selectedMatId}
        nullable
        nullLabel="Padrão / Nenhum"
        loading={loading}
        onSelect={(id, mat) => {
          if (packSlot === 'eyes') onPatchMhPacks({ eyesId: id, eyesMaterialId: mat ?? null });
          else if (packSlot === 'eyebrows') onPatchMhPacks({ eyebrowsId: id, eyebrowsMaterialId: mat ?? null });
          else if (packSlot === 'eyelashes') onPatchMhPacks({ eyelashesId: id, eyelashesMaterialId: mat ?? null });
          else if (packSlot === 'teeth') onPatchMhPacks({ teethId: id, teethMaterialId: mat ?? null });
          else onPatchMhPacks({ tongueId: id, tongueMaterialId: mat ?? null });
        }}
        onSelectMaterial={(mat) => {
          if (packSlot === 'eyes') onPatchMhPacks({ eyesMaterialId: mat });
          else if (packSlot === 'eyebrows') onPatchMhPacks({ eyebrowsMaterialId: mat });
          else if (packSlot === 'eyelashes') onPatchMhPacks({ eyelashesMaterialId: mat });
          else if (packSlot === 'teeth') onPatchMhPacks({ teethMaterialId: mat });
          else onPatchMhPacks({ tongueMaterialId: mat });
        }}
      />
    </div>
    <ThumbnailGridField
      label="Estilo dos olhos"
      kind="eye"
      columns={4}
      accent={value.eyeColor}
      value={value.eyeStyle}
      options={EYE_OPTIONS}
      onChange={(eyeStyle) => onPatch({ eyeStyle })}
    />
    <ColorField label="Cor da íris" value={value.eyeColor} onChange={(eyeColor) => onPatch({ eyeColor })} />
    <SelectField
      label="Formato da pupila"
      value={creature.pupilShape}
      options={CREATURE_PUPIL_OPTIONS}
      onChange={(pupilShape) => onPatchCreature({ pupilShape })}
    />
    <SliderField label="Escala dos olhos" value={value.eyeScale} min={0.65} max={1.4} defaultValue={1.05} onChange={(eyeScale) => onPatch({ eyeScale })} />
    <SliderField label="Espaçamento" value={value.eyeSpacing} min={0.75} max={1.3} defaultValue={1} onChange={(eyeSpacing) => onPatch({ eyeSpacing })} />
    <SliderField label="Altura dos olhos" value={value.eyeHeight} min={-0.15} max={0.15} defaultValue={0} onChange={(eyeHeight) => onPatch({ eyeHeight })} />
    <SliderField label="Rotação dos olhos" value={value.eyeRotation} min={-20} max={20} step={1} unit="°" defaultValue={0} onChange={(eyeRotation) => onPatch({ eyeRotation })} />
    <SliderField label="Tamanho da íris" value={value.irisSize} min={0.6} max={1.4} defaultValue={1} onChange={(irisSize) => onPatch({ irisSize })} />
    <SliderField label="Tamanho da pupila" value={value.pupilSize} min={0.6} max={1.3} defaultValue={1} onChange={(pupilSize) => onPatch({ pupilSize })} />
    <SliderField label="Arredondamento dos olhos" value={value.eyeRoundness} min={0.7} max={1.3} defaultValue={1} onChange={(eyeRoundness) => onPatch({ eyeRoundness })} />
    <SliderField label="Cílios" value={value.lashLength} min={0} max={1} defaultValue={0.45} onChange={(lashLength) => onPatch({ lashLength })} />
    <SliderField label="Velocidade do piscar" value={value.blinkSpeed} min={0.5} max={2} defaultValue={1} onChange={(blinkSpeed) => onPatch({ blinkSpeed })} />
    <SliderField label="Intensidade do piscar" value={value.blinkAmount} min={0} max={1} defaultValue={0.9} onChange={(blinkAmount) => onPatch({ blinkAmount })} />

    <ThumbnailGridField
      label="Sobrancelhas"
      kind="eyebrow"
      columns={4}
      value={value.eyebrowStyle}
      options={EYEBROW_OPTIONS}
      onChange={(eyebrowStyle) => onPatch({ eyebrowStyle })}
    />
    <ColorField label="Cor das sobrancelhas" value={value.eyebrowColor} onChange={(eyebrowColor) => onPatch({ eyebrowColor })} />
    <SliderField label="Espessura sobrancelha" value={value.eyebrowThickness} min={0.6} max={1.5} defaultValue={1} onChange={(eyebrowThickness) => onPatch({ eyebrowThickness })} />
    <SliderField label="Arco da sobrancelha" value={value.eyebrowArch} min={0} max={1} defaultValue={0.45} onChange={(eyebrowArch) => onPatch({ eyebrowArch })} />
    <SliderField label="Comprimento da sobrancelha" value={value.eyebrowLength} min={0.8} max={1.2} defaultValue={1} onChange={(eyebrowLength) => onPatch({ eyebrowLength })} />

    <ThumbnailGridField
      label="Boca"
      kind="mouth"
      columns={3}
      accent={value.lipColor}
      value={value.mouthStyle}
      options={MOUTH_OPTIONS}
      onChange={(mouthStyle) => onPatch({ mouthStyle })}
    />
    <SliderField label="Escala da boca" value={value.mouthScale} min={0.65} max={1.4} defaultValue={1} onChange={(mouthScale) => onPatch({ mouthScale })} />
    <SliderField label="Largura da boca" value={value.mouthWidth} min={0.8} max={1.2} defaultValue={1} onChange={(mouthWidth) => onPatch({ mouthWidth })} />
    <SliderField label="Altura da boca" value={value.mouthHeight} min={-0.15} max={0.15} defaultValue={0} onChange={(mouthHeight) => onPatch({ mouthHeight })} />
    <SliderField label="Volume dos lábios" value={value.lipFullness} min={0} max={1} defaultValue={0.45} onChange={(lipFullness) => onPatch({ lipFullness })} />
    <ColorField label="Cor dos lábios" value={value.lipColor} onChange={(lipColor) => onPatch({ lipColor })} />
  </>
  );
};
