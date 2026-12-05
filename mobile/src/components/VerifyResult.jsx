import { Image, StyleSheet, View } from 'react-native';
import { assetUrl } from '../api/client';
import { colors, radius, tones } from '../theme';
import { formatDateTime } from '../lib/format';
import { BadgeCheckIcon, CircleAlertIcon, CircleXIcon } from './icons';
import { AppText, KeyValue, StatusBadge } from './ui';

const TONE = {
  active: { tone: 'green', icon: BadgeCheckIcon, title: 'Valid membership' },
  expired: { tone: 'red', icon: CircleAlertIcon, title: 'Membership expired' },
  cancelled: { tone: 'gray', icon: CircleXIcon, title: 'Membership cancelled' },
  inactive: { tone: 'amber', icon: CircleAlertIcon, title: 'Membership not active' },
};

/** Result of verifying an ID card QR (only public, non-private fields are returned by the API). */
export function VerifyResult({ data }) {
  const t = TONE[data.status] || TONE.inactive;
  const c = tones[t.tone] || tones.gray;
  const Icon = t.icon;
  return (
    <View style={[styles.box, { backgroundColor: c.bg, borderColor: c.fg }]} accessibilityLiveRegion="polite">
      <View style={styles.head}>
        <Icon color={c.fg} size={30} />
        <View style={styles.flex}>
          <AppText variant="heading" color={c.fg}>
            {t.title}
          </AppText>
          <AppText variant="tiny">Checked {formatDateTime(data.checkedAt)} against the library's live records</AppText>
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.library}>
          {data.libraryLogo ? <Image source={{ uri: assetUrl(data.libraryLogo) }} style={styles.logo} /> : null}
          <View style={styles.flex}>
            <AppText variant="tiny">Library</AppText>
            <AppText variant="subheading">{data.libraryName}</AppText>
          </View>
        </View>
        <KeyValue
          items={[
            { label: 'Student', value: data.studentName },
            { label: 'Membership ID', value: data.membershipId },
            { label: 'Status', value: <StatusBadge status={data.status} /> },
            data.planName ? { label: 'Plan', value: data.planName } : null,
            { label: data.status === 'expired' ? 'Expired on' : 'Valid till', value: data.expiryDateText || '-' },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  box: { borderWidth: 1, borderRadius: radius.xl, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 12, gap: 8 },
  library: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.divider },
});
