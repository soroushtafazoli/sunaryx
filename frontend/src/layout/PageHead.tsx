import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/** Page title block (.ph) — also sets the browser tab title. */
export function PageHead({ title, sub, hidden = false }: { title: string; sub?: string; hidden?: boolean }) {
  const { t } = useTranslation();
  const brand = t('brand');
  useEffect(() => {
    document.title = `${title} · ${brand}`;
  }, [title, brand]);
  if (hidden) return <h1 className="sr-only">{title}</h1>;
  return (
    <div className="ph" style={{ alignItems: 'baseline' }}>
      <h1>{title}</h1>
      {sub ? <span className="sub">{sub}</span> : null}
    </div>
  );
}
