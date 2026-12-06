import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { durationLabel, formatCurrency, formatDate } from '../lib/format';
import { colors, radius } from '../theme';
import { planOptions } from './AssignPlanSheet';
import { AppText, Banner, Button, KeyValue, Loading, Segmented, SelectField, Sheet, TextField } from './ui';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];
const STATUSES = [
  { value: 'paid', label: 'Paid now' },
  { value: 'pending', label: 'Collect later' },
];

/** Old vs new plan, price difference, credit for unused days and the amount payable. */
export function PlanChangeQuote({ quote }) {
  if (!quote) return null;
  const { current, next } = quote;
  return (
    <View style={styles.quote}>
      <AppText variant="subheading">
        {quote.type === 'upgrade' ? 'Upgrade' : 'Downgrade'} · {quote.policy === 'prorated' ? 'credit for unused days' : 'full price, no credit'}
      </AppText>
      <KeyValue
        items={[
          { label: 'Current plan', value: `${current.planName} · ${formatCurrency(current.price)} · ${durationLabel(current.durationDays)}` },
          { label: 'Current period', value: `${formatDate(current.startDate)} - ${formatDate(current.endDate)}` },
          { label: 'New plan', value: `${next.planName} · ${formatCurrency(next.price)} · ${durationLabel(next.durationDays)}` },
          { label: 'New period', value: `${formatDate(next.startDate)} - ${formatDate(next.endDate)}` },
          { label: 'Price difference', value: `${quote.priceDifference >= 0 ? '+' : '-'}${formatCurrency(Math.abs(quote.priceDifference))}` },
          { label: `Credit (${current.remainingDays} unused days)`, value: `-${formatCurrency(quote.credit)}` },
          { label: 'Amount payable', value: <AppText variant="heading">{formatCurrency(quote.payable)}</AppText> },
        ]}
      />
      {quote.excessCredit > 0 ? <AppText variant="tiny">The credit exceeds the new price by {formatCurrency(quote.excessCredit)}. Record a refund separately if you return it.</AppText> : null}
    </View>
  );
}

/** Upgrade / downgrade: preview from the server, then an explicit confirmation step. */
export function ChangePlanSheet({ visible, onClose, student, onDone }) {
  const toast = useToast();
  const { data: plans } = useFetch(visible ? '/memberships/plans' : null);
  const shiftList = useFetch(visible ? '/shifts' : null);
  const shiftsEnabled = (shiftList.data?.shifts || []).some((x) => x.status === 'active');
  // With shifts, changing the plan means changing the number of months (the shift stays).
  const options = useMemo(() => planOptions(plans, shiftsEnabled).filter((o) => String(o.value) !== String(student?.membership?.plan)), [plans, shiftsEnabled, student?.membership?.plan]);
  const [planId, setPlanId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [status, setStatus] = useState('paid');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const preview = useFetch(visible && planId ? '/memberships/change-plan/preview' : null, { studentId: student?._id, planId });
  const quote = preview.data && String(preview.data.next?.planId) === String(planId) && !preview.error ? preview.data : null;

  useEffect(() => {
    if (!visible) return;
    setPlanId('');
    setAmount('');
    setMethod('cash');
    setStatus('paid');
    setReason('');
    setConfirming(false);
    setErrors({});
  }, [visible]);

  useEffect(() => {
    if (quote) setAmount(String(quote.payable));
  }, [quote?.next?.planId, quote?.payable]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      const body = { studentId: student._id, planId, amount: Number(amount || 0), paymentMethod: method, paymentStatus: status, ...(reason.trim() ? { reason: reason.trim() } : {}) };
      const { data } = await api.post('/memberships/change-plan', body);
      toast.success(data.message);
      if (data.data?.warning) toast.info(data.data.warning);
      onDone?.();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      setConfirming(false);
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={confirming ? 'Confirm plan change' : 'Change plan'}
      subtitle={student?.name}
      footer={
        <View style={styles.footer}>
          {confirming ? (
            <Button variant="secondary" onPress={() => setConfirming(false)} disabled={busy} style={styles.flex}>
              Back
            </Button>
          ) : null}
          <Button onPress={submit} loading={busy} disabled={!quote} style={styles.flex}>
            {confirming ? 'Confirm change' : 'Review change'}
          </Button>
        </View>
      }
    >
      {confirming && quote ? (
        <>
          <PlanChangeQuote quote={quote} />
          <Banner
            tone="info"
            message={`${formatCurrency(Number(amount || 0))} will be recorded as ${status === 'paid' ? 'paid' : 'pending'} by ${method.toUpperCase()}. The old plan is closed (kept in history) and the student is notified.${reason.trim() ? ` Reason: ${reason.trim()}` : ''}`}
          />
        </>
      ) : (
        <>
          <Banner tone="info" message="The current plan ends today and the new plan starts now. The amount follows your plan-change policy; you can edit it." />
          <SelectField label={shiftsEnabled ? 'New number of months' : 'New plan'} value={planId} options={options} onChange={(v) => setPlanId(v)} placeholder="Choose a plan" loading={!plans} error={errors.planId} />
          {planId && preview.loading ? <Loading label="Calculating the difference" /> : null}
          {planId && preview.error ? <Banner tone="danger" message={preview.error} /> : null}
          <PlanChangeQuote quote={quote} />
          {quote ? (
            <>
              <TextField label="Amount to charge (₹)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.amount} />
              <View style={styles.group}>
                <AppText variant="label">Payment</AppText>
                <Segmented options={STATUSES} value={status} onChange={setStatus} />
                <Segmented options={METHODS} value={method} onChange={setMethod} />
              </View>
              <TextField label="Reason (optional, shared with the student)" value={reason} onChangeText={setReason} maxLength={300} error={errors.reason} />
            </>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: 10 },
  group: { gap: 8 },
  quote: { gap: 8, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
});
