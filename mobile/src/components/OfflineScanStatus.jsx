import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors, radius, tones } from '../theme';
import { formatDateTime } from '../lib/format';
import { scanErrorTitle } from '../lib/scanMessages';
import { dismissProblems, syncNow, useOfflineScans } from '../lib/offlineScans';
import { CircleAlertIcon, WifiOffIcon } from './icons';
import { AppText, Button } from './ui';

/**
 * Scans saved on this phone while offline: how many are waiting to be sent, and the ones the server
 * refused when they were sent (with who and why), so the desk can sort them out.
 * `compact` (dashboard) shows one line per state and links to the scanner.
 */
export function OfflineScanStatus({ compact = false }) {
  const { pending, problems, syncing } = useOfflineScans();
  if (!pending.length && !problems.length) return null;
  return (
    <View style={styles.wrap}>
      {pending.length ? (
        <View style={[styles.box, { backgroundColor: tones.amber.bg, borderColor: tones.amber.fg }]} accessibilityRole="alert">
          <View style={styles.row}>
            <WifiOffIcon color={tones.amber.fg} size={20} />
            <View style={styles.flex}>
              <AppText variant="subheading" color={tones.amber.fg}>
                {pending.length} scan{pending.length === 1 ? '' : 's'} waiting to sync
              </AppText>
              <AppText variant="small" color={tones.amber.fg}>
                Saved on this phone while offline. They are sent automatically when the internet is back.
              </AppText>
            </View>
          </View>
          <Button size="sm" variant="secondary" loading={syncing} onPress={() => syncNow()}>
            Sync now
          </Button>
        </View>
      ) : null}
      {problems.length ? (
        <View style={[styles.box, { backgroundColor: tones.red.bg, borderColor: tones.red.fg }]} accessibilityRole="alert">
          <View style={styles.row}>
            <CircleAlertIcon color={tones.red.fg} size={20} />
            <AppText variant="subheading" color={tones.red.fg} style={styles.flex}>
              {problems.length} offline scan{problems.length === 1 ? '' : 's'} could not be recorded
            </AppText>
          </View>
          {compact
            ? null
            : problems.slice(-20).map((p) => (
                <View key={p.id} style={styles.problem}>
                  <AppText weight="600" color={colors.ink}>
                    {p.name || 'Unknown student'} · {scanErrorTitle(p.code)}
                  </AppText>
                  <AppText variant="small">
                    {formatDateTime(p.scannedAt)} · {p.message}
                  </AppText>
                </View>
              ))}
          <View style={styles.actions}>
            {compact ? (
              <Button size="sm" variant="secondary" onPress={() => router.push('/librarian/scan')}>
                See details
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onPress={dismissProblems}>
              Dismiss
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  box: { borderRadius: radius.lg, borderWidth: 1, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  flex: { flex: 1, gap: 2 },
  problem: { gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
