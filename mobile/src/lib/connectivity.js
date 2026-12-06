import { useSyncExternalStore } from 'react';

/**
 * Whether the server answered the last request. Requests report in (useFetch, AuthContext);
 * the offline bar and the auth context listen. `since` is when the server was last reached.
 */
let state = { offline: false, since: null };
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export function markOnline() {
  if (!state.offline && state.since) return;
  state = { offline: false, since: new Date().toISOString() };
  emit();
}

export function markOffline() {
  if (state.offline) return;
  state = { ...state, offline: true };
  emit();
}

export const getConnectivity = () => state;

export function subscribeConnectivity(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useConnectivity = () => useSyncExternalStore(subscribeConnectivity, getConnectivity, getConnectivity);
