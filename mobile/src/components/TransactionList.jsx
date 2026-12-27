import { useMemo } from 'react';
import { ActivityIndicator, SectionList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors, radius } from '../theme';
import { groupTransactions } from '../lib/transactions';
import { ErrorState } from './ui';
import { TransactionRow } from './TransactionRow';

/** Opens the transaction page. The line itself goes along, so the page has something to show at once. */
const openTransaction = (tx) => router.push({ pathname: '/librarian/transaction', params: { tx: JSON.stringify(tx) } });

/** Transactions in rounded cards, one per day or month, with pull-to-refresh and "load more". */
export function TransactionList({ list, by = 'day', account = false, header, empty, renderHeading }) {
  const sections = useMemo(() => groupTransactions(list.items, by), [list.items, by]);
  return (
    <SectionList
      sections={sections}
      keyExtractor={(tx) => tx._id}
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section }) => <View style={styles.heading}>{renderHeading(section.key)}</View>}
      renderItem={({ item, index, section }) => (
        <View style={[styles.wrap, index === 0 && styles.first, index === section.data.length - 1 && styles.last]}>
          {index > 0 ? <View style={styles.separator} /> : null}
          <TransactionRow tx={item} account={account} onPress={() => openTransaction(item)} />
        </View>
      )}
      ListHeaderComponent={<View style={styles.header}>{header}</View>}
      ListEmptyComponent={list.error ? <ErrorState message={list.error} onRetry={list.retry} /> : list.loading ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : empty}
      ListFooterComponent={list.loading && list.items.length ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
      onEndReached={list.loadMore}
      onEndReachedThreshold={0.4}
      refreshing={Boolean(list.refreshing)}
      onRefresh={list.refresh}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  header: { gap: 12 },
  heading: { paddingTop: 16, paddingBottom: 8, paddingHorizontal: 2 },
  wrap: { backgroundColor: colors.surface, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  first: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  separator: { height: 1, backgroundColor: colors.divider, marginLeft: 68 },
  spinner: { marginVertical: 24 },
});
