import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { formatCurrency, formatDate } from '../lib/format';
import { colors, radius } from '../theme';
import { AppText, Banner, Button, Loading, Segmented, Sheet, TextField } from './ui';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];
const STATUSES = [
  { value: 'paid', label: 'Paid now' },
  { value: 'pending', label: 'Collect later' },
];

function Option({ selected, disabled, title, text, onPress }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} style={[styles.option, selected && styles.optionOn, disabled && styles.disabled]}>
      <AppText variant="subheading">{title}</AppText>
      <AppText variant="small">{text}</AppText>
    </Pressable>
  );
}

/** Bring back a cancelled or expired membership: resume the paid period, or start a new one. */
export function ReactivateSheet({ membership, onClose, onDone }) {
  const toast = useToast();
  const { data: o, loading, error } = useFetch(membership ? `/memberships/${membership._id}/reactivation` : null);
  const [mode, setMode] = useState('resume');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [status, setStatus] = useState('paid');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!o) return;
    setMode(o.canResume ? 'resume' : 'renew');
    setAmount(o.plan ? String(o.plan.price) : '');
    setMethod('cash');
    setStatus('paid');
    setReason('');
    setErrors({});
  }, [o]);

  const submit = async () => {
    setBusy(true);
    try {
      const body = { mode, ...(reason.trim() ? { reason: reason.trim() } : {}) };
      if (mode === 'renew') Object.assign(body, { amount: Number(amount || 0), paymentMethod: method, paymentStatus: status });
      const { data } = await api.post(`/memberships/${membership._id}/reactivate`, body);
      toast.success(data.message);
      onDone?.();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={Boolean(membership)}
      onClose={onClose}
      title="Reactivate membership"
      subtitle={membership ? `${membership.planSnapshot?.name} · ${membership.status}` : ''}
      footer={
        <Button onPress={submit} loading={busy} disabled={!o?.eligible || (mode === 'renew' && amount === '')}>
          {mode === 'resume' ? 'Resume membership' : 'Start new period'}
        </Button>
      }
    >
      {loading && !o ? <Loading /> : null}
      {error ? <Banner tone="danger" message={error} /> : null}
      {o && !o.eligible ? <Banner tone="warning" message={o.reason} /> : null}
      {o?.eligible ? (
        <>
          <Option selected={mode === 'resume'} disabled={!o.canResume} title="Resume the original period" text={o.canResume ? `Valid again till ${formatDate(membership.endDate)}. No new payment.` : o.resumeBlocked || 'Not available'} onPress={() => setMode('resume')} />
          <Option selected={mode === 'renew'} disabled={!o.canRenew} title="Start a new period" text={o.plan ? `${o.plan.name} · ${formatCurrency(o.plan.price)} · starts today` : 'The plan is no longer available'} onPress={() => setMode('renew')} />
          {mode === 'renew' ? (
            <>
              <TextField label="Amount (₹)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.amount} />
              <View style={styles.group}>
                <Segmented options={STATUSES} value={status} onChange={setStatus} />
                <Segmented options={METHODS} value={method} onChange={setMethod} />
              </View>
            </>
          ) : null}
          <TextField label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={300} error={errors.reason} />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  option: { gap: 2, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabled: { opacity: 0.55 },
});
