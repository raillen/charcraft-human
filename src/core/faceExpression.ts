import { EyebrowStyle, FaceExpression, MouthStyle } from '../types/character';

const EXPRESSION_MOUTH: Record<FaceExpression, MouthStyle> = {
  neutral: 'neutral',
  happy: 'smile',
  confident: 'smirk',
  surprised: 'surprised',
  angry: 'angry',
  sad: 'sad',
  playful: 'open_happy',
};

const EXPRESSION_BROW: Partial<Record<FaceExpression, EyebrowStyle>> = {
  angry: 'angry',
  sad: 'worried',
};

/**
 * Expressions drive the mouth (and sometimes the brow) so a single choice
 * produces a coherent face instead of a disconnected mouth.
 */
export function resolveExpressionFeatures(
  expression: FaceExpression,
  currentBrow: EyebrowStyle
): { mouthStyle: MouthStyle; eyebrowStyle: EyebrowStyle } {
  return {
    mouthStyle: EXPRESSION_MOUTH[expression],
    eyebrowStyle: EXPRESSION_BROW[expression] ?? currentBrow,
  };
}
