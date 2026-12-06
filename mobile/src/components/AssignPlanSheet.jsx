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
export function AssignPlanSheet({ visible, onClose, student, onDone }) {
  const toast = useToast();
  const renewing = ['active', 'upcoming'].includes(student?.membership?.status);
  const { data: plans } = useFetch(visible ? '/memberships/plans' : null);
  const options = useMemo(
    () =>
      (plans || [])
        .filter((p) => p.status === 'active')
        .map((p) => ({ value: p._id, label: `${p.name} · ${formatCurrency(p.price)}`, hint: `${durationLabel(p.durationDays)}${p.seatType === 'fixed' ? ' · fixed seat' : ''}`, plan: p })),
    [plans],
  );
  const [planId, setPlanId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [status, setStatus] = useState('paid');
  const [reference, setReference] = useState('');
  const [seatId, setSeatId] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const plan = options.find((o) => String(o.value) === String(planId))?.plan;
  const shiftList = useFetch(visible ? '/shifts' : null);
  const activeShifts = (shiftList.data?.shifts || []).filter((x) => x.status === 'active');
  const [shiftChoice, setShiftChoice] = useState([]);
  // Renewals keep the current shift unless the librarian picks another one.
  const [pickShifts, setPickShifts] = useState(!renewing);
  const shiftIds = pickShifts ? shiftChoice.map((c) => c.shiftId).join(',') : '';
  const shiftQuote = useFetch(visible && planId && shiftIds ? '/shifts/quote' : null, { planId, shiftIds });
  useEffect(() => {
    if (shiftIds && shiftQuote.data) setAmount(String(shiftQuote.data.total));
    else if (!shiftIds && plan) setAmount(String(plan.price));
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
    setAmount(preferred ? String(preferred.plan.price) : '');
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
    setAmount(String(option.plan.price));
  };

  const submit = async () => {
    if (!planId) {
      setErrors({ planId: 'Choose a plan' });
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
        <Button onPress={submit} loading={busy} disabled={!options.length}>
          {renewing ? 'Book renewal' : 'Assign plan'}
        </Button>
      }
    >
      {renewing ? <Banner tone="info" message="The new plan starts the day after the current plan ends." /> : null}
      {plans && !options.length ? <Banner tone="warning" message="There are no active plans. Create one under More → Membership plans first." /> : null}
      <SelectField label="Plan" value={planId} options={options} onChange={choosePlan} error={errors.planId} placeholder="Choose a plan" loading={!plans} />
      {activeShifts.length ? (
        <View style={styles.group}>
          {renewing ? <Toggle label="Choose a different shift" description="Otherwise the renewal keeps the current shift and seat." value={pickShifts} onValueChange={(v) => { setPickShifts(v); setShiftChoice([]); }} /> : null}
          {pickShifts ? (
            <>
              <ShiftPicker shifts={activeShifts} allowMultiple={shiftList.data?.settings?.allowMultipleShifts} value={shiftChoice} onChange={setShiftChoice} priceKey="price" seatUrl={(id) => `/shifts/${id}/seats`} seatParams={planId ? { planId } : undefined} />
              <AppText variant="tiny">Shift prices are per 30 days and scale with the plan length.{renewing ? '' : ' Leave the shift empty for a whole-day membership.'}</AppText>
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
      {status === 'pending' ? <AppText variant="small">The plan is added now and the amount is recorded as due. Confirm it under Payments when the student pays.</AppText> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
});
