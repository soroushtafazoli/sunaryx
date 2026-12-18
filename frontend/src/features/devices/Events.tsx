import { CardIcon } from '@/layout/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { AlarmSeverity, IsoDate, IsoDateTime } from '@/api/types';
import { Icon } from '@/layout/icons';
import { dayAnchor, diffDays, hourOfDay } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import { EVENT_CATEGORIES, EVENT_SEVERITIES, EVENT_STATUSES } from './model';
import type { EventCat, EventItem, EventStatus } from './model';

const PAGE_SIZE = 4;
const SEVERITY_CLASS = { fault: 'bad', warning: 'warn', info: 'info' } as const;

interface Props {
  events: EventItem[];
  today: IsoDate;
  demo: boolean;
  loading: boolean;
  incomplete: boolean;
  onAcknowledge(alarmId: string): void;
  acknowledging: boolean;
}

export function Events({ events, today, demo, loading, incomplete, onAcknowledge, acknowledging }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const [category, setCategory] = useState<EventCat | 'all'>('all');
  const [severity, setSeverity] = useState<AlarmSeverity | 'all'>('all');
  const shown = events.filter(
    (e) => (category === 'all' || e.cat === category) && (severity === 'all' || e.severity === severity),
  );
  const filtered = category !== 'all' || severity !== 'all';

  const when = (at: IsoDateTime) => {
    const date = at.slice(0, 10);
    const h = fmt.clock(hourOfDay(at));
    const ago = diffDays(date, today);
    if (ago === 0) return t('devices.wToday', { h });
    if (ago === 1) return t('devices.wYest', { h });
    return t('devices.wDay', { d: fmt.shortDate(dayAnchor(date)), h });
  };
  const clockOf = (iso: IsoDateTime) => fmt.clock(hourOfDay(iso));

  const render = (e: EventItem) => {
    let title: string;
    let desc: string;
    let end: React.ReactNode;
    let whenText = when(e.at);
    const ended = (iso: IsoDateTime) => (
      <time dateTime={iso} className="st num">
        {t('devices.eventEnded', { time: when(iso) })}
      </time>
    );

    switch (e.kind) {
      case 'alarm':
        title = e.alarm.message;
        desc = t(e.status === 'unknown' ? 'devices.vendorUnknown' : 'devices.eAlarmD');
        end =
          e.alarm.acknowledgedAt === null ? (
            <button
              type="button"
              className="act"
              disabled={acknowledging}
              onClick={() => onAcknowledge(e.alarm.id)}
            >
              {t('devices.ack')}
            </button>
          ) : (
            <time className="st" dateTime={e.alarm.acknowledgedAt} title={when(e.alarm.acknowledgedAt)}>
              {t('devices.acked')}
            </time>
          );
        break;
      case 'outage': {
        const o = e.outage;
        title =
          o.durationMinutes === null
            ? t(e.status === 'active' ? 'devices.eOutOngoingT' : 'devices.outageUnknown')
            : t('devices.eOutT', { d: fmt.durationMinutes(o.durationMinutes) });
        desc = t('devices.eOutD', {
          u: fmt.number(o.energyUsedKwh, 1),
          b: fmt.number(o.batteryKwh, 1),
          m: o.minSocPct === null ? '—' : fmt.percent(o.minSocPct),
          p: fmt.kw(o.peakLoadW, 1),
        });
        end = o.end ? ended(o.end) : null;
        break;
      }
      case 'short':
        title = t('devices.eShortT');
        desc = t('devices.eShortD', {
          m: e.outage.minSocPct === null ? '—' : fmt.percent(e.outage.minSocPct),
        });
        end = <span className="st">{t('devices.recordedMinimum')}</span>;
        break;
      case 'heavy':
        title = t('devices.eHeavyT', { p: fmt.kw(e.outage.peakLoadW, 1) });
        desc = t('devices.eHeavyD', {
          m: e.outage.minSocPct === null ? '—' : fmt.percent(e.outage.minSocPct),
        });
        end = <span className="st">{t('devices.recordedPeak')}</span>;
        whenText = when(e.outage.start);
        break;
      case 'gap':
        title = t('devices.eGapT', { m: fmt.number(e.minutes) });
        desc = t('devices.eGapD');
        end = (
          <time dateTime={e.to} className="st num">
            {t('devices.gapEnd', { h: clockOf(e.to) })}
          </time>
        );
        break;
      case 'missing':
        title = t('devices.eMissT', { n: fmt.number(e.days) });
        desc = t('devices.eMissD', {
          a: fmt.shortDate(dayAnchor(e.from)),
          b: fmt.shortDate(dayAnchor(e.to)),
        });
        end = null;
        whenText = fmt.shortDate(dayAnchor(e.to));
        break;
      case 'strings':
        title = t('devices.eStrT');
        desc = t('devices.eStrD', { p: fmt.percent(e.gapPct, 1) });
        end = <span className="st">{t('devices.openStill')}</span>;
        break;
      case 'tariff':
        title = t('devices.eTarT');
        desc = t('devices.eTarD', { currency: fmt.currency, v: fmt.rate(e.price) });
        end = (
          <Link className="act" to="/settings#tariff">
            {t('devices.setTariff')}
          </Link>
        );
        whenText = '—';
        break;
    }
    const icon =
      e.cat === 'grid' ? 'boltOff' : e.cat === 'telemetry' ? 'gap' : e.severity === 'info' ? 'info' : 'warn';
    const origin =
      e.kind === 'outage'
        ? t(demo ? 'devices.outageSimulated' : 'devices.outageInferred')
        : t(`devices.category.${e.cat}`);
    return (
      <li key={e.id} className={`ev${e.status === 'active' ? ' open' : ''}`}>
        {e.kind === 'tariff' ? (
          <span className="when">—</span>
        ) : (
          <time dateTime={e.at} className="when num">
            {whenText}
          </time>
        )}
        <span className={`sev ${SEVERITY_CLASS[e.severity]}`}>
          <Icon name={icon} />
          {t(`devices.severity.${e.severity}`)}
        </span>
        <div className="txt">
          <small>
            {origin}
            {e.kind === 'alarm' && (
              <>
                {' '}
                ·{' '}
                <bdi>
                  {e.alarm.deviceId} / {e.alarm.code}
                </bdi>
              </>
            )}
          </small>
          <b>{title}</b>
          <span>{desc}</span>
          {e.kind === 'alarm' && e.status === 'history' && e.alarm.endedAt && ended(e.alarm.endedAt)}
        </div>
        {end}
      </li>
    );
  };

  return (
    <section className="card rise events-card" aria-labelledby="events-title">
      <div className="card-h events-head">
        <h2 id="events-title">
          <CardIcon name="alert" />
          {t('devices.evT')}
        </h2>
        <div className="event-filters">
          <label>
            {t('devices.filterCategory')}
            <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              <option value="all">{t('devices.fAll')}</option>
              {EVENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(`devices.category.${cat}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('devices.filterSeverity')}
            <select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
              <option value="all">{t('devices.fAll')}</option>
              {EVENT_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {t(`devices.severity.${sev}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {EVENT_STATUSES.map((status) => (
        <EventGroup
          key={`${status}-${category}-${severity}`}
          status={status}
          events={shown.filter((e) => e.status === status)}
          render={render}
          filtered={filtered}
          loading={loading}
          incomplete={incomplete}
        />
      ))}
      <p className="cap">{t('devices.evStatusNote')}</p>
    </section>
  );
}

function EventGroup({
  status,
  events,
  render,
  filtered,
  loading,
  incomplete,
}: {
  status: EventStatus;
  events: EventItem[];
  render(event: EventItem): React.ReactNode;
  filtered: boolean;
  loading: boolean;
  incomplete: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(events.length / PAGE_SIZE) - 1);
  const index = Math.min(page, last);
  const start = index * PAGE_SIZE;
  const end = Math.min(events.length, start + PAGE_SIZE);
  return (
    <section className="event-group" aria-labelledby={`event-${status}`}>
      <h3 id={`event-${status}`}>{t(`devices.eventGroup.${status}`)}</h3>
      {events.length ? (
        <ul className="evs">{events.slice(start, end).map(render)}</ul>
      ) : (
        <p className="ev-empty">
          {loading
            ? t('common.loading')
            : incomplete
              ? t('devices.eventsIncomplete')
              : filtered
                ? t('devices.evNone')
                : t(`devices.eventEmpty.${status}`)}
        </p>
      )}
      {last > 0 && (
        <div className="event-pagination">
          <span className="num" aria-live="polite">
            {t('devices.eventRange', {
              start: fmt.number(start + 1),
              end: fmt.number(end),
              total: fmt.number(events.length),
            })}
          </span>
          <div>
            <button
              type="button"
              className="btn"
              aria-disabled={index === 0}
              onClick={() => index > 0 && setPage(index - 1)}
            >
              {t('devices.eventPrevious')}
            </button>
            <button
              type="button"
              className="btn"
              aria-disabled={index === last}
              onClick={() => index < last && setPage(index + 1)}
            >
              {t('devices.eventNext')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
