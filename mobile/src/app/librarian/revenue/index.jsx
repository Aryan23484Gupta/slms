import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useFetch } from '../../../hooks/useFetch';
import { formatCurrency, formatDate } from '../../../lib/format';
import { colors } from '../../../theme';
import { SearchIcon, UsersIcon, WalletIcon } from '../../../components/icons';
import { AppText, Avatar, Card, EmptyState, ErrorState, ListItem, Loading, Screen, Stat, StatGrid, TextField } from '../../../components/ui';

/** Total revenue broken down by student. Tapping a student opens all their payments. */
export default function RevenueByStudent() {
  const { data, error, loading, refresh, refreshing } = useFetch('/reports/revenue/students', null, { refetchOnFocus: true });
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    const items = data?.items || [];
    if (!term) return items;
    return items.filter((r) => r.student?.name?.toLowerCase().includes(term) || String(r.student?.memberNo ?? '').includes(term) || r.student?.mobile?.includes(term));
  }, [data, query]);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} keyboard>
      {error && !data ? <ErrorState message={error} onRetry={refresh} /> : null}
      <StatGrid>
        <Stat label="Total revenue" icon={WalletIcon} tone="green" value={data ? formatCurrency(data.total) : '-'} hint="All time, after refunds" />
        <Stat label="Paying students" icon={UsersIcon} tone="blue" value={data ? String(data.students) : '-'} />
      </StatGrid>
      <TextField value={query} onChangeText={setQuery} placeholder="Search name, member no. or mobile" icon={SearchIcon} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel="Search students" />
      <Card title="Students" subtitle="Total received from each student" flush>
        {loading && !data ? (
          <Loading style={styles.loading} />
        ) : rows.length ? (
          rows.map((r, i) => (
            <ListItem
              key={String(r.student?._id)}
              style={i > 0 ? styles.divided : undefined}
              onPress={() => router.push({ pathname: '/librarian/revenue/[id]', params: { id: String(r.student._id), name: r.student?.name || '' } })}
              accessibilityLabel={`${r.student?.name}, ${formatCurrency(r.total)} received`}
              title={
                <View style={styles.titleRow}>
                  <Avatar uri={r.student?.avatar} name={r.student?.name} size={32} />
                  <View style={styles.flex}>
                    <AppText variant="subheading" numberOfLines={1}>
                      {r.student?.name || 'Student'}
                    </AppText>
                    <AppText variant="small" numberOfLines={1}>
                      {r.payments} payment{r.payments === 1 ? '' : 's'}
                      {r.lastPaidAt ? ` · last ${formatDate(r.lastPaidAt)}` : ''}
                    </AppText>
                  </View>
                </View>
              }
              right={
                <AppText variant="subheading" color={colors.ink}>
                  {formatCurrency(r.total)}
                </AppText>
              }
            />
          ))
        ) : (
          <EmptyState title={query ? 'No matching students' : 'No payments received yet'} style={styles.compact} />
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  loading: { height: 120 },
  compact: { paddingVertical: 16 },
});
