import type { HeadParams, HeadShape } from '../types/character';

interface HeadProfile {
  label: string;
  height: number;
  forehead: number;
  cheek: number;
  jaw: number;
  chin: number;
  angularity: number;
  front: number;
  cranium: number;
  chinLead: number;
}

/** Multipliers relative to the head radius at each anatomical region. */
export const HEAD_PROFILES: Record<HeadShape, HeadProfile> = {
  oval:      { label: 'Oval',          height: 1.00, forehead: 0.96, cheek: 1.00, jaw: 0.94, chin: 0.85, angularity: 0.37, front: 1.00, cranium: 0.99, chinLead: 0.10 },
  round:     { label: 'Redonda',       height: 0.92, forehead: 1.07, cheek: 1.08, jaw: 1.01, chin: 0.94, angularity: 0.16, front: 0.95, cranium: 1.00, chinLead: 0.055 },
  square:    { label: 'Quadrada',      height: 0.92, forehead: 1.06, cheek: 1.02, jaw: 1.10, chin: 1.06, angularity: 0.81, front: 0.97, cranium: 0.97, chinLead: 0.13 },
  diamond:   { label: 'Diamante',     height: 1.04, forehead: 0.86, cheek: 1.12, jaw: 0.83, chin: 0.72, angularity: 0.54, front: 0.98, cranium: 0.95, chinLead: 0.115 },
  heart:     { label: 'Coração',      height: 0.99, forehead: 1.07, cheek: 1.02, jaw: 0.86, chin: 0.66, angularity: 0.25, front: 0.97, cranium: 1.01, chinLead: 0.08 },
  blocky:    { label: 'Cúbica',       height: 0.91, forehead: 1.10, cheek: 1.04, jaw: 1.19, chin: 1.15, angularity: 1.00, front: 1.02, cranium: 0.99, chinLead: 0.14 },
  oblong:    { label: 'Alongada',     height: 1.16, forehead: 0.89, cheek: 0.88, jaw: 0.87, chin: 0.79, angularity: 0.24, front: 1.03, cranium: 0.91, chinLead: 0.12 },
  rectangle: { label: 'Retangular',   height: 1.12, forehead: 1.00, cheek: 0.99, jaw: 1.08, chin: 1.03, angularity: 0.87, front: 0.98, cranium: 0.97, chinLead: 0.15 },
  triangle:  { label: 'Triangular',   height: 1.00, forehead: 0.81, cheek: 1.00, jaw: 1.18, chin: 1.06, angularity: 0.74, front: 0.96, cranium: 0.91, chinLead: 0.12 },
};

export const HEAD_SHAPES = (Object.keys(HEAD_PROFILES) as HeadShape[]).map((id) => ({
  id,
  label: HEAD_PROFILES[id].label,
}));

export function getHeadProfile(shape: HeadShape): HeadProfile {
  return Object.hasOwn(HEAD_PROFILES, shape) ? HEAD_PROFILES[shape] : HEAD_PROFILES.oval;
}

export function resolveHeadHeightScale(head: HeadParams): number {
  return getHeadProfile(head.headShape).height * head.faceHeight;
}

export function resolveHeadCenterY(head: HeadParams, radius: number): number {
  return radius * (resolveHeadHeightScale(head) - 0.04);
}
