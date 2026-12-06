import * as THREE from 'three';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { CharacterConfig, TopStyleId } from '../../types/character';

interface TopProfile {
  chest: number;
  waist: number;
  hip: number;
  depth: number;
  flare: number;
  extend: number;
}

/**
 * Per-garment torso profiles. These are additive clearances applied to the
 * shared anatomical torso so a t-shirt, hoodie, jacket and coat read as
 * genuinely different silhouettes instead of the same loft with a different
 * color.
 */
const TOP_PROFILES: Record<TopStyleId, TopProfile> = {
  tshirt: { chest: 0.012, waist: 0.01, hip: 0.008, depth: 0.012, flare: 0.01, extend: 0 },
  shirt: { chest: 0.014, waist: 0.012, hip: 0.009, depth: 0.014, flare: 0.012, extend: 0 },
  tank: { chest: 0.008, waist: 0.007, hip: 0.006, depth: 0.008, flare: 0.006, extend: 0 },
  hoodie: { chest: 0.024, waist: 0.022, hip: 0.018, depth: 0.024, flare: 0.018, extend: 0.02 },
  jacket: { chest: 0.018, waist: 0.022, hip: 0.016, depth: 0.018, flare: 0.022, extend: 0 },
  coat: { chest: 0.022, waist: 0.026, hip: 0.03, depth: 0.022, flare: 0.06, extend: 0.14 },
  vest: { chest: 0.014, waist: 0.016, hip: 0.012, depth: 0.014, flare: 0.016, extend: 0 },
  sweater: { chest: 0.022, waist: 0.02, hip: 0.016, depth: 0.022, flare: 0.016, extend: 0.015 },
  sport_jersey: { chest: 0.016, waist: 0.014, hip: 0.012, depth: 0.016, flare: 0.014, extend: 0.01 },
  tunic: { chest: 0.018, waist: 0.02, hip: 0.024, depth: 0.018, flare: 0.05, extend: 0.14 },
  armor_chest: { chest: 0.03, waist: 0.028, hip: 0.02, depth: 0.03, flare: 0.012, extend: 0 },
  overall_top: { chest: 0.018, waist: 0.016, hip: 0.014, depth: 0.018, flare: 0.012, extend: 0.01 },
};

export interface TopSilhouette {
  chest: number;
  waist: number;
  hip: number;
  depth: number;
  hemFlare: number;
  bottomExtend: number;
}

/** Resolves the torso clearances for the selected top style. */
export function resolveTopSilhouette(
  config: CharacterConfig,
  metrics: BodyMetrics
): TopSilhouette {
  const profile = TOP_PROFILES[config.top.style];
  const fit = config.top.fit * 0.02;
  return {
    chest: profile.chest + fit,
    waist: profile.waist + fit,
    hip: profile.hip + fit,
    depth: profile.depth + fit,
    hemFlare: profile.flare,
    bottomExtend: metrics.torsoHeight * profile.extend,
  };
}

/**
 * Rest-pose Y where the sleeve ends. Body-arm triangles above this line are
 * hidden under the sleeve; the remaining forearm/wrist stays visible.
 */
export function resolveSleeveEndY(config: CharacterConfig, metrics: BodyMetrics): number | null {
  const factor =
    config.top.style === 'tank' || config.top.style === 'vest' ? 0 : config.top.sleeveLength;
  if (factor <= 0.05) return null;

  if (factor > 0.52) {
    const forearmFraction = Math.min(0.95, (factor - 0.5) * 1.98);
    return metrics.shoulderY - metrics.upperArmLen - metrics.forearmLen * forearmFraction;
  }

  const upperCovered = metrics.upperArmLen * Math.min(1.01, factor * 1.9);
  return metrics.shoulderY - upperCovered;
}

/** Skirt length in metres, shared by geometry generation and body coverage. */
export function resolveSkirtLength(config: CharacterConfig, metrics: BodyMetrics): number {
  const style = config.bottom.style;
  if (style === 'skirt_long') {
    return (metrics.thighLen + metrics.shinLen * 0.6) * config.bottom.length;
  }
  if (style === 'dress_skirt') {
    return (metrics.thighLen + metrics.shinLen * 0.34) * config.bottom.length;
  }
  if (style === 'skirt_short') {
    return metrics.thighLen * 0.84 * config.bottom.length;
  }
  return 0;
}

/** Rest-pose world Y of a skirt hem, or null when the bottom is not a skirt. */
export function resolveSkirtHemY(config: CharacterConfig, metrics: BodyMetrics): number | null {
  const length = resolveSkirtLength(config, metrics);
  return length > 0 ? metrics.hipY - length : null;
}

/** Rest-pose cutoff below which body legs may remain visible under the bottom garment. */
export function resolveBottomLegCutoff(
  config: CharacterConfig,
  metrics: BodyMetrics
): number | null {
  const skirtHem = resolveSkirtHemY(config, metrics);
  if (skirtHem !== null) return skirtHem;
  if (config.bottom.style === 'shorts') {
    return metrics.hipY - metrics.thighLen * 0.64 * config.bottom.length;
  }
  if (['pants', 'jeans', 'joggers', 'cargo_pants', 'overalls'].includes(config.bottom.style)) {
    const shinFraction = Math.min(0.97, 0.92 * config.bottom.length);
    return metrics.hipY - metrics.thighLen - metrics.shinLen * shinFraction;
  }
  return null;
}

/**
 * Cuts a real front opening into a closed torso shell.
 *
 * A jacket/coat/vest must not be a closed loft with a lapel on top: the front
 * triangles are removed so the inner shirt and the body are visible through the
 * opening. The cut tapers from narrow at the hem to wider at the chest, and the
 * open shell is rendered double-sided so the inside of the garment reads as
 * fabric rather than a hole.
 */
export function openFrontTorso(
  geometry: THREE.BufferGeometry,
  params: {
    height: number;
    chestW: number;
    openingScale: number;
    hemY?: number;
    neckY?: number;
  }
): THREE.BufferGeometry {
  if (!geometry.index) return geometry;
  const index = geometry.index;
  const position = geometry.attributes.position;
  if (!position) return geometry;

  const hemY = params.hemY ?? 0.012;
  const neckY = params.neckY ?? params.height * 0.94;
  const span = Math.max(0.001, neckY - hemY);
  const kept: number[] = [];

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const cx = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const cy = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    const cz = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;

    const normalizedY = THREE.MathUtils.clamp((cy - hemY) / span, 0, 1);
    const openingHalfWidth = params.chestW * params.openingScale * (0.72 + 0.55 * normalizedY);
    const insideOpening =
      cz > 0.01 && cy > hemY && cy < neckY && Math.abs(cx) < openingHalfWidth;

    if (!insideOpening) {
      kept.push(a, b, c);
    }
  }

  if (kept.length === 0) return geometry;

  const filtered = geometry.clone();
  filtered.setIndex(kept);
  filtered.computeBoundingSphere();
  filtered.computeBoundingBox();
  return filtered;
}
