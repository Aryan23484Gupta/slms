import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
import { useUnreadCount } from '../hooks/useUnreadCount';
import { useAnnouncementUnread } from '../hooks/useAnnouncementUnread';
import { BellIcon, MegaphoneIcon } from './icons';

function Badge({ count }) {
  if (!count) return null;
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>
        {count > 99 ? '99+' : String(count)}
      </Text>
    </View>
  );
}

/**
 * Megaphone left of the bell (librarians and students). Librarians: opens the Announcements page.
 * Students: opens their library's announcements, with a count of ones they have not opened yet.
 */
function HeaderAnnouncements({ role }) {
  const unread = useAnnouncementUnread();
  return (
    <Pressable
      onPress={() => router.push(`/${role}/announcements`)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={unread ? `Announcements, ${unread} new` : 'Announcements'}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      testID="header-announcements"
    >
      <MegaphoneIcon color={colors.ink} size={22} />
      <Badge count={role === 'student' ? unread : 0} />
    </Pressable>
  );
}

/**
 * Top-right of the app header: [megaphone] [bell]. The bell shows the unread count and opens the
 * notifications list (library announcements are not in it; they are under the megaphone).
 */
export function HeaderBell({ role = 'student' }) {
  const unread = useUnreadCount();
  return (
    <View style={styles.row}>
      {role === 'librarian' || role === 'student' ? <HeaderAnnouncements role={role} /> : null}
      <Pressable
        onPress={() => router.push(`/${role}/notifications`)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        testID="header-bell"
      >
        <BellIcon color={colors.ink} size={22} />
        <Badge count={unread} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 12 },
  button: { padding: 6, borderRadius: 20 },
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
