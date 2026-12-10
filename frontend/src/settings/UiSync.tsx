import { useEffect, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLive } from '@/api/queries';
import { dirOf } from '@/i18n';
import { uiStore, useUi } from './store';

/**
 * Keeps the document in step with the UI state: <html lang dir data-profile>, the i18n language, and the plant
 * profile reported by the API (unless ?profile= locked it). Renders nothing.
 */
export function UiSync() {
  const lang = useUi((s) => s.lang);
  const profile = useUi((s) => s.profile);
  const { i18n } = useTranslation();
  const apiProfile = useLive().data?.plant.profile;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = dirOf(lang);
    root.dataset.profile = profile;
  }, [lang, profile]);

  useEffect(() => {
    if (i18n.language !== lang) void i18n.changeLanguage(lang);
  }, [lang, i18n]);

  useEffect(() => {
    if (apiProfile) uiStore.setProfile(apiProfile, true);
  }, [apiProfile]);

  return null;
}
