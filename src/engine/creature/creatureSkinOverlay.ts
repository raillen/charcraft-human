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

  // Smooth central-face preservation so Naga & Mermaid retain clean expressive faces
  // with delicate scales framing temples, cheekbones, jaw, neck, and collarbones.
  let faceKeep = 1.0;
  if (y > 0.848 && z > 0.010) {
    if (pattern === 'scales') {
      const noseDist = Math.hypot(x / 0.044, (y - 0.908) / 0.042);
      const eyeKeep = clamp((noseDist - 0.72) / 0.65, 0, 1);
      const foreheadFade = y > 0.916 && absX < 0.042 ? clamp((absX - 0.018) / 0.028, 0.03, 1) : 1;
      faceKeep = clamp(eyeKeep * foreheadFade, 0.025, 0.65);
    } else if (y > 0.885 && z > 0.048 && absX < 0.032) {
      faceKeep = 0.52;
    }
  }

  // Isotropic surface coordinates:
  // Detect arms (|x| > 0.135 in upper torso) vs central torso/head/legs so patterns keep
  // uniform 1:1 physical scale everywhere instead of stretching into barcodes or polka dots!
  const isArm = absX > 0.135 && y > 0.40 && y < 0.86;
  const radialR = Math.max(0.038, Math.hypot(x, z));
  const theta = Math.atan2(x, z);
  // Arc-length horizontal coordinate (in normalized body-height units, matching `y`!)
  const arcU = isArm
    ? (x * 0.72 + z * 0.68)
    : theta * clamp(radialR, 0.045, 0.145);
  const arcV = isArm
    ? (y * 0.92 + Math.atan2(z, Math.max(0.01, absX - 0.135)) * 0.032)
    : y;

  let mix = 0;
  let shade = 0;

  if (pattern === 'scales') {
    // True 1:1 isotropic overlapping hexagonal/diamond reptile & mermaid scales
    const row = arcV * 112;
    const rowIdx = Math.floor(row);
    const stagger = (rowIdx & 1) * 0.5;
    const col = arcU * 92 + stagger;
    const fx = (col - Math.floor(col)) - 0.5;
    const fy = (row - rowIdx) - 0.5;
    const shield = Math.hypot(fx * 1.08, fy * 1.02 + 0.10);
    const edge = clamp((shield - 0.36) / 0.14, 0, 1);
    const ridge = Math.sin(clamp(1 - shield * 1.72, 0, 1) * Math.PI * 0.5);
    const macro = smoothNoise2(arcU * 14 + 4, arcV * 14);
    mix = clamp((0.28 + ridge * 0.46 + macro * 0.22) * (1 - edge * 0.60), 0, 1);
    shade = ridge * 0.20 - edge * 0.28;
  } else if (pattern === 'fur') {
    const strandA = smoothNoise2(arcU * 145 + arcV * 10, arcV * 95);
    const strandB = smoothNoise2(arcU * 270 - arcV * 6, arcV * 165);
    const tuft = Math.sin(arcV * 210 + (strandA - 0.5) * 4.0) * 0.5 + 0.5;
    const dorsalMask = clamp(0.48 + (z < 0.02 ? 0.32 : 0) + (y < 0.5 ? 0.20 : 0), 0.38, 1.0);
    mix = clamp((strandA * 0.50 + strandB * 0.32 + tuft * 0.24) * dorsalMask, 0, 1);
    shade = (strandB - 0.5) * 0.26 + (tuft - 0.5) * 0.12;
  } else if (pattern === 'stripes') {
    const warp = (smoothNoise2(arcU * 22 + 3, arcV * 18) - 0.5) * 0.18;
    const wave = Math.sin((arcV * 28 + absX * 7 + warp) * Math.PI);
    const band = clamp((wave - 0.08) / 0.38, 0, 1);
    mix = band * (0.65 + 0.35 * smoothNoise2(arcU * 18, arcV * 14));
    shade = band * -0.18;
  } else if (pattern === 'spots') {
    const gx = arcU * 48;
    const gy = arcV * 44;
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
    const seg = Math.sin(arcV * 34 + absX * 6.5);
    const plateGap = clamp(1 - Math.abs(seg) / 0.24, 0, 1);
    const bevel = Math.abs(seg);
    const micro = smoothNoise2(arcU * 45, arcV * 30);
    mix = clamp(0.45 + plateGap * 0.55 + (micro - 0.5) * 0.18, 0, 1);
    shade = bevel * 0.18 - plateGap * 0.42;
  }

  return {
    mix: clamp(mix * intensity * faceKeep, 0, 0.90),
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
