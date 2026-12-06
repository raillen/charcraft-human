import { computeBodyMetrics } from '../anatomy/bodyMetrics';
import { computeFaceLandmarks } from '../anatomy/landmarks';
import { createHumanoidRig } from '../rigSystem';

/**
 * Shared 100%-code-generated backend used by the procedural styles
 * (highpoly, voxel). Data-driven styles (makehuman) will provide their own
 * backend behind the same StyleModule contract.
 */
export const proceduralBackend = {
  createRig: createHumanoidRig,
  computeMetrics: computeBodyMetrics,
  computeFaceLandmarks,
};
