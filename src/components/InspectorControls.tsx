/**
 * Backwards-compatible form-control facade.
 *
 * Each control now lives in its own file under `components/controls/` so a
 * change to one primitive cannot accidentally affect the others.
 */
export { AccordionSection } from './controls/AccordionSection';
export { SliderField } from './controls/SliderField';
export { ColorField } from './controls/ColorField';
export { SegmentedField } from './controls/SegmentedField';
export { SwitchField } from './controls/SwitchField';
export { SelectField } from './controls/SelectField';
export { ThumbnailGridField } from './controls/ThumbnailGridField';
