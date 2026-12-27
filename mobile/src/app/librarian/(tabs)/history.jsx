import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useDebounce, usePagedList } from '../../../hooks/useFetch';
import { todayKey } from '../../../lib/format';
import { dayTitle, monthTitle, shiftMonth } from '../../../lib/transactions';
import { ChevronLeftIcon, ChevronRightIcon, HistoryIcon, SearchIcon } from '../../../components/icons';
import { InOutTotals } from '../../../components/TransactionRow';
import { TransactionList } from '../../../components/TransactionList';
import { AppText, Card, Chips, EmptyState, IconButton, Page, TextField } from '../../../components/ui';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'in', label: 'Received', params: { direction: 'in' } },
  { value: 'out', label: 'Paid out', params: { direction: 'out' } },
  { value: 'upi', label: 'UPI', params: { method: 'upi' } },
  { value: 'cash', label: 'Cash', params: { method: 'cash' } },
];
const RELOAD_AFTER_MS = 20_000;
const thisMonth = () => todayKey().slice(0, 7);

/** Every payment received, refund and expense of the month, newest first. */
export default function History() {
  const navigation = useNavigation();
  const [month, setMonth] = useState(thisMonth);
  const [filter, setFilter] = useState('all');
  const [text, setText] = useState('');
  const search = useDebounce(text.trim());
  const params = useMemo(() => ({ month, search: search || undefined, ...FILTERS.find((f) => f.value === filter)?.params }), [month, search, filter]);
  const list = usePagedList('/payments/history', params, { limit: 30 });
  const summary = list.extra?.summary;

  useEffect(() => {
    navigation.setOptions({ headerTitle: 'History' });
  }, [navigation]);

  // The tab stays open in the background: bring in new payments when the librarian comes back to it.
  const refresh = useRef(list.refresh);
  refresh.current = list.refresh;
  const seenAt = useRef(0);
  useFocusEffect(
    useCallback(() => {
      if (seenAt.current && Date.now() - seenAt.current > RELOAD_AFTER_MS) refresh.current();
      return () => {
        seenAt.current = Date.now();
      };
    }, []),
  );

  const narrowed = Boolean(search) || filter !== 'all';
  return (
    <Page>
      <TransactionList
        list={list}
        renderHeading={(key) => <AppText variant="label">{dayTitle(key)}</AppText>}
        header={
          <>
            <TextField value={text} onChangeText={setText} placeholder="Search name, UTR or receipt no." icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search transactions" />
            <Chips options={FILTERS} value={filter} onChange={setFilter} />
            <Card contentStyle={styles.card}>
              <View style={styles.monthRow}>
                <IconButton icon={ChevronLeftIcon} onPress={() => setMonth((m) => shiftMonth(m, -1))} accessibilityLabel="Previous month" />
                <AppText variant="subheading" align="center" style={styles.flex}>
                  {monthTitle(month)}
                </AppText>
                <IconButton icon={ChevronRightIcon} onPress={() => setMonth((m) => shiftMonth(m, 1))} disabled={month >= thisMonth()} accessibilityLabel="Next month" />
              </View>
              <InOutTotals received={summary?.received} paidOut={summary?.paidOut} />
            </Card>
          </>
        }
        empty={
          <EmptyState
            icon={HistoryIcon}
            title={narrowed ? 'Nothing matches' : `No transactions in ${monthTitle(month)}`}
            message={narrowed ? 'Try another name, filter or month.' : 'Payments, refunds and expenses appear here.'}
          />
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { paddingTop: 4, paddingBottom: 14 },
  monthRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -8 },
});
