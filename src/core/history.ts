export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
  maxSize: number;
}

export function createHistory<T>(initial: T, maxSize = 60): HistoryStack<T> {
  return {
    past: [],
    present: structuredClone(initial),
    future: [],
    maxSize,
  };
}

export function pushHistory<T>(stack: HistoryStack<T>, next: T): HistoryStack<T> {
  const past = [...stack.past, structuredClone(stack.present)];
  if (past.length > stack.maxSize) {
    past.shift();
  }
  return {
    past,
    present: structuredClone(next),
    future: [],
    maxSize: stack.maxSize,
  };
}

/**
 * Replaces the active state in-place during an interactive drag without
 * growing the undo stack or performing redundant deep clones.
 */
export function replacePresentHistory<T>(stack: HistoryStack<T>, next: T): HistoryStack<T> {
  return {
    past: stack.past,
    present: next,
    future: [],
    maxSize: stack.maxSize,
  };
}

/**
 * Commits a completed interactive drag as a single undoable entry from
 * `dragStartSnapshot` to `stack.present`.
 */
export function commitDragHistory<T>(
  stack: HistoryStack<T>,
  dragStartSnapshot: T
): HistoryStack<T> {
  const past = [...stack.past, structuredClone(dragStartSnapshot)];
  if (past.length > stack.maxSize) {
    past.shift();
  }
  return {
    past,
    present: structuredClone(stack.present),
    future: [],
    maxSize: stack.maxSize,
  };
}

export function undoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  const newPast = stack.past.slice(0, stack.past.length - 1);
  return {
    past: newPast,
    present: structuredClone(previous),
    future: [structuredClone(stack.present), ...stack.future],
    maxSize: stack.maxSize,
  };
}

export function redoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  const newFuture = stack.future.slice(1);
  const newPast = [...stack.past, structuredClone(stack.present)];
  if (newPast.length > stack.maxSize) {
    newPast.shift();
  }
  return {
    past: newPast,
    present: structuredClone(next),
    future: newFuture,
    maxSize: stack.maxSize,
  };
}

export function canUndo<T>(stack: HistoryStack<T>): boolean {
  return stack.past.length > 0;
}

export function canRedo<T>(stack: HistoryStack<T>): boolean {
  return stack.future.length > 0;
}
