import React from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { ExportSectionProps, QuickExportFormat } from '../types';

const QUICK_EXPORTS: ReadonlyArray<{ format: QuickExportFormat; label: string }> = [
  { format: 'glb', label: 'Exportar GLB' },
  { format: 'obj', label: 'Exportar OBJ' },
  { format: 'png', label: 'PNG Transparente' },
  { format: 'atlas', label: 'Atlas Facial PNG' },
];

export const ExportSection: React.FC<ExportSectionProps> = ({
  onQuickExportFormat,
  onOpenExportModal,
  onOpenCredits,
}) => (
  <>
    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] leading-snug">
      Exporte malhas otimizadas com rig e animações para Blender, Unity, Unreal Engine e Godot.
    </p>
    <div className="grid grid-cols-2 gap-1.5">
      {QUICK_EXPORTS.map(({ format, label }) => (
        <button
          key={format}
          type="button"
          onClick={() => onQuickExportFormat(format)}
          className="px-2.5 py-1.5 text-[11.5px] font-medium rounded border border-[#E2E5EA] dark:border-[#2C323F] hover:border-[#0f6858] text-[#181A1F] dark:text-[#F1F3F5] transition-colors"
        >
          {label}
        </button>
      ))}
    </div>
    <button
      type="button"
      onClick={onOpenExportModal}
      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[12px] font-semibold rounded bg-[#0f6858] hover:bg-[#0b5546] text-white transition-colors"
    >
      <DownloadSimple size={15} weight="bold" />
      <span>Configurar exportação avançada</span>
    </button>
    {onOpenCredits && (
      <button
        type="button"
        onClick={onOpenCredits}
        className="w-full px-2.5 py-1.5 text-[11px] font-medium rounded border border-[#E2E5EA] dark:border-[#2C323F] text-slate-500 dark:text-slate-400 hover:border-[#0f6858] hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors"
      >
        Créditos &amp; Licenças (65 Packs / Cinevva CC0)
      </button>
    )}
  </>
);
