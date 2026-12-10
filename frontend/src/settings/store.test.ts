import {
  readInitialLang,
  readInitialProfile,
  readInitialTheme,
  readSkyOverride,
  STORAGE_KEYS,
} from './bootstrap';
import type { KeyValueStorage } from './bootstrap';
import { createUiStore, skyFor } from './store';

const memory = (init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('bootstrap', () => {
  it('language: URL, then last choice, then Persian', () => {
    expect(readInitialLang('', memory())).toBe('fa');
    expect(readInitialLang('', memory({ [STORAGE_KEYS.lang]: 'en' }))).toBe('en');
    expect(readInitialLang('?lang=en', memory({ [STORAGE_KEYS.lang]: 'fa' }))).toBe('en');
    expect(readInitialLang('?lang=de', memory({ [STORAGE_KEYS.lang]: 'garbage' }))).toBe('fa');
  });

  it('profile: URL locks it, otherwise last choice, otherwise export-sale', () => {
    expect(readInitialProfile('', memory())).toEqual({ profile: 'export-sale', locked: false });
    expect(readInitialProfile('', memory({ [STORAGE_KEYS.profile]: 'self-consumption' }))).toEqual({
      profile: 'self-consumption',
      locked: false,
    });
    expect(readInitialProfile('?profile=self-consumption', memory())).toEqual({
      profile: 'self-consumption',
      locked: true,
    });
  });

  it('theme and sky override ignore unknown values', () => {
    expect(readInitialTheme(memory({ [STORAGE_KEYS.theme]: 'dark' }))).toBe('dark');
    expect(readInitialTheme(memory({ [STORAGE_KEYS.theme]: 'neon' }))).toBe('auto');
    expect(readSkyOverride('?sky=dusk')).toBe('dusk');
    expect(readSkyOverride('?sky=purple')).toBeNull();
  });
});

describe('ui store', () => {
  it('persists language and notifies subscribers', () => {
    const storage = memory();
    const store = createUiStore(storage, '');
    const listener = vi.fn();
    store.subscribe(listener);
    store.setLang('en');
    expect(store.getState().lang).toBe('en');
    expect(storage.data[STORAGE_KEYS.lang]).toBe('en');
    expect(listener).toHaveBeenCalledTimes(1);
    store.setLang('en'); // no change → no notification
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('takes the plant profile from the server unless ?profile= locked it', () => {
    const open = createUiStore(memory(), '');
    open.setProfile('self-consumption', true);
    expect(open.getState().profile).toBe('self-consumption');

    const locked = createUiStore(memory(), '?profile=export-sale');
    locked.setProfile('self-consumption', true);
    expect(locked.getState().profile).toBe('export-sale');
    locked.setProfile('self-consumption'); // a deliberate choice still works
    expect(locked.getState().profile).toBe('self-consumption');
  });

  it('maps theme to a sky palette', () => {
    expect(skyFor('auto', null)).toBe('day');
    expect(skyFor('light', null)).toBe('day');
    expect(skyFor('dark', null)).toBe('night');
    expect(skyFor('dark', 'dawn')).toBe('dawn');
  });
});
