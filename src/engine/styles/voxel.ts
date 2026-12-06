import { VOXEL_RULES } from '../../core/styleRules';
import { proceduralBackend } from './proceduralBackend';
import { StyleModule } from './types';

export const voxelStyle: StyleModule = {
  id: 'voxel',
  rules: VOXEL_RULES,
  ...proceduralBackend,
};
