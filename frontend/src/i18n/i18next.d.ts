import type en from './en';

// Type-safe translation keys: t('nav.live') compiles, t('nav.liv') does not.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
