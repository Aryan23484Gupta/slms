import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { colors, radius } from '../theme';
import { EmptyState, ErrorState } from './ui';
import { KeyboardScrollContext, useKeyboardAwareScroll } from './ui/KeyboardAware';

/**
 * FlatList whose rows sit together in one rounded card, with pull-to-refresh and "load more".
 * `list` is the object returned by usePagedList.
 */
export function GroupedList({ list, renderRow, header, empty, keyExtractor = (item) => item._id, footer, inset = 16 }) {
  const kb = useKeyboardAwareScroll();
  return (
    <KeyboardScrollContext.Provider value={kb.context}>
    <FlatList
      ref={kb.scrollRef}
      onScroll={kb.onScroll}
      scrollEventThrottle={kb.scrollEventThrottle}
      data={list.items}
      keyExtractor={keyExtractor}
      renderItem={({ item, index }) => (
        <View style={[styles.wrap, index === 0 && styles.first, index === list.items.length - 1 && styles.last]}>
          {index > 0 ? <View style={[styles.separator, { marginLeft: inset }]} /> : null}
          {renderRow(item, index)}
        </View>
      )}
      ListHeaderComponent={header ? <View style={styles.header}>{header}</View> : null}
      ListEmptyComponent={
        list.error ? <ErrorState message={list.error} onRetry={list.retry} /> : list.loading ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : empty || <EmptyState title="Nothing here yet" />
      }
      ListFooterComponent={
        <>
          {list.loading && list.items.length ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
          {footer || null}
        </>
      }
      onEndReached={list.loadMore}
      onEndReachedThreshold={0.4}
      refreshing={Boolean(list.refreshing)}
      onRefresh={list.refresh}
      contentContainerStyle={[styles.content, kb.bottomSpace ? { paddingBottom: kb.bottomSpace + 32 } : null]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    />
    </KeyboardScrollContext.Provider>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  header: { gap: 12, marginBottom: 12 },
  wrap: { backgroundColor: colors.surface, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  first: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  separator: { height: 1, backgroundColor: colors.divider },
  spinner: { marginVertical: 24 },
});
