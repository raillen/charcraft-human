import type { AnimationId } from '../../../types/character';
import type { ProceduralAnimCategory, ProceduralAnimationId, ProceduralClipMeta } from './types';

export const PROCEDURAL_CATEGORIES: ReadonlyArray<{ id: 'all' | ProceduralAnimCategory; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'base', label: 'Base' },
  { id: 'locomotion', label: 'Locomoção' },
  { id: 'combat', label: 'Combate' },
  { id: 'traversal', label: 'Travessia' },
  { id: 'action', label: 'Ações' },
];

export const PROCEDURAL_ANIMATION_CATALOG: readonly ProceduralClipMeta[] = [
  {
    id: 'idle',
    label: 'Idle (Respiração)',
    shortLabel: 'Idle',
    category: 'base',
    duration: 3.2,
    description: 'Respiração orgânica com Bendy Spine, transferência sutil de peso e pés travados no chão.',
    defaultGrip: [0.14, 0.14],
  },
  {
    id: 'walk',
    label: 'Caminhada IK',
    shortLabel: 'Caminhada',
    category: 'locomotion',
    duration: 1.12,
    description: 'Ciclo biomecânico com apoio plantar real (heel-strike → flat → toe-off) e contra-rotação de tronco.',
    defaultGrip: [0.22, 0.22],
  },
  {
    id: 'jog',
    label: 'Corrida Leve',
    shortLabel: 'Trote',
    category: 'locomotion',
    duration: 0.8,
    description: 'Trote rítmico com amortecimento de joelho via IK e inclinação frontal suave.',
    defaultGrip: [0.45, 0.45],
  },
  {
    id: 'run',
    label: 'Corrida',
    shortLabel: 'Corrida',
    category: 'locomotion',
    duration: 0.66,
    description: 'Passada ampla com fase aérea, S-curve na Bendy Spine e clavículas acompanhando os braços.',
    defaultGrip: [0.68, 0.68],
  },
  {
    id: 'sneak',
    label: 'Furtivo (Stealth)',
    shortLabel: 'Furtivo',
    category: 'locomotion',
    duration: 1.45,
    description: 'Centro de gravidade rebaixado, passadas silenciosas e braços equilibrados via IK.',
    defaultGrip: [0.35, 0.35],
  },
  {
    id: 'crouch_idle',
    label: 'Agachado',
    shortLabel: 'Agachado',
    category: 'base',
    duration: 2.6,
    description: 'Postura agachada estável com pés travados no piso e vigilância Look-At.',
    defaultGrip: [0.4, 0.4],
  },
  {
    id: 'jump',
    label: 'Salto',
    shortLabel: 'Salto',
    category: 'traversal',
    duration: 1.35,
    description: 'Antecipação agachada → impulsão → voo recolhido → aterrissagem amortecida com IK.',
    defaultGrip: [0.45, 0.45],
  },
  {
    id: 'combat_idle',
    label: 'Guarda de Combate',
    shortLabel: 'Guarda',
    category: 'combat',
    duration: 1.8,
    description: 'Base assimétrica de luta, punhos posicionados em guarda por IK e balanço rítmico.',
    defaultGrip: [0.95, 0.95],
  },
  {
    id: 'punch_combo',
    label: 'Combo de Socos',
    shortLabel: 'Socos',
    category: 'combat',
    duration: 1.5,
    description: 'Sequência jab + direto com rotação de quadril/Bendy Spine e soft-stretch IK nos braços.',
    defaultGrip: [1.0, 1.0],
  },
  {
    id: 'kick',
    label: 'Chute Frontal',
    shortLabel: 'Chute',
    category: 'combat',
    duration: 1.4,
    description: 'Pé esquerdo travado no chão, elevação e extensão IK da perna direita com contrapeso de tronco.',
    defaultGrip: [0.85, 0.85],
  },
  {
    id: 'wave',
    label: 'Saudação',
    shortLabel: 'Saudação',
    category: 'action',
    duration: 2.2,
    description: 'Braço direito elevado em arco IK com aceno fluido e inclinação simpática na coluna.',
    defaultGrip: [0.16, 0.0],
  },
  {
    id: 'celebrate',
    label: 'Comemoração',
    shortLabel: 'Comemorar',
    category: 'action',
    duration: 1.6,
    description: 'Saltos curtos de comemoração com braços em V elevado e onda elástica Bendy Spine.',
    defaultGrip: [0.85, 0.85],
  },
  {
    id: 'dance_groove',
    label: 'Dança Groove',
    shortLabel: 'Dança',
    category: 'action',
    duration: 1.6,
    description: 'Bounce de joelhos com Foot Lock, onda lateral na Bendy Spine e braços alternados.',
    defaultGrip: [0.3, 0.3],
  },
  {
    id: 'stretch',
    label: 'Alongamento',
    shortLabel: 'Alongar',
    category: 'action',
    duration: 3.4,
    description: 'Arco amplo em C na Bendy Spine com braços estendidos acima da cabeça via IK.',
    defaultGrip: [0.05, 0.05],
  },
  {
    id: 'look_around',
    label: 'Observar ao Redor',
    shortLabel: 'Observar',
    category: 'action',
    duration: 3.6,
    description: 'Base plantada no chão com varredura coordenada de olhar (Look-At) e torção suave de tronco.',
    defaultGrip: [0.18, 0.18],
  },
];

const BY_ID = new Map<ProceduralAnimationId, ProceduralClipMeta>(
  PROCEDURAL_ANIMATION_CATALOG.map((clip) => [clip.id, clip])
);

export const PROCEDURAL_ANIMATION_IDS: readonly AnimationId[] = [
  'none',
  ...PROCEDURAL_ANIMATION_CATALOG.map((c) => c.id),
];

export function isValidAnimationId(value: unknown): value is AnimationId {
  return value === 'none' || (typeof value === 'string' && BY_ID.has(value as ProceduralAnimationId));
}

export function getProceduralClipMeta(id: AnimationId): ProceduralClipMeta | undefined {
  if (id === 'none') return undefined;
  return BY_ID.get(id);
}
