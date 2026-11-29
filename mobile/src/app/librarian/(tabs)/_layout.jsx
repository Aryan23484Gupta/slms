import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { DoorOpenIcon, EllipsisIcon, HouseIcon, ScanLineIcon, UsersIcon } from '../../../components/icons';
import { useUnreadCount } from '../../../hooks/useUnreadCount';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function LibrarianTabs() {
  const unread = useUnreadCount();
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={tabTheme(insets.bottom)}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
      <Tabs.Screen name="scan" options={{ title: 'Scan', tabBarIcon: icon(ScanLineIcon), headerShown: false }} />
      <Tabs.Screen name="inside" options={{ title: 'Inside', tabBarIcon: icon(DoorOpenIcon) }} />
      <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon(UsersIcon) }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon(EllipsisIcon), tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : unread) : undefined }} />
    </Tabs>
  );
}
