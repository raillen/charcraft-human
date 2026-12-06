import * as THREE from 'three';

/**
 * Shifts a hex color along HSL lightness, preserving hue and saturation.
 * Shared by the character assembly and the accessory builders.
 */
export function shiftHex(hex: string, lightnessDelta: number): string {
  const color = new THREE.Color(hex || '#64748B');
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  color.setHSL(
    hsl.h,
    Math.min(1, Math.max(0, hsl.s)),
    Math.min(1, Math.max(0, hsl.l + lightnessDelta))
  );
  return '#' + color.getHexString();
}
