import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { BottomStyleId, CharacterConfig } from '../../types/character';

/**
 * Body regions used by garment coverage decisions.
 *
 * `start` and `end` are normalized longitudinal coordinates: 0 is the proximal
 * end of the region (hip/shoulder) and 1 the distal end (ankle/wrist).
 */
export type BodyRegion =
  | 'torso'
  | 'pelvis'
  | 'upperArm'
  | 'forearm'
  | 'hand'
  | 'thigh'
  | 'shin'
  | 'foot';

export type BodySide = 'left' | 'right' | 'both';

export interface GarmentCoverage {
  region: BodyRegion;
  side: BodySide;
  start: number;
  end: number;
  garment: 'top' | 'bottom' | 'footwear';
}

/** Bottoms whose geometry reaches the ankle and can hide the body leg mesh. */
const FULL_LENGTH_BOTTOMS: readonly BottomStyleId[] = [
  'pants',
  'jeans',
  'joggers',
  'cargo_pants',
  'overalls',
];

/**
 * Shoes that enclose the ankle and therefore cover the gap left when the body
 * leg mesh is hidden under full-length trousers.
 */
const ENCLOSED_FOOTWEAR: ReadonlySet<CharacterConfig['footwear']['style']> = new Set([
  'sneakers',
  'boots',
  'loafers',
  'high_tops',
  'combat_boots',
]);

const MIN_FULL_LENGTH = 0.9;

/**
 * Derives the coverage map from the character configuration. The values are
 * intentionally conservative: a region is only marked as fully covered when
 * the garment geometry actually reaches its end.
 */
export function computeGarmentCoverage(config: CharacterConfig): GarmentCoverage[] {
  const coverage: GarmentCoverage[] = [];

  if (isTorsoCoveredByTop(config)) {
    coverage.push({ region: 'torso', side: 'both', start: 0, end: 1, garment: 'top' });
  }

  if (isLegsCoveredByBottom(config)) {
    coverage.push(
      { region: 'thigh', side: 'both', start: 0, end: 1, garment: 'bottom' },
      { region: 'shin', side: 'both', start: 0, end: 1, garment: 'bottom' }
    );
  }

  const sleeveFactor =
    config.top.style === 'tank' || config.top.style === 'vest' ? 0 : config.top.sleeveLength;
  if (sleeveFactor > 0.05) {
    if (sleeveFactor > 0.52) {
      const forearmFraction = Math.min(0.95, (sleeveFactor - 0.5) * 1.98);
      coverage.push(
        { region: 'upperArm', side: 'both', start: 0, end: 1, garment: 'top' },
        { region: 'forearm', side: 'both', start: 0, end: forearmFraction, garment: 'top' }
      );
    } else {
      coverage.push({
        region: 'upperArm',
        side: 'both',
        start: 0,
        end: Math.min(1, sleeveFactor * 1.9),
        garment: 'top',
      });
    }
  }

  if (ENCLOSED_FOOTWEAR.has(config.footwear.style)) {
    coverage.push({ region: 'foot', side: 'both', start: 0, end: 1, garment: 'footwear' });
  }

  if (areHandsCoveredByGloves(config)) {
    coverage.push({ region: 'hand', side: 'both', start: 0, end: 1, garment: 'top' });
  }

  return coverage;
}

/**
 * Torso coverage is recorded for diagnostics and future mesh-region clipping.
 * The body torso is NOT hidden today: open collars and sleeveless cuts can
 * expose it, so removing it would risk visible holes.
 */
export function isTorsoCoveredByTop(config: CharacterConfig): boolean {
  const style = config.top.style;
  const openFront =
    style === 'jacket' || style === 'coat' || style === 'vest';
  const exposesShoulders = style === 'tank' || style === 'vest';
  return !openFront && !exposesShoulders;
}

/** Full gloves replace the body hand mesh; fingerless gloves keep it visible. */
export function areHandsCoveredByGloves(config: CharacterConfig): boolean {
  return config.accessories.hands === 'gloves';
}

/**
 * True when the body leg mesh can be hidden entirely: full-length trousers
 * plus enclosed footwear. Shorts, skirts, sandals and bare feet keep the body
 * leg visible.
 */
export function isLegsCoveredByBottom(config: CharacterConfig): boolean {
  const bottom = config.bottom;
  if (!FULL_LENGTH_BOTTOMS.includes(bottom.style)) return false;
  if (bottom.length < MIN_FULL_LENGTH) return false;
  return ENCLOSED_FOOTWEAR.has(config.footwear.style);
}

/** True when a coverage entry fully spans the requested region. */
export function isRegionFullyCovered(
  coverage: readonly GarmentCoverage[],
  region: BodyRegion,
  side: BodySide = 'both'
): boolean {
  return coverage.some(
    (entry) =>
      entry.region === region &&
      (entry.side === 'both' || side === 'both' || entry.side === side) &&
      entry.start <= 0.02 &&
      entry.end >= 0.98
  );
}

/**
 * Keeps only the chest/neckline triangles of the body torso when a closed top
 * covers the abdomen and pelvis. This removes hidden skin (and the clipping it
 * can cause at the waist) without opening a hole at the collar: the chest area
 * that can be exposed by a neckline stays present.
 *
 * Voxel and open-front tops keep the full torso.
 */
export function filterTorsoForGarment(
  geometry: THREE.BufferGeometry,
  torsoHeight: number,
  config: CharacterConfig
): THREE.BufferGeometry {
  if (getStyleRules(config.artStyle).blocky) return geometry;
  if (!isTorsoCoveredByTop(config)) return geometry;
  if (!geometry.index) return geometry;

  const index = geometry.index;
  const position = geometry.attributes.position;
  if (!position) return geometry;

  const keepAboveY = torsoHeight * 0.82;
  const kept: number[] = [];

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const centroidY = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    if (centroidY >= keepAboveY) {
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

/**
 * Keeps only the body-leg surface below a garment hem. The removed upper-leg
 * skin is permanently covered by cloth, so it cannot flash through moving
 * pants, shorts or skirts even when a triangle spans across a leg capsule.
 */
export function filterLegBelowGarment(
  geometry: THREE.BufferGeometry,
  hemY: number,
  margin = 0.035
): THREE.BufferGeometry {
  if (!geometry.index) return geometry;
  const index = geometry.index;
  const position = geometry.attributes.position;
  if (!position) return geometry;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const centroidY = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    if (centroidY <= hemY + margin) kept.push(a, b, c);
  }
  if (kept.length === 0) return geometry;
  const filtered = geometry.clone();
  filtered.setIndex(kept);
  filtered.computeBoundingSphere();
  filtered.computeBoundingBox();
  return filtered;
}

/**
 * Removes body-arm triangles hidden by a sleeve. The geometry is built in the
 * rest pose, so filtering by local Y is stable across poses; the visible
 * forearm/wrist below the cuff is retained.
 */
export function filterArmForSleeve(
  geometry: THREE.BufferGeometry,
  sleeveEndY: number,
  margin = 0.012
): THREE.BufferGeometry {
  if (!geometry.index) return geometry;
  const index = geometry.index;
  const position = geometry.attributes.position;
  if (!position) return geometry;

  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const centroidY = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    if (centroidY <= sleeveEndY + margin) {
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
