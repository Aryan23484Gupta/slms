import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { usePagedList } from '../../hooks/useFetch';
import { colors } from '../../theme';
import { formatCurrency, plural } from '../../lib/format';
import { categoryLabel, monthTitle } from '../../lib/transactions';
import { HistoryIcon } from '../../components/icons';
import { DirectionIcon, InOutTotals } from '../../components/TransactionRow';
import { TransactionList } from '../../components/TransactionList';
import { AppText, Avatar, Button, Card, EmptyState, Page } from '../../components/ui';

/** "View history": every transaction of one student, or every expense of one category, by month. */
export default function AccountHistory() {
  const { student, category, name } = useLocalSearchParams();
  const params = useMemo(() => (category ? { category } : { student }), [student, category]);
  const list = usePagedList('/payments/history', params, { limit: 50, enabled: Boolean(student || category) });
  const summary = list.extra?.summary;
  const months = useMemo(() => new Map((list.extra?.months || []).map((m) => [m.month, m])), [list.extra]);
  const st = list.items[0]?.student;
  const title = category ? categoryLabel(category) : st?.name || name || 'Student';
  const count = summary ? plural(summary.count, 'transaction') : ' ';

  const heading = (key) => {
    const m = months.get(key);
    const net = m ? m.received - m.paidOut : 0;
    return (
      <View style={styles.month}>
        <AppText variant="label" style={styles.monthName}>
          {monthTitle(key, 'short')}
        </AppText>
        {m ? (
          <AppText variant="label" color={net < 0 ? colors.dangerText : colors.successText}>
            {net < 0 ? '-' : '+'} {formatCurrency(Math.abs(net))}
          </AppText>
        ) : null}
      </View>
    );
  };

  return (
    <Page>
      <TransactionList
        list={list}
        by="month"
        account
        renderHeading={heading}
        header={
          <Card>
            <View style={styles.head}>
              {category ? <DirectionIcon direction="out" size={46} /> : <Avatar uri={st?.avatar} name={title} size={46} />}
              <View style={styles.flex}>
                <AppText variant="heading" numberOfLines={1}>
                  {title}
                </AppText>
                <AppText variant="small">{st?.memberNo ? `#${st.memberNo} · ${count}` : count}</AppText>
              </View>
              {student ? (
                <Button size="sm" variant="ghost" onPress={() => router.push(`/librarian/student/${student}`)}>
                  Profile
                </Button>
              ) : null}
            </View>
            <View style={styles.totals}>
              {category ? (
                <>
                  <AppText variant="tiny">Total paid</AppText>
                  <AppText variant="heading" weight="700">
                    {summary ? formatCurrency(summary.paidOut) : '-'}
                  </AppText>
                </>
              ) : (
                <InOutTotals received={summary?.received} paidOut={summary?.paidOut} outLabel="Refunded" />
              )}
            </View>
          </Card>
        }
        empty={<EmptyState icon={HistoryIcon} title="No transactions yet" />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  totals: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.divider },
  month: { flexDirection: 'row', justifyContent: 'space-between' },
  monthName: { textTransform: 'uppercase', letterSpacing: 1 },
});
