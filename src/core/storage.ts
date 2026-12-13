import {
  CharacterConfig,
  CharacterPreset,
  LocksMap,
  ShortcutMap,
  ViewportSettings,
} from '../types/character';
import {
  DEFAULT_CHARACTER_CONFIG,
  DEFAULT_SHORTCUTS,
  DEFAULT_VIEWPORT_SETTINGS,
} from './catalog';
import { applyArtStyleIdentity } from './prng';
import {
  mergeCharacterConfig,
  parseCharacterPresets,
  parseLocksMap,
  parseShortcutMap,
  parseViewportSettings,
} from './schema';

export const STORAGE_KEY = 'polyforge_studio_state_v1';
export const SCHEMA_VERSION = 2;

export interface PersistedStudioState {
  version: number;
  theme: 'light' | 'dark';
  inspectorWidth: number;
  inspectorOpen: boolean;
  openAccordions: string[];
  character: CharacterConfig;
  viewport: ViewportSettings;
  locks: LocksMap;
  customPresets: CharacterPreset[];
  shortcuts: ShortcutMap;
}

export const DEFAULT_OPEN_ACCORDIONS = [
  'artStyle',
  'presets',
  'body',
  'head',
  'face',
  'eyes',
  'hair',
  'top',
  'bottom',
  'footwear',
  'accessories',
  'rig',
  'materials',
  'shader',
  'export',
];

const MIN_INSPECTOR_WIDTH = 280;
const MAX_INSPECTOR_WIDTH = 520;
const DEFAULT_INSPECTOR_WIDTH = 360;

export function getDefaultPersistedState(): PersistedStudioState {
  return {
    version: SCHEMA_VERSION,
    theme: 'light',
    inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
    inspectorOpen: true,
    openAccordions: [...DEFAULT_OPEN_ACCORDIONS],
    character: structuredClone(DEFAULT_CHARACTER_CONFIG),
    viewport: structuredClone(DEFAULT_VIEWPORT_SETTINGS),
    locks: {},
    customPresets: [],
    shortcuts: { ...DEFAULT_SHORTCUTS },
  };
}

function readInspectorWidth(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_INSPECTOR_WIDTH, Math.max(MIN_INSPECTOR_WIDTH, value));
}

function readAccordionIds(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * Resolves the persisted startup character across storage versions.
 * Pre-MPFB2 sessions (`version < 2`) upgrade their startup style to `mpfb2`
 * while preserving sliders, colors, locks, and presets; explicit `lowpolyres`
 * choices saved under `version >= 2` remain intact across reloads.
 */
export function resolvePersistedCharacter(
  rawVersion: unknown,
  rawCharacter: unknown
): CharacterConfig {
  const merged = mergeCharacterConfig(rawCharacter);
  const savedVersion = typeof rawVersion === 'number' && Number.isFinite(rawVersion) ? rawVersion : 1;
  if (savedVersion < 2 && merged.artStyle !== 'mpfb2') {
    return applyArtStyleIdentity(merged, 'mpfb2');
  }
  return merged;
}

export function loadPersistedState(): PersistedStudioState {
  const defaults = getDefaultPersistedState();
  if (typeof window === 'undefined' || !window.localStorage) return defaults;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return defaults;

    const record = parsed as Record<string, unknown>;
    return {
      version: SCHEMA_VERSION,
      theme: record.theme === 'dark' ? 'dark' : 'light',
      inspectorWidth: readInspectorWidth(record.inspectorWidth, defaults.inspectorWidth),
      inspectorOpen:
        typeof record.inspectorOpen === 'boolean' ? record.inspectorOpen : defaults.inspectorOpen,
      openAccordions: readAccordionIds(record.openAccordions, defaults.openAccordions),
      character: resolvePersistedCharacter(record.version, record.character),
      viewport: parseViewportSettings(record.viewport),
      locks: parseLocksMap(record.locks),
      customPresets: parseCharacterPresets(record.customPresets),
      shortcuts: parseShortcutMap(record.shortcuts),
    };
  } catch {
    return defaults;
  }
}

export function savePersistedState(state: PersistedStudioState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...state,
        version: SCHEMA_VERSION,
      })
    );
  } catch {
    // Quota or privacy-mode denial: the studio keeps working in memory.
  }
}
