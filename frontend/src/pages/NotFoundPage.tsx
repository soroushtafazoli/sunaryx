import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHead } from '@/layout/PageHead';

export default function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHead title={t('common.notFoundTitle')} />
      <div className="state">
        <div>
          <p>{t('common.notFoundBody')}</p>
          <Link className="btn" to="/">
            {t('common.backHome')}
          </Link>
        </div>
      </div>
    </>
  );
}
