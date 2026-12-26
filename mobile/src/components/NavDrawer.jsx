import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Linking, Easing, Modal, PanResponder, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { APP_NAME, PRIVACY_URL, WEB_URL } from '../config';
import { colors, setAppTheme, themeName } from '../theme';
import {
  ActivityIcon,
  ArmchairIcon,
  BadgeCheckIcon,
  CalendarClockIcon,
  ChartColumnIcon,
  CreditCardIcon,
  DoorOpenIcon,
  FlameIcon,
  GiftIcon,
  HistoryIcon,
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
  ScrollTextIcon,
  SettingsIcon,
  Share2Icon,
  ShieldCheckIcon,
  SunIcon,
  TrophyIcon,
  UserCogIcon,
  WalletIcon,
} from './icons';
import { Avatar } from './ui';
import { LibraryLogo } from './LibraryCard';
import { dragProgress, isCloseSwipe, shouldCloseOnRelease } from '../lib/drawerGesture';

/*
 * Left-side navigation drawer (opened from the header menu icon). It replaced the old "More" tab:
 * every page that tab linked to is listed here. Pages already on the bottom bar (and Notifications,
 * which is the header bell) are left out. Only one item is highlighted at a time: the most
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
  return [
    { key: 'memberships', label: 'Memberships & Payments', icon: IdCardIcon, href: '/librarian/memberships', match: under('/librarian/memberships') },
    { key: 'payments', label: 'Payments', icon: CreditCardIcon, href: '/librarian/payments', match: under('/librarian/payments', '/librarian/revenue') },
    { key: 'expenses', label: 'Expenses & profit', icon: WalletIcon, href: '/librarian/expenses', match: under('/librarian/expenses') },
    { key: 'verify', label: 'Verify ID card', icon: BadgeCheckIcon, href: '/librarian/verify', match: under('/librarian/verify') },
    { key: 'referrals', label: 'Refer & earn', icon: GiftIcon, href: '/librarian/referrals', match: under('/librarian/referrals') },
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
  { key: 'streak', label: 'My study streak', icon: FlameIcon, href: '/student/streak', match: under('/student/streak') },
  { key: 'leaderboard', label: 'Top 10', icon: TrophyIcon, href: '/student/leaderboard', match: under('/student/leaderboard') },
  { key: 'seat', label: 'My seat', icon: ArmchairIcon, href: '/student/seat', match: under('/student/seat') },
  { key: 'locker', label: 'Locker', icon: LockIcon, href: '/student/locker', match: under('/student/locker') },
  { key: 'payments', label: 'Payments & receipts', icon: CreditCardIcon, href: '/student/payments', match: under('/student/payments') },
  { key: 'history', label: 'Membership history', icon: HistoryIcon, href: '/student/history', match: under('/student/history') },
  { key: 'library', label: 'Library info', icon: LibraryIcon, href: '/student/library', match: under('/student/library') },
  { section: 'Account' },
  { key: 'password', label: 'Change password', icon: KeyRoundIcon, href: '/student/password', match: under('/student/password') },
];

const ADMIN_NAV = [
  { key: 'librarians', label: 'Librarians', icon: UserCogIcon, href: '/admin/librarians', match: under('/admin/librarians') },
  { key: 'ads', label: 'Ads', icon: MegaphoneIcon, href: '/admin/ads', match: under('/admin/ads') },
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

  const started = useRef(false);

  // Slide in only once the modal is on screen (onShow), so the first frames are not dropped while
  // it mounts; the timer is a fallback for platforms that never call onShow.
  const startOpen = useCallback(() => {
    if (started.current) return;
    started.current = true;
    progress.stopAnimation();
    Animated.timing(progress, { toValue: 1, duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
  }, [progress]);

  const open = useCallback(() => {
    started.current = false;
    setVisible(true);
    setTimeout(startOpen, 60);
  }, [startOpen]);

  const close = useCallback(
    (after) => {
      progress.stopAnimation();
      Animated.timing(progress, { toValue: 0, duration: 220, easing: Easing.bezier(0.4, 0, 1, 1), useNativeDriver: true }).start(() => {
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
      <DrawerPanel role={role} visible={visible} progress={progress} onClose={close} onShow={startOpen} />
    </DrawerContext.Provider>
  );
}

function DrawerPanel({ role, visible, progress, onClose, onShow }) {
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
      if (await confirm({ title: 'Logout?', message, confirmLabel: 'Logout', tone: 'danger' })) await signOut();
    });

  // Swipe right-to-left anywhere (panel or backdrop) to close. The drawer follows the finger and
  // snaps back if the swipe is short. Taps, the backdrop tap and vertical scrolling are unaffected.
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => isCloseSwipe(g.dx, g.dy),
        onPanResponderGrant: () => progress.stopAnimation(),
        onPanResponderMove: (_, g) => progress.setValue(dragProgress(g.dx, panelWidth)),
        onPanResponderRelease: (_, g) => {
          if (shouldCloseOnRelease(g.dx, g.vx, panelWidth)) onClose();
          else Animated.spring(progress, { toValue: 1, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
        },
        onPanResponderTerminate: () => Animated.spring(progress, { toValue: 1, useNativeDriver: true, bounciness: 0, speed: 18 }).start(),
        onPanResponderTerminationRequest: () => false,
      }),
    [progress, panelWidth, onClose],
  );

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] });
  // Librarians: library logo + library name first, the owner's name under it.
  const isLibrarian = role === 'librarian' && Boolean(library?.name);
  const subtitle = isLibrarian ? user?.name : role === 'student' ? library?.name : role === 'admin' ? 'Platform admin' : undefined;

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onShow={onShow} onRequestClose={() => onClose()}>
      <View style={styles.root} {...swipe.panHandlers}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => onClose()} accessibilityRole="button" accessibilityLabel="Close menu" />
        </Animated.View>
        <Animated.View style={[styles.panel, { width: panelWidth, paddingTop: insets.top, transform: [{ translateX }] }]} accessibilityViewIsModal>
          <View style={styles.profile}>
            {/* Theme switch: one icon in the corner (moon = go dark, sun = go light). The app restarts to apply it. */}
            <Pressable
              onPress={() => onClose(() => setAppTheme(themeName === 'dark' ? 'light' : 'dark'))}
              hitSlop={10}
              style={({ pressed }) => [styles.close, pressed && styles.itemPressed]}
              accessibilityRole="button"
              accessibilityLabel={themeName === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              testID="drawer-theme"
            >
              {themeName === 'dark' ? <SunIcon color={DRAWER.text} size={22} /> : <MoonIcon color={DRAWER.text} size={22} />}
            </Pressable>
            <Pressable onPress={openProfile} style={styles.profileRow} accessibilityRole="button" accessibilityLabel="Open profile">
              <View style={[styles.avatarRing, isLibrarian && styles.logoRing]}>
                {isLibrarian ? <LibraryLogo library={library} size={56} /> : <Avatar uri={user?.avatar} name={user?.name} size={56} />}
              </View>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={2}>
                  {isLibrarian ? library.name : user?.name}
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
            <Pressable
              onPress={() => onClose(() => Linking.openURL(PRIVACY_URL))}
              accessibilityRole="link"
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              testID="drawer-privacy"
            >
              <ShieldCheckIcon color={DRAWER.text} size={21} strokeWidth={1.75} />
              <Text style={styles.itemText}>Privacy Policy</Text>
            </Pressable>
            <Pressable onPress={logout} accessibilityRole="button" style={({ pressed }) => [styles.item, pressed && styles.itemPressed]} testID="drawer-signout">
              <LogOutIcon color={colors.danger} size={21} strokeWidth={1.75} />
              <Text style={[styles.itemText, styles.signOut]}>Logout</Text>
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
  profile: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18, gap: 8, borderBottomWidth: 1, borderBottomColor: DRAWER.divider },
  close: { position: 'absolute', top: 12, right: 12, padding: 6, borderRadius: 18, zIndex: 1 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 28, marginBottom: 6 },
  avatarRing: { padding: 2, borderRadius: 32, borderWidth: 2, borderColor: colors.primary },
  logoRing: { borderRadius: 16 },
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
  version: { color: colors.faint, fontSize: 12, textAlign: 'center', marginTop: 12 },
  menuButton: { marginLeft: 8, marginRight: 4, padding: 6, borderRadius: 20 },
  menuPressed: { backgroundColor: colors.divider },
});
