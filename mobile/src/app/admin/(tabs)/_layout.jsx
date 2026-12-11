import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabTheme } from '../../../theme';
import { Building2Icon } from '../../../components/icons';
import { refreshUnreadCount } from '../../../hooks/useUnreadCount';
import { HeaderBell } from '../../../components/HeaderBell';
import { MenuButton } from '../../../components/NavDrawer';

const icon = (Icon) =>
  function TabIcon({ color, size }) {
    return <Icon color={color} size={size ?? 22} />;
  };

export default function AdminTabs() {
  const insets = useSafeAreaInsets();
  // One screen only, so no bottom bar; everything else is in the side drawer (menu icon).
  return (
    <Tabs
      screenOptions={{
        ...tabTheme(insets.bottom),
        tabBarStyle: { display: 'none' },
        headerTitleAlign: 'left',
        headerLeft: () => <MenuButton />,
        headerRight: () => <HeaderBell role="admin" />,
      }}
      screenListeners={{ focus: refreshUnreadCount }}
    >
      <Tabs.Screen name="index" options={{ title: 'Library approvals', tabBarLabel: 'Libraries', tabBarIcon: icon(Building2Icon) }} />
      {/* Old More tab: hidden, everything it had is in the side drawer. */}
      <Tabs.Screen name="more" options={{ href: null }} />
    </Tabs>
  );
}
