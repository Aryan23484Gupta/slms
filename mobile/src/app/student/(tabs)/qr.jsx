import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Brightness from 'expo-brightness';
import api, { getErrorMessage } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { KEYS, storage } from '../../../lib/storage';
import { colors, radius } from '../../../theme';
import { QrCode } from '../../../components/QrCode';
import { SunIcon } from '../../../components/icons';
import { AppText, Banner, Loading, Screen } from '../../../components/ui';

/**
 * Turns the screen to full brightness while the QR tab is in view and puts it back as soon as the
 * user leaves it (another tab, another screen, or the app goes to the background).
 *
 * Android: expo-brightness changes only this app's window. Setting the "previous" value back would
 * pin the window at that level, so the phone's slider and auto-brightness would stop working until
 * the app was closed. restoreSystemBrightnessAsync() removes the override instead.
 * iOS: the change is system-wide, so the previous level is written back.
 */
function useFullBrightness() {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') return undefined;
      let previous = null;
      let raised = false;
      let active = true;

      const raise = async () => {
        try {
          if (Platform.OS === 'ios' && previous === null) previous = await Brightness.getBrightnessAsync();
          if (!active) return;
          await Brightness.setBrightnessAsync(1);
          raised = true;
          // The user may have left while the call was in flight: undo it straight away.
          if (!active) await restore();
        } catch {
          /* brightness is a nice-to-have */
        }
      };
      const restore = async () => {
        if (!raised) return;
        raised = false;
        try {
          if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync();
          else if (previous !== null) {
            await Brightness.setBrightnessAsync(previous);
            previous = null; // read it again next time, in case the user changed it meanwhile
          }
        } catch {
          /* ignore */
        }
      };

      raise();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          if (active) raise();
        } else {
          restore();
        }
      });
      return () => {
        active = false;
        sub.remove();
        restore();
      };
    }, []),
  );
}

export default function MyQr() {
  const { user, library, offline } = useAuth();
  const { width } = useWindowDimensions();
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useFullBrightness();

  const load = useCallback(async () => {
    const cached = await storage.getJSON(KEYS.qrPayload);
    if (cached?.userId === user?._id && cached.payload) setPayload(cached.payload);
    if (offline) {
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/me/qr');
      setPayload(data.data.payload);
      setError('');
      await storage.setJSON(KEYS.qrPayload, { userId: user?._id, payload: data.data.payload });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [offline, user?._id]);

  useEffect(() => {
    load();
  }, [load]);

  const size = Math.min(width - 96, 300);

  return (
    <Screen tabs onRefresh={offline ? undefined : load}>
      <View style={styles.card}>
        {payload ? (
          <View style={styles.qrFrame}>
            <QrCode value={payload} size={size} />
          </View>
        ) : loading ? (
          <Loading style={{ height: size }} />
        ) : (
          <Banner tone="danger" title="QR code not available" message={error || 'Connect to the internet once to download your entry QR code.'} />
        )}
        <AppText variant="heading" align="center">
          {user?.name}
        </AppText>
        <AppText variant="small" align="center">
          Member no. {user?.memberNo ?? '-'} · {library?.name}
        </AppText>
      </View>
      <View style={styles.tips}>
        <View style={styles.tip}>
          <SunIcon color={colors.muted} size={16} />
          <AppText variant="small" style={styles.flex}>
            Show this code at the library desk to check in and again to check out. It works without internet.
          </AppText>
        </View>
        <AppText variant="small">If the desk says your code was replaced, pull down to refresh, or ask the librarian.</AppText>
        {payload && error && !offline ? <AppText variant="small" color={colors.warningText}>Couldn't check for a newer code: {error}</AppText> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: 24, alignItems: 'center', gap: 8 },
  qrFrame: { padding: 8, backgroundColor: '#ffffff', borderRadius: radius.md, marginBottom: 8 },
  tips: { gap: 8, paddingHorizontal: 4 },
  tip: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
});
