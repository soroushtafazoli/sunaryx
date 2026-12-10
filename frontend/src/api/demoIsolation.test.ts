import { apiGet, apiRequest } from './client';
import { connectLive } from './liveSocket';
import { QueryClient } from '@tanstack/react-query';

vi.hoisted(() => {
  vi.stubEnv('MODE', 'demo');
  vi.stubEnv('VITE_API_URL', 'https://private.invalid');
});

it('blocks direct HTTP requests and hub connections in the demo build mode', async () => {
  const fetch = vi.fn();
  const socket = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('WebSocket', socket);
  const cleanup = connectLive(new QueryClient(), 'https://private.invalid/hubs/live');
  try {
    await expect(apiGet('/live')).rejects.toThrow('disabled in demo mode');
    await expect(apiRequest('POST', '/alarms/123/acknowledge')).rejects.toThrow('disabled in demo mode');
    expect(fetch).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
  } finally {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
