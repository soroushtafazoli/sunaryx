import { ApiError, apiGet, buildUrl } from './client';
import { sunaryxApi } from './index';
import { mockLive } from './mock/live';
import type { LiveResponse } from './types';

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' }, ...init });

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('builds /api/v1 URLs and skips undefined query values', () => {
    const url = buildUrl('/energy/days', { from: '2026-11-01', to: undefined, n: 3 });
    expect(url).toMatch(/\/api\/v1\/energy\/days\?from=2026-11-01&n=3$/);
    expect(buildUrl('live')).toMatch(/\/api\/v1\/live$/);
  });

  it('parses a typed JSON response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiGet<{ ok: boolean }>('/live')).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'GET' });
  });

  it('turns problem+json into an ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          json(
            { title: 'Service Unavailable', detail: 'The data source has not reported yet.', status: 503 },
            { status: 503 },
          ),
        ),
    );
    const err = await apiGet('/live').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, message: 'The data source has not reported yet.' });
  });

  it('reports an unreachable server as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiGet('/live')).rejects.toMatchObject({ name: 'ApiError', status: 0 });
  });

  it('sunaryxApi.live calls GET /api/v1/live and passes kebab-case enums through untouched', async () => {
    const wire: LiveResponse = { ...mockLive(), power: { ...mockLive().power, gridState: 'outage' } };
    const fetchMock = vi.fn().mockResolvedValue(json(wire));
    vi.stubGlobal('fetch', fetchMock);
    const live = await sunaryxApi.live();
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/v1\/live$/);
    expect(live.power.gridState).toBe('outage');
    expect(live.plant.profile).toBe('export-sale');
  });

  it('rejects private reads and writes when the server is unreachable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    const settings = { ...(await import('./mock/plant')).mockSettings(), tariffPerKwh: 7000 };
    await expect(sunaryxApi.live()).rejects.toMatchObject({ status: 0 });
    await expect(sunaryxApi.devices()).rejects.toMatchObject({ status: 0 });
    await expect(sunaryxApi.acknowledgeAlarm('a1')).rejects.toMatchObject({ status: 0 });
    await expect(sunaryxApi.saveSettings(settings)).rejects.toMatchObject({ status: 0 });
    expect((await import('./mock/plant')).mockSettings().tariffPerKwh).toBe(5500);
  });

  it('reports a rejected private PUT even when the previous settings were loaded', async () => {
    const { settingsDoc } = await import('@/test/fakeApi');
    const { mockSettings } = await import('./mock/plant');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(settingsDoc()))
      .mockRejectedValueOnce(new TypeError());
    vi.stubGlobal('fetch', fetchMock);
    await expect(sunaryxApi.saveSettings({ ...mockSettings(), tariffPerKwh: 7100 })).rejects.toMatchObject({
      status: 0,
    });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT' });
    expect(mockSettings().tariffPerKwh).toBe(5500);
  });
});
