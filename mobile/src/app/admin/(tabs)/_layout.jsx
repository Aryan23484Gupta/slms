import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { Building2Icon, EllipsisIcon } from '../../../components/icons';
import { refreshUnreadCount, useUnreadCount } from '../../../hooks/useUnreadCount';
import { HeaderBell } from '../../../components/HeaderBell';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function AdminTabs() {
  const unread = useUnreadCount();
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{ ...tabTheme(insets.bottom), headerRight: () => <HeaderBell role="admin" /> }} screenListeners={{ focus: refreshUnreadCount }}>
      <Tabs.Screen name="index" options={{ title: 'Library approvals', tabBarLabel: 'Libraries', tabBarIcon: icon(Building2Icon) }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon(EllipsisIcon), tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : unread) : undefined }} />
    </Tabs>
  );
}
