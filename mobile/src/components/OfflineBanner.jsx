import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Banner, Button } from './ui';

/** Shown when the app opened without a connection and is using the saved session. */
export function OfflineBanner() {
  const { offline, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!offline) return null;
  return (
    <Banner
      tone="warning"
      title="You're offline"
      message="Showing saved details. Your entry QR code still works."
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
