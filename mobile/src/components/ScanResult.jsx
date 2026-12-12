import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors, radius, tones } from '../theme';
import { CircleAlertIcon, CircleCheckIcon, DoorOpenIcon, InfoIcon, TriangleAlertIcon, WifiOffIcon } from './icons';
import { AppText, Avatar, Button } from './ui';

/** Large, colour-plus-icon feedback after a scan, readable at a glance across the desk. */
export function ScanResult({ result, onNext }) {
  if (!result) return null;
  const tone = result.ok ? (result.action === 'check-out' ? tones.blue : tones.green) : result.soft ? tones.amber : tones.red;
  const Icon = result.ok ? (result.action === 'check-out' ? DoorOpenIcon : CircleCheckIcon) : result.soft ? InfoIcon : CircleAlertIcon;
  return (
    <View style={[styles.card, { backgroundColor: tone.bg, borderColor: tone.fg }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <View style={styles.top}>
        <Icon color={tone.fg} size={28} />
        <AppText variant="heading" color={tone.fg} style={styles.flex}>
          {result.title}
        </AppText>
      </View>
      {result.student ? (
        <View style={styles.student}>
          <Avatar uri={result.student.avatar} name={result.student.name} size={44} />
          <View style={styles.flex}>
            <AppText variant="subheading">{result.student.name}</AppText>
            <AppText variant="small">Member no. {result.student.memberNo ?? '-'}</AppText>
          </View>
        </View>
      ) : null}
      <AppText color={colors.ink}>{result.message}</AppText>
      {result.warning ? (
        <View style={styles.warning}>
          <TriangleAlertIcon color={tones.amber.fg} size={16} />
          <AppText variant="small" color={tones.amber.fg} style={styles.flex}>
            {result.warning}
          </AppText>
        </View>
      ) : null}
      {result.queued ? (
        <View style={styles.warning}>
          <WifiOffIcon color={tones.amber.fg} size={16} />
          <AppText variant="small" color={tones.amber.fg} style={styles.flex}>
            Saved offline · waiting to sync
          </AppText>
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button onPress={onNext} style={styles.flex}>
          Scan next
        </Button>
        {result.student?._id ? (
          <Button variant="secondary" onPress={() => router.push(`/librarian/student/${result.student._id}`)} style={styles.flex}>
            Open profile
          </Button>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: radius.lg, borderWidth: 1.5, padding: 16, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  student: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  warning: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: colors.warningSoft },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
