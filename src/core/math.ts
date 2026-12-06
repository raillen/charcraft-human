/**
 * Shared numeric helpers used by the deterministic generator and the UI layer.
 *
 * Keeping these in one place avoids subtle drift between modules that previously
 * re-implemented the same clamp/rounding rules with slightly different bounds.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Rounds to two decimal places, matching the character configuration precision. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
