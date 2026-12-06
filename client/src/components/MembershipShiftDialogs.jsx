import { useEffect, useState } from 'react';
import { CalendarPlus, MoreHorizontal, PauseCircle, PlayCircle, Repeat, XCircle } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { useFetch } from '../hooks/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import ShiftPicker from './ShiftPicker.jsx';
import { Alert, Button, ConfirmDialog, Input, Modal, PageLoader, Select, Textarea } from './ui/index.js';
import { formatDate } from '../utils/format.js';

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];

function ExtraCharge({ form, set, errors, label = 'Amount charged (optional)' }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Input label={label} type="number" min="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} error={errors.amount} hint="Leave empty for no charge" />
      <Select label="Payment method" value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)} options={PAYMENT_METHODS} disabled={!Number(form.amount)} />
      <Select
        label="Payment status"
        value={form.paymentStatus}
        onChange={(e) => set('paymentStatus', e.target.value)}
        options={[
          { value: 'paid', label: 'Paid now' },
          { value: 'pending', label: 'Due (collect later)' },
        ]}
        disabled={!Number(form.amount)}
      />
    </div>
  );
}

const chargeBody = (form) => (Number(form.amount) > 0 ? { amount: Number(form.amount), paymentMethod: form.paymentMethod, paymentStatus: form.paymentStatus } : {});

/** Assign / change the shifts and seats of a membership. Availability is checked live and on save. */
export function ChangeShiftsDialog({ membership, onClose, onDone }) {
  const toast = useToast();
  const open = Boolean(membership);
  const shifts = useFetch(open ? '/shifts' : null, undefined, { keepPrevious: false });
  const [choice, setChoice] = useState([]);
  const [form, setForm] = useState({ reason: '', amount: '', paymentMethod: 'cash', paymentStatus: 'paid' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!membership) return;
    setChoice((membership.shifts || []).map((s) => ({ shiftId: String(s.shift), seatId: s.seat ? String(s.seat) : undefined })));
    setForm({ reason: '', amount: '', paymentMethod: 'cash', paymentStatus: 'paid' });
    setErrors({});
  }, [membership]);

  const held = (membership?.shifts || []).map((s) => String(s.shift));
  const list = (shifts.data?.shifts || []).filter((s) => s.status === 'active' || held.includes(s._id));

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put(`/memberships/${membership._id}/shifts`, { shifts: choice, reason: form.reason || undefined, ...chargeBody(form) });
      toast.success(data.message);
      onDone?.();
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
      title={held.length ? 'Change shift / seat' : 'Assign shift'}
      description={membership ? `${membership.student?.name || ''} · ${membership.planSnapshot?.name || ''} · till ${formatDate(membership.endDate)}` : ''}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!choice.length}>
            Save
          </Button>
        </>
      }
    >
      {!membership ? null : shifts.loading && !shifts.data ? (
        <PageLoader />
      ) : list.length === 0 ? (
        <Alert tone="info">Create shifts in Shift Management first.</Alert>
      ) : (
        <div className="space-y-4">
          <ShiftPicker
            shifts={list}
            allowMultiple={shifts.data?.settings?.allowMultipleShifts}
            value={choice}
            onChange={setChoice}
            priceKey="price"
            allowUnavailableIds={held}
            seatUrl={(id) => `/shifts/${id}/seats`}
            seatParams={{ membershipId: membership?._id }}
          />
          <p className="text-xs text-slate-500">Prices shown are per 30 days. The new booking applies from today until the membership ends; the old seat is released.</p>
          <Textarea label="Reason (optional)" value={form.reason} onChange={(e) => set('reason', e.target.value)} rows={2} maxLength={300} />
          <ExtraCharge form={form} set={set} errors={errors} label="Price difference (optional)" />
        </div>
      )}
    </Modal>
  );
}

export function ExtendDialog({ membership, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({ days: '7', reason: '', amount: '', paymentMethod: 'cash', paymentStatus: 'paid' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => {
    if (membership) {
      setForm({ days: '7', reason: '', amount: '', paymentMethod: 'cash', paymentStatus: 'paid' });
      setErrors({});
    }
  }, [membership]);
  const newEnd = membership && Number(form.days) > 0 ? new Date(new Date(membership.endDate).getTime() + Number(form.days) * 86_400_000) : null;
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.post(`/memberships/${membership._id}/extend`, { days: Number(form.days), reason: form.reason || undefined, ...chargeBody(form) });
      toast.success(data.message);
      onDone?.();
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
      open={Boolean(membership)}
      onClose={onClose}
      title="Extend membership"
      description={membership ? `${membership.student?.name || ''} · currently valid till ${formatDate(membership.endDate)}` : ''}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!(Number(form.days) > 0)}>
            Extend
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Extend by (days)" type="number" min="1" max="1095" value={form.days} onChange={(e) => set('days', e.target.value)} error={errors.days} hint={newEnd ? `New expiry: ${formatDate(newEnd)}` : undefined} required />
        {membership?.shifts?.length > 0 && <p className="text-xs text-slate-500">The student keeps the same shift and seat. If the seat is booked by someone else in the extra days, change the seat first.</p>}
        <Textarea label="Reason (optional)" value={form.reason} onChange={(e) => set('reason', e.target.value)} rows={2} maxLength={300} />
        <ExtraCharge form={form} set={set} errors={errors} />
      </div>
    </Modal>
  );
}

/**
 * Row actions for a membership: change shift/seat, extend, suspend/resume, cancel.
 * Cancelling releases the seat bookings; suspending keeps them but blocks entry.
 */
export function MembershipActions({ membership, onChanged, onRenew }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const status = membership.status;
  const manageable = ['active', 'upcoming', 'suspended'].includes(status);

  const run = async (path, body, done) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/memberships/${membership._id}/${path}`, body);
      toast.success(data.message);
      onChanged?.();
      done?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const items = [
    manageable && { key: 'shifts', label: membership.shifts?.length ? 'Change shift / seat' : 'Assign shift', icon: Repeat },
    manageable && { key: 'extend', label: 'Extend', icon: CalendarPlus },
    ['active', 'upcoming'].includes(status) && { key: 'suspend', label: 'Suspend', icon: PauseCircle },
    status === 'suspended' && { key: 'resume', label: 'Resume', icon: PlayCircle },
    ['active', 'expired'].includes(status) && onRenew && { key: 'renew', label: 'Renew', icon: CalendarPlus },
    [...['active', 'upcoming', 'suspended']].includes(status) && { key: 'cancel', label: 'Cancel membership', icon: XCircle, danger: true },
  ].filter(Boolean);
  if (!items.length) return null;

  return (
    <div className="relative inline-block text-left">
      <Button size="xs" variant="secondary" icon={MoreHorizontal} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        Manage
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div role="menu" className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {items.map((item) => (
              <button
                key={item.key}
                role="menuitem"
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (item.key === 'renew') onRenew();
                  else setDialog(item.key);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 ${item.danger ? 'text-danger' : 'text-slate-700'}`}
              >
                <item.icon className="size-4" aria-hidden /> {item.label}
              </button>
            ))}
          </div>
        </>
      )}
      <ChangeShiftsDialog membership={dialog === 'shifts' ? membership : null} onClose={() => setDialog(null)} onDone={onChanged} />
      <ExtendDialog membership={dialog === 'extend' ? membership : null} onClose={() => setDialog(null)} onDone={onChanged} />
      <ConfirmDialog
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => run('suspend', { reason })}
        loading={busy}
        tone="danger"
        title="Suspend this membership?"
        message="The student cannot check in until you resume it. Their shift and seat stay booked."
        reasonLabel="Reason (sent to the student)"
        reasonRequired
        confirmLabel="Suspend"
      />
      <ConfirmDialog open={dialog === 'resume'} onClose={() => setDialog(null)} onConfirm={() => run('resume', {})} loading={busy} title="Resume this membership?" message="The student can use the library again until the expiry date." confirmLabel="Resume" />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => run('cancel', { reason })}
        loading={busy}
        tone="danger"
        title="Cancel this membership?"
        message="The seat bookings are released immediately. Payments stay on record; record a refund separately if needed."
        reasonLabel="Reason (sent to the student)"
        reasonRequired
        confirmLabel="Cancel membership"
      />
    </div>
  );
}
