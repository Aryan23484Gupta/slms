import { Pressable, StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { capitalize, formatCurrency, formatDate, paymentDisplayStatus } from '../lib/format';
import { ReceiptIcon } from './icons';
import { AppText, StatusBadge } from './ui';

const RECEIPT_STATUSES = ['paid', 'partially_refunded', 'refunded'];
export const hasReceipt = (p) => RECEIPT_STATUSES.includes(p.status) && Boolean(p.receiptNo);

/** A payment line. Paid payments open their PDF receipt when tapped. */
export function PaymentRow({ payment: p, onPress, showStudent = false, right }) {
  const title = p.description || capitalize(p.purpose || 'payment');
  const when = p.paidAt || p.createdAt;
  const content = (
    <>
      <View style={styles.flex}>
        {showStudent && p.student ? (
          <AppText variant="subheading" numberOfLines={1}>
            {p.student.name}
            {p.student.memberNo ? <AppText variant="small"> · #{p.student.memberNo}</AppText> : null}
          </AppText>
        ) : null}
        <AppText variant={showStudent ? 'small' : 'subheading'} color={showStudent ? colors.text : colors.ink} numberOfLines={2}>
          {title}
        </AppText>
        <AppText variant="small">
          {formatDate(when)} · {String(p.method || '').toUpperCase()}
          {p.receiptNo ? ` · ${p.receiptNo}` : ''}
        </AppText>
        {p.utr ? <AppText variant="tiny">UTR {p.utr}</AppText> : null}
        {p.verification?.status === 'rejected' && p.verification.rejectionReason ? (
          <AppText variant="tiny" color={colors.dangerText}>
            Rejected: {p.verification.rejectionReason}
          </AppText>
        ) : null}
        {p.refundedAmount > 0 ? <AppText variant="tiny" color={colors.violet}>Refunded {formatCurrency(p.refundedAmount)}</AppText> : null}
      </View>
      <View style={styles.right}>
        <AppText variant="subheading">{formatCurrency(p.amount)}</AppText>
        <StatusBadge status={paymentDisplayStatus(p)} />
        {right || null}
      </View>
      {onPress && hasReceipt(p) ? <ReceiptIcon color={colors.faint} size={18} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={hasReceipt(p) ? 'Opens the receipt' : undefined} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  right: { alignItems: 'flex-end', gap: 6 },
});
