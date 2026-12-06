import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExpressionFeatures } from './faceExpression';

test('expression mapping drives mouth and brow coherently', () => {
  assert.deepEqual(resolveExpressionFeatures('happy', 'natural'), {
    mouthStyle: 'smile',
    eyebrowStyle: 'natural',
  });
  assert.deepEqual(resolveExpressionFeatures('angry', 'natural'), {
    mouthStyle: 'angry',
    eyebrowStyle: 'angry',
  });
  assert.deepEqual(resolveExpressionFeatures('sad', 'arched'), {
    mouthStyle: 'sad',
    eyebrowStyle: 'worried',
  });
  assert.deepEqual(resolveExpressionFeatures('playful', 'natural'), {
    mouthStyle: 'open_happy',
    eyebrowStyle: 'natural',
  });
});

test('every expression has a mouth mapping', () => {
  const expressions = ['neutral', 'happy', 'confident', 'surprised', 'angry', 'sad', 'playful'] as const;
  for (const expression of expressions) {
    const features = resolveExpressionFeatures(expression, 'natural');
    assert.ok(features.mouthStyle.length > 0);
    assert.ok(features.eyebrowStyle.length > 0);
  }
});
