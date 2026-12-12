import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const listeners = new Set();
let lastCount = 0;

/** Tells every announcement badge to re-read its count (after opening the announcements list). */
export function refreshAnnouncementCount() {
  listeners.forEach((fn) => fn());
}

/**
 * Students: number of library announcements not opened yet (badge on the header megaphone).
 * Refreshed on mount, when the app returns to the foreground and every 2 minutes. Always 0 for other roles.
 */
export function useAnnouncementUnread() {
  const { user, offline } = useAuth();
  const isStudent = user?.role === 'student';
  const [count, setCount] = useState(isStudent ? lastCount : 0);

  const load = useCallback(async () => {
    if (!isStudent || offline) return;
    try {
      const { data } = await api.get('/announcements/unread-count');
      lastCount = data.data.unread || 0;
      setCount(lastCount);
    } catch {
      /* keep the last value */
    }
  }, [isStudent, offline]);

  useEffect(() => {
    if (!isStudent) return undefined;
    load();
    listeners.add(load);
    const timer = setInterval(load, 120_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => {
      listeners.delete(load);
      clearInterval(timer);
      sub.remove();
    };
  }, [isStudent, load]);

  return count;
}
