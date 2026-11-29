// Design tokens shared by every screen. They match the web app (client/src/index.css).
export const colors = {
  primary: '#2563eb',
  primaryDark: '#1d4ed8',
  primarySoft: '#eff6ff',
  ink: '#0f172a',
  text: '#334155',
  muted: '#64748b',
  faint: '#94a3b8',
  border: '#e2e8f0',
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

// Seat colours (same validated set as the web seat map).
export const seatColors = {
  occupied: '#2563eb',
  reserved: '#f59e0b',
  available: '#00b894',
  maintenance: '#6a4ce2',
};

// Chart tokens: one series colour, recessive grid and axis.
export const chart = {
  series: '#2563eb',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  ink: '#191919',
  muted: '#666666',
};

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
export const tones = {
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
