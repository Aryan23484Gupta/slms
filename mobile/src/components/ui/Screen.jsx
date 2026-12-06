import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { OfflineBanner } from '../OfflineBanner';

/**
 * Scrollable page body with pull-to-refresh and keyboard handling.
 * `tabs` screens sit above the tab bar, so they need no extra bottom inset.
 */
export function Screen({ children, refreshing = false, onRefresh, tabs = false, keyboard = false, contentStyle, style, scrollRef, testID }) {
  const insets = useSafeAreaInsets();
  const body = (
    <ScrollView
      ref={scrollRef}
      testID={testID}
      style={[styles.scroll, style]}
      contentContainerStyle={[styles.content, { paddingBottom: (tabs ? 0 : insets.bottom) + 24 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
    >
      <OfflineBanner />
      {children}
    </ScrollView>
  );
  if (!keyboard) return body;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}>
      {body}
    </KeyboardAvoidingView>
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
  flex: { flex: 1 },
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 16 },
  page: { flex: 1, backgroundColor: colors.background },
});
