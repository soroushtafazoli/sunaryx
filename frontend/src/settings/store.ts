import { useSyncExternalStore } from 'react';
import {
  STORAGE_KEYS,
  readInitialLang,
  readInitialProfile,
  readInitialTheme,
  readSkyOverride,
  safeStorage,
} from './bootstrap';
import type { KeyValueStorage } from './bootstrap';
import type { Lang, PlantProfile, Sky, Theme } from './types';

/** Per-viewer UI preferences. Plant settings (tariff, outage schedule …) live on the server (SettingsDto). */
export interface UiState {
  lang: Lang;
  theme: Theme;
  profile: PlantProfile;
  /** True when ?profile= forced the profile: the plant's own profile from /live must not override it. */
  profileLocked: boolean;
  /** ?sky= for design review, or a page (the live hero) that drives the palette itself. */
  skyOverride: Sky | null;
}

export interface UiStore {
  getState(): UiState;
  subscribe(listener: () => void): () => void;
  setLang(lang: Lang): void;
  setTheme(theme: Theme): void;
  /** `fromServer` = the profile reported by the API; ignored while ?profile= has locked it. */
  setProfile(profile: PlantProfile, fromServer?: boolean): void;
  setSkyOverride(sky: Sky | null): void;
}

export function createUiStore(
  storage: KeyValueStorage = safeStorage(),
  search: string = typeof location === 'undefined' ? '' : location.search,
): UiStore {
  const initialProfile = readInitialProfile(search, storage);
  let state: UiState = {
    lang: readInitialLang(search, storage),
    theme: readInitialTheme(storage),
    profile: initialProfile.profile,
    profileLocked: initialProfile.locked,
    skyOverride: readSkyOverride(search),
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<UiState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  return {
    getState: () => state,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    setLang: (lang) => {
      if (lang === state.lang) return;
      storage.setItem(STORAGE_KEYS.lang, lang);
      set({ lang });
    },
    setTheme: (theme) => {
      if (theme === state.theme) return;
      storage.setItem(STORAGE_KEYS.theme, theme);
      set({ theme });
    },
    setProfile: (profile, fromServer = false) => {
      if (fromServer && state.profileLocked) return;
      if (profile === state.profile) return;
      storage.setItem(STORAGE_KEYS.profile, profile);
      set({ profile });
    },
    setSkyOverride: (skyOverride) => {
      if (skyOverride !== state.skyOverride) set({ skyOverride });
    },
  };
}

/** The app's store. Tests build their own with createUiStore(). */
export const uiStore: UiStore = createUiStore();

export function useUi<T>(selector: (s: UiState) => T, store: UiStore = uiStore): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()));
}

/**
 * Which sky palette the page wears. Until the live page drives it from the sun, "auto" and "light" are day
 * and "dark" is night — what the secondary prototype pages do.
 */
export function skyFor(theme: Theme, override: Sky | null): Sky {
  if (override) return override;
  return theme === 'dark' ? 'night' : 'day';
}
