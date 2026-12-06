import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from './history';

test('history stack supports push, undo, redo, and branching', () => {
  let stack = createHistory({ count: 0 }, 3);
  assert.equal(canUndo(stack), false);
  assert.equal(canRedo(stack), false);

  stack = pushHistory(stack, { count: 1 });
  stack = pushHistory(stack, { count: 2 });
  assert.equal(stack.present.count, 2);
  assert.equal(canUndo(stack), true);

  stack = undoHistory(stack);
  assert.equal(stack.present.count, 1);
  assert.equal(canRedo(stack), true);

  stack = redoHistory(stack);
  assert.equal(stack.present.count, 2);

  // Branching clears future
  stack = undoHistory(stack);
  stack = pushHistory(stack, { count: 99 });
  assert.equal(stack.present.count, 99);
  assert.equal(canRedo(stack), false);
});

test('history stack enforces maxSize limit', () => {
  let stack = createHistory({ n: 0 }, 2);
  stack = pushHistory(stack, { n: 1 });
  stack = pushHistory(stack, { n: 2 });
  stack = pushHistory(stack, { n: 3 });
  assert.equal(stack.past.length, 2);
  assert.equal(stack.past[0].n, 1);
});
