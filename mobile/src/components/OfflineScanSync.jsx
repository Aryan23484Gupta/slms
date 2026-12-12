import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getConnectivity, subscribeConnectivity } from '../lib/connectivity';
import { ensureLoaded, getOfflineScans, loadRoster, subscribeOfflineScans, syncNow } from '../lib/offlineScans';

const RETRY_MS = 20_000;

/**
 * Librarian app, always mounted: sends QR scans saved offline as soon as the server can be reached
 * (on open, when the app comes back to the front, when any request gets through, and every 20 s while
 * scans are waiting), keeps the student list for offline scans fresh, and says when scans were sent.
 */
export function OfflineScanSync() {
  const { user } = useAuth();
  const toast = useToast();
  const lastShown = useRef(null);

  useEffect(() => {
    if (!user?._id) return undefined;
    let alive = true;
    ensureLoaded().then(() => {
      if (!alive) return;
      syncNow();
      loadRoster({ refresh: !getConnectivity().offline });
    });
    const timer = setInterval(() => {
      if (getOfflineScans().pending.length) syncNow();
    }, RETRY_MS);
    const offConnectivity = subscribeConnectivity(() => {
      if (!getConnectivity().offline && getOfflineScans().pending.length) syncNow();
    });
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncNow();
    });
    const offScans = subscribeOfflineScans(() => {
      const { lastSync } = getOfflineScans();
      if (!lastSync || lastSync === lastShown.current) return;
      lastShown.current = lastSync;
      const { recorded, failed } = lastSync;
      if (failed) toast.error(`${recorded} offline scan${recorded === 1 ? '' : 's'} synced, ${failed} could not be recorded. See Scan QR.`);
      else if (recorded) toast.success(`${recorded} offline scan${recorded === 1 ? '' : 's'} synced`);
    });
    return () => {
      alive = false;
      clearInterval(timer);
      offConnectivity();
      appState.remove();
      offScans();
    };
  }, [user?._id, toast]);

  return null;
}
