import React, { useCallback, useEffect, useRef } from 'react';
import { Lock, LockOpen } from '@phosphor-icons/react';
import { useInteractiveDrag } from '../../context/InteractiveDragContext';

interface ColorFieldProps {
  label: string;
  value: string;
  swatches?: string[];
  locked?: boolean;
  onToggleLock?: () => void;
  onChange: (hex: string) => void;
}

export const ColorField: React.FC<ColorFieldProps> = ({
  label,
  value,
  swatches,
  locked,
  onToggleLock,
  onChange,
}) => {
  const { beginDrag, endDrag } = useInteractiveDrag();
  const pickingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingHexRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const flushAndEnd = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pendingHexRef.current !== null) {
      const hex = pendingHexRef.current;
      pendingHexRef.current = null;
      onChangeRef.current(hex);
    }
    if (pickingRef.current) {
      pickingRef.current = false;
      endDrag();
    }
  }, [endDrag]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (pickingRef.current) {
        pickingRef.current = false;
        endDrag();
      }
    };
  }, [endDrag]);

  const handleColorInput = (hex: string) => {
    if (!pickingRef.current) {
      pickingRef.current = true;
      beginDrag();
    }
    pendingHexRef.current = hex;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingHexRef.current !== null) {
          const next = pendingHexRef.current;
          pendingHexRef.current = null;
          onChangeRef.current(next);
        }
      });
    }
  };

  return (
    <div data-focus-label={label} className="space-y-1.5 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">{label}</span>
        <div className="flex items-center gap-1.5">
          <label className="flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] cursor-pointer">
            <input
              type="color"
              aria-label={label}
              value={value}
              onFocus={() => {
                if (!pickingRef.current) {
                  pickingRef.current = true;
                  beginDrag();
                }
              }}
              onChange={(e) => handleColorInput(e.target.value)}
              onBlur={flushAndEnd}
              className="w-4 h-4 border-0 bg-transparent cursor-pointer p-0"
            />
            <span className="font-mono-num text-[10.5px] uppercase text-[#475569] dark:text-[#CBD5E1]">
              {value}
            </span>
          </label>
          {onToggleLock && (
            <button
              type="button"
              onClick={onToggleLock}
              aria-label={locked ? `Desbloquear ${label}` : `Bloquear ${label}`}
              className={`p-0.5 ${locked ? 'text-[#D97706]' : 'text-[#94A3B8] hover:text-[#475569]'}`}
            >
              {locked ? <Lock size={11} weight="fill" /> : <LockOpen size={11} />}
            </button>
          )}
        </div>
      </div>
      {swatches && swatches.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {swatches.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => onChange(hex)}
              aria-label={`Cor ${hex}`}
              className={`w-5 h-5 rounded-sm border transition-transform hover:scale-110 ${
                value.toLowerCase() === hex.toLowerCase()
                  ? 'border-[#0f6858] ring-1 ring-[#0f6858]'
                  : 'border-black/15 dark:border-white/15'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
