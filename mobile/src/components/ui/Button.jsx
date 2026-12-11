import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius } from '../../theme';
import { AppText } from './Text';

const VARIANTS = {
  primary: { bg: colors.primary, pressed: colors.primaryDark, fg: '#ffffff', border: colors.primary },
  secondary: { bg: colors.surface, pressed: colors.divider, fg: colors.ink, border: colors.borderStrong },
  soft: { bg: colors.primarySoft, pressed: colors.primarySoftPressed, fg: colors.primaryDark, border: colors.primarySoft },
  danger: { bg: colors.danger, pressed: colors.dangerText, fg: '#ffffff', border: colors.danger },
  'danger-outline': { bg: colors.surface, pressed: colors.dangerSoft, fg: colors.dangerText, border: '#fca5a5' },
  success: { bg: colors.success, pressed: colors.successText, fg: '#ffffff', border: colors.success },
  ghost: { bg: 'transparent', pressed: colors.primarySoft, fg: colors.primary, border: 'transparent' },
};

const SIZES = {
  lg: { height: 52, paddingHorizontal: 20, fontSize: 16, icon: 20 },
  md: { height: 46, paddingHorizontal: 16, fontSize: 15, icon: 18 },
  sm: { height: 38, paddingHorizontal: 12, fontSize: 14, icon: 16 },
};

export function Button({
  children,
  onPress,
  variant = 'primary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  disabled = false,
  full = false,
  style,
  accessibilityLabel,
  testID,
}) {
  const v = VARIANTS[variant] || VARIANTS.primary;
  const s = SIZES[size] || SIZES.md;
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || (typeof children === 'string' ? children : undefined)}
      accessibilityState={{ disabled: inactive, busy: loading }}
      hitSlop={size === 'sm' ? 4 : 0}
      style={({ pressed }) => [
        styles.base,
        { height: s.height, paddingHorizontal: s.paddingHorizontal, backgroundColor: pressed ? v.pressed : v.bg, borderColor: v.border },
        full && styles.full,
        inactive && styles.inactive,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <View style={styles.row}>
          {Icon ? <Icon color={v.fg} size={s.icon} strokeWidth={2} /> : null}
          {children !== undefined && children !== null && children !== '' ? (
            <AppText style={{ color: v.fg, fontSize: s.fontSize, fontWeight: '600' }} numberOfLines={1}>
              {children}
            </AppText>
          ) : null}
          {IconRight ? <IconRight color={v.fg} size={s.icon} strokeWidth={2} /> : null}
        </View>
      )}
    </Pressable>
  );
}

/** Square icon-only button with a 44pt touch target. */
export function IconButton({ icon: Icon, onPress, accessibilityLabel, color = colors.text, size = 20, style, disabled }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={({ pressed }) => [styles.icon, pressed && { backgroundColor: colors.divider }, disabled && styles.inactive, style]}
    >
      <Icon color={color} size={size} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  full: { alignSelf: 'stretch' },
  inactive: { opacity: 0.55 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
