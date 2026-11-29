import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { colors, radius, tones } from '../../theme';
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon, WifiOffIcon } from '../icons';
import { AppText } from './Text';
import { Button } from './Button';

export function Loading({ label, style }) {
  return (
    <View style={[styles.center, style]} accessibilityRole="progressbar" accessibilityLabel={label || 'Loading'}>
      <ActivityIndicator color={colors.primary} size="large" />
      {label ? <AppText variant="small">{label}</AppText> : null}
    </View>
  );
}

export function EmptyState({ icon: Icon, title, message, action, style }) {
  return (
    <View style={[styles.empty, style]}>
      {Icon ? (
        <View style={styles.emptyIcon}>
          <Icon color={colors.faint} size={24} />
        </View>
      ) : null}
      <AppText variant="subheading" align="center">
        {title}
      </AppText>
      {message ? (
        <AppText variant="small" align="center">
          {message}
        </AppText>
      ) : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry, style }) {
  const offline = /reach the server|internet/i.test(message || '');
  return (
    <EmptyState
      icon={offline ? WifiOffIcon : CircleAlertIcon}
      title={offline ? "You're offline" : 'Something went wrong'}
      message={message}
      style={style}
      action={
        onRetry ? (
          <Button variant="secondary" size="sm" onPress={onRetry}>
            Try again
          </Button>
        ) : null
      }
    />
  );
}

const BANNER = {
  info: { ...tones.blue, icon: InfoIcon },
  success: { ...tones.green, icon: CircleCheckIcon },
  warning: { ...tones.amber, icon: TriangleAlertIcon },
  danger: { ...tones.red, icon: CircleAlertIcon },
};

export function Banner({ tone = 'info', title, message, action, style }) {
  const t = BANNER[tone] || BANNER.info;
  const Icon = t.icon;
  return (
    <View style={[styles.banner, { backgroundColor: t.bg }, style]} accessibilityRole="alert">
      <Icon color={t.fg} size={20} />
      <View style={styles.bannerText}>
        {title ? (
          <AppText variant="subheading" color={t.fg}>
            {title}
          </AppText>
        ) : null}
        {message ? <AppText variant="small" color={t.fg}>{message}</AppText> : null}
        {action ? <View style={styles.bannerAction}>{action}</View> : null}
      </View>
    </View>
  );
}

export function Skeleton({ height = 16, width = '100%', style }) {
  return <View style={[styles.skeleton, { height, width }, style]} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 28, paddingHorizontal: 20 },
  emptyIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.divider, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyAction: { marginTop: 10 },
  banner: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.md, alignItems: 'flex-start' },
  bannerText: { flex: 1, gap: 2 },
  bannerAction: { marginTop: 8, alignItems: 'flex-start' },
  skeleton: { backgroundColor: colors.divider, borderRadius: 6 },
});
