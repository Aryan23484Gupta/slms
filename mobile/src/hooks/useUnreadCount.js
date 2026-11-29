import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const listeners = new Set();
let lastCount = 0;

/** Tells every badge to re-read the unread count (after marking notifications read). */
export function refreshUnreadCount() {
  listeners.forEach((fn) => fn());
}

/** Unread notification count; refreshed on mount, when the app returns to the foreground and every 2 minutes. */
export function useUnreadCount() {
  const { user, offline } = useAuth();
  const [count, setCount] = useState(lastCount);

  const load = useCallback(async () => {
    if (!user || offline) return;
    try {
      const { data } = await api.get('/notifications/unread-count');
      lastCount = data.data.unread || 0;
      setCount(lastCount);
    } catch {
      /* keep the last value */
    }
  }, [user, offline]);

  useEffect(() => {
    load();
    listeners.add(load);
    const timer = setInterval(load, 120_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => {
      listeners.delete(load);
      clearInterval(timer);
      sub.remove();
    };
  }, [load]);

  return count;
}
