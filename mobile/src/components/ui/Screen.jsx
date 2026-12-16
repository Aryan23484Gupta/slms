import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { OfflineBanner } from '../OfflineBanner';
import { KeyboardScrollContext, useKeyboardAwareScroll } from './KeyboardAware';

/**
 * Scrollable page body with pull-to-refresh and keyboard handling.
 * `tabs` screens sit above the tab bar, so they need no extra bottom inset.
 * Every Screen keeps the focused text field above the keyboard (the old `keyboard` prop is no longer needed).
 */
export function Screen({ children, refreshing = false, onRefresh, tabs = false, contentStyle, style, scrollRef, testID }) {
  const insets = useSafeAreaInsets();
  const kb = useKeyboardAwareScroll({ forwardRef: scrollRef });
  return (
    <KeyboardScrollContext.Provider value={kb.context}>
      <ScrollView
        ref={kb.scrollRef}
        testID={testID}
        style={[styles.scroll, style]}
        contentContainerStyle={[styles.content, { paddingBottom: (tabs ? 0 : insets.bottom) + 24 }, contentStyle, kb.bottomSpace ? { paddingBottom: kb.bottomSpace + 24 } : null]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={kb.onScroll}
        scrollEventThrottle={kb.scrollEventThrottle}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
      >
        <OfflineBanner />
        {children}
      </ScrollView>
    </KeyboardScrollContext.Provider>
  );
}

/** Full-screen container for screens that manage their own layout (lists, camera). */
export function Page({ children, style }) {
  return <View style={[styles.page, style]}>{children}</View>;
}

export const listStyles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  separator: { height: 1, backgroundColor: colors.divider },
});

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 16 },
  page: { flex: 1, backgroundColor: colors.background },
});
