import { HIGH_POLY_RULES } from '../../core/styleRules';
import { proceduralBackend } from './proceduralBackend';
import { StyleModule } from './types';

export const highpolyStyle: StyleModule = {
  id: 'highpoly',
  rules: HIGH_POLY_RULES,
  ...proceduralBackend,
};
