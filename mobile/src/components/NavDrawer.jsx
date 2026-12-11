import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Modal, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { APP_NAME, WEB_URL } from '../config';
import { colors, setAppTheme, themeName } from '../theme';
import {
  ActivityIcon,
  ArmchairIcon,
  BadgeCheckIcon,
  BellIcon,
  Building2Icon,
  CalendarCheckIcon,
  CalendarClockIcon,
  ChartColumnIcon,
  CreditCardIcon,
  DoorOpenIcon,
  HistoryIcon,
  HourglassIcon,
  HouseIcon,
  IdCardIcon,
  KeyRoundIcon,
  LibraryIcon,
  ListChecksIcon,
  LockIcon,
  LogOutIcon,
  MailIcon,
  MegaphoneIcon,
  MenuIcon,
  MoonIcon,
  PhoneIcon,
  QrCodeIcon,
  ScanLineIcon,
  ScrollTextIcon,
  SettingsIcon,
  Share2Icon,
  SunIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  UserCogIcon,
  UsersIcon,
  XIcon,
} from './icons';
import { Avatar } from './ui';

/*
 * Left-side navigation drawer (opened from the header menu icon). It replaced the old "More" tab:
 * every page that tab linked to is listed here. Only one item is highlighted at a time: the most
 * specific one whose route matches the current screen (nested screens highlight their parent).
 */

// Follows the app theme (light by default); the selected item is blue in both themes.
const DRAWER = {
  bg: colors.surface,
  divider: colors.border,
  text: colors.ink,
  muted: colors.muted,
  pressed: colors.divider,
};

/** Matches the exact path or anything nested under one of `prefixes`. */
const under = (...prefixes) => (path) => prefixes.some((p) => path === p || path.startsWith(`${p}/`));
const exact = (...paths) => (path) => paths.includes(path);

function librarianNav({ library, shareCode }) {
  const studentsFilter = (params) => String(params.filter || '');
  return [
    { key: 'home', label: 'Home', icon: HouseIcon, href: '/librarian', match: exact('/librarian') },
    { key: 'scan', label: 'Scan QR', icon: ScanLineIcon, href: '/librarian/scan', match: under('/librarian/scan') },
    { key: 'inside', label: 'Inside', icon: DoorOpenIcon, href: '/librarian/inside', match: under('/librarian/inside') },
    {
      key: 'students',
      label: 'Students',
      icon: UsersIcon,
      href: { pathname: '/librarian/students', params: { filter: 'all' } },
      match: (path, params) => (path === '/librarian/students' && studentsFilter(params) !== 'active') || under('/librarian/student', '/librarian/add-student', '/librarian/id-card')(path),
    },
    {
      key: 'active',
      label: 'Active Members',
      icon: UserCheckIcon,
      href: { pathname: '/librarian/students', params: { filter: 'active' } },
      match: (path, params) => path === '/librarian/students' && studentsFilter(params) === 'active',
    },
    { key: 'lockers', label: 'Free Locker', icon: LockIcon, href: '/librarian/lockers', match: under('/librarian/lockers') },
    { key: 'memberships', label: 'Memberships & Payments', icon: IdCardIcon, href: '/librarian/memberships', match: under('/librarian/memberships') },
    { key: 'requests', label: 'Pending Applications', icon: HourglassIcon, href: '/librarian/requests', match: under('/librarian/requests') },
    { key: 'notifications', label: 'Notifications', icon: BellIcon, href: '/librarian/notifications', match: under('/librarian/notifications') },
    { section: 'More' },
    { key: 'payments', label: 'Payments', icon: CreditCardIcon, href: '/librarian/payments', match: under('/librarian/payments', '/librarian/revenue') },
    { key: 'verification', label: 'Payment verification', icon: ShieldCheckIcon, href: '/librarian/verification', match: under('/librarian/verification') },
    { key: 'seats', label: 'Seats', icon: ArmchairIcon, href: '/librarian/seats', match: under('/librarian/seats') },
    { key: 'shifts', label: 'Shift management', icon: CalendarClockIcon, href: '/librarian/shifts', match: under('/librarian/shifts') },
    { key: 'verify', label: 'Verify ID card', icon: BadgeCheckIcon, href: '/librarian/verify', match: under('/librarian/verify') },
    { key: 'announcements', label: 'Announcements', icon: MegaphoneIcon, href: '/librarian/announcements', match: under('/librarian/announcements') },
    { key: 'reports', label: 'Reports', icon: ChartColumnIcon, href: '/librarian/reports', match: under('/librarian/reports') },
    { section: 'Library setup' },
    { key: 'settings', label: 'Library profile & payments', icon: SettingsIcon, href: '/librarian/settings', match: under('/librarian/settings') },
    { key: 'hours', label: 'Hours & holidays', icon: CalendarClockIcon, href: '/librarian/hours', match: under('/librarian/hours') },
    {
      key: 'rules-seating',
      label: 'Seating & entry rules',
      icon: DoorOpenIcon,
      href: { pathname: '/librarian/rules', params: { section: 'seating' } },
      match: (path, params) => path === '/librarian/rules' && params.section !== 'policies',
    },
    {
      key: 'rules-policies',
      label: 'Membership & notification policies',
      icon: ListChecksIcon,
      href: { pathname: '/librarian/rules', params: { section: 'policies' } },
      match: (path, params) => path === '/librarian/rules' && params.section === 'policies',
    },
    { key: 'facilities', label: 'Facilities & rules', icon: ScrollTextIcon, href: '/librarian/facilities', match: under('/librarian/facilities') },
    { key: 'activity', label: 'Activity log', icon: ActivityIcon, href: '/librarian/activity', match: under('/librarian/activity') },
    ...(library?.code ? [{ key: 'share', label: 'Share join code', icon: Share2Icon, onPress: shareCode }] : []),
    { section: 'Account' },
    { key: 'password', label: 'Change password', icon: KeyRoundIcon, href: '/librarian/password', match: under('/librarian/password') },
  ];
}

const STUDENT_NAV = [
  { key: 'home', label: 'Home', icon: HouseIcon, href: '/student', match: exact('/student') },
  { key: 'qr', label: 'My QR', icon: QrCodeIcon, href: '/student/qr', match: under('/student/qr') },
  { key: 'attendance', label: 'Attendance', icon: CalendarCheckIcon, href: '/student/attendance', match: under('/student/attendance') },
  { key: 'membership', label: 'Membership', icon: IdCardIcon, href: '/student/membership', match: under('/student/membership') },
  { key: 'notifications', label: 'Notifications', icon: BellIcon, href: '/student/notifications', match: under('/student/notifications') },
  { section: 'More' },
  { key: 'id-card', label: 'My ID card', icon: IdCardIcon, href: '/student/id-card', match: under('/student/id-card') },
  { key: 'payments', label: 'Payments & receipts', icon: CreditCardIcon, href: '/student/payments', match: under('/student/payments') },
  { key: 'history', label: 'Membership history', icon: HistoryIcon, href: '/student/history', match: under('/student/history') },
  { key: 'seat', label: 'My seat', icon: ArmchairIcon, href: '/student/seat', match: under('/student/seat') },
  { key: 'locker', label: 'Locker', icon: LockIcon, href: '/student/locker', match: under('/student/locker') },
  { key: 'library', label: 'Library info', icon: LibraryIcon, href: '/student/library', match: under('/student/library') },
  { section: 'Account' },
  { key: 'password', label: 'Change password', icon: KeyRoundIcon, href: '/student/password', match: under('/student/password') },
];

const ADMIN_NAV = [
  { key: 'libraries', label: 'Library approvals', icon: Building2Icon, href: '/admin', match: (path) => path === '/admin' || under('/admin/library')(path) },
  { key: 'notifications', label: 'Notifications', icon: BellIcon, href: '/admin/notifications', match: under('/admin/notifications') },
  { section: 'Account' },
  { key: 'password', label: 'Change password', icon: KeyRoundIcon, href: '/admin/password', match: under('/admin/password') },
];

const DrawerContext = createContext({ open: () => {}, close: () => {} });

export const useNavDrawer = () => useContext(DrawerContext);

/** Hamburger button for the left side of the header. */
export function MenuButton() {
  const { open } = useNavDrawer();
  return (
    <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open menu" style={({ pressed }) => [styles.menuButton, pressed && styles.menuPressed]} testID="header-menu">
      <MenuIcon color={colors.ink} size={24} />
    </Pressable>
  );
}

/** Wraps a role's screens; renders the drawer above them. */
export function NavDrawerProvider({ role, children }) {
  const [visible, setVisible] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  const open = useCallback(() => {
    setVisible(true);
    Animated.timing(progress, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [progress]);

  const close = useCallback(
    (after) => {
      Animated.timing(progress, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => {
        setVisible(false);
        if (typeof after === 'function') after();
      });
    },
    [progress],
  );

  const value = useMemo(() => ({ open, close }), [open, close]);
  return (
    <DrawerContext.Provider value={value}>
      {children}
      <DrawerPanel role={role} visible={visible} progress={progress} onClose={close} />
    </DrawerContext.Provider>
  );
}

function DrawerPanel({ role, visible, progress, onClose }) {
  const { user, library, signOut } = useAuth();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const panelWidth = Math.min(320, Math.round(width * 0.84));

  // Android back button closes the drawer first.
  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const shareCode = useCallback(
    () =>
      Share.share({
        message: `Join ${library?.name} on ${APP_NAME}: open the app, choose "I'm a student" and enter the library code ${library?.code}.${WEB_URL ? ` Or visit ${WEB_URL}/libraries/${library?.code}` : ''}`,
      }).catch(() => {}),
    [library?.name, library?.code],
  );

  const items = role === 'librarian' ? librarianNav({ library, shareCode }) : role === 'admin' ? ADMIN_NAV : STUDENT_NAV;
  const activeKey = items.find((i) => i.match?.(pathname, params || {}))?.key;

  const go = (item) => {
    onClose(() => {
      if (item.onPress) item.onPress();
      // Tab screens are switched with navigate (no duplicate history); others are pushed.
      else if (item.href) router.navigate(item.href);
    });
  };

  const openProfile = () => onClose(() => router.navigate(`/${role}/profile`));

  const logout = () =>
    onClose(async () => {
      const message = role === 'student' ? 'Your entry QR code will be removed from this phone.' : undefined;
      if (await confirm({ title: 'Sign out?', message, confirmLabel: 'Sign out', tone: 'danger' })) await signOut();
    });

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] });
  const subtitle = role === 'student' ? library?.name : role === 'librarian' ? library?.name : 'Platform admin';

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => onClose()}>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => onClose()} accessibilityRole="button" accessibilityLabel="Close menu" />
        </Animated.View>
        <Animated.View style={[styles.panel, { width: panelWidth, paddingTop: insets.top, transform: [{ translateX }] }]} accessibilityViewIsModal>
          <View style={styles.profile}>
            <Pressable onPress={() => onClose()} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close menu">
              <XIcon color={DRAWER.muted} size={22} />
            </Pressable>
            <Pressable onPress={openProfile} style={styles.profileRow} accessibilityRole="button" accessibilityLabel="Open profile">
              <View style={styles.avatarRing}>
                <Avatar uri={user?.avatar} name={user?.name} size={56} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={2}>
                  {user?.name}
                </Text>
                {subtitle ? (
                  <Text style={styles.meta} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </Pressable>
            {user?.email ? (
              <View style={styles.contact}>
                <MailIcon color={DRAWER.muted} size={15} />
                <Text style={styles.meta} numberOfLines={1}>
                  {user.email}
                </Text>
              </View>
            ) : null}
            {user?.mobile ? (
              <View style={styles.contact}>
                <PhoneIcon color={DRAWER.muted} size={15} />
                <Text style={styles.meta} numberOfLines={1}>
                  {user.mobile}
                </Text>
              </View>
            ) : null}
            <Pressable onPress={openProfile} style={({ pressed }) => [styles.profileButton, pressed && styles.itemPressed]} accessibilityRole="button">
              <UserCogIcon color={DRAWER.text} size={17} />
              <Text style={styles.profileButtonText}>Profile & settings</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.flex} contentContainerStyle={[styles.nav, { paddingBottom: insets.bottom + 16 }]} showsVerticalScrollIndicator={false} bounces={false}>
            {items.map((item) => {
              if (item.section) {
                return (
                  <Text key={`section-${item.section}`} style={styles.section}>
                    {item.section.toUpperCase()}
                  </Text>
                );
              }
              const active = item.key === activeKey;
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => go(item)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [styles.item, active ? styles.itemActive : pressed && styles.itemPressed]}
                  testID={`drawer-${item.key}`}
                >
                  <Icon color={active ? '#ffffff' : DRAWER.text} size={21} strokeWidth={1.75} />
                  <Text style={[styles.itemText, active && styles.itemTextActive]} numberOfLines={1}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
            <View style={styles.footerDivider} />
            <View style={styles.themeRow}>
              <Text style={styles.themeLabel}>Theme</Text>
              <View style={styles.themeSwitch} accessibilityRole="radiogroup">
                {[
                  { key: 'light', label: 'Light', icon: SunIcon },
                  { key: 'dark', label: 'Dark', icon: MoonIcon },
                ].map((o) => {
                  const on = themeName === o.key;
                  const OptionIcon = o.icon;
                  return (
                    <Pressable
                      key={o.key}
                      onPress={() => !on && onClose(() => setAppTheme(o.key))}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      style={[styles.themeOption, on && styles.themeOptionOn]}
                      testID={`drawer-theme-${o.key}`}
                    >
                      <OptionIcon color={on ? '#ffffff' : DRAWER.text} size={15} />
                      <Text style={[styles.themeOptionText, on && styles.themeOptionTextOn]}>{o.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <Pressable onPress={logout} accessibilityRole="button" style={({ pressed }) => [styles.item, pressed && styles.itemPressed]} testID="drawer-signout">
              <LogOutIcon color={colors.danger} size={21} strokeWidth={1.75} />
              <Text style={[styles.itemText, styles.signOut]}>Sign out</Text>
            </Pressable>
            <Text style={styles.version}>{APP_NAME} · version 1.0.0</Text>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(2, 6, 23, 0.55)' },
  panel: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: DRAWER.bg, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: DRAWER.divider, overflow: 'hidden', elevation: 16 },
  themeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6 },
  themeLabel: { color: DRAWER.muted, fontSize: 13, fontWeight: '600' },
  themeSwitch: { flexDirection: 'row', borderWidth: 1, borderColor: DRAWER.divider, borderRadius: 10, padding: 2 },
  themeOption: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  themeOptionOn: { backgroundColor: colors.primary },
  themeOptionText: { color: DRAWER.text, fontSize: 13, fontWeight: '600' },
  themeOptionTextOn: { color: '#ffffff' },
  profile: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18, gap: 8, borderBottomWidth: 1, borderBottomColor: DRAWER.divider },
  close: { position: 'absolute', top: 12, right: 12, padding: 4, zIndex: 1 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 28, marginBottom: 6 },
  avatarRing: { padding: 2, borderRadius: 32, borderWidth: 2, borderColor: colors.primary },
  name: { color: DRAWER.text, fontSize: 17, fontWeight: '700' },
  meta: { color: DRAWER.muted, fontSize: 13, flexShrink: 1 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  profileButton: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: DRAWER.divider, borderRadius: 10, paddingVertical: 9 },
  profileButtonText: { color: DRAWER.text, fontSize: 14, fontWeight: '600' },
  nav: { paddingHorizontal: 12, paddingTop: 12, gap: 2 },
  section: { color: colors.faint, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 14, marginBottom: 4, marginLeft: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 10, minHeight: 46 },
  itemActive: { backgroundColor: colors.primary },
  itemPressed: { backgroundColor: DRAWER.pressed },
  itemText: { color: DRAWER.text, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  itemTextActive: { color: '#ffffff', fontWeight: '600' },
  signOut: { color: colors.danger },
  footerDivider: { height: 1, backgroundColor: DRAWER.divider, marginVertical: 10 },
  version: { color: colors.faint, fontSize: 12, textAlign: 'center', marginTop: 12 },
  menuButton: { marginLeft: 8, marginRight: 4, padding: 6, borderRadius: 20 },
  menuPressed: { backgroundColor: colors.divider },
});
