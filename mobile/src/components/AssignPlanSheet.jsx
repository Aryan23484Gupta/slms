import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { durationLabel, formatCurrency } from '../lib/format';
import { AppText, Banner, Button, Segmented, SelectField, Sheet, TextField, Toggle } from './ui';
import { ShiftPicker } from './ShiftPicker';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];
const STATUSES = [
  { value: 'paid', label: 'Paid now' },
  { value: 'pending', label: 'Collect later' },
];

/**
 * Assign a first plan, or renew (the new plan starts the day after the current one ends).
 * Plan changes (upgrade/downgrade) use ChangePlanSheet. Fixed-seat plans can reserve a chosen seat.
 */
/** Plan choices: month options ("3 months · 10% off") with shifts, classic plans without. */
export function planOptions(plans, shiftsEnabled) {
  return (plans || [])
    .filter((p) => p.status === 'active' && (shiftsEnabled ? p.kind === 'duration' : p.kind !== 'duration'))
    .sort((a, b) => (a.months || 0) - (b.months || 0))
    .map((p) =>
      p.kind === 'duration'
        ? { value: p._id, label: `${p.name}${p.discountPercent ? ` · ${p.discountPercent}% off` : ''}`, hint: 'Priced from the shift', plan: p }
        : { value: p._id, label: `${p.name} · ${formatCurrency(p.price)}`, hint: `${durationLabel(p.durationDays)}${p.seatType === 'fixed' ? ' · fixed seat' : ''}`, plan: p },
    );
}

export function AssignPlanSheet({ visible, onClose, student, onDone }) {
  const toast = useToast();
  const renewing = ['active', 'upcoming'].includes(student?.membership?.status);
  const { data: plans } = useFetch(visible ? '/memberships/plans' : null);
  const shiftList = useFetch(visible ? '/shifts' : null);
  const activeShifts = (shiftList.data?.shifts || []).filter((x) => x.status === 'active');
  // With shifts the library sells "shift x months": the month options are the plans.
  const shiftsEnabled = activeShifts.length > 0;
  const options = useMemo(() => planOptions(plans, shiftsEnabled), [plans, shiftsEnabled]);
  const [planId, setPlanId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [status, setStatus] = useState('paid');
  const [reference, setReference] = useState('');
  const [seatId, setSeatId] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const plan = options.find((o) => String(o.value) === String(planId))?.plan;
  const [shiftChoice, setShiftChoice] = useState([]);
  // Renewals keep the current shift unless the librarian picks another one.
  const [pickShifts, setPickShifts] = useState(!renewing);
  const shiftIds = pickShifts ? shiftChoice.map((c) => c.shiftId).join(',') : '';
  const shiftQuote = useFetch(visible && planId && shiftIds ? '/shifts/quote' : null, { planId, shiftIds });
  useEffect(() => {
    if (shiftIds && shiftQuote.data) setAmount(String(shiftQuote.data.total));
    else if (!shiftIds && plan) setAmount(plan.kind === 'duration' ? '' : String(plan.price));
  }, [shiftIds, shiftQuote.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsSeat = plan?.seatType === 'fixed' && !renewing && !shiftIds;
  const seats = useFetch(visible && needsSeat ? '/seats' : null, { status: 'available' });
  const seatOptions = useMemo(
    () => [{ value: '', label: 'Pick automatically (first free seat)' }, ...(seats.data?.seats || []).map((s) => ({ value: s._id, label: s.number, hint: `${s.floor} / ${s.room}` }))],
    [seats.data],
  );

  useEffect(() => {
    if (!visible) return;
    const preferred = options.find((o) => String(o.value) === String(student?.membership?.plan)) || options[0];
    setPlanId(preferred?.value || '');
    setAmount(preferred && preferred.plan.kind !== 'duration' ? String(preferred.plan.price) : '');
    setMethod('cash');
    setStatus('paid');
    setReference('');
    setSeatId('');
    setErrors({});
    setShiftChoice([]);
    setPickShifts(!renewing);
  }, [visible, options, student?.membership?.plan]); // eslint-disable-line react-hooks/exhaustive-deps

  const choosePlan = (value, option) => {
    setPlanId(value);
    if (option.plan.kind !== 'duration') setAmount(String(option.plan.price));
  };

  const submit = async () => {
    if (!planId) {
      setErrors({ planId: 'Choose a plan' });
      return;
    }
    if (shiftsEnabled && pickShifts && !shiftChoice.length) {
      toast.error('Choose a shift');
      return;
    }
    setBusy(true);
    try {
      const body = { studentId: student._id, planId, amount: Number(amount || 0), paymentMethod: method, paymentStatus: status, ...(reference.trim() ? { paymentReference: reference.trim() } : {}), ...(needsSeat && seatId ? { seatId } : {}), ...(pickShifts && shiftChoice.length ? { shifts: shiftChoice } : {}) };
      const { data } = await api.post(renewing ? '/memberships/renew' : '/memberships/assign', body);
      toast.success(data.message || (renewing ? 'Renewal booked' : 'Plan assigned'));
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
      visible={visible}
      onClose={onClose}
      title={renewing ? 'Renew membership' : 'Assign a plan'}
      subtitle={student?.name}
      footer={
        <Button onPress={submit} loading={busy} disabled={!options.length || (shiftsEnabled && pickShifts && !shiftChoice.length)}>
          {renewing ? 'Book renewal' : 'Assign plan'}
        </Button>
      }
    >
      {renewing ? <Banner tone="info" message="The new plan starts the day after the current plan ends." /> : null}
      {plans && shiftList.data && !options.length ? <Banner tone="warning" message={shiftsEnabled ? 'Turn on at least one membership duration under More → Shift management.' : 'Create a shift with its monthly price under More → Shift management first.'} /> : null}
      <SelectField label={shiftsEnabled ? 'How many months?' : 'Plan'} value={planId} options={options} onChange={choosePlan} error={errors.planId} placeholder={shiftsEnabled ? 'Choose months' : 'Choose a plan'} loading={!plans} />
      {activeShifts.length ? (
        <View style={styles.group}>
          {renewing ? <Toggle label="Choose a different shift" description="Otherwise the renewal keeps the current shift and seat." value={pickShifts} onValueChange={(v) => { setPickShifts(v); setShiftChoice([]); }} /> : null}
          {pickShifts ? (
            <>
              <ShiftPicker shifts={activeShifts} allowMultiple={shiftList.data?.settings?.allowMultipleShifts} value={shiftChoice} onChange={setShiftChoice} priceKey="price" seatUrl={(id) => `/shifts/${id}/seats`} seatParams={planId ? { planId } : undefined} />
              <AppText variant="tiny">
                Shift prices are per month and multiply by the months chosen{plan?.discountPercent ? `, less ${plan.discountPercent}%` : ''}.{shiftIds && shiftQuote.data ? ` Total: ${formatCurrency(shiftQuote.data.total)}.` : ''}
              </AppText>
            </>
          ) : null}
        </View>
      ) : null}
      {needsSeat ? <SelectField label="Reserve seat" value={seatId} options={seatOptions} onChange={setSeatId} searchable loading={seats.loading && !seats.data} error={errors.seatId} hint="Fixed-seat plans reserve one seat for the whole membership." /> : null}
      <TextField label="Amount (₹)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.amount} />
      <View style={styles.group}>
        <AppText variant="label">Payment</AppText>
        <Segmented options={STATUSES} value={status} onChange={setStatus} />
        <Segmented options={METHODS} value={method} onChange={setMethod} />
      </View>
      {method === 'upi' && status === 'paid' ? <TextField label="UPI reference (optional)" value={reference} onChangeText={setReference} autoCapitalize="characters" error={errors.paymentReference} /> : null}
      {status === 'pending' ? <AppText variant="small">The plan waits for the payment and starts on the day you confirm it under Payments (or after the current plan ends).</AppText> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
});
