import { useSyncExternalStore } from 'react';

export type SocketState = 'off' | 'connecting' | 'connected' | 'reconnecting';

let state: SocketState = 'off';
const listeners = new Set<() => void>();

export const setSocketState = (s: SocketState) => {
  if (s === state) return;
  state = s;
  listeners.forEach((l) => l());
};

/** Connection state of the live SignalR socket (kept apart from the connection code so queries can read it). */
export const socketStore = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useSocketState = (): SocketState => useSyncExternalStore(socketStore.subscribe, socketStore.get);
