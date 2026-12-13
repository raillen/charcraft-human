import React from 'react';

interface SwitchFieldProps {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  description?: string;
}

export const SwitchField: React.FC<SwitchFieldProps> = ({
  label,
  checked,
  onChange,
  description,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      data-focus-label={label}
      className="w-full flex items-center justify-between gap-2 cursor-pointer select-none py-1.5 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">{label}</span>
        {description && (
          <span className="block text-[10.5px] text-[#8A94A6] leading-tight">{description}</span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#0f6858]' : 'bg-[#CBD5E1] dark:bg-[#333B4A]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  );
};
