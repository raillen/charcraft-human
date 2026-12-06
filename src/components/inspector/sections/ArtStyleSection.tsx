import React from 'react';
import { ART_STYLES } from '../../../core/catalog';
import { ArtStyleId } from '../../../types/character';
import { ThumbnailGridField } from '../../InspectorControls';

export interface ArtStyleSectionProps {
  value: ArtStyleId;
  onChange: (style: ArtStyleId) => void;
}

export const ArtStyleSection: React.FC<ArtStyleSectionProps> = ({ value, onChange }) => {
  const selected = ART_STYLES.find((style) => style.id === value);

  return (
    <>
      <ThumbnailGridField
        label="Direção artística e geometria"
        kind="artStyle"
        columns={1}
        value={value}
        options={ART_STYLES.map((style) => ({
          id: style.id,
          label: style.label,
          description: style.description,
          disabled: !style.available,
        }))}
        onChange={onChange}
      />
      <p className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
        {selected?.description}
      </p>
    </>
  );
};
