import { useTranslation } from 'react-i18next';

/** The dashed "approx." tag next to income figures while the sale tariff is unconfirmed. */
export function Approx({ confirmed }: { confirmed: boolean }) {
  const { t } = useTranslation();
  if (confirmed) return null;
  return (
    <abbr className="approx" title={t('common.approxLong')}>
      {t('common.approx')}
    </abbr>
  );
}
