import type { PlantProfile, Theme } from '@/api/types';

export type Lang = 'fa' | 'en';
/** The four sky palettes of the Zenith design (tokens.css). */
export type Sky = 'dawn' | 'day' | 'dusk' | 'night';
export type { PlantProfile, Theme };

export const SKIES: readonly Sky[] = ['dawn', 'day', 'dusk', 'night'];
export const PROFILES: readonly PlantProfile[] = ['export-sale', 'self-consumption'];
export const THEMES: readonly Theme[] = ['auto', 'light', 'dark'];
