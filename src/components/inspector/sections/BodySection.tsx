import React, { useMemo } from 'react';
import {
  CREATURE_LEG_OPTIONS,
  CREATURE_MORPHOLOGY_OPTIONS,
  CREATURE_SKIN_PATTERN_OPTIONS,
  CREATURE_TAIL_OPTIONS,
  DEFAULT_CHARACTER_CONFIG,
  SKIN_TONES,
} from '../../../core/catalog';
import {
  isLevel2ContinuousBody,
  isLevel2Mermaid,
  isLevel2Serpent,
} from '../../../engine/creature/creatureConfig';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import {
  ArtStyleId,
  BodyParams,
  CreatureMorphology,
  CreatureParams,
  GenderPresentation,
  MhPacksParams,
  Mpfb2Params,
} from '../../../types/character';
import { ColorField, SegmentedField, SelectField, SliderField, SwitchField } from '../../InspectorControls';
import { MhPackAssetPicker, MhPackPickerItem } from '../../controls/MhPackAssetPicker';
import { MhPackTargetGroup } from '../../controls/MhPackTargetGroup';
import { LockProps, SliceSectionProps } from '../types';

interface BodySectionProps extends SliceSectionProps<BodyParams>, LockProps {
  artStyle: ArtStyleId;
  mpfb2: Mpfb2Params;
  mhpacks: MhPacksParams;
  creature: CreatureParams;
  onPatchMpfb2: (patch: Partial<Mpfb2Params>) => void;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  onPatchCreature: (patch: Partial<CreatureParams>) => void;
  onSelectMorphology: (morphology: CreatureMorphology) => void;
  onPatchMhTarget: (targetId: string, weight: number) => void;
  onResetMhTargets: () => void;
  onGenderChange: (gender: GenderPresentation) => void;
}

const GroupHeader: React.FC<{ title: string }> = ({ title }) => (
  <div className="pt-2.5 pb-1 mt-1 border-t border-[#E2E5EA] dark:border-[#262B35] text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
    {title}
  </div>
);

const D = DEFAULT_CHARACTER_CONFIG.body;

export const BodySection: React.FC<BodySectionProps> = ({
  artStyle,
  value,
  mpfb2,
  mhpacks,
  creature,
  onPatch,
  onPatchMpfb2,
  onPatchMhPacks,
  onPatchCreature,
  onSelectMorphology,
  onPatchMhTarget,
  onResetMhTargets,
  onGenderChange,
  locks,
  onToggleLock,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const skinItems = useMemo<MhPackPickerItem[]>(
    () =>
      (catalog?.skins ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        author: s.author,
        license: s.license,
        packId: s.packId,
        thumb: s.thumb,
        genderHint: s.genderHint,
      })),
    [catalog]
  );
  const proxyOptions = useMemo(
    () => [
      { id: '', label: 'Malha hm08 original' },
      ...(catalog?.proxies ?? []).map((p) => ({
        id: p.id,
        label: `${p.name} (${p.vertexCount.toLocaleString('pt-BR')} v · ${p.license})`,
      })),
    ],
    [catalog]
  );
  const isMpfb2 = artStyle === 'mpfb2';
  const ageOptions: Array<{ id: BodyParams['age']; label: string }> = isMpfb2
    ? [
        { id: 'baby', label: 'Bebê' },
        { id: 'child', label: 'Criança' },
        { id: 'teen', label: 'Jovem' },
        { id: 'adult', label: 'Adulto' },
        { id: 'elder', label: 'Idoso' },
      ]
    : [
        { id: 'child', label: 'Criança' },
        { id: 'teen', label: 'Jovem' },
        { id: 'adult', label: 'Adulto' },
        { id: 'elder', label: 'Idoso' },
      ];

  return (
  <>
    <SegmentedField
      label="Apresentação"
      value={value.gender}
      options={[
        { id: 'feminine', label: 'Feminina' },
        { id: 'neutral', label: 'Neutra' },
        { id: 'masculine', label: 'Masculina' },
      ]}
      onChange={onGenderChange}
    />
    <SegmentedField
      label="Faixa etária"
      value={value.age}
      options={ageOptions}
      onChange={(age) => onPatch({ age })}
    />
    <ColorField
      label="Tom de pele"
      value={value.skinColor}
      swatches={SKIN_TONES}
      locked={Boolean(locks['body.skinColor'])}
      onToggleLock={() => onToggleLock('body.skinColor')}
      onChange={(skinColor) => onPatch({ skinColor })}
    />
    <MhPackAssetPicker
      label="Peles MakeHuman (79)"
      items={skinItems}
      selectedId={mhpacks.skinId}
      nullable
      nullLabel="Pele procedural"
      loading={loading}
      onSelect={(skinId) => onPatchMhPacks({ skinId })}
    />
    {proxyOptions.length > 1 && (
      <SelectField
        label="Proxymesh de Corpo (MakeHuman)"
        value={mhpacks.proxyId ?? ''}
        options={proxyOptions}
        onChange={(proxyId) => onPatchMhPacks({ proxyId: proxyId || null })}
      />
    )}
    <SelectField
      label="Biotipo do tronco"
      value={value.torsoShape}
      options={[
        { id: 'balanced', label: 'Equilibrado' },
        { id: 'athletic', label: 'Atlético (V)' },
        { id: 'broad', label: 'Robusto' },
        { id: 'pear', label: 'Pera' },
        { id: 'compact', label: 'Compacto' },
      ]}
      onChange={(torsoShape) => onPatch({ torsoShape })}
    />
    <SelectField
      label="Postura"
      value={value.posture}
      options={[
        { id: 'upright', label: 'Ereta' },
        { id: 'heroic', label: 'Heroica' },
        { id: 'relaxed', label: 'Relaxada' },
        { id: 'slouched', label: 'Curvada' },
      ]}
      onChange={(posture) => onPatch({ posture })}
    />
    <SelectField
      label="Vestimenta base"
      value={value.basewear}
      options={[
        { id: 'none', label: 'Nenhuma' },
        { id: 'shorts', label: 'Shorts esportivo' },
        { id: 'athletic', label: 'Conjunto esportivo' },
      ]}
      onChange={(basewear) => onPatch({ basewear })}
    />

    <GroupHeader title="Morfologia & Criatura (Nível 1 & 2)" />
    <SelectField
      label="Morfologia da criatura"
      value={creature.morphology}
      options={CREATURE_MORPHOLOGY_OPTIONS}
      onChange={(morphology) => onSelectMorphology(morphology as CreatureMorphology)}
    />
    {!isLevel2ContinuousBody(creature) && (
      <SelectField
        label="Tipo de pernas"
        value={creature.legType}
        options={CREATURE_LEG_OPTIONS}
        onChange={(legType) => onPatchCreature({ legType })}
      />
    )}
    <SelectField
      label="Cauda"
      value={creature.tailType}
      options={CREATURE_TAIL_OPTIONS}
      onChange={(tailType) => onPatchCreature({ tailType })}
    />
    {(creature.tailType !== 'none' || isLevel2ContinuousBody(creature)) && (
      <>
        <SliderField
          label="Comprimento da cauda"
          value={creature.tailLength}
          min={0.6}
          max={1.6}
          defaultValue={1.0}
          onChange={(tailLength) => onPatchCreature({ tailLength })}
        />
        <SliderField
          label="Espessura da cauda"
          value={creature.tailThickness}
          min={0.6}
          max={1.5}
          defaultValue={1.0}
          onChange={(tailThickness) => onPatchCreature({ tailThickness })}
        />
        {isLevel2Serpent(creature) && (
          <SliderField
            label="Enrolamento da serpente"
            value={creature.tailCoil}
            min={0}
            max={1}
            defaultValue={0.58}
            onChange={(tailCoil) => onPatchCreature({ tailCoil })}
          />
        )}
        {isLevel2Mermaid(creature) && (
          <SliderField
            label="Escala das nadadeiras"
            value={creature.finScale}
            min={0}
            max={1.4}
            defaultValue={1.0}
            onChange={(finScale) => onPatchCreature({ finScale })}
          />
        )}
      </>
    )}
    <SelectField
      label="Padrão de pele"
      value={creature.skinPattern}
      options={CREATURE_SKIN_PATTERN_OPTIONS}
      onChange={(skinPattern) =>
        onPatchCreature({
          skinPattern,
          skinPatternIntensity:
            skinPattern !== 'none' && creature.skinPatternIntensity < 0.1
              ? 0.55
              : creature.skinPatternIntensity,
        })
      }
    />
    {creature.skinPattern !== 'none' && (
      <>
        <ColorField
          label="Cor do padrão"
          value={creature.skinPatternColor}
          onChange={(skinPatternColor) => onPatchCreature({ skinPatternColor })}
        />
        <SliderField
          label="Intensidade do padrão"
          value={creature.skinPatternIntensity}
          min={0}
          max={1}
          defaultValue={0.55}
          onChange={(skinPatternIntensity) => onPatchCreature({ skinPatternIntensity })}
        />
      </>
    )}

    {isMpfb2 && (
      <>
        <GroupHeader title="MPFB2 — Fenótipo & Macrodetalhes" />
        <SliderField label="Fenótipo Africano" value={mpfb2.ancestryAfrican} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.ancestryAfrican} onChange={(ancestryAfrican) => onPatchMpfb2({ ancestryAfrican })} />
        <SliderField label="Fenótipo Asiático" value={mpfb2.ancestryAsian} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.ancestryAsian} onChange={(ancestryAsian) => onPatchMpfb2({ ancestryAsian })} />
        <SliderField label="Fenótipo Caucasiano" value={mpfb2.ancestryCaucasian} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.ancestryCaucasian} onChange={(ancestryCaucasian) => onPatchMpfb2({ ancestryCaucasian })} />
        <SliderField label="Proporções ideais" value={mpfb2.proportions} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.proportions} onChange={(proportions) => onPatchMpfb2({ proportions })} />
        <SwitchField
          label="Subdivisão Catmull-Clark"
          description="MPFB2: nível 1 = malha suave (~53k vértices)"
          checked={mpfb2.subdivisionLevel === 1}
          onChange={(checked) => onPatchMpfb2({ subdivisionLevel: checked ? 1 : 0 })}
        />
        {value.gender !== 'masculine' && (
          <>
            <SliderField label="Tamanho do busto (Cup)" value={mpfb2.breastCupSize} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.breastCupSize} onChange={(breastCupSize) => onPatchMpfb2({ breastCupSize })} />
            <SliderField label="Firmeza do busto" value={mpfb2.breastFirmness} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.mpfb2.breastFirmness} onChange={(breastFirmness) => onPatchMpfb2({ breastFirmness })} />
          </>
        )}
      </>
    )}

    <GroupHeader title="Composição & Proporções Gerais" />
    <SliderField label="Altura" value={value.height} min={0.72} max={1.25} defaultValue={D.height} onChange={(height) => onPatch({ height })} />
    <SliderField label="Peso corporal" value={value.weight} min={0.7} max={1.35} defaultValue={D.weight} onChange={(weight) => onPatch({ weight })} />
    <SliderField label="Estrutura óssea (porte)" value={value.build} min={0} max={1} defaultValue={D.build} onChange={(build) => onPatch({ build })} />
    <SliderField label="Gordura corporal" value={value.bodyFat} min={0} max={1} defaultValue={D.bodyFat} onChange={(bodyFat) => onPatch({ bodyFat })} />
    <SliderField label="Massa muscular" value={value.musculature} min={0} max={1} defaultValue={D.musculature} onChange={(musculature) => onPatch({ musculature })} />
    <SliderField label="Definição muscular" value={value.muscleDefinition} min={0} max={1} defaultValue={D.muscleDefinition} onChange={(muscleDefinition) => onPatch({ muscleDefinition })} />
    <SliderField label="Proporção da cabeça" value={value.headRatio} min={0.75} max={1.45} defaultValue={D.headRatio} onChange={(headRatio) => onPatch({ headRatio })} />

    <GroupHeader title="Tronco, Tórax & Abdômen" />
    <SliderField label="Largura dos ombros" value={value.shoulderWidth} min={0.75} max={1.35} defaultValue={D.shoulderWidth} onChange={(shoulderWidth) => onPatch({ shoulderWidth })} />
    <SliderField label="Inclinação dos ombros" value={value.shoulderSlope} min={0} max={1} defaultValue={D.shoulderSlope} onChange={(shoulderSlope) => onPatch({ shoulderSlope })} />
    <SliderField label="Comprimento do tronco" value={value.torsoLength} min={0.82} max={1.2} defaultValue={D.torsoLength} onChange={(torsoLength) => onPatch({ torsoLength })} />
    <SliderField label="Profundidade do tórax" value={value.chestDepth} min={0.75} max={1.35} defaultValue={D.chestDepth} onChange={(chestDepth) => onPatch({ chestDepth })} />
    <SliderField label="Volume peitoral / busto" value={value.bustVolume} min={0} max={1} defaultValue={D.bustVolume} onChange={(bustVolume) => onPatch({ bustVolume })} />
    <SliderField label="Largura da cintura" value={value.waistWidth} min={0.72} max={1.35} defaultValue={D.waistWidth} onChange={(waistWidth) => onPatch({ waistWidth })} />
    <SliderField label="Volume do abdômen" value={value.abdomenVolume} min={0} max={1} defaultValue={D.abdomenVolume} onChange={(abdomenVolume) => onPatch({ abdomenVolume })} />

    <GroupHeader title="Quadril & Membros Inferiores" />
    <SliderField label="Largura do quadril" value={value.hipWidth} min={0.75} max={1.35} defaultValue={D.hipWidth} onChange={(hipWidth) => onPatch({ hipWidth })} />
    <SliderField label="Volume dos glúteos" value={value.gluteVolume} min={0} max={1} defaultValue={D.gluteVolume} onChange={(gluteVolume) => onPatch({ gluteVolume })} />
    <SliderField label="Comprimento das pernas" value={value.legLength} min={0.8} max={1.25} defaultValue={D.legLength} onChange={(legLength) => onPatch({ legLength })} />
    <SliderField label="Espessura das coxas" value={value.thighThickness} min={0.75} max={1.35} defaultValue={D.thighThickness} onChange={(thighThickness) => onPatch({ thighThickness })} />
    <SliderField label="Espessura das panturrilhas" value={value.calfThickness} min={0.75} max={1.35} defaultValue={D.calfThickness} onChange={(calfThickness) => onPatch({ calfThickness })} />
    <SliderField label="Tamanho dos pés" value={value.footSize} min={0.8} max={1.3} defaultValue={D.footSize} onChange={(footSize) => onPatch({ footSize })} />

    <GroupHeader title="Braços, Mãos & Pescoço" />
    <SliderField label="Comprimento dos braços" value={value.armLength} min={0.8} max={1.2} defaultValue={D.armLength} onChange={(armLength) => onPatch({ armLength })} />
    <SliderField label="Espessura dos braços" value={value.armThickness} min={0.75} max={1.35} defaultValue={D.armThickness} onChange={(armThickness) => onPatch({ armThickness })} />
    <SliderField label="Tamanho das mãos" value={value.handSize} min={0.75} max={1.35} defaultValue={D.handSize} onChange={(handSize) => onPatch({ handSize })} />
    <SliderField label="Largura da palma" value={value.palmWidth} min={0.82} max={1.23} defaultValue={D.palmWidth} onChange={(palmWidth) => onPatch({ palmWidth })} />
    <SliderField label="Comprimento dos dedos" value={value.fingerLength} min={0.78} max={1.28} defaultValue={D.fingerLength} onChange={(fingerLength) => onPatch({ fingerLength })} />
    <SliderField label="Espessura dos dedos" value={value.fingerThickness} min={0.76} max={1.24} defaultValue={D.fingerThickness} onChange={(fingerThickness) => onPatch({ fingerThickness })} />
    <SliderField label="Comprimento do pescoço" value={value.neckLength} min={0.75} max={1.4} defaultValue={D.neckLength} onChange={(neckLength) => onPatch({ neckLength })} />
    <SliderField label="Largura do pescoço" value={value.neckWidth} min={0.75} max={1.3} defaultValue={D.neckWidth} onChange={(neckWidth) => onPatch({ neckWidth })} />
    <SliderField label="Definição do pescoço" value={value.neckDefinition} min={0} max={1} defaultValue={D.neckDefinition} onChange={(neckDefinition) => onPatch({ neckDefinition })} />

    <MhPackTargetGroup
      title="Morphs Corporais & Mãos (MakeHuman)"
      morphTargets={mhpacks.morphTargets}
      allowedSubdirs={['arms', 'hands']}
      defaultSubdir="all"
      onPatchTarget={onPatchMhTarget}
      onResetAll={onResetMhTargets}
    />
  </>
  );
};
