import { LockableSection } from '../../types/character';

/**
 * Stable identifiers for the inspector accordions. The order of
 * {@link INSPECTOR_SECTIONS} is the render order; each entry owns its title,
 * numbering and randomization capabilities so the shell never repeats that
 * ceremony for every section.
 */
export type AccordionId =
  | 'assetType'
  | 'artStyle'
  | 'presets'
  | 'body'
  | 'head'
  | 'face'
  | 'eyes'
  | 'hair'
  | 'top'
  | 'bottom'
  | 'footwear'
  | 'accessories'
  | 'materials'
  | 'shader'
  | 'rig'
  | 'export';

export interface InspectorSectionMeta {
  id: AccordionId;
  index: number;
  title: string;
  /** Section can be preserved during randomize-all. */
  randomizable: boolean;
  /**
   * Lockable section key. Kept explicit because `export`/`assetType`/`presets`
   * have no equivalent entry in {@link LockableSection}.
   */
  lockKey?: LockableSection;
}

export const INSPECTOR_SECTIONS: readonly InspectorSectionMeta[] = [
  { id: 'assetType', index: 1, title: 'Tipo de asset', randomizable: false },
  { id: 'artStyle', index: 2, title: 'Estilo artístico', randomizable: true, lockKey: 'artStyle' },
  { id: 'presets', index: 3, title: 'Presets e seeds', randomizable: false },
  { id: 'body', index: 4, title: 'Corpo', randomizable: true, lockKey: 'body' },
  { id: 'head', index: 5, title: 'Cabeça', randomizable: true, lockKey: 'head' },
  { id: 'face', index: 6, title: 'Rosto', randomizable: true, lockKey: 'face' },
  { id: 'eyes', index: 7, title: 'Olhos e expressões', randomizable: true, lockKey: 'eyes' },
  { id: 'hair', index: 8, title: 'Cabelo', randomizable: true, lockKey: 'hair' },
  { id: 'top', index: 9, title: 'Roupas superiores', randomizable: true, lockKey: 'top' },
  { id: 'bottom', index: 10, title: 'Roupas inferiores', randomizable: true, lockKey: 'bottom' },
  { id: 'footwear', index: 11, title: 'Calçados', randomizable: true, lockKey: 'footwear' },
  { id: 'accessories', index: 12, title: 'Acessórios', randomizable: true, lockKey: 'accessories' },
  { id: 'materials', index: 13, title: 'Materiais e texturas', randomizable: false, lockKey: 'materials' },
  { id: 'shader', index: 14, title: 'Shaders', randomizable: false, lockKey: 'shader' },
  { id: 'rig', index: 15, title: 'Rigging e poses', randomizable: false },
  { id: 'export', index: 16, title: 'Exportação', randomizable: false },
];

export const ACCORDION_IDS: readonly AccordionId[] = INSPECTOR_SECTIONS.map((s) => s.id);

export function getSectionMeta(id: AccordionId): InspectorSectionMeta {
  const meta = INSPECTOR_SECTIONS.find((section) => section.id === id);
  if (!meta) {
    throw new Error(`Unknown inspector section: ${id}`);
  }
  return meta;
}

/** Returns the metadata subset used by the shell header expand/collapse control. */
export function isEverySectionOpen(openAccordions: readonly string[]): boolean {
  const open = new Set(openAccordions);
  return ACCORDION_IDS.every((id) => open.has(id));
}
