import { useCallback } from 'react';
import { patchCharacterSection } from '../../core/configUpdate';
import {
  CharacterConfig,
  CustomJointOverrides,
  EyebrowStyle,
  FaceExpression,
} from '../../types/character';
import { resolveExpressionFeatures } from '../../core/faceExpression';
import { PatchableSectionKey } from '../../core/configUpdate';

export interface SectionPatches {
  /** Applies a typed shallow patch to one object section of the character. */
  patch: <K extends PatchableSectionKey>(
    section: K,
    values: Partial<CharacterConfig[K]>
  ) => void;
  /** Rotates one joint and switches the rig to the custom pose. */
  patchJoint: (joint: keyof CustomJointOverrides, axis: 'x' | 'y' | 'z', value: number) => void;
  /** Applies an expression together with its derived mouth/brow features. */
  patchExpression: (expression: FaceExpression, currentBrow: EyebrowStyle) => void;
  /** Updates one additive MakeHuman pack morph target weight. */
  patchMhTarget: (targetId: string, weight: number) => void;
  /** Clears all MakeHuman pack morph targets back to zero. */
  resetMhTargets: () => void;
}

/**
 * Centralizes the immutable update patterns used by the inspector so section
 * components only deal with their own slice.
 */
export function useSectionPatches(
  onUpdateConfig: (updater: (previous: CharacterConfig) => CharacterConfig) => void
): SectionPatches {
  const patch = useCallback(
    <K extends PatchableSectionKey>(section: K, values: Partial<CharacterConfig[K]>) => {
      onUpdateConfig((previous) => patchCharacterSection(previous, section, values));
    },
    [onUpdateConfig]
  );

  const patchJoint = useCallback(
    (joint: keyof CustomJointOverrides, axis: 'x' | 'y' | 'z', value: number) => {
      onUpdateConfig((previous) => ({
        ...previous,
        rig: {
          ...previous.rig,
          pose: 'custom',
          isPlaying: false,
          customJoints: {
            ...previous.rig.customJoints,
            [joint]: {
              ...previous.rig.customJoints[joint],
              [axis]: value,
            },
          },
        },
      }));
    },
    [onUpdateConfig]
  );

  const patchExpression = useCallback(
    (expression: FaceExpression, currentBrow: EyebrowStyle) => {
      const features = resolveExpressionFeatures(expression, currentBrow);
      onUpdateConfig((previous) => patchCharacterSection(previous, 'eyes', { expression, ...features }));
    },
    [onUpdateConfig]
  );

  const patchMhTarget = useCallback(
    (targetId: string, weight: number) => {
      onUpdateConfig((previous) => {
        const nextTargets = { ...previous.mhpacks.morphTargets };
        if (Math.abs(weight) <= 1e-4) delete nextTargets[targetId];
        else nextTargets[targetId] = weight;
        return {
          ...previous,
          mhpacks: { ...previous.mhpacks, morphTargets: nextTargets },
        };
      });
    },
    [onUpdateConfig]
  );

  const resetMhTargets = useCallback(() => {
    onUpdateConfig((previous) => ({
      ...previous,
      mhpacks: { ...previous.mhpacks, morphTargets: {} },
    }));
  }, [onUpdateConfig]);

  return { patch, patchJoint, patchExpression, patchMhTarget, resetMhTargets };
}
