import React, { useId } from 'react';
import { ArrowCounterClockwise, Lock, LockOpen } from '@phosphor-icons/react';

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue?: number;
  locked?: boolean;
  onToggleLock?: () => void;
  onChange: (val: number) => void;
  tooltip?: string;
}

export const SliderField: React.FC<SliderFieldProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit = '',
  defaultValue,
  locked,
  onToggleLock,
  onChange,
  tooltip,
}) => {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const generatedId = useId();
  const inputId = `slider-${generatedId}`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          title={tooltip}
          className="text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1] truncate"
        >
          {label}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            aria-label={`${label} valor numérico`}
            value={Number(value.toFixed(decimals))}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) {
                onChange(Math.min(max, Math.max(min, v)));
              }
            }}
            className="w-14 px-1.5 py-0.5 text-right font-mono-num text-[11px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5] focus:outline-none focus:border-[#2563EB]"
          />
          {unit && <span className="text-[10.5px] text-[#8A94A6] font-mono-num">{unit}</span>}
          {defaultValue !== undefined && Math.abs(value - defaultValue) > step * 0.5 && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Resetar ${label}`}
              aria-label={`Resetar ${label}`}
              className="p-0.5 text-[#8A94A6] hover:text-[#2563EB] transition-colors"
            >
              <ArrowCounterClockwise size={12} />
            </button>
          )}
          {onToggleLock && (
            <button
              type="button"
              onClick={onToggleLock}
              title={locked ? `Desbloquear ${label}` : `Bloquear ${label}`}
              aria-label={locked ? `Desbloquear ${label}` : `Bloquear ${label}`}
              className={`p-0.5 rounded ${
                locked ? 'text-[#D97706]' : 'text-[#94A3B8] hover:text-[#475569]'
              }`}
            >
              {locked ? <Lock size={11} weight="fill" /> : <LockOpen size={11} />}
            </button>
          )}
        </div>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
};
