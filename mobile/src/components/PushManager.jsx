import { useEffect, useRef } from 'react';
import { router } from 'expo-router';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { loadPublicConfig } from '../hooks/useFetch';
import { appRouteFor } from '../lib/links';
import { listenForNotificationTaps, listenForNotifications, pushSupported, registerForPush } from '../lib/push';
import { refreshUnreadCount } from '../hooks/useUnreadCount';

/** Registers the device for push notifications after sign-in and opens the right screen on tap. */
export function PushManager() {
  const { user, offline } = useAuth();
  const role = user?.role;
  const userId = user?._id;
  const registeredFor = useRef(null);

  useEffect(() => {
    if (!userId) {
      registeredFor.current = null; // signing out unlinks the device, so register again next time
      return;
    }
    if (offline || !pushSupported() || registeredFor.current === userId) return;
    let cancelled = false;
    (async () => {
      const config = await loadPublicConfig();
      if (cancelled || !config?.integrations?.push) return;
      try {
        await registerForPush();
        registeredFor.current = userId;
      } catch (err) {
        console.warn('[push] registration failed', err?.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, offline]);

  useEffect(() => {
    if (!role) return undefined;
    let stop = () => {};
    let active = true;
    let stopReceive = () => {};
    // A push that arrives while the app is open bumps the header bell right away.
    listenForNotifications(refreshUnreadCount).then((unsubscribe) => {
      if (active) stopReceive = unsubscribe;
      else unsubscribe();
    });
    listenForNotificationTaps((data) => {
      if (data?.notificationId) api.patch(`/notifications/${data.notificationId}/read`).then(refreshUnreadCount).catch(() => {});
      const route = appRouteFor(data?.link, role);
      router.push(route || `/${role === 'librarian' || role === 'admin' ? role : 'student'}/notifications`);
    }).then((unsubscribe) => {
      if (active) stop = unsubscribe;
      else unsubscribe();
    });
    return () => {
      active = false;
      stop();
      stopReceive();
    };
  }, [role]);

  return null;
}
