import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Loading / error / retry wrapper for a query; renders `children(data)` once data is there. */
export function QueryState<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation();
  if (query.data !== undefined)
    return (
      <>
        <DataNotice uncertain={query.isError} cached />
        {children(query.data)}
      </>
    );
  if (query.isError) {
    return (
      <div className="state bad" role="alert">
        <div>
          <p>{t('common.error')}</p>
          <button type="button" className="btn" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="state" role="status">
      {t('common.loading')}
    </div>
  );
}

export function DataNotice({ uncertain, cached = false }: { uncertain: boolean; cached?: boolean }) {
  const { t } = useTranslation();
  return uncertain ? (
    <p className="data-notice" role="status">
      {t(cached ? 'common.cached' : 'common.partial')}
    </p>
  ) : null;
}
