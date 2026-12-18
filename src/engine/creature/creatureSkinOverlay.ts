import { clamp } from '../../core/math';
import { CreatureParams } from '../../types/character';

export function parseHexColorRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [60, 90, 75];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2(ix: number, iy: number): number {
  let h = (ix * 374761393 + iy * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function smoothNoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/**
 * Computes a seamless 3D-space creature pattern weight `[0..1]` and tonal shade `[-1..1]`
 * for `scales`, `fur`, `stripes`, `spots`, and `chitin`. Using normalized body coordinates
 * avoids UV seam discontinuities across both `mpfb2`, `lowpolyres`, and Level 2 tails.
 */
export function evaluateCreaturePatternField(
  x: number,
  y: number,
  z: number,
  creature: CreatureParams
): { mix: number; shade: number } {
  const pattern = creature.skinPattern;
  const intensity = clamp(creature.skinPatternIntensity, 0, 1);
  if (pattern === 'none' || intensity <= 0.01) return { mix: 0, shade: 0 };

  const absX = Math.abs(x);
  // Attenuate strong pattern slightly over central eyes/lips so facial expressions stay readable
  const faceKeep =
    y > 0.885 && z > 0.048 && absX < 0.032 ? 0.55 : 1.0;

  // Cylindrical wrap coordinate around torso/limbs avoids flat side stretching
  const theta = Math.atan2(x, z);
  let mix = 0;
  let shade = 0;

  if (pattern === 'scales') {
    const scaleFreqY = 62;
    const scaleFreqA = 14.5;
    const row = y * scaleFreqY;
    const rowIdx = Math.floor(row);
    const stagger = (rowIdx & 1) * 0.5;
    const col = theta * scaleFreqA + stagger;
    const fx = (col - Math.floor(col)) - 0.5;
    const fy = (row - rowIdx) - 0.5;
    // Overlapping diamond/shield scale profile
    const shield = Math.hypot(fx * 1.15, fy * 0.92 + 0.14);
    const edge = clamp((shield - 0.36) / 0.16, 0, 1);
    const ridge = Math.sin(clamp(1 - shield * 1.7, 0, 1) * Math.PI * 0.5);
    const macro = smoothNoise2(theta * 3.5 + 4, y * 10);
    mix = clamp((0.35 + ridge * 0.45 + macro * 0.25) * (1 - edge * 0.55), 0, 1);
    shade = ridge * 0.26 - edge * 0.36;
  } else if (pattern === 'fur') {
    const strandA = smoothNoise2(theta * 22 + y * 8, y * 85);
    const strandB = smoothNoise2(theta * 48 - y * 5, y * 145);
    const tuft = Math.sin(y * 190 + (strandA - 0.5) * 4.2) * 0.5 + 0.5;
    const dorsalMask = clamp(0.45 + (z < 0.02 ? 0.35 : 0) + (y < 0.5 ? 0.22 : 0), 0.35, 1.0);
    mix = clamp((strandA * 0.52 + strandB * 0.3 + tuft * 0.28) * dorsalMask, 0, 1);
    shade = (strandB - 0.5) * 0.32 + (tuft - 0.5) * 0.14;
  } else if (pattern === 'stripes') {
    const warp = (smoothNoise2(x * 16 + 3, y * 16) - 0.5) * 0.16;
    const wave = Math.sin((y * 28 + absX * 7 + warp) * Math.PI);
    const band = clamp((wave - 0.08) / 0.38, 0, 1);
    mix = band * (0.65 + 0.35 * smoothNoise2(theta * 6, y * 14));
    shade = band * -0.18;
  } else if (pattern === 'spots') {
    const gx = theta * 7.5;
    const gy = y * 36;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    let minD = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = cx + dx + (hash2(cx + dx, cy + dy) * 0.65 + 0.17);
        const py = cy + dy + (hash2(cx + dx + 31, cy + dy + 17) * 0.65 + 0.17);
        minD = Math.min(minD, Math.hypot(gx - px, gy - py));
      }
    }
    const r = 0.28 + (hash2(cx, cy) - 0.5) * 0.12;
    mix = clamp((r - minD) / 0.1, 0, 1);
    shade = mix * -0.22;
  } else if (pattern === 'chitin') {
    const seg = Math.sin(y * 34 + absX * 6.5);
    const plateGap = clamp(1 - Math.abs(seg) / 0.24, 0, 1);
    const bevel = Math.abs(seg);
    const micro = smoothNoise2(theta * 14, y * 28);
    mix = clamp(0.45 + plateGap * 0.55 + (micro - 0.5) * 0.18, 0, 1);
    shade = bevel * 0.18 - plateGap * 0.42;
  }

  return {
    mix: clamp(mix * intensity * faceKeep, 0, 0.92),
    shade: shade * intensity * faceKeep,
  };
}

/**
 * Blends the procedural creature skin pattern into an RGB pixel `[0..255]`.
 */
export function applyCreatureSkinPattern(
  r: number,
  g: number,
  b: number,
  x: number,
  y: number,
  z: number,
  creature: CreatureParams | undefined
): [number, number, number] {
  if (!creature || creature.skinPattern === 'none' || creature.skinPatternIntensity <= 0.01) {
    return [r, g, b];
  }
  const { mix, shade } = evaluateCreaturePatternField(x, y, z, creature);
  if (mix <= 0.002 && Math.abs(shade) <= 0.002) return [r, g, b];

  const [pr, pg, pb] = parseHexColorRgb(creature.skinPatternColor);
  const outR = (r * (1 - mix) + pr * mix) * (1 + shade);
  const outG = (g * (1 - mix) + pg * mix) * (1 + shade);
  const outB = (b * (1 - mix) + pb * mix) * (1 + shade);
  return [
    clamp(outR, 0, 255),
    clamp(outG, 0, 255),
    clamp(outB, 0, 255),
  ];
}
