import { useEffect } from 'react';
import { PersistedStudioState, savePersistedState } from '../core/storage';

const PERSIST_DEBOUNCE_MS = 180;

/**
 * Debounced persistence of the whole studio state. The dependency list is
 * explicit per field so a new unrelated render (for example a stats update)
 * never schedules a write.
 */
export function usePersistedStudioState(state: PersistedStudioState, paused = false): void {
  const {
    theme,
    inspectorWidth,
    inspectorOpen,
    openAccordions,
    character,
    viewport,
    locks,
    customPresets,
    shortcuts,
  } = state;

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => {
      savePersistedState({
        version: state.version,
        theme,
        inspectorWidth,
        inspectorOpen,
        openAccordions,
        character,
        viewport,
        locks,
        customPresets,
        shortcuts,
      });
    }, PERSIST_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    paused,
    theme,
    inspectorWidth,
    inspectorOpen,
    openAccordions,
    character,
    viewport,
    locks,
    customPresets,
    shortcuts,
  ]);
}
