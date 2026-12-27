import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useFetch } from '../../hooks/useFetch';
import { useDocuments } from '../../hooks/useDocuments';
import { useToast } from '../../context/ToastContext';
import { shareReceipt } from '../../lib/files';
import { colors } from '../../theme';
import { formatCurrency } from '../../lib/format';
import { FROM_LABELS, methodLabel, partyName, purposeLabel, transactionWhen } from '../../lib/transactions';
import { DownloadIcon, FileTextIcon, HistoryIcon, ReceiptIcon, Share2Icon } from '../../components/icons';
import { DirectionIcon, MethodTag } from '../../components/TransactionRow';
import { AppText, Avatar, Card, EmptyState, ListItem, Screen } from '../../components/ui';

const HEADER_GREEN = '#15803d';

function readTx(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function Detail({ label, value, right, selectable }) {
  if (!value) return null;
  return (
    <View style={styles.detail}>
      <View style={styles.flex}>
        <AppText variant="tiny">{label}</AppText>
        <AppText weight="500" color={colors.ink} selectable={selectable}>
          {value}
        </AppText>
      </View>
      {right || null}
    </View>
  );
}

function Action({ icon: Icon, label, onPress, primary }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
      <View style={[styles.actionIcon, primary && styles.actionPrimary]}>
        <Icon color={primary ? '#ffffff' : colors.primaryDark} size={22} />
      </View>
      <AppText variant="label" color={colors.ink} style={styles.actionText}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** One transaction in full, with the way to the whole history of the same student (or expense type). */
export default function Transaction() {
  const params = useLocalSearchParams();
  const navigation = useNavigation();
  const toast = useToast();
  const { openReceipt, saveReceipt } = useDocuments();
  const tx = useMemo(() => readTx(params.tx), [params.tx]);
  const isExpense = tx?.kind === 'expense';
  const { data: payment, refresh, refreshing } = useFetch(tx && !isExpense ? `/payments/${tx.ref}` : null);

  useEffect(() => {
    if (!tx) return;
    navigation.setOptions({
      headerStyle: { backgroundColor: HEADER_GREEN },
      headerTintColor: '#ffffff',
      headerTitle: () => (
        <View>
          <AppText style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2} accessibilityRole="header">
            Transaction successful
          </AppText>
          <AppText style={styles.when} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {transactionWhen(tx)}
          </AppText>
        </View>
      ),
    });
  }, [tx, navigation]);

  if (!tx) {
    return (
      <Screen>
        <EmptyState icon={ReceiptIcon} title="Transaction not found" message="Open it again from History." />
      </Screen>
    );
  }

  const refund = tx.kind === 'refund' ? payment?.refunds?.[tx.refundIndex] : null;
  const by = tx.kind === 'refund' ? refund?.refundedBy?.name : payment?.confirmedBy?.name;
  const plan = payment?.membership?.planSnapshot?.name;
  const purpose = purposeLabel(tx);
  const receiptOf = { _id: tx.ref, receiptNo: tx.receiptNo };
  const hasReceipt = !isExpense && Boolean(tx.receiptNo);

  const share = async () => {
    try {
      await shareReceipt(receiptOf);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const viewHistory = () =>
    router.push({ pathname: '/librarian/account-history', params: isExpense ? { category: tx.category } : { student: tx.student._id, name: tx.student.name } });

  return (
    <Screen onRefresh={isExpense ? undefined : refresh} refreshing={refreshing}>
      <Card>
        <AppText variant="subheading">{FROM_LABELS[tx.kind]}</AppText>
        <View style={styles.party}>
          {isExpense ? <DirectionIcon direction="out" size={46} /> : <Avatar uri={tx.student?.avatar} name={partyName(tx)} size={46} />}
          <View style={styles.flex}>
            <AppText variant="heading" numberOfLines={2}>
              {partyName(tx)}
            </AppText>
            {tx.student ? <AppText variant="small">{[tx.student.mobile && `+91 ${tx.student.mobile}`, tx.student.memberNo && `#${tx.student.memberNo}`].filter(Boolean).join(' · ')}</AppText> : null}
          </View>
          <AppText style={styles.amount} color={tx.direction === 'in' ? colors.successText : colors.dangerText}>
            {formatCurrency(tx.amount)}
          </AppText>
        </View>

        <View style={styles.block}>
          <View style={styles.blockTitle}>
            <FileTextIcon color={colors.ink} size={20} />
            <AppText variant="subheading">Transaction details</AppText>
          </View>
          <Detail
            label={tx.kind === 'payment' ? 'Received by' : tx.kind === 'refund' ? 'Refunded by' : 'Paid by'}
            value={methodLabel(tx.method) || (isExpense ? 'Not recorded' : '-')}
            right={<MethodTag method={tx.method} />}
          />
          {isExpense ? <Detail label="Note" value={tx.note} /> : <Detail label={tx.kind === 'refund' ? 'Refund for' : 'Payment for'} value={plan && plan !== purpose ? `${purpose} · ${plan}` : purpose} />}
          <Detail label="Date" value={transactionWhen(tx)} />
          <Detail label="UTR" value={tx.utr} selectable />
          <Detail label="Receipt no." value={tx.receiptNo} selectable />
          <Detail label="Reason" value={refund?.reason} />
          {tx.kind === 'payment' && payment?.refundedAmount > 0 ? <Detail label="Refunded later" value={formatCurrency(payment.refundedAmount)} /> : null}
          <Detail label={tx.kind === 'refund' ? 'Recorded by' : tx.utr ? 'Approved by' : 'Confirmed by'} value={by} />
        </View>

        {isExpense || tx.student || hasReceipt ? (
          <View style={[styles.block, styles.actions]}>
            {isExpense || tx.student ? <Action icon={HistoryIcon} label="View history" onPress={viewHistory} primary /> : null}
            {hasReceipt ? <Action icon={Share2Icon} label="Share receipt" onPress={share} /> : null}
          </View>
        ) : null}
      </Card>

      {hasReceipt ? (
        <Card flush>
          <ListItem icon={ReceiptIcon} title="View receipt" onPress={() => openReceipt(receiptOf)} />
          <ListItem icon={DownloadIcon} title="Download receipt" onPress={() => saveReceipt(receiptOf)} style={styles.divided} />
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  title: { color: '#ffffff', fontSize: 18, fontWeight: '600' },
  when: { color: '#ffffff', fontSize: 13 },
  party: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  amount: { fontSize: 20, fontWeight: '700' },
  block: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.divider },
  blockTitle: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 10, paddingVertical: 4 },
  actionText: { flexShrink: 1 },
  actionIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  actionPrimary: { backgroundColor: colors.primary },
  pressed: { backgroundColor: colors.divider },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
});
