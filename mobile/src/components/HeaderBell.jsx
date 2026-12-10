import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
import { useUnreadCount } from '../hooks/useUnreadCount';
import { BellIcon } from './icons';

/** Bell at the top-right of the app header; shows the unread count and opens the notifications list. */
export function HeaderBell({ role = 'student' }) {
  const unread = useUnreadCount();
  const label = unread > 99 ? '99+' : String(unread);
  return (
    <Pressable
      onPress={() => router.push(`/${role}/notifications`)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      testID="header-bell"
    >
      <BellIcon color={colors.ink} size={22} />
      {unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>
            {label}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { marginRight: 12, padding: 6, borderRadius: 20 },
  pressed: { backgroundColor: colors.divider },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  badgeText: { color: '#ffffff', fontSize: 10, lineHeight: 12, fontWeight: '700' },
});
