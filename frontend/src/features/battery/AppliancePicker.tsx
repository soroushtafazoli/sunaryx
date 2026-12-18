import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { appliances, applianceIds, type useAppliances } from './appliances';

const icons = {
  cooling: 'M2 4h20v10H2zM5 10h14m-7 6v5m-5-5v2q0 3-3 3m13-5v2q0 3 3 3',
  computer: 'M2 4h20v13H2zM12 17v4m-5 0h10',
  fridge: 'M6 2h12v19H6zM6 9h12M9 5v1m0 6v3m-2 6v1m10-1v1',
  tv: 'M2 6h20v13H2zM8 2l4 4 4-4M7 22h10',
  lights: 'M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zM10 22h4M12 18v-6l-2-2m2 2 2-2',
  kettle: 'M6 6h10l2 15H4l1-8-4-5h5m2-5h6m3 5q10 0 1 9M9 13h3m-3 3h3',
};

export function AppliancePicker({ selected, toggle }: ReturnType<typeof useAppliances>) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  return (
    <div className="appliance-picker">
      <p>{t('battery.devices.hint')}</p>
      <div className="appliance-list">
        {applianceIds.map((id) => (
          <button
            type="button"
            key={id}
            role="switch"
            aria-checked={selected.includes(id)}
            onClick={() => toggle(id)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={icons[id]} />
            </svg>
            <span>
              <b>{t(`battery.devices.${id}`)}</b>
              <small className="num" dir="ltr">
                {fmt.number(appliances[id])} W
              </small>
            </span>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
