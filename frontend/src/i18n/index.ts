import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readInitialLang } from '@/settings/bootstrap';
import type { Lang } from '@/settings/types';
import en from './en';
import fa from './fa';

export type { Lang };
export const LANGS: readonly Lang[] = ['fa', 'en'];
export const DEFAULT_LANG: Lang = 'fa';

export const resources = { fa: { translation: fa }, en: { translation: en } } as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: readInitialLang(),
  fallbackLng: DEFAULT_LANG,
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

export const dirOf = (lang: Lang): 'rtl' | 'ltr' => (lang === 'fa' ? 'rtl' : 'ltr');

export default i18n;
