import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layout/AppShell';
import BatteryPage from '@/pages/BatteryPage';
import DevicesPage from '@/pages/DevicesPage';
import HistoryPage from '@/pages/HistoryPage';
import LivePage from '@/pages/LivePage';
import NotFoundPage from '@/pages/NotFoundPage';
import SettingsPage from '@/pages/SettingsPage';

/** Routes of the app. The router itself (BrowserRouter / MemoryRouter) is supplied by the caller. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<LivePage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="battery" element={<BatteryPage />} />
        <Route path="devices" element={<DevicesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
