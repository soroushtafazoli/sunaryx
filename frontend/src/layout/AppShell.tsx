import { useEffect } from 'react';
import { rememberScenario, useScenarioId } from '@/api/demoScenarios';
import { USE_MOCKS } from '@/api/mode';
import { Outlet } from 'react-router-dom';
import { useLiveSocket } from '@/api/liveSocket';
import { skyFor, useUi } from '@/settings/store';
import { UiSync } from '@/settings/UiSync';
import { DemoControls, Header } from './Header';

/** The page frame: sky-palette root (.zen), header with the nav, and the routed page. */
export function AppShell() {
  const theme = useUi((s) => s.theme);
  const override = useUi((s) => s.skyOverride);
  const scenario = useScenarioId();
  useEffect(() => {
    if (USE_MOCKS) rememberScenario(scenario);
  }, [scenario]);
  const scenarioSky = USE_MOCKS && theme === 'auto' && scenario === 'night' ? 'night' : null;
  useLiveSocket(); // SignalR push keeps /live fresh; the page polls until it is connected
  return (
    <div className="zen" id="zen" data-sky={skyFor(theme, override ?? scenarioSky)}>
      <UiSync />
      <div className="wrap">
        <Header />
        {USE_MOCKS && <DemoControls />}
        <main>
          <Outlet key={USE_MOCKS ? scenario : undefined} />
        </main>
      </div>
    </div>
  );
}
