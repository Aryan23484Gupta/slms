import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { APP_NAME } from '../../../config';
import { useAuth } from '../../../context/AuthContext';
import { CalendarCheckIcon, GiftIcon, HouseIcon, IdCardIcon, QrCodeIcon } from '../../../components/icons';
import { refreshUnreadCount } from '../../../hooks/useUnreadCount';
import { refreshAnnouncementCount } from '../../../hooks/useAnnouncementUnread';
import { HeaderBell } from '../../../components/HeaderBell';
import { MenuButton } from '../../../components/NavDrawer';
import { AnnouncementPopup } from '../../../components/AnnouncementPopup';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function StudentTabs() {
  const insets = useSafeAreaInsets();
  const { library } = useAuth();
  // Header: [menu] [library name] ... [megaphone] [bell]. The menu opens the side drawer (it replaced the More tab).
  return (
    <>
      <Tabs
        screenOptions={{
          ...tabTheme(insets.bottom),
          headerTitle: library?.name || APP_NAME,
          headerTitleAlign: 'left',
          headerLeft: () => <MenuButton />,
          headerRight: () => <HeaderBell role="student" />,
        }}
        screenListeners={{
          focus: () => {
            refreshUnreadCount();
            refreshAnnouncementCount();
          },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
        <Tabs.Screen name="qr" options={{ title: 'My QR', tabBarIcon: icon(QrCodeIcon) }} />
        <Tabs.Screen name="attendance" options={{ title: 'Attendance', tabBarIcon: icon(CalendarCheckIcon) }} />
        <Tabs.Screen name="membership" options={{ title: 'Membership', tabBarIcon: icon(IdCardIcon) }} />
        <Tabs.Screen name="refer" options={{ title: 'Refer & earn', tabBarIcon: icon(GiftIcon) }} />
        {/* Old More tab: hidden, everything it had is in the side drawer. */}
        <Tabs.Screen name="more" options={{ href: null }} />
      </Tabs>
      {/* Today's new announcements from the library, shown once each when the app opens. */}
      <AnnouncementPopup />
    </>
  );
}
