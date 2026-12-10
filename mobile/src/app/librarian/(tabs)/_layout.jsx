import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { DoorOpenIcon, EllipsisIcon, HouseIcon, ScanLineIcon, UsersIcon } from '../../../components/icons';
import { refreshUnreadCount, useUnreadCount } from '../../../hooks/useUnreadCount';
import { HeaderBell } from '../../../components/HeaderBell';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function LibrarianTabs() {
  const unread = useUnreadCount();
  const insets = useSafeAreaInsets();
  // Bell at the top-right of every tab; the unread count is re-checked on each tab switch.
  return (
    <Tabs screenOptions={{ ...tabTheme(insets.bottom), headerRight: () => <HeaderBell role="librarian" /> }} screenListeners={{ focus: refreshUnreadCount }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
      <Tabs.Screen name="scan" options={{ title: 'Scan', tabBarIcon: icon(ScanLineIcon), headerShown: false }} />
      <Tabs.Screen name="inside" options={{ title: 'Inside', tabBarIcon: icon(DoorOpenIcon) }} />
      <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon(UsersIcon) }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon(EllipsisIcon), tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : unread) : undefined }} />
    </Tabs>
  );
}
