import { USE_MOCKS } from '@/api/mode';
import { PROFILES, SKIES, THEMES } from './types';
import type { Lang, PlantProfile, Sky, Theme } from './types';

// Same keys as the design prototype (design/zenith-fa/shell.js), so a browser that used the prototype keeps its choices.
export const STORAGE_KEYS = {
  lang: 'sunaryx-z-lang',
  profile: 'sunaryx-z-profile',
  theme: 'sunaryx-z-theme',
} as const;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage can be missing or throw (private windows, blocked site data); never let that break the app. */
export function safeStorage(): KeyValueStorage {
  const storageKey = (key: string) => (USE_MOCKS ? `demo-${key}` : key);
  return {
    getItem: (k) => {
      try {
        return localStorage.getItem(storageKey(k));
      } catch {
        return null;
      }
    },
    setItem: (k, v) => {
      try {
        localStorage.setItem(storageKey(k), v);
      } catch {
        /* ignore */
      }
    },
  };
}

/** The first candidate that is one of the allowed values. */
function firstValid<T extends string>(
  allowed: readonly T[],
  ...candidates: (string | null | undefined)[]
): T | null {
  for (const c of candidates) {
    const hit = allowed.find((a) => a === c);
    if (hit) return hit;
  }
  return null;
}

/** ?lang=en|fa in the URL wins, then the last choice, then Persian. */
export function readInitialLang(
  search: string = typeof location === 'undefined' ? '' : location.search,
  storage: KeyValueStorage = safeStorage(),
): Lang {
  return (
    firstValid<Lang>(
      ['fa', 'en'],
      new URLSearchParams(search).get('lang'),
      storage.getItem(STORAGE_KEYS.lang),
    ) ?? (USE_MOCKS ? 'en' : 'fa')
  );
}

/** Use the URL profile or the last known profile, with grid export as the default. */
export function readInitialProfile(
  search: string = typeof location === 'undefined' ? '' : location.search,
  storage: KeyValueStorage = safeStorage(),
): { profile: PlantProfile; locked: boolean } {
  if (USE_MOCKS) return { profile: 'export-sale', locked: true };
  const fromUrl = firstValid(PROFILES, new URLSearchParams(search).get('profile'));
  if (fromUrl) return { profile: fromUrl, locked: true };
  return {
    profile: firstValid(PROFILES, storage.getItem(STORAGE_KEYS.profile)) ?? 'export-sale',
    locked: false,
  };
}

export function readInitialTheme(storage: KeyValueStorage = safeStorage()): Theme {
  return firstValid(THEMES, storage.getItem(STORAGE_KEYS.theme)) ?? 'auto';
}

/** ?sky=dawn|day|dusk|night forces a palette for design review. */
export function readSkyOverride(
  search: string = typeof location === 'undefined' ? '' : location.search,
): Sky | null {
  return firstValid(SKIES, new URLSearchParams(search).get('sky'));
}
