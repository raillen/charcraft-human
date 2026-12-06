import * as THREE from 'three';

export function blendHex(hexA: string, hexB: string, t: number): string {
  const a = new THREE.Color(hexA);
  const b = new THREE.Color(hexB);
  a.lerp(b, THREE.MathUtils.clamp(t, 0, 1));
  return `#${a.getHexString()}`;
}

export function shadeHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

/**
 * Computes a coherent root/mid/tip vertex-color trio for a sculpted hair lock.
 * Secondary color appears only as subtle cohesive highlights or tip gradients —
 * never jarring polka dots or alternating stripes.
 */
export function resolveLockGradient(
  primary: string,
  secondary: string,
  highlights: number,
  highlightStrength = 0.0
): { rootColor: string; midColor: string; tipColor: string } {
  const rootColor = shadeHex(primary, 0.8);
  const hl = THREE.MathUtils.clamp(highlights * highlightStrength, 0, 0.72);
  const midColor = hl > 0.04 ? blendHex(primary, secondary, hl * 0.45) : primary;
  const tipColor =
    hl > 0.04
      ? blendHex(primary, secondary, hl)
      : blendHex(primary, '#ffffff', 0.08);
  return { rootColor, midColor, tipColor };
}
