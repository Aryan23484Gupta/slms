import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, ConfirmDialog, Modal, PageLoader, Select, StatusBadge, Textarea } from '../../components/ui/index.js';
import { ShiftSeatSelect, shiftTime } from '../../components/ShiftPicker.jsx';
import { formatDate } from '../../utils/format.js';

function RequestDialog({ open, onClose, data, onChanged }) {
  const toast = useToast();
  const held = (data.current || data.upcoming?.[0])?.shifts || [];
  const options = useFetch(open ? '/me/shifts' : null, undefined, { keepPrevious: false });
  const [fromShiftId, setFrom] = useState('');
  const [toShiftId, setTo] = useState('');
  const [seatId, setSeat] = useState();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const heldIds = held.map((s) => String(s.shift));
  const choices = (options.data?.shifts || []).filter((s) => !heldIds.includes(s._id));
  const target = choices.find((s) => s._id === toShiftId);

  const close = () => {
    setFrom('');
    setTo('');
    setSeat(undefined);
    setReason('');
    setErrors({});
    onClose();
  };
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.post('/me/shift-requests', { toShiftId, fromShiftId: fromShiftId || undefined, seatId, reason });
      toast.success(res.message);
      onChanged();
      close();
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
      onClose={close}
      title="Request a shift change"
      description="The librarian checks seat availability and approves or declines your request."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="shift-request-form" loading={saving} disabled={!toShiftId || reason.trim().length < 3 || (held.length > 1 && !fromShiftId)}>
            Send request
          </Button>
        </>
      }
    >
      {options.loading && !options.data ? (
        <PageLoader />
      ) : (
        <form id="shift-request-form" onSubmit={submit} className="space-y-4">
          {held.length > 1 && (
            <Select
              label="Shift to change"
              value={fromShiftId}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="Select your current shift"
              options={held.map((s) => ({ value: String(s.shift), label: `${s.name}${s.seatNumber ? ` (seat ${s.seatNumber})` : ''}` }))}
              required
            />
          )}
          <Select
            label="Preferred shift"
            value={toShiftId}
            onChange={(e) => {
              setTo(e.target.value);
              setSeat(undefined);
            }}
            placeholder="Select a shift"
            error={errors.toShiftId}
            options={choices.map((s) => ({ value: s._id, label: `${s.name} · ${shiftTime(s)}${s.isAvailable ? ` · ${s.capacityLeft} places left` : ' · Full'}`, disabled: !s.isAvailable }))}
            required
          />
          {target && <ShiftSeatSelect shift={target} url={`/me/shifts/${target._id}/seats`} params={{ purpose: 'change' }} value={seatId} onChange={setSeat} label="Preferred seat (optional)" />}
          <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} maxLength={300} required hint="At least 3 characters" />
          {choices.length === 0 && <Alert tone="info">There are no other shifts to move to right now.</Alert>}
        </form>
      )}
    </Modal>
  );
}

/** Student: current shift(s), shift change request form and request status. */
export function ShiftChangeCard({ data, onChanged }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [busy, setBusy] = useState(false);
  const requests = data.shiftRequests || [];
  const pending = requests.find((r) => r.status === 'pending');
  const latest = requests[0];

  const cancel = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.delete(`/me/shift-requests/${cancelling._id}`);
      toast.success(res.message);
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setCancelling(null);
    }
  };

  return (
    <Card
      title="Shift change"
      className="mt-5"
      actions={
        !pending && (
          <Button size="sm" variant="secondary" icon={ArrowRightLeft} onClick={() => setOpen(true)}>
            Request shift change
          </Button>
        )
      }
    >
      {pending ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div>
            <p className="font-medium text-slate-900">
              {pending.fromShiftName} → {pending.toShiftName} <StatusBadge status="pending" />
            </p>
            <p className="text-slate-500">
              Requested on {formatDate(pending.createdAt)} · {pending.reason}
            </p>
          </div>
          <Button size="sm" variant="danger-outline" onClick={() => setCancelling(pending)}>
            Cancel request
          </Button>
        </div>
      ) : latest ? (
        <div className="text-sm">
          <p className="font-medium text-slate-900">
            Last request: {latest.fromShiftName} → {latest.toShiftName} <StatusBadge status={latest.status} />
          </p>
          {latest.status === 'approved' && latest.assignedSeatNumber && <p className="text-slate-500">Seat {latest.assignedSeatNumber}</p>}
          {latest.status === 'rejected' && latest.reviewNote && <p className="text-slate-500">Reason: {latest.reviewNote}</p>}
        </div>
      ) : (
        <p className="text-sm text-slate-500">Want a different timing? Send a request and the librarian will move you if a seat is free.</p>
      )}
      <RequestDialog open={open} onClose={() => setOpen(false)} data={data} onChanged={onChanged} />
      <ConfirmDialog open={Boolean(cancelling)} onClose={() => setCancelling(null)} onConfirm={cancel} loading={busy} tone="danger" title="Cancel this shift change request?" confirmLabel="Cancel request" />
    </Card>
  );
}
