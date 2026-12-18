import { sunTimes } from '@/lib/sun';
import { useLocation } from 'react-router-dom';
import { isoAt } from '@/lib/dates';

export const SCENARIO_IDS = ['sunny', 'cloudy', 'grid-outage', 'night'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export interface DemoScenario {
  date: string;
  hour: number;
  weather: 'clear' | 'cloudy';
  outage: { s: number; e: number } | null;
}

const DATE = '2026-11-18';
// Begin near sunset and replay one hour into the two-hour interruption.
const start = Math.round((sunTimes(DATE).sunset - 0.5) * 4) / 4;
export const demoWindow = { s: start, e: start + 2 };
export const DEMO_SCENARIOS: Record<ScenarioId, DemoScenario> = {
  sunny: { date: DATE, hour: 12.25, weather: 'clear', outage: null },
  cloudy: { date: DATE, hour: 12.25, weather: 'cloudy', outage: null },
  'grid-outage': { date: DATE, hour: start + 1, weather: 'clear', outage: demoWindow },
  night: { date: DATE, hour: 21, weather: 'clear', outage: null },
};

export function scenarioFrom(value: string | null): ScenarioId | undefined {
  return SCENARIO_IDS.find((id) => id === value);
}

const STORAGE_KEY = 'sunaryx-demo-scenario';

function storedScenario(): ScenarioId {
  try {
    return scenarioFrom(sessionStorage.getItem(STORAGE_KEY)) ?? 'sunny';
  } catch {
    return 'sunny';
  }
}

let lastScenario = storedScenario();

export function rememberScenario(id: ScenarioId) {
  lastScenario = id;
  try {
    sessionStorage.setItem(STORAGE_KEY, id);
  } catch {
    // The scenario remains selected in memory when storage is disabled.
  }
}

export function useScenarioId(): ScenarioId {
  const { search } = useLocation();
  return scenarioFrom(new URLSearchParams(search).get('scenario')) ?? lastScenario;
}

export function scenarioInstant(scenario: DemoScenario): Date {
  return new Date(isoAt(scenario.date, scenario.hour));
}
