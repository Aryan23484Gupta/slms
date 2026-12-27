import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, tones } from '../theme';
import { formatCurrency, formatDayKey, formatTime } from '../lib/format';
import { FROM_LABELS, methodLabel, partyName, purposeLabel, transactionDay } from '../lib/transactions';
import { ArrowDownLeftIcon, ArrowUpRightIcon, BanknoteIcon, CreditCardIcon, SmartphoneIcon } from './icons';
import { AppText } from './ui';

/** Green arrow coming in for money received, red arrow going out for money paid. */
export function DirectionIcon({ direction, size = 42 }) {
  const incoming = direction === 'in';
  const tone = incoming ? tones.green : tones.red;
  const Icon = incoming ? ArrowDownLeftIcon : ArrowUpRightIcon;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: tone.bg }]}>
      <Icon color={tone.fg} size={Math.round(size * 0.5)} />
    </View>
  );
}

const METHOD_STYLE = { upi: [tones.violet, SmartphoneIcon], cash: [tones.amber, BanknoteIcon], online: [tones.blue, CreditCardIcon] };

export function MethodTag({ method }) {
  const label = methodLabel(method);
  if (!label) return null;
  const [tone, Icon] = METHOD_STYLE[method];
  return (
    <View style={[styles.tag, { backgroundColor: tone.bg }]}>
      <Icon color={tone.fg} size={13} />
      <AppText style={[styles.tagText, { color: tone.fg }]}>{label}</AppText>
    </View>
  );
}

export const signedAmount = (tx) => `${tx.direction === 'in' ? '+' : '-'} ${formatCurrency(tx.amount)}`;

/**
 * One line of the History list. `account` is for one student's (or one expense category's) own
 * history: the name is the same on every line there, so it shows what the money was for instead.
 */
export function TransactionRow({ tx, account = false, onPress }) {
  const purpose = purposeLabel(tx);
  const top = !account ? FROM_LABELS[tx.kind] : tx.kind === 'payment' ? 'Received for' : tx.kind === 'refund' ? 'Refund for' : 'Paid for';
  const title = account && tx.kind !== 'expense' ? purpose : partyName(tx);
  const day = account ? formatDayKey(transactionDay(tx), { day: '2-digit', month: 'short' }) : null;
  const time = tx.kind === 'expense' ? null : formatTime(tx.at);
  const detail = [account && tx.kind !== 'expense' ? null : purpose, day, time].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${top} ${title}, ${formatCurrency(tx.amount)} ${tx.direction === 'in' ? 'received' : 'paid out'}${tx.method ? ` by ${methodLabel(tx.method)}` : ''}, ${detail}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <DirectionIcon direction={tx.direction} />
      <View style={styles.flex}>
        <AppText variant="tiny">{top}</AppText>
        <AppText variant="subheading" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="tiny" numberOfLines={1}>
          {detail}
        </AppText>
      </View>
      <View style={styles.right}>
        <AppText variant="subheading" weight="700" color={tx.direction === 'in' ? colors.successText : colors.dangerText}>
          {signedAmount(tx)}
        </AppText>
        <MethodTag method={tx.method} />
      </View>
    </Pressable>
  );
}

/** Received and paid-out totals side by side. */
export function InOutTotals({ received, paidOut, outLabel = 'Paid out' }) {
  return (
    <View style={styles.totals}>
      {[
        ['in', 'Received', received],
        ['out', outLabel, paidOut],
      ].map(([direction, label, value]) => (
        <View key={direction} style={styles.total}>
          <DirectionIcon direction={direction} size={32} />
          <View style={styles.flex}>
            <AppText variant="tiny">{label}</AppText>
            <AppText variant="heading" weight="700" numberOfLines={1} adjustsFontSizeToFit>
              {value == null ? '-' : formatCurrency(value)}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 1 },
  circle: { alignItems: 'center', justifyContent: 'center' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.sm },
  tagText: { fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  right: { alignItems: 'flex-end', gap: 4 },
  totals: { flexDirection: 'row', gap: 12 },
  total: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
});
