import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { apiBaseUrl } from './client';
import { USE_MOCKS } from './mode';
import { queryKeys } from './queries';
import { setSocketState as setState } from './socketState';
import type { LiveResponse } from './types';

// SignalR push: the backend sends the `snapshot` event (same JSON as GET /live) on connect and whenever the ingest
// worker stores a new one. Until the socket is up (or when it cannot connect) the page polls — see `useLive`.

export const HUB_PATH = '/hubs/live';
export const SNAPSHOT_EVENT = 'snapshot';
const RETRY_MS = 60_000;

/** Opens the hub connection and keeps it open; returns a function that closes it. */
export function connectLive(qc: QueryClient, url = `${apiBaseUrl()}${HUB_PATH}`): () => void {
  if (import.meta.env.MODE === 'demo' || USE_MOCKS) return () => {};
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => Promise<void>) | undefined;

  const connect = async () => {
    setState('connecting');
    try {
      const { HubConnectionBuilder, LogLevel } = await import('@microsoft/signalr');
      if (stopped) return;
      const hub = new HubConnectionBuilder()
        .withUrl(url)
        .withAutomaticReconnect([0, 2_000, 10_000, 30_000])
        .configureLogging(LogLevel.None)
        .build();
      hub.on(SNAPSHOT_EVENT, (snapshot: LiveResponse) => {
        qc.setQueryData(queryKeys.live, snapshot);
        // a new snapshot means the hourly frame sync / outage log may have moved too
        void qc.invalidateQueries({ queryKey: queryKeys.frames('today') });
        void qc.invalidateQueries({ queryKey: queryKeys.outages });
      });
      hub.onreconnecting(() => setState('reconnecting'));
      hub.onreconnected(() => setState('connected'));
      hub.onclose(() => {
        if (stopped) return;
        setState('off');
        retry = setTimeout(() => void connect(), RETRY_MS);
      });
      stop = () => hub.stop();
      await hub.start();
      if (stopped) await hub.stop();
      else setState('connected');
    } catch {
      if (stopped) return;
      setState('off');
      retry = setTimeout(() => void connect(), RETRY_MS);
    }
  };
  void connect();

  return () => {
    stopped = true;
    clearTimeout(retry);
    void stop?.();
    setState('off');
  };
}

/** Mount once (the app shell): keeps /live fresh by push. Not used with demo data. */
export function useLiveSocket(): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (USE_MOCKS || typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
    return connectLive(qc);
  }, [qc]);
}
