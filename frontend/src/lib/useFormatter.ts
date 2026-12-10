import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { createFormatter } from './format';
import type { Formatter } from './format';
import type { Lang } from '@/settings/types';

/** Formatter bound to the current language (digits, calendar, units) — recreated when the language changes. */
export function useFormatter(): Formatter {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'en' ? 'en' : 'fa';
  // `t` changes identity with the language, so this follows language switches
  return useMemo(() => {
    // FmtKey checks the keys passed by the formatter.
    const lookup = t as unknown as (key: string, vars: Record<string, string>) => string;
    return createFormatter(lang, (key, vars) => lookup(key, vars));
  }, [lang, t]);
}
