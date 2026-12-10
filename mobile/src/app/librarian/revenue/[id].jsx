import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { shareReceipt } from '../../../lib/files';
import { formatCurrency } from '../../../lib/format';
import { colors } from '../../../theme';
import { PaymentRow, hasReceipt } from '../../../components/PaymentRow';
import { AppText, Avatar, Button, Card, EmptyState, ErrorState, Loading, Screen } from '../../../components/ui';

/** Every payment of one student, with the total received from them. */
export default function StudentRevenue() {
  const { id, name } = useLocalSearchParams();
  const navigation = useNavigation();
  const toast = useToast();
  const { data, error, loading, refresh, refreshing } = useFetch(id ? `/reports/revenue/students/${id}` : null);
  const st = data?.student;
  const sum = data?.summary;

  useEffect(() => {
    const title = st?.name || name;
    if (title) navigation.setOptions({ title });
  }, [st?.name, name, navigation]);

  const openReceipt = async (p) => {
    if (!hasReceipt(p)) return;
    try {
      await shareReceipt(p);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {error && !data ? <ErrorState message={error} onRetry={refresh} /> : null}
      <Card>
        <View style={styles.head}>
          <Avatar uri={st?.avatar} name={st?.name || name} size={48} />
          <View style={styles.flex}>
            <AppText variant="heading" numberOfLines={1}>
              {st?.name || name || 'Student'}
            </AppText>
            <AppText variant="small">
              {st ? `#${st.memberNo ?? '-'}${st.mobile ? ` · ${st.mobile}` : ''}` : ' '}
            </AppText>
          </View>
          {st ? (
            <Button size="sm" variant="ghost" onPress={() => router.push(`/librarian/student/${st._id}`)}>
              Profile
            </Button>
          ) : null}
        </View>
        <View style={styles.totals}>
          <View style={styles.flex}>
            <AppText variant="small">Total received</AppText>
            <AppText variant="heading" color={colors.successText}>
              {sum ? formatCurrency(sum.total) : '-'}
            </AppText>
          </View>
          <View style={styles.flex}>
            <AppText variant="small">Paid payments</AppText>
            <AppText variant="heading">{sum ? String(sum.received) : '-'}</AppText>
          </View>
          <View style={styles.flex}>
            <AppText variant="small">Refunded</AppText>
            <AppText variant="heading">{sum ? formatCurrency(sum.refunds) : '-'}</AppText>
          </View>
        </View>
      </Card>
      <Card title="All payments" flush>
        {loading && !data ? (
          <Loading style={styles.loading} />
        ) : data?.payments?.length ? (
          data.payments.map((p, i) => (
            <View key={p._id} style={i > 0 ? styles.divided : undefined}>
              <PaymentRow payment={p} onPress={hasReceipt(p) ? () => openReceipt(p) : undefined} />
            </View>
          ))
        ) : (
          <EmptyState title="No payments for this student" style={styles.compact} />
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  totals: { flexDirection: 'row', gap: 8, marginTop: 16 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  loading: { height: 120 },
  compact: { paddingVertical: 16 },
});
