import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { CalendarCheckIcon, EllipsisIcon, HouseIcon, IdCardIcon, QrCodeIcon } from '../../../components/icons';
import { useUnreadCount } from '../../../hooks/useUnreadCount';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function StudentTabs() {
  const unread = useUnreadCount();
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={tabTheme(insets.bottom)}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
      <Tabs.Screen name="qr" options={{ title: 'My QR', tabBarIcon: icon(QrCodeIcon) }} />
      <Tabs.Screen name="attendance" options={{ title: 'Attendance', tabBarIcon: icon(CalendarCheckIcon) }} />
      <Tabs.Screen name="membership" options={{ title: 'Membership', tabBarIcon: icon(IdCardIcon) }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon(EllipsisIcon), tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : unread) : undefined }} />
    </Tabs>
  );
}
