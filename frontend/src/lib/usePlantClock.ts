import { useEffect, useState } from 'react';
import { DEMO_SCENARIOS, scenarioInstant, useScenarioId } from '@/api/demoScenarios';
import { USE_MOCKS } from '@/api/mode';
import { tehranDate, tehranHourNow } from './dates';

export function usePlantClock() {
  const scenario = DEMO_SCENARIOS[useScenarioId()];
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (USE_MOCKS) return;
    const id = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(id);
  }, []);
  return USE_MOCKS
    ? { now: scenarioInstant(scenario), date: scenario.date, hour: scenario.hour }
    : { now, date: tehranDate(now), hour: tehranHourNow(now) };
}
