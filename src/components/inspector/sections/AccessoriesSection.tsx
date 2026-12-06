import React from 'react';
import {
  BACK_ACCESSORY_OPTIONS,
  BELT_OPTIONS,
  EARRING_OPTIONS,
  EYEWEAR_OPTIONS,
  FACEWEAR_OPTIONS,
  HAND_ACCESSORY_OPTIONS,
  HEADWEAR_OPTIONS,
  NECKWEAR_OPTIONS,
  CatalogOption,
} from '../../../core/catalog';
import { AccessoriesParams } from '../../../types/character';
import { ColorField, SelectField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

interface AccessoryFieldProps<T extends string> {
  label: string;
  value: T;
  options: CatalogOption<T>[];
  colorLabel: string;
  color: string;
  onChange: (value: T) => void;
  onColorChange: (color: string) => void;
}

/**
 * One accessory slot renders a selector and, only when the accessory is
 * present, its color. This replaces eight copies of the same conditional pair.
 */
function AccessoryField<T extends string>({
  label,
  value,
  options,
  colorLabel,
  color,
  onChange,
  onColorChange,
}: AccessoryFieldProps<T>) {
  return (
    <>
      <SelectField label={label} value={value} options={options} onChange={onChange} />
      {value !== 'none' && <ColorField label={colorLabel} value={color} onChange={onColorChange} />}
    </>
  );
}

export const AccessoriesSection: React.FC<SliceSectionProps<AccessoriesParams>> = ({
  value,
  onPatch,
}) => (
  <>
    <AccessoryField
      label="Chapéu / Capacete"
      value={value.headwear}
      options={HEADWEAR_OPTIONS}
      colorLabel="Cor do chapéu"
      color={value.headwearColor}
      onChange={(headwear) => onPatch({ headwear })}
      onColorChange={(headwearColor) => onPatch({ headwearColor })}
    />
    <AccessoryField
      label="Óculos / Visor"
      value={value.eyewear}
      options={EYEWEAR_OPTIONS}
      colorLabel="Cor da armação"
      color={value.eyewearColor}
      onChange={(eyewear) => onPatch({ eyewear })}
      onColorChange={(eyewearColor) => onPatch({ eyewearColor })}
    />
    <AccessoryField
      label="Pescoço"
      value={value.neckwear}
      options={NECKWEAR_OPTIONS}
      colorLabel="Cor do pescoço"
      color={value.neckwearColor}
      onChange={(neckwear) => onPatch({ neckwear })}
      onColorChange={(neckwearColor) => onPatch({ neckwearColor })}
    />
    <AccessoryField
      label="Costas / Mochila"
      value={value.back}
      options={BACK_ACCESSORY_OPTIONS}
      colorLabel="Cor das costas"
      color={value.backColor}
      onChange={(back) => onPatch({ back })}
      onColorChange={(backColor) => onPatch({ backColor })}
    />
    <AccessoryField
      label="Mãos e pulsos"
      value={value.hands}
      options={HAND_ACCESSORY_OPTIONS}
      colorLabel="Cor das mãos"
      color={value.handsColor}
      onChange={(hands) => onPatch({ hands })}
      onColorChange={(handsColor) => onPatch({ handsColor })}
    />
    <AccessoryField
      label="Máscara facial"
      value={value.facewear}
      options={FACEWEAR_OPTIONS}
      colorLabel="Cor da máscara"
      color={value.facewearColor}
      onChange={(facewear) => onPatch({ facewear })}
      onColorChange={(facewearColor) => onPatch({ facewearColor })}
    />
    <AccessoryField
      label="Brincos"
      value={value.earrings}
      options={EARRING_OPTIONS}
      colorLabel="Cor dos brincos"
      color={value.earringsColor}
      onChange={(earrings) => onPatch({ earrings })}
      onColorChange={(earringsColor) => onPatch({ earringsColor })}
    />
    <AccessoryField
      label="Cinto / Faixa"
      value={value.belt}
      options={BELT_OPTIONS}
      colorLabel="Cor do cinto"
      color={value.beltColor}
      onChange={(belt) => onPatch({ belt })}
      onColorChange={(beltColor) => onPatch({ beltColor })}
    />
  </>
);
