import { useEffect, useRef } from 'react';
import { createStudioTestHarness } from '../dev/studioTestHarness';
import { StudioViewportEngine } from '../engine/viewportEngine';
import { CharacterConfig, ViewportSettings } from '../types/character';

export interface StudioTestHarnessInput {
  getEngine: () => StudioViewportEngine | null;
  getConfig: () => CharacterConfig;
  getViewport: () => ViewportSettings;
  commitConfig: (next: CharacterConfig) => void;
}

/**
 * Installs the deterministic browser harness once. Live state is read through
 * refs, so the global API survives slider edits without being recreated.
 */
export function useStudioTestHarness(input: StudioTestHarnessInput): void {
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    const harness = createStudioTestHarness({
      getEngine: () => inputRef.current.getEngine(),
      getConfig: () => inputRef.current.getConfig(),
      getViewport: () => inputRef.current.getViewport(),
      commitConfig: (next) => inputRef.current.commitConfig(next),
    });

    window.__POLYFORGE_TEST__ = harness;
    return () => {
      delete window.__POLYFORGE_TEST__;
    };
  }, []);
}
