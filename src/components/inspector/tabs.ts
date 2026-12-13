import { AccordionId } from './sectionMeta';

/** The six docked-inspector tabs (VehicleCraft layout). Each tab owns a fixed
 *  set of accordion sections; the persisted open/closed state is untouched. */
export type InspectorTabId = 'modelos' | 'corpo' | 'rosto' | 'cabelo' | 'vestuario' | 'rig';

export interface InspectorTabMeta {
  id: InspectorTabId;
  label: string;
  sections: readonly AccordionId[];
}

export const INSPECTOR_TABS: readonly InspectorTabMeta[] = [
  { id: 'modelos', label: 'Modelos', sections: ['assetType', 'artStyle', 'presets'] },
  { id: 'corpo', label: 'Corpo', sections: ['body'] },
  { id: 'rosto', label: 'Rosto', sections: ['head', 'face', 'eyes'] },
  { id: 'cabelo', label: 'Cabelo', sections: ['hair'] },
  { id: 'vestuario', label: 'Vestuário', sections: ['top', 'bottom', 'footwear', 'accessories'] },
  { id: 'rig', label: 'Rig', sections: ['materials', 'shader', 'rig', 'export'] },
];

export function tabForSection(sectionId: AccordionId): InspectorTabId {
  const tab = INSPECTOR_TABS.find((candidate) => candidate.sections.includes(sectionId));
  return tab ? tab.id : 'modelos';
}

export interface SearchFocusRequest {
  /** Exact `data-focus-label` value of the control to highlight. */
  label: string;
  nonce: number;
}
