import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { CalendarCheckIcon, EllipsisIcon, HouseIcon, IdCardIcon, QrCodeIcon } from '../../../components/icons';
import { refreshUnreadCount } from '../../../hooks/useUnreadCount';
import { HeaderBell } from '../../../components/HeaderBell';
import { AnnouncementPopup } from '../../../components/AnnouncementPopup';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function StudentTabs() {
  const insets = useSafeAreaInsets();
  // Bell at the top-right of every tab; the bell's unread count is re-checked on each tab switch.
  return (
    <>
      <Tabs screenOptions={{ ...tabTheme(insets.bottom), headerRight: () => <HeaderBell role="student" /> }} screenListeners={{ focus: refreshUnreadCount }}>
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
        <Tabs.Screen name="qr" options={{ title: 'My QR', tabBarIcon: icon(QrCodeIcon) }} />
        <Tabs.Screen name="attendance" options={{ title: 'Attendance', tabBarIcon: icon(CalendarCheckIcon) }} />
        <Tabs.Screen name="membership" options={{ title: 'Membership', tabBarIcon: icon(IdCardIcon) }} />
        <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon(EllipsisIcon) }} />
      </Tabs>
      {/* Today's new announcements from the library, shown once each when the app opens. */}
      <AnnouncementPopup />
    </>
  );
}
