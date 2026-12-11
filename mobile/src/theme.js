import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { reloadAppAsync } from 'expo';

/*
 * Light / Dark theme. Light is the default. Styles across the app are built once when their
 * screen file loads (StyleSheet.create), so the saved choice is read synchronously here, before
 * any screen loads, and changing it restarts the app (the user stays signed in).
 */
const THEME_KEY = 'slms_theme';

function readSavedTheme() {
  try {
    const value = Platform.OS === 'web' ? globalThis.localStorage?.getItem(THEME_KEY) : SecureStore.getItem(THEME_KEY);
    return value === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const themeName = readSavedTheme();
export const isDark = themeName === 'dark';

/** Saves the theme and restarts the app so every screen picks it up. */
export async function setAppTheme(next) {
  if (next === themeName) return;
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(THEME_KEY, next);
    else SecureStore.setItem(THEME_KEY, next);
  } catch {
    return;
  }
  try {
    await reloadAppAsync('Theme changed');
  } catch {
    if (Platform.OS === 'web') globalThis.location?.reload();
  }
}

// Design tokens shared by every screen. They match the web app (client/src/index.css).
const light = {
  primary: '#2563eb',
  primaryDark: '#1d4ed8',
  primarySoft: '#eff6ff',
  primarySoftPressed: '#dbeafe',
  primaryBorder: '#bfdbfe',
  ink: '#0f172a',
  text: '#334155',
  muted: '#64748b',
  faint: '#94a3b8',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  divider: '#f1f5f9',
  surface: '#ffffff',
  background: '#f8fafc',
  success: '#16a34a',
  successText: '#15803d',
  successSoft: '#f0fdf4',
  warning: '#f59e0b',
  warningText: '#b45309',
  warningSoft: '#fffbeb',
  danger: '#dc2626',
  dangerText: '#b91c1c',
  dangerSoft: '#fef2f2',
  violet: '#6d28d9',
  violetSoft: '#f5f3ff',
  overlay: 'rgba(15, 23, 42, 0.45)',
};

const dark = {
  primary: '#2563eb',
  primaryDark: '#60a5fa',
  primarySoft: 'rgba(59, 130, 246, 0.16)',
  primarySoftPressed: 'rgba(59, 130, 246, 0.28)',
  primaryBorder: 'rgba(59, 130, 246, 0.4)',
  ink: '#f1f5f9',
  text: '#cbd5e1',
  muted: '#94a3b8',
  faint: '#64748b',
  border: '#2c3546',
  borderStrong: '#3a4558',
  divider: '#222a39',
  surface: '#161b26',
  background: '#0d1117',
  success: '#16a34a',
  successText: '#86efac',
  successSoft: 'rgba(34, 197, 94, 0.14)',
  warning: '#f59e0b',
  warningText: '#fcd34d',
  warningSoft: 'rgba(245, 158, 11, 0.14)',
  danger: '#dc2626',
  dangerText: '#fca5a5',
  dangerSoft: 'rgba(239, 68, 68, 0.14)',
  violet: '#c4b5fd',
  violetSoft: 'rgba(139, 92, 246, 0.16)',
  overlay: 'rgba(0, 0, 0, 0.6)',
};

export const colors = isDark ? dark : light;

// Seat colours (same validated set as the web seat map).
export const seatColors = {
  occupied: '#2563eb',
  reserved: '#f59e0b',
  available: '#00b894',
  maintenance: '#6a4ce2',
};

// Chart tokens: one series colour, recessive grid and axis.
export const chart = isDark
  ? { series: '#3b82f6', grid: '#2c3546', axis: '#475569', ink: '#e2e8f0', muted: '#94a3b8' }
  : { series: '#2563eb', grid: '#e7e7e7', axis: '#c2c2c2', ink: '#191919', muted: '#666666' };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };
export const radius = { sm: 6, md: 10, lg: 14, xl: 18, pill: 999 };

export const font = {
  title: { fontSize: 22, fontWeight: '700', color: colors.ink },
  heading: { fontSize: 17, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, color: colors.text },
  small: { fontSize: 13, color: colors.muted },
  tiny: { fontSize: 12, color: colors.muted },
};

// Badge tones (text on tint) keep at least 4.5:1 contrast.
export const tones = isDark
  ? {
      gray: { fg: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.16)' },
      blue: { fg: '#93c5fd', bg: 'rgba(59, 130, 246, 0.16)' },
      green: { fg: '#86efac', bg: 'rgba(34, 197, 94, 0.14)' },
      amber: { fg: '#fcd34d', bg: 'rgba(245, 158, 11, 0.14)' },
      red: { fg: '#fca5a5', bg: 'rgba(239, 68, 68, 0.14)' },
      violet: { fg: '#c4b5fd', bg: 'rgba(139, 92, 246, 0.16)' },
    }
  : {
      gray: { fg: '#475569', bg: '#f1f5f9' },
      blue: { fg: '#1d4ed8', bg: '#eff6ff' },
      green: { fg: '#15803d', bg: '#f0fdf4' },
      amber: { fg: '#b45309', bg: '#fffbeb' },
      red: { fg: '#b91c1c', bg: '#fef2f2' },
      violet: { fg: '#6d28d9', bg: '#f5f3ff' },
    };

// Navigation header look for every stack.
export const headerTheme = {
  headerStyle: { backgroundColor: colors.surface },
  headerTintColor: colors.primary,
  headerTitleStyle: { color: colors.ink, fontWeight: '600' },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: 'minimal',
  contentStyle: { backgroundColor: colors.background },
};

/** Bottom tab look; the bar height includes the device's bottom safe area (home indicator). */
export function tabTheme(bottomInset = 0) {
  return {
    tabBarActiveTintColor: colors.primary,
    tabBarInactiveTintColor: colors.muted,
    // Fixed label line height so the label is never squeezed by the icon.
    tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontWeight: '600', flexShrink: 0 },
    tabBarStyle: {
      backgroundColor: colors.surface,
      borderTopColor: colors.border,
      height: 60 + bottomInset,
      paddingTop: 2,
      paddingBottom: bottomInset,
    },
    headerStyle: { backgroundColor: colors.surface },
    headerTitleStyle: { color: colors.ink, fontWeight: '600' },
    headerShadowVisible: false,
    sceneStyle: { backgroundColor: colors.background },
  };
}
