import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Armchair, Pencil, Plus, Trash2, UserPlus, Wrench } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import SeatLayout, { SeatLegend } from '../../components/SeatLayout.jsx';
import StudentPicker from '../../components/StudentPicker.jsx';
import ShiftFreeSeats from '../../components/ShiftFreeSeats.jsx';
import { SeatSegmentedBar } from '../../components/charts/Charts.jsx';
import { Alert, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, KeyValue, Modal, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui/index.js';
import { formatDate, formatTime } from '../../utils/format.js';

function AddSeatsDialog({ open, onClose, onDone, floors, rooms }) {
  const toast = useToast();
  const [form, setForm] = useState({ mode: 'bulk', number: '', prefix: 'A', start: '1', count: '20', floor: 'Ground Floor', room: 'Main Hall', notes: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useEffect(() => {
    if (open) setErrors({});
  }, [open]);

  const preview = form.mode === 'bulk' && Number(form.count) > 0 ? `${form.prefix}${form.start} ... ${form.prefix}${Number(form.start) + Number(form.count) - 1}` : '';

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = form.mode === 'bulk' ? { mode: 'bulk', prefix: form.prefix, start: Number(form.start), count: Number(form.count), floor: form.floor, room: form.room } : { mode: 'single', number: form.number, floor: form.floor, room: form.room, notes: form.notes || undefined };
      const { data } = await api.post('/seats', body);
      toast.success(data.message);
      onDone();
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
      title="Add seats"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-seats" loading={saving}>
            Add seats
          </Button>
        </>
      }
    >
      <form id="add-seats" onSubmit={submit} className="space-y-4">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { key: 'bulk', label: 'Several seats' },
            { key: 'single', label: 'One seat' },
          ].map((m) => (
            <button key={m.key} type="button" onClick={() => setForm((f) => ({ ...f, mode: m.key }))} className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${form.mode === m.key ? 'bg-white shadow-sm' : 'text-slate-600'}`}>
              {m.label}
            </button>
          ))}
        </div>
        {form.mode === 'bulk' ? (
          <div className="grid grid-cols-3 gap-3">
            <Input label="Prefix" value={form.prefix} onChange={set('prefix')} maxLength={10} error={errors.prefix} hint="e.g. A" />
            <Input label="Start number" type="number" min="0" value={form.start} onChange={set('start')} error={errors.start} />
            <Input label="How many" type="number" min="1" max="300" value={form.count} onChange={set('count')} error={errors.count} />
            {preview && <p className="col-span-3 -mt-1 text-xs text-slate-500">Creates seats {preview}. Existing numbers are skipped.</p>}
          </div>
        ) : (
          <Input label="Seat number" value={form.number} onChange={set('number')} error={errors.number} required maxLength={20} placeholder="e.g. A25" />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Floor" value={form.floor} onChange={set('floor')} list="floor-options" error={errors.floor} maxLength={40} />
          <Input label="Room / section" value={form.room} onChange={set('room')} list="room-options" error={errors.room} maxLength={40} />
          <datalist id="floor-options">{floors.map((f) => <option key={f} value={f} />)}</datalist>
          <datalist id="room-options">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
        </div>
        {form.mode === 'single' && <Textarea label="Notes (optional)" value={form.notes} onChange={set('notes')} rows={2} maxLength={200} />}
      </form>
    </Modal>
  );
}

function EditSeatDialog({ seat, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (seat) setForm({ number: seat.number, floor: seat.floor, room: seat.room, notes: seat.notes || '' });
  }, [seat]);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put(`/seats/${seat._id}`, form);
      toast.success(data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={Boolean(seat)}
      onClose={onClose}
      title={`Edit seat ${seat?.number || ''}`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-seat" loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-seat" onSubmit={submit} className="space-y-3">
        <Input label="Seat number" value={form.number || ''} onChange={(e) => setForm({ ...form, number: e.target.value })} required maxLength={20} />
        <Input label="Floor" value={form.floor || ''} onChange={(e) => setForm({ ...form, floor: e.target.value })} maxLength={40} />
        <Input label="Room / section" value={form.room || ''} onChange={(e) => setForm({ ...form, room: e.target.value })} maxLength={40} />
        <Textarea label="Notes" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} maxLength={200} />
      </form>
    </Modal>
  );
}

function AssignSeatDialog({ seat, onClose, onDone }) {
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [mode, setMode] = useState('occupy');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (seat) {
      setStudent(null);
      setMode('occupy');
    }
  }, [seat]);
  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await api.post('/seats/assign', { seatId: seat._id, studentId: student._id, mode });
      toast.success(data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={Boolean(seat)}
      onClose={onClose}
      title={`Assign seat ${seat?.number || ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={!student}>
            Assign seat
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <StudentPicker value={student} onChange={setStudent} autoFocus />
        <Select
          label="Assignment type"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          options={[
            { value: 'occupy', label: 'Seat for current visit (student is checked in)' },
            { value: 'reserve', label: 'Reserve as fixed seat for the membership' },
          ]}
        />
        <p className="text-xs text-slate-500">
          {mode === 'occupy' ? 'Moves a checked-in student to this seat. Their previous seat (if any) is freed.' : 'Keeps this seat for the student until their membership ends. Others cannot take it.'}
        </p>
      </div>
    </Modal>
  );
}

export default function Seats() {
  const toast = useToast();
  const { library } = useAuth();
  const [filters, setFilters] = useState({ floor: '', room: '', status: '' });
  const { data, loading, error, refetch } = useFetch('/seats', { floor: filters.floor || undefined, room: filters.room || undefined, status: filters.status || undefined });
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (selected && data?.seats) setSelected(data.seats.find((s) => s._id === selected._id) || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const action = async (fn) => {
    setBusy(true);
    try {
      const { data: res } = await fn();
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  const seats = data?.seats || [];
  const s = selected;

  return (
    <>
      <PageHeader
        title="Seats"
        description="Seat layout, availability and assignments."
        actions={
          <Button icon={Plus} onClick={() => setDialog('add')}>
            Add seats
          </Button>
        }
      />
      <div className="grid gap-5 xl:grid-cols-4">
        <div className="space-y-5 xl:col-span-3">
          <Card title="Occupancy now">{data ? <SeatSegmentedBar summary={data.summary} /> : <div className="h-16 animate-pulse rounded bg-slate-100" />}</Card>
          <ShiftFreeSeats />
          <Card
            title="Seating layout"
            actions={
              <div className="flex flex-wrap gap-2">
                <Select value={filters.floor} onChange={(e) => setFilters({ ...filters, floor: e.target.value })} options={[{ value: '', label: 'All floors' }, ...(data?.floors || []).map((f) => ({ value: f, label: f }))]} aria-label="Floor" className="w-40" />
                <Select value={filters.room} onChange={(e) => setFilters({ ...filters, room: e.target.value })} options={[{ value: '', label: 'All rooms' }, ...(data?.rooms || []).map((r) => ({ value: r, label: r }))]} aria-label="Room" className="w-40" />
                <Select
                  value={filters.status}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                  aria-label="Status"
                  className="w-40"
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'available', label: 'Available' },
                    { value: 'occupied', label: 'Occupied' },
                    { value: 'reserved', label: 'Reserved' },
                    { value: 'maintenance', label: 'Maintenance' },
                  ]}
                />
              </div>
            }
          >
            <div className="mb-4">
              <SeatLegend />
            </div>
            {loading && !data ? (
              <div className="h-40 animate-pulse rounded bg-slate-100" />
            ) : seats.length ? (
              <SeatLayout seats={seats} onSelect={setSelected} selectedId={s?._id} />
            ) : (
              <EmptyState
                icon={Armchair}
                title={filters.floor || filters.room || filters.status ? 'No seats match these filters' : 'No seats yet'}
                description="Add numbered seats floor by floor and room by room."
                action={
                  !filters.floor && !filters.room && !filters.status ? (
                    <Button icon={Plus} onClick={() => setDialog('add')}>
                      Add seats
                    </Button>
                  ) : null
                }
              />
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card title={s ? `Seat ${s.number}` : 'Seat details'}>
            {!s ? (
              <p className="text-sm text-slate-500">Select a seat in the layout to see details and actions.</p>
            ) : (
              <div className="space-y-4">
                <KeyValue
                  cols={1}
                  items={[
                    { label: 'Status', value: <StatusBadge status={s.status} /> },
                    { label: 'Location', value: `${s.floor} / ${s.room}` },
                    { label: 'Occupied by', value: s.currentOccupant ? `${s.currentOccupant.name} (#${s.currentOccupant.memberNo}) since ${formatTime(s.occupiedSince)}` : undefined },
                    { label: 'Reserved for', value: s.reservedFor ? `${s.reservedFor.name} (#${s.reservedFor.memberNo}) until ${formatDate(s.reservedUntil)}` : undefined },
                    { label: 'Notes', value: s.notes || undefined },
                  ]}
                />
                <div className="flex flex-col gap-2">
                  {s.status === 'available' && (
                    <Button icon={UserPlus} onClick={() => setDialog('assign')}>
                      Assign to student
                    </Button>
                  )}
                  {(s.currentOccupant || s.reservedFor) && (
                    <Button variant="secondary" onClick={() => setDialog('release')}>
                      Release seat
                    </Button>
                  )}
                  {s.status === 'available' && (
                    <Button variant="secondary" icon={Wrench} loading={busy} onClick={() => action(() => api.put(`/seats/${s._id}`, { status: 'maintenance' }))}>
                      Mark under maintenance
                    </Button>
                  )}
                  {s.status === 'maintenance' && (
                    <Button variant="success" loading={busy} onClick={() => action(() => api.put(`/seats/${s._id}`, { status: 'available' }))}>
                      Mark available
                    </Button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="secondary" icon={Pencil} onClick={() => setDialog('edit')}>
                      Edit
                    </Button>
                    <Button variant="danger-outline" icon={Trash2} disabled={['occupied', 'reserved'].includes(s.status)} onClick={() => setDialog('delete')}>
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
          <Card title="Seating rules">
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                Default for new plans: <span className="font-medium text-slate-900">{library?.settings?.defaultSeatType === 'fixed' ? 'Fixed seats' : 'Flexible seats'}</span>
              </li>
              <li>
                Auto-allocate a free seat at check-in: <span className="font-medium text-slate-900">{library?.settings?.autoAllocateSeat === false ? 'Off' : 'On'}</span>
              </li>
            </ul>
            <p className="mt-3 text-xs text-slate-500">Fixed-seat plans reserve one seat per member. Flexible plans get any free seat when they check in.</p>
            <Button as={Link} to="/librarian/settings?tab=seating" variant="link" size="sm" className="mt-2">
              Change seating settings
            </Button>
          </Card>
          {data?.summary?.total > 0 && data.summary.available === 0 && <Alert tone="warning">All seats are taken or unavailable right now.</Alert>}
        </div>
      </div>

      <AddSeatsDialog open={dialog === 'add'} onClose={() => setDialog(null)} onDone={refetch} floors={data?.floors || []} rooms={data?.rooms || []} />
      <EditSeatDialog seat={dialog === 'edit' ? s : null} onClose={() => setDialog(null)} onDone={refetch} />
      <AssignSeatDialog seat={dialog === 'assign' ? s : null} onClose={() => setDialog(null)} onDone={refetch} />
      <ConfirmDialog
        open={dialog === 'release'}
        onClose={() => setDialog(null)}
        loading={busy}
        title={`Release seat ${s?.number}?`}
        message={s?.currentOccupant ? 'The student stays checked in but without a seat. A fixed reservation (if any) is also removed.' : 'The fixed-seat reservation is removed and the seat becomes available.'}
        confirmLabel="Release"
        onConfirm={() => action(() => api.post('/seats/release', { seatId: s._id, type: 'all' }))}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title={`Delete seat ${s?.number}?`}
        message="Past attendance keeps the seat number for history."
        confirmLabel="Delete seat"
        onConfirm={() =>
          action(async () => {
            const res = await api.delete(`/seats/${s._id}`);
            setSelected(null);
            return res;
          })
        }
      />
    </>
  );
}
