import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SCENARIO_IDS } from '@/api/demoScenarios';
import type { ScenarioId } from '@/api/demoScenarios';

const paths = {
  sunny:
    'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  cloudy: 'M6 17a4 4 0 1 1 1-7.9 5 5 0 0 1 9.7 1.4A3.3 3.3 0 1 1 18 17Zm4 3h7',
  'grid-outage': 'm13 2-8 12h6l-1 8 9-12h-6Z',
  night: 'M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15Z',
};

function ScenarioIcon({ id }: { id: ScenarioId }) {
  return (
    <span className="scenario-icon" data-scenario={id} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={paths[id]} />
      </svg>
    </span>
  );
}

export function ScenarioSelector({ value, onChange }: { value: ScenarioId; onChange(id: ScenarioId): void }) {
  const { t } = useTranslation();
  const id = useId();
  const control = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!control.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const show = () => {
    setActive(SCENARIO_IDS.indexOf(value));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const select = (scenario: ScenarioId) => {
    close();
    if (scenario !== value) onChange(scenario);
  };
  const navigate = (event: KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
        setActive((i) => (i + 1) % SCENARIO_IDS.length);
        break;
      case 'ArrowUp':
        setActive((i) => (i + SCENARIO_IDS.length - 1) % SCENARIO_IDS.length);
        break;
      case 'Home':
        setActive(0);
        break;
      case 'End':
        setActive(SCENARIO_IDS.length - 1);
        break;
      case 'Enter':
      case ' ':
        select(SCENARIO_IDS[active]!);
        break;
      case 'Escape':
        close();
        break;
      case 'Tab':
        setOpen(false);
        return;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div
      className="scenario-control"
      ref={control}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="scenario-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-labelledby={`${id}-label ${id}-value`}
        data-scenario={value}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          show();
        }}
      >
        <span className="sr-only" id={`${id}-label`}>
          {t('source.scenario')}
        </span>
        <ScenarioIcon id={value} />
        <span id={`${id}-value`}>{t(`source.${value}`)}</span>
        <svg className="scenario-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <div
        ref={list}
        className="scenario-menu"
        id={id}
        role="listbox"
        tabIndex={-1}
        data-open={open}
        aria-hidden={!open}
        aria-labelledby={`${id}-label`}
        aria-activedescendant={open ? `${id}-${SCENARIO_IDS[active]}` : undefined}
        onKeyDown={navigate}
      >
        {SCENARIO_IDS.map((scenario, i) => (
          <div
            key={scenario}
            id={`${id}-${scenario}`}
            role="option"
            className="scenario-option"
            data-scenario={scenario}
            data-active={active === i}
            aria-selected={value === scenario}
            aria-labelledby={`${id}-${scenario}-name`}
            aria-describedby={`${id}-${scenario}-description`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => select(scenario)}
          >
            <ScenarioIcon id={scenario} />
            <span>
              <b id={`${id}-${scenario}-name`}>{t(`source.${scenario}`)}</b>
              <small id={`${id}-${scenario}-description`}>{t(`source.description.${scenario}`)}</small>
            </span>
            {value === scenario && (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m3.5 8 3 3 6-6" />
              </svg>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
