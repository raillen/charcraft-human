import type { StudioTestHarness } from '../dev/studioTestHarness';

declare global {
  interface Window {
    /** Optional deterministic harness used by visual-regression scripts. */
    __POLYFORGE_TEST__?: StudioTestHarness;
  }
}

export {};
