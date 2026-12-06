import React, { useState } from 'react';
import { DownloadSimple, Info, X } from '@phosphor-icons/react';
import { SHADER_CATALOG } from '../core/catalog';
import { createDefaultExportOptions } from '../core/exportDefaults';
import { ExportFormat, ExportOptions, ShaderId, TargetEngine } from '../types/character';
import { SwitchField } from './InspectorControls';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFileName: string;
  activeShader: ShaderId;
  onConfirmExport: (options: ExportOptions) => Promise<void>;
}

const FORMAT_LIST: Array<{ id: ExportFormat; label: string; desc: string }> = [
  { id: 'glb', label: 'GLB (Binário)', desc: 'Recomendado para Blender, Unity, Godot e Web' },
  { id: 'gltf', label: 'GLTF (JSON)', desc: 'Formato aberto inspecionável com rig' },
  { id: 'obj', label: 'OBJ (Malha)', desc: 'Geometria universal sem esqueleto' },
  { id: 'json', label: 'JSON (Seed)', desc: 'Parâmetros completos para reimportação' },
  { id: 'png', label: 'PNG Render', desc: 'Imagem alta resolução com fundo transparente' },
  { id: 'atlas', label: 'Texture Atlas', desc: 'Sprite sheet 1024×1024 de expressões faciais' },
];

const ENGINE_PRESETS: Array<{ id: TargetEngine; label: string; scale: number }> = [
  { id: 'generic', label: 'Padrão (1m)', scale: 1 },
  { id: 'blender', label: 'Blender', scale: 1 },
  { id: 'unity', label: 'Unity', scale: 1 },
  { id: 'godot', label: 'Godot', scale: 1 },
  { id: 'unreal', label: 'Unreal (cm)', scale: 100 },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  defaultFileName,
  activeShader,
  onConfirmExport,
}) => {
  const [options, setOptions] = useState<ExportOptions>(() =>
    createDefaultExportOptions(defaultFileName)
  );
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen);

  React.useEffect(() => {
    setOptions((prev) => ({ ...prev, fileName: defaultFileName }));
  }, [defaultFileName]);

  const updateOptions = (patch: Partial<ExportOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }));
  };

  if (!isOpen) return null;

  const shaderMeta = SHADER_CATALOG.find((s) => s.id === activeShader);
  const is3dMeshFormat = options.format === 'glb' || options.format === 'gltf' || options.format === 'obj';
  const showShaderWarning = is3dMeshFormat && shaderMeta && !shaderMeta.exportCompatible;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      await onConfirmExport(options);
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Falha inesperada durante a exportação.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div ref={dialogRef} tabIndex={-1} className="w-full max-w-lg rounded border border-[#DCE0E6] dark:border-[#2C323F] bg-white dark:bg-[#171A21] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E5EA] dark:border-[#262B35]">
          <h2 id="export-modal-title" className="text-[14px] font-bold text-[#181A1F] dark:text-[#F1F3F5]">
            Exportar Asset 3D
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de exportação"
            className="p-1 rounded text-[#64748B] hover:text-[#181A1F] dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 max-h-[80vh] overflow-y-auto studio-scroll">
          {/* File Name */}
          <div className="space-y-1">
            <label htmlFor="export-filename" className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
              Nome do arquivo
            </label>
            <input
              id="export-filename"
              type="text"
              value={options.fileName}
              onChange={(e) => updateOptions({ fileName: e.target.value })}
              className="w-full px-2.5 py-1.5 font-mono-num text-[12px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5]"
            />
          </div>

          {/* Format Grid */}
          <div className="space-y-1.5">
            <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
              Formato de saída
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {FORMAT_LIST.map((f) => {
                const active = options.format === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => updateOptions({ format: f.id })}
                    className={`p-2 rounded border text-left transition-colors ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1D4ED8] dark:text-[#93C5FD]'
                        : 'border-[#E2E5EA] dark:border-[#2A303C] text-[#181A1F] dark:text-[#F1F3F5] hover:border-[#B6C0CE]'
                    }`}
                  >
                    <div className="text-[11.5px] font-semibold">{f.label}</div>
                    <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] leading-tight mt-0.5">
                      {f.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Engine & Geometry Options */}
          {is3dMeshFormat && (
            <div className="space-y-3 pt-2 border-t border-[#ECEEF2] dark:border-[#262B35]">
              <div className="space-y-1.5">
                <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Compatibilidade de engine
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ENGINE_PRESETS.map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() =>
                        updateOptions({ targetEngine: eng.id, scale: eng.scale })
                      }
                      className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                        options.targetEngine === eng.id
                          ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1D4ED8] dark:text-[#93C5FD]'
                          : 'border-[#E2E5EA] dark:border-[#2A303C] text-[#475569] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {eng.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="export-scale" className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Escala
                  </label>
                  <input
                    id="export-scale"
                    type="number"
                    step={0.1}
                    min={0.01}
                    max={500}
                    value={options.scale}
                    onChange={(e) => updateOptions({ scale: Math.max(0.01, parseFloat(e.target.value) || 1) })}
                    className="w-full px-2 py-1 font-mono-num text-[11.5px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="export-lod" className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Nível de detalhe (LOD)
                  </label>
                  <select
                    id="export-lod"
                    value={options.lodLevel}
                    onChange={(e) => updateOptions({ lodLevel: e.target.value as ExportOptions['lodLevel'] })}
                    className="w-full px-2 py-1 text-[11.5px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5]"
                  >
                    <option value="high">LOD 0 — Alto (Original)</option>
                    <option value="medium">LOD 1 — Médio (Otimizado)</option>
                    <option value="low">LOD 2 — Baixo (Mobile)</option>
                  </select>
                </div>
              </div>

              {options.format !== 'obj' && (
                <>
                  <SwitchField
                    label="Incluir esqueleto (Rig humanoide)"
                    checked={options.includeRig}
                    onChange={(includeRig) =>
                      setOptions((prev) => ({
                        ...prev,
                        includeRig,
                        mergeMeshes: includeRig ? false : prev.mergeMeshes,
                      }))
                    }
                  />
                  <SwitchField
                    label="Incluir animações"
                    checked={options.includeAnimations && options.includeRig}
                    onChange={(includeAnimations) => updateOptions({ includeAnimations })}
                  />
                </>
              )}

              <SwitchField
                label="Incluir texturas procedurais"
                checked={options.includeTextures}
                onChange={(includeTextures) => updateOptions({ includeTextures })}
              />
              <SwitchField
                label="Combinar malhas (static mesh única)"
                description="Disponível quando o rig está desativado"
                checked={options.mergeMeshes}
                onChange={(mergeMeshes) =>
                  setOptions((prev) => ({
                    ...prev,
                    mergeMeshes,
                    includeRig: mergeMeshes ? false : prev.includeRig,
                  }))
                }
              />
              <SwitchField
                label="Consolidar materiais duplicados"
                checked={options.consolidateMaterials}
                onChange={(consolidateMaterials) => updateOptions({ consolidateMaterials })}
              />
            </div>
          )}

          {options.format === 'png' && (
            <div className="space-y-2.5 pt-2 border-t border-[#ECEEF2] dark:border-[#262B35]">
              <SwitchField
                label="Fundo transparente (Alpha)"
                checked={options.pngTransparent}
                onChange={(pngTransparent) => updateOptions({ pngTransparent })}
              />
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">Resolução vertical</span>
                <div className="flex gap-1.5">
                  {([1024, 2048] as const).map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => updateOptions({ pngResolution: res })}
                      className={`px-2.5 py-1 text-[11px] font-mono-num rounded border ${
                        options.pngResolution === res
                          ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1D4ED8] dark:text-[#93C5FD]'
                          : 'border-[#E2E5EA] dark:border-[#2A303C] text-[#475569] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {res}px
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Transparent Shader Conversion Notice */}
          {showShaderWarning && (
            <div className="flex items-start gap-2 p-2.5 rounded border border-[#E2E5EA] dark:border-[#2C323F] bg-[#F8FAFC] dark:bg-[#1E222B] text-[11px] text-[#475569] dark:text-[#CBD5E1]">
              <Info size={16} className="text-[#2563EB] shrink-0 mt-0.5" />
              <div>
                O shader <strong>{shaderMeta.label}</strong> utiliza GLSL customizado em tempo real. Na exportação{' '}
                {options.format.toUpperCase()}, os materiais serão convertidos automaticamente para{' '}
                <strong>PBR padrão (MeshStandardMaterial)</strong> preservando todas as cores e texturas geradas para máxima compatibilidade em engines externas.
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="p-2.5 rounded border border-[#FCA5A5] bg-[#FEF2F2] text-[11px] text-[#991B1B]"
            >
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECEEF2] dark:border-[#262B35]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-[12px] font-medium rounded border border-[#E2E5EA] dark:border-[#2C323F] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F4F5F7] dark:hover:bg-[#1E222A]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>{busy ? 'Exportando...' : `Baixar ${options.format.toUpperCase()}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
