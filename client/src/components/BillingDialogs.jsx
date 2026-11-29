import { useEffect, useState } from 'react';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { useFetch } from '../hooks/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import { durationLabel, formatCurrency, formatDate, todayKey } from '../utils/format.js';
import { PAYMENT_METHODS } from '../utils/constants.js';
import { Alert, Button, Checkbox, Input, Modal, Select, Textarea } from './ui/index.js';
import StudentPicker from './StudentPicker.jsx';

const MODE_COPY = {
  assign: { title: 'Assign membership', action: 'Assign plan', endpoint: '/memberships/assign', note: 'Starts on the chosen date.' },
  renew: { title: 'Renew membership', action: 'Renew', endpoint: '/memberships/renew', note: 'The renewal starts the day after the current plan ends (or today if it has expired).' },
  change: { title: 'Change plan (upgrade / downgrade)', action: 'Change plan', endpoint: '/memberships/change-plan', note: 'The current plan ends today and the new plan starts immediately.' },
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

export function MembershipDialog({ open, onClose, mode = 'assign', student, onDone }) {
  const toast = useToast();
  const copy = MODE_COPY[mode];
  const plans = useFetch(open ? '/memberships/plans' : null);
  const activePlans = (plans.data || []).filter((p) => p.status === 'active');
  const blank = () => ({ planId: mode === 'renew' ? student?.membership?.plan || '' : '', startDate: todayKey(), amount: '', paymentMethod: 'cash', paymentStatus: 'paid', paymentReference: '', notes: '', seatId: '' });
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (open) {
      setForm(blank());
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, student?._id]);

  const plan = activePlans.find((p) => p._id === form.planId);
  useEffect(() => {
    if (plan) setForm((f) => ({ ...f, amount: String(plan.price) }));
  }, [plan?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsSeat = plan?.seatType === 'fixed' && mode !== 'renew';
  const seats = useFetch(open && needsSeat ? '/seats' : null, { status: 'available' });

  const submit = async (e) => {
    e.preventDefault();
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
      };
      const { data } = await api.post(copy.endpoint, body);
      toast.success(data.message);
      if (data.data?.warning) toast.warning(data.data.warning);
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
      title={copy.title}
      description={student ? `${student.name} · member no. ${student.memberNo}` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="membership-form" loading={saving} disabled={!form.planId}>
            {copy.action}
          </Button>
        </>
      }
    >
      <form id="membership-form" onSubmit={submit} className="space-y-4">
        <Alert tone="info">{copy.note}</Alert>
        {!plans.loading && activePlans.length === 0 && <Alert tone="warning">Create an active membership plan first (Memberships → Plans).</Alert>}
        <Select
          label="Membership plan"
          value={form.planId}
          onChange={(e) => set('planId', e.target.value)}
          placeholder="Select a plan"
          options={activePlans.map((p) => ({ value: p._id, label: `${p.name} - ${durationLabel(p.durationDays)} - ${formatCurrency(p.price)}${p.seatType === 'fixed' ? ' (fixed seat)' : ''}` }))}
          error={errors.planId}
          required
        />
        {mode === 'assign' && <Input label="Start date" type="date" min={todayKey()} value={form.startDate} onChange={(e) => set('startDate', e.target.value)} error={errors.startDate} />}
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
        <PaymentFields form={form} set={set} errors={errors} />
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
