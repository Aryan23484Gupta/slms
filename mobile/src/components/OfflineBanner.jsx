import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConnectivity } from '../lib/connectivity';
import { formatDateTime } from '../lib/format';
import { Banner } from './ui/Feedback';
import { Button } from './ui/Button';

/**
 * Shown at the top of every page while the server can't be reached (no internet, or the free
 * server is asleep): the data on screen is the copy saved on the phone.
 */
export function OfflineBanner() {
  const { offline: sessionOffline, refresh, user } = useAuth();
  const { offline, since } = useConnectivity();
  const [busy, setBusy] = useState(false);
  if (!offline && !sessionOffline) return null;
  return (
    <Banner
      tone="warning"
      title="You're offline"
      message={`Showing saved data${since ? ` from ${formatDateTime(since)}` : ''}. Changes need a connection; ${user?.role === 'librarian' ? 'QR check-in and check-out still work and sync when the internet is back.' : "a student's entry QR code still works."}`}
      action={
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            await refresh();
            setBusy(false);
          }}
        >
          Try again
        </Button>
      }
    />
  );
}
