import React, { useEffect, useRef, useState } from 'react';
import { BookmarkSimple, Check, Copy, Trash, UploadSimple } from '@phosphor-icons/react';
import { ART_STYLES, BUILTIN_PRESETS, COLOR_PALETTES, isArtStyleAvailable } from '../../../core/catalog';
import { resolveCharacterDna } from '../../../core/prng';
import { CharacterPreset } from '../../../types/character';
import { PresetsSectionProps } from '../types';
import { ThumbnailIcon } from '../../ThumbnailIcon';

const COPY_FEEDBACK_MS = 1600;

export const PresetsSection: React.FC<PresetsSectionProps> = ({
  config,
  customPresets,
  onApplySeed,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onImportJson,
  onApplyPalette,
}) => {
  const [presetName, setPresetName] = useState('');
  const [seedInput, setSeedInput] = useState(config.seed);
  const [copiedSeed, setCopiedSeed] = useState(false);
  const [presetFilter, setPresetFilter] = useState<'all' | 'creature' | 'mpfb2' | 'lowpolyres' | 'custom'>('all');
  const copyTimerRef = useRef<number | null>(null);
  const dna = resolveCharacterDna(config.seed);

  useEffect(() => {
    setSeedInput(config.seed);
  }, [config.seed]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    []
  );

  const handleCopySeed = async () => {
    try {
      await navigator.clipboard.writeText(config.seed);
      setCopiedSeed(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedSeed(false), COPY_FEEDBACK_MS);
    } catch {
      // Clipboard access can be denied by the browser; the seed stays visible for manual copy.
    }
  };

  const handleSavePreset = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = presetName.trim() || `Personagem ${customPresets.length + 1}`;
    onSaveCustomPreset(trimmed);
    setPresetName('');
  };

  const handleJsonUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  return (
    <>
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Código da seed"
            value={seedInput}
            onChange={(event) => setSeedInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && seedInput.trim()) {
                onApplySeed(seedInput.trim());
              }
            }}
            className="flex-1 px-2 py-1 font-mono-num text-[11.5px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5]"
          />
          <button
            type="button"
            onClick={() => seedInput.trim() && onApplySeed(seedInput.trim())}
            className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#181A1F] dark:bg-[#2E3645] text-white hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            Aplicar
          </button>
          <button
            type="button"
            onClick={handleCopySeed}
            title="Copiar seed"
            aria-label="Copiar seed"
            className="p-1.5 rounded border border-[#E2E5EA] dark:border-[#2C323F] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F4F5F7] dark:hover:bg-[#1E222A]"
          >
            <Copy size={13} />
          </button>
        </div>
        <p
          className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8]"
          title="Arquétipo e tema derivados desta seed ao randomizar o personagem"
        >
          DNA da seed: <strong>{dna.archetypeLabel}</strong> · {dna.theme.label}
        </p>
        {copiedSeed && (
          <p className="text-[10.5px] text-[#0f6858] dark:text-[#5eead4]">
            Seed copiada para a área de transferência.
          </p>
        )}
      </div>

      <div className="space-y-1.5 pt-1">
        <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
          Paletas harmoniosas
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {COLOR_PALETTES.map((palette) => (
            <button
              key={palette.id}
              type="button"
              onClick={() => onApplyPalette(palette)}
              className="flex flex-col gap-1 p-1.5 rounded border border-[#E2E5EA] dark:border-[#272D38] hover:border-[#0f6858] transition-colors text-left"
            >
              <span className="text-[10.5px] font-medium text-[#334155] dark:text-[#E2E8F0] truncate">
                {palette.name}
              </span>
              <div className="flex h-2.5 w-full rounded-xs overflow-hidden">
                {[
                  palette.colors.skin,
                  palette.colors.hair,
                  palette.colors.topPrimary,
                  palette.colors.topAccent,
                  palette.colors.bottomPrimary,
                ].map((color, index) => (
                  <span key={index} className="flex-1" style={{ backgroundColor: color }} />
                ))}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
            Presets predefinidos
          </span>
          <span className="font-mono-num text-[10px] text-[#8A94A6]">
            {BUILTIN_PRESETS.length} de {BUILTIN_PRESETS.length} disponíveis
          </span>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar presets por estilo">
          {(
            [
              ['all', 'Todos'],
              ['creature', 'Criaturas'],
              ['mpfb2', 'MPFB2'],
              ['lowpolyres', 'LowPolyRes'],
              ['custom', 'Meus presets'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={presetFilter === id}
              onClick={() => setPresetFilter(id)}
              className={`px-2 py-1 text-[10.5px] font-medium rounded border transition-colors ${
                presetFilter === id
                  ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
                  : 'border-[#E2E5EA] dark:border-[#2C323F] text-[#64748B] dark:text-[#94A3B8] hover:border-[#0f6858]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {BUILTIN_PRESETS.filter((preset) => {
            if (presetFilter === 'all') return true;
            if (presetFilter === 'custom') return false;
            if (presetFilter === 'creature') {
              return (
                preset.id.startsWith('preset_creature_') ||
                preset.config.assetCategory === 'creature'
              );
            }
            return preset.artStyle === presetFilter;
          }).map((preset) => {
            const disabled = !isArtStyleAvailable(preset.artStyle);
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                aria-disabled={disabled || undefined}
                onClick={() => onApplyPreset(preset)}
                title={disabled ? `${preset.description} — indisponível no momento` : preset.description}
                className={`p-2 rounded border text-left transition-colors ${
                  disabled
                    ? 'border-dashed border-[#D7DCE3] dark:border-[#303744] bg-[#F7F8FA] dark:bg-[#151920] text-[#94A3B8] dark:text-[#64748B] cursor-not-allowed opacity-70'
                    : 'border-[#E2E5EA] dark:border-[#272D38] bg-[#FAFBFD] dark:bg-[#181C23] hover:border-[#0f6858]'
                }`}
              >
                <div className="relative flex justify-center py-1">
                  <ThumbnailIcon kind="artStyle" id={preset.artStyle} accent="#0f6858" />
                  {preset.config.seed === config.seed && !disabled && (
                    <span className="absolute top-0 right-0 inline-flex w-4 h-4 items-center justify-center rounded-full bg-[#0f6858] text-white">
                      <Check size={10} weight="bold" />
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-semibold text-[#181A1F] dark:text-[#F1F3F5] truncate">
                  {preset.name}
                </div>
                <div className="text-[10px] text-[#64748B] dark:text-[#8A94A6] truncate">
                  {ART_STYLES.find((style) => style.id === preset.artStyle)?.shortLabel}
                </div>
              </button>
            );
          })}
        </div>
        {presetFilter === 'custom' && customPresets.length === 0 && (
          <p className="text-[10.5px] text-[#8A94A6]">Nenhum preset seu ainda — salve um abaixo.</p>
        )}
      </div>

      <form
        onSubmit={handleSavePreset}
        className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-1.5"
      >
        <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
          Meus presets ({customPresets.length})
        </span>
        <div className="flex gap-1.5">
          <input
            type="text"
            aria-label="Nome do novo preset"
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
            placeholder="Nome do preset..."
            className="flex-1 px-2 py-1 text-[11.5px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0f6858] hover:bg-[#0b5546] text-white whitespace-nowrap"
          >
            <BookmarkSimple size={13} />
            <span>Salvar</span>
          </button>
        </div>
        <CustomPresetList
          presets={customPresets}
          onApply={onApplyPreset}
          onDelete={onDeleteCustomPreset}
        />
        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] hover:text-[#0f6858] cursor-pointer pt-1">
          <UploadSimple size={13} />
          <span>Importar configuração JSON</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={handleJsonUpload}
            className="sr-only"
          />
        </label>
      </form>
    </>
  );
};

interface CustomPresetListProps {
  presets: CharacterPreset[];
  onApply: (preset: CharacterPreset) => void;
  onDelete: (id: string) => void;
}

const CustomPresetList: React.FC<CustomPresetListProps> = ({ presets, onApply, onDelete }) => {
  if (presets.length === 0) return null;

  return (
    <div className="space-y-1 pt-1">
      {presets.map((preset: CharacterPreset) => {
        const disabled = !isArtStyleAvailable(preset.config.artStyle);
        return (
          <div
            key={preset.id}
            className="flex items-center justify-between gap-1 px-2 py-1 rounded border border-[#E2E5EA] dark:border-[#272D38] bg-[#FAFBFD] dark:bg-[#181C23]"
          >
            <button
              type="button"
              disabled={disabled}
              aria-disabled={disabled || undefined}
              onClick={() => onApply(preset)}
              title={disabled ? 'Estilo indisponível no momento' : preset.name}
              className={`flex-1 text-left text-[11px] font-medium truncate ${
                disabled
                  ? 'text-[#94A3B8] dark:text-[#64748B] cursor-not-allowed'
                  : 'text-[#181A1F] dark:text-[#F1F3F5] hover:text-[#0f6858]'
              }`}
            >
              {preset.name}
            </button>
            <button
              type="button"
              onClick={() => onDelete(preset.id)}
              aria-label={`Excluir preset ${preset.name}`}
              className="p-1 text-[#8A94A6] hover:text-[#DC2626] transition-colors"
            >
              <Trash size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
