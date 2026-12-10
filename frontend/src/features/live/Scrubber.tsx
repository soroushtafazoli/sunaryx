import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';

interface Props {
  hour: number;
  /** The newest hour with data: the thumb cannot go past it. */
  maxHour: number;
  live: boolean;
  playing: boolean;
  onScrub(hour: number): void;
  onPlay(): void;
  onLive(): void;
}

const PLAY = <path d="M3 1.8 L10.2 6 L3 10.2 Z" />;
const PAUSE = (
  <>
    <rect x="2.5" y="2" width="2.6" height="8" rx="1" />
    <rect x="6.9" y="2" width="2.6" height="8" rx="1" />
  </>
);

/** Replay of the day on the time axis, plus the "Live" button that returns to now. */
export function Scrubber({ hour, maxHour, live, playing, onScrub, onPlay, onLive }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  return (
    <div className="scrub">
      <button
        className="pill"
        type="button"
        onClick={onPlay}
        aria-label={playing ? t('live.pause') : t('live.replay')}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          {playing ? PAUSE : PLAY}
        </svg>
        <span>{playing ? t('live.pause') : t('live.replay')}</span>
      </button>
      <div className="axis">
        <div className="ticks num" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i}>{fmt.clock(i * 3)}</span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={24}
          step={0.0833}
          value={Math.min(hour, 24)}
          aria-label={t('live.hourLabel')}
          aria-valuetext={fmt.clock(hour)}
          onChange={(e) => onScrub(Math.min(Number(e.target.value), maxHour))}
        />
      </div>
      <button className={`pill live-btn${live ? ' on' : ''}`} type="button" onClick={onLive}>
        <i />
        <span>{t('live.now')}</span>
      </button>
    </div>
  );
}
