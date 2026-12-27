import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { APP_NAME } from '../../../config';
import { useAuth } from '../../../context/AuthContext';
import { CalendarCheckIcon, CalendarClockIcon, HistoryIcon, HouseIcon, UsersIcon } from '../../../components/icons';
import { refreshUnreadCount } from '../../../hooks/useUnreadCount';
import { HeaderBell } from '../../../components/HeaderBell';
import { MenuButton } from '../../../components/NavDrawer';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function LibrarianTabs() {
  const insets = useSafeAreaInsets();
  const { library } = useAuth();
  // Header: [menu] [library name] ... [bell]. The menu opens the side drawer (it replaced the More tab).
  // The bell's unread count is re-checked on each tab switch.
  return (
    <Tabs
      screenOptions={{
        ...tabTheme(insets.bottom),
        headerTitle: library?.name || APP_NAME,
        headerTitleAlign: 'left',
        headerLeft: () => <MenuButton />,
        headerRight: () => <HeaderBell role="librarian" />,
      }}
      screenListeners={{ focus: refreshUnreadCount }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(HouseIcon) }} />
      <Tabs.Screen name="shift-management" options={{ title: 'Shift', tabBarIcon: icon(CalendarClockIcon) }} />
      <Tabs.Screen name="shift-attendance" options={{ title: 'Attendance', tabBarIcon: icon(CalendarCheckIcon) }} />
      <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon(UsersIcon) }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon(HistoryIcon) }} />
      {/* Inside is no longer a tab; the dashboard's "Inside now" card opens librarian/inside-now. */}
      <Tabs.Screen name="inside" options={{ href: null }} />
      {/* Scan is no longer a tab; the dashboard's "Scan QR" button still opens it. */}
      <Tabs.Screen name="scan" options={{ href: null, headerShown: false }} />
      {/* Old More tab: hidden, everything it had is in the side drawer. */}
      <Tabs.Screen name="more" options={{ href: null }} />
    </Tabs>
  );
}
