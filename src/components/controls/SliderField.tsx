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
  const isModified = defaultValue !== undefined && Math.abs(value - defaultValue) > step * 0.5;

  return (
    <div data-focus-label={label} className="py-1.5 border-b border-slate-100 dark:border-white/5 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          title={tooltip}
          className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300 truncate"
        >
          {label}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          {isModified && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Resetar ${label}`}
              aria-label={`Resetar ${label}`}
              className="p-0.5 text-slate-400 hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors"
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
              className={`p-0.5 transition-colors ${
                locked ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
            >
              {locked ? <Lock size={11} weight="fill" /> : <LockOpen size={11} />}
            </button>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <input
          id={inputId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="studio-slider flex-1 min-w-0"
        />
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
          className="w-16 shrink-0 px-2 py-1 text-right font-mono-num text-[11px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0f6858] focus:ring-1 focus:ring-[#0f6858]/30"
        />
        {unit && <span className="text-[10.5px] text-slate-400 font-mono-num shrink-0">{unit}</span>}
      </div>
    </div>
  );
};
