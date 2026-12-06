import React from 'react';
import { ASSET_CATEGORIES } from '../../../core/catalog';
import { AssetCategoryId } from '../../../types/character';

export interface AssetTypeSectionProps {
  value: AssetCategoryId;
  onChange: (category: AssetCategoryId) => void;
}

export const AssetTypeSection: React.FC<AssetTypeSectionProps> = ({ value, onChange }) => (
  <div className="grid grid-cols-2 gap-1.5">
    {ASSET_CATEGORIES.map((category) => {
      const active = value === category.id;
      return (
        <button
          key={category.id}
          type="button"
          disabled={!category.available}
          onClick={() => onChange(category.id)}
          title={category.description}
          aria-pressed={active}
          className={`px-2.5 py-2 rounded border text-left transition-colors ${
            active
              ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1D4ED8] dark:text-[#93C5FD]'
              : category.available
                ? 'border-[#E2E5EA] dark:border-[#272D38] text-[#181A1F] dark:text-[#F1F3F5] hover:border-[#B6C0CE]'
                : 'border-[#ECEEF2] dark:border-[#20242D] text-[#94A3B8] dark:text-[#64748B] bg-[#FAFBFD] dark:bg-[#16191F] opacity-65 cursor-not-allowed'
          }`}
        >
          <div className="text-[11.5px] font-semibold leading-tight">{category.label}</div>
          <div className="text-[10px] text-[#64748B] dark:text-[#8A94A6] mt-0.5">
            {category.available ? 'Ativo' : 'Em breve'}
          </div>
        </button>
      );
    })}
  </div>
);
