import { useEffect, useState } from 'react';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { useFetch } from '../hooks/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import { durationLabel, formatCurrency, formatDate, todayKey } from '../utils/format.js';
import { PAYMENT_METHODS } from '../utils/constants.js';
import { Alert, Button, Checkbox, Input, Modal, Select, Textarea } from './ui/index.js';
import StudentPicker from './StudentPicker.jsx';
import ShiftPicker from './ShiftPicker.jsx';

const MODE_COPY = {
  assign: { title: 'Assign membership', action: 'Assign plan', endpoint: '/memberships/assign', note: 'Starts on the chosen date.' },
  renew: { title: 'Renew membership', action: 'Renew', endpoint: '/memberships/renew', note: 'The renewal starts the day after the current plan ends (or today if it has expired).' },
  change: { title: 'Change plan (upgrade / downgrade)', action: 'Review change', endpoint: '/memberships/change-plan', note: 'The current plan ends today and the new plan starts immediately. The suggested amount follows your plan-change policy (Settings → Payments).' },
};

function PaymentFields({ form, set, errors }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Amount (₹)" type="number" min="0" step="1" value={form.amount} onChange={(e) => set('amount', e.target.value)} error={errors.amount} required />
      <Select label="Payment method" value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)} options={PAYMENT_METHODS} />
      <Select
        label="Payment status"
        value={form.paymentStatus}
        onChange={(e) => set('paymentStatus', e.target.value)}
        options={[
          { value: 'paid', label: 'Paid now (confirmed by me)' },
          { value: 'pending', label: 'Pending - collect later' },
        ]}
      />
      <Input
        label={form.paymentMethod === 'upi' ? 'UPI transaction ID' : 'Reference (optional)'}
        value={form.paymentReference}
        onChange={(e) => set('paymentReference', e.target.value)}
        error={errors.paymentReference}
        maxLength={100}
      />
    </div>
  );
}

function PlanChangeQuote({ quote }) {
  if (!quote) return null;
  const { current, next } = quote;
  const row = (label, a, b) => (
    <tr className="border-t border-slate-100">
      <td className="py-1.5 pr-3 text-slate-500">{label}</td>
      <td className="py-1.5 pr-3">{a}</td>
      <td className="py-1.5 font-medium text-slate-900">{b}</td>
    </tr>
  );
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-medium text-slate-900">{quote.type === 'upgrade' ? 'Upgrade' : 'Downgrade'}</span>
        <span className="text-xs text-slate-500">Policy: {quote.policy === 'prorated' ? 'credit for unused days' : 'full price, no credit'}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="pb-1 font-normal" />
              <th className="pb-1 font-normal">Current</th>
              <th className="pb-1 font-normal">New</th>
            </tr>
          </thead>
          <tbody>
            {row('Plan', current.planName, next.planName)}
            {row('Price', formatCurrency(current.price), formatCurrency(next.price))}
            {row('Validity', durationLabel(current.durationDays), durationLabel(next.durationDays))}
            {row('Period', `${formatDate(current.startDate)} - ${formatDate(current.endDate)}`, `${formatDate(next.startDate)} - ${formatDate(next.endDate)}`)}
          </tbody>
        </table>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
        <dt className="text-slate-500">Price difference</dt>
        <dd className="text-right">{quote.priceDifference >= 0 ? '+' : '-'}{formatCurrency(Math.abs(quote.priceDifference))}</dd>
        <dt className="text-slate-500">Credit for {current.remainingDays} unused day{current.remainingDays === 1 ? '' : 's'}</dt>
        <dd className="text-right">-{formatCurrency(quote.credit)}</dd>
        <dt className="font-medium text-slate-900">Amount payable</dt>
        <dd className="text-right font-semibold text-slate-900">{formatCurrency(quote.payable)}</dd>
      </dl>
      {quote.excessCredit > 0 && <p className="mt-2 text-xs text-amber-700">The credit exceeds the new price by {formatCurrency(quote.excessCredit)}. Record a refund separately if you return it.</p>}
    </div>
  );
}

/** "3 months · 10% off" for a month option, "Gold - 30 days - ₹900" for a classic plan. */
export const planOptionLabel = (p) =>
  p.kind === 'duration'
    ? `${p.name}${p.discountPercent ? ` · ${p.discountPercent}% off` : ''}`
    : `${p.name} - ${durationLabel(p.durationDays)} - ${formatCurrency(p.price)}${p.seatType === 'fixed' ? ' (fixed seat)' : ''}`;

export function MembershipDialog({ open, onClose, mode = 'assign', student, onDone }) {
  const toast = useToast();
  const copy = MODE_COPY[mode] || MODE_COPY.assign; // mode may be another dialog's type while closed
  const plans = useFetch(open ? '/memberships/plans' : null);
  const blank = () => ({ planId: mode === 'renew' ? student?.membership?.plan || '' : '', startDate: todayKey(), amount: '', paymentMethod: 'cash', paymentStatus: 'paid', paymentReference: '', notes: '', seatId: '', reason: '' });
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const isChange = mode === 'change';
  const shiftList = useFetch(open ? '/shifts' : null);
  const activeShifts = (shiftList.data?.shifts || []).filter((s) => s.status === 'active');
  const shiftsEnabled = activeShifts.length > 0;
  // A library with shifts sells "shift x months": the month options are its plans.
  const activePlans = (plans.data || [])
    .filter((p) => p.status === 'active' && (shiftsEnabled ? p.kind === 'duration' : p.kind !== 'duration'))
    .sort((a, b) => (a.months || 0) - (b.months || 0));
  const [shiftChoice, setShiftChoice] = useState([]);
  // Renew / change keep the current shift unless the librarian picks new ones.
  const [pickShiftsRaw, setPickShifts] = useState(mode === 'assign');
  // A whole-day membership has no shift to keep: renewing it into a shift needs one picked.
  const noShiftToKeep = shiftsEnabled && Array.isArray(student?.membership?.shifts) && student.membership.shifts.length === 0;
  const pickShifts = pickShiftsRaw || noShiftToKeep;
  const shiftIds = pickShifts ? shiftChoice.map((c) => c.shiftId).join(',') : '';

  useEffect(() => {
    if (open) {
      setForm(blank());
      setErrors({});
      setConfirming(false);
      setShiftChoice([]);
      setPickShifts(mode === 'assign');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, student?._id]);

  const plan = activePlans.find((p) => p._id === form.planId);
  const preview = useFetch(open && isChange && form.planId && student?._id ? '/memberships/change-plan/preview' : null, { studentId: student?._id, planId: form.planId, shiftIds: shiftIds || undefined });
  const quote = isChange && form.planId && !preview.error && !preview.loading && String(preview.data?.next?.planId) === form.planId ? preview.data : null;
  const shiftQuote = useFetch(open && !isChange && form.planId && shiftIds ? '/shifts/quote' : null, { planId: form.planId, shiftIds });
  const shiftTotal = shiftIds && shiftQuote.data && !shiftQuote.loading ? shiftQuote.data.total : null;
  useEffect(() => {
    if (!plan) return;
    if (!isChange) setForm((f) => ({ ...f, amount: String(shiftTotal ?? plan.price) }));
    else if (quote) setForm((f) => ({ ...f, amount: String(quote.payable) }));
  }, [plan?._id, quote, shiftTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsSeat = plan?.seatType === 'fixed' && mode !== 'renew' && !shiftIds;
  const seats = useFetch(open && needsSeat ? '/seats' : null, { status: 'available' });

  const submit = async (e) => {
    e.preventDefault();
    if (isChange && !confirming) {
      if (!quote) return;
      setConfirming(true);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const body = {
        studentId: student._id,
        planId: form.planId || undefined,
        amount: form.amount === '' ? undefined : Number(form.amount),
        paymentMethod: form.paymentMethod,
        paymentStatus: form.paymentStatus,
        paymentReference: form.paymentReference || undefined,
        notes: form.notes || undefined,
        seatId: needsSeat && form.seatId ? form.seatId : undefined,
        startDate: mode === 'assign' ? form.startDate : undefined,
        reason: isChange && form.reason.trim() ? form.reason.trim() : undefined,
        shifts: pickShifts && shiftChoice.length ? shiftChoice : undefined,
      };
      const { data } = await api.post(copy.endpoint, body);
      toast.success(data.message);
      if (data.data?.warning) toast.warning(data.data.warning);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      setConfirming(false);
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (isChange && confirming && quote) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Confirm plan change"
        description={student ? `${student.name} · member no. ${student.memberNo}` : undefined}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={saving}>
              Back
            </Button>
            <Button onClick={submit} loading={saving}>
              Confirm change
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <PlanChangeQuote quote={quote} />
          <Alert tone="info">
            {formatCurrency(Number(form.amount || 0))} will be recorded as {form.paymentStatus === 'paid' ? 'paid' : 'pending'} by {form.paymentMethod.toUpperCase()}. The old plan is closed (kept in history) and the student is notified.
            {form.reason.trim() ? ` Reason: ${form.reason.trim()}` : ''}
          </Alert>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={copy.title}
      description={student ? `${student.name} · member no. ${student.memberNo}` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="membership-form" loading={saving} disabled={!form.planId || (isChange && !quote) || (shiftsEnabled && pickShifts && !shiftChoice.length)}>
            {copy.action}
          </Button>
        </>
      }
    >
      <form id="membership-form" onSubmit={submit} className="space-y-4">
        <Alert tone="info">{copy.note}</Alert>
        {!plans.loading && !shiftList.loading && activePlans.length === 0 && (
          <Alert tone="warning">{shiftsEnabled ? 'Turn on at least one membership duration in Shift Management.' : 'Create a shift in Shift Management first (set its monthly price there).'}</Alert>
        )}
        <Select
          label={shiftsEnabled ? 'Duration (months)' : 'Membership plan'}
          value={form.planId}
          onChange={(e) => set('planId', e.target.value)}
          placeholder={shiftsEnabled ? 'Select how many months' : 'Select a plan'}
          options={activePlans.map((p) => ({ value: p._id, label: planOptionLabel(p) }))}
          error={errors.planId}
          required
        />
        {mode === 'assign' && <Input label="Start date" type="date" min={todayKey()} value={form.startDate} onChange={(e) => set('startDate', e.target.value)} error={errors.startDate} />}
        {shiftsEnabled && (
          <div className="space-y-3 rounded-lg border border-slate-200 p-3">
            {mode !== 'assign' && !noShiftToKeep && (
              <Checkbox
                label={mode === 'renew' ? 'Choose a different shift for the renewal' : 'Change the shift as well'}
                description="Otherwise the student keeps the current shift and seat (when still free)."
                checked={pickShifts}
                onChange={(e) => {
                  setPickShifts(e.target.checked);
                  setShiftChoice([]);
                }}
              />
            )}
            {pickShifts && (
              <>
                <ShiftPicker
                  shifts={activeShifts}
                  allowMultiple={shiftList.data?.settings?.allowMultipleShifts}
                  value={shiftChoice}
                  onChange={setShiftChoice}
                  priceKey="price"
                  seatUrl={(id) => `/shifts/${id}/seats`}
                  seatParams={{ from: mode === 'assign' && form.startDate >= todayKey() ? form.startDate : undefined, planId: form.planId || undefined }}
                />
                <p className="text-xs text-slate-500">
                  Shift prices are per month and multiply by the months chosen{plan?.discountPercent ? `, less ${plan.discountPercent}%` : ''}.
                  {shiftTotal != null ? ` Total: ${formatCurrency(shiftTotal)}.` : mode === 'assign' ? ' Choose a shift to see the total.' : ''}
                </p>
              </>
            )}
          </div>
        )}
        {needsSeat && (
          <Select
            label="Reserve seat"
            value={form.seatId}
            onChange={(e) => set('seatId', e.target.value)}
            placeholder="Pick automatically (first free seat)"
            options={(seats.data?.seats || []).map((s) => ({ value: s._id, label: `${s.number} - ${s.floor} / ${s.room}` }))}
            hint="Fixed-seat plans reserve one seat for the whole membership."
          />
        )}
        {isChange && form.planId && preview.loading && <p className="text-sm text-slate-500">Calculating price difference…</p>}
        {isChange && form.planId && preview.error && <Alert tone="error">{preview.error}</Alert>}
        {isChange && <PlanChangeQuote quote={quote} />}
        <PaymentFields form={form} set={set} errors={errors} />
        {!isChange && form.paymentStatus === 'pending' && Number(form.amount || 0) > 0 && (
          <Alert tone="info">The plan waits for the payment and starts on the day you confirm it under Payments (or after the current plan ends), not today.</Alert>
        )}
        {isChange && <Input label="Reason for the change (optional, shared with the student)" value={form.reason} onChange={(e) => set('reason', e.target.value)} error={errors.reason} maxLength={300} />}
        <Textarea label="Notes (optional)" value={form.notes} onChange={(e) => set('notes', e.target.value)} maxLength={500} rows={2} />
      </form>
    </Modal>
  );
}

export function RecordPaymentDialog({ open, onClose, student: fixedStudent, onDone }) {
  const toast = useToast();
  const blank = { amount: '', method: 'cash', status: 'paid', description: '', reference: '', dueDate: '', notes: '' };
  const [student, setStudent] = useState(fixedStudent || null);
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (open) {
      setForm(blank);
      setErrors({});
      setStudent(fixedStudent || null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (!student) return setErrors({ studentId: 'Select a student' });
    setSaving(true);
    setErrors({});
    try {
      const { data } = await api.post('/payments', {
        studentId: student._id,
        amount: Number(form.amount),
        method: form.method,
        status: form.status,
        purpose: 'other',
        description: form.description,
        reference: form.reference || undefined,
        dueDate: form.status === 'pending' && form.dueDate ? form.dueDate : undefined,
        notes: form.notes || undefined,
      });
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a payment"
      description="For dues and other fees. Membership fees are recorded when you assign or renew a plan."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" loading={saving}>
            Save payment
          </Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={submit} className="space-y-4">
        {!fixedStudent && <StudentPicker value={student} onChange={setStudent} error={errors.studentId} required />}
        <Input label="Description" placeholder="e.g. Locker fee - November" value={form.description} onChange={(e) => set('description', e.target.value)} error={errors.description} required maxLength={200} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Amount (₹)" type="number" min="1" step="1" value={form.amount} onChange={(e) => set('amount', e.target.value)} error={errors.amount} required />
          <Select label="Method" value={form.method} onChange={(e) => set('method', e.target.value)} options={PAYMENT_METHODS} />
          <Select
            label="Status"
            value={form.status}
            onChange={(e) => set('status', e.target.value)}
            options={[
              { value: 'paid', label: 'Paid (received now)' },
              { value: 'pending', label: 'Pending (due)' },
            ]}
          />
          {form.status === 'pending' ? (
            <Input label="Due date" type="date" min={todayKey()} value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} error={errors.dueDate} />
          ) : (
            <Input label="Reference (optional)" value={form.reference} onChange={(e) => set('reference', e.target.value)} maxLength={100} />
          )}
        </div>
        <Textarea label="Notes (optional)" value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={500} />
      </form>
    </Modal>
  );
}

export function ConfirmPaymentDialog({ open, onClose, payment, onDone }) {
  const toast = useToast();
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && payment) {
      setMethod(payment.method === 'upi' ? 'upi' : 'cash');
      setReference(payment.reference || '');
    }
  }, [open, payment]);

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/payments/${payment._id}/confirm`, { method, reference: reference || undefined });
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Confirm payment received"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="success" onClick={submit} loading={saving}>
            Confirm {payment ? formatCurrency(payment.amount) : ''}
          </Button>
        </>
      }
    >
      {payment && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {payment.student?.name} · {payment.description || payment.purpose}. Created {formatDate(payment.createdAt)}. Linked pending memberships are activated automatically.
          </p>
          <Select label="Received via" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS} />
          <Input label={method === 'upi' ? 'UPI transaction ID (optional)' : 'Reference (optional)'} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
        </div>
      )}
    </Modal>
  );
}

export function RefundDialog({ open, onClose, payment, onDone }) {
  const toast = useToast();
  const refundable = payment ? Math.max(0, payment.amount - (payment.refundedAmount || 0)) : 0;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [cancel, setCancel] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmount(String(refundable));
      setReason('');
      setCancel(false);
    }
  }, [open, refundable]);

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await api.post(`/payments/${payment._id}/refund`, { amount: Number(amount), reason, cancelMembership: cancel });
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record refund"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} loading={saving} disabled={!reason.trim() || !(Number(amount) > 0) || Number(amount) > refundable}>
            Refund {formatCurrency(Number(amount) || 0)}
          </Button>
        </>
      }
    >
      {payment && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Receipt {payment.receiptNo} · paid {formatCurrency(payment.amount)}. Up to {formatCurrency(refundable)} can be refunded. Record the refund here after returning the money.
            {payment.method === 'online' && ' For online payments, issue the refund from your Razorpay Dashboard first.'}
          </p>
          <Input label="Refund amount (₹)" type="number" min="1" max={refundable} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={300} rows={2} />
          {payment.membership && <Checkbox label="Also cancel the linked membership" description="Frees any fixed seat and stops entry." checked={cancel} onChange={(e) => setCancel(e.target.checked)} />}
        </div>
      )}
    </Modal>
  );
}
