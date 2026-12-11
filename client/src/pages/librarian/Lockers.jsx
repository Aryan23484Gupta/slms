import { useEffect, useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import StudentPicker from '../../components/StudentPicker.jsx';
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, Modal, PageHeader, PageLoader, Select, StatCard, Tabs, Toggle } from '../../components/ui/index.js';
import { formatCurrency, formatDate } from '../../utils/format.js';

/**
 * Lockers: how many the library has and the monthly price (owner), student requests to approve or
 * decline, and lockers in use. Free for students on Full Day / Full Night plans.
 */
export default function Lockers() {
  const toast = useToast();
  const { data: d, loading, error, refetch } = useFetch('/lockers');
  const [tab, setTab] = useState('requests');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(null); // { request, student, free } or { student } (direct)
  const [declining, setDeclining] = useState(null);
  const [releasing, setReleasing] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (d && !form) setForm({ total: String(d.settings.total || ''), price: String(d.settings.price || ''), freeShifts: d.settings.freeShifts || [] });
  }, [d, form]);

  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;

  const run = async (fn) => {
    setBusy(true);
    try {
      const res = await fn();
      toast.success(res.data.message);
      refetch();
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { total: Number(form.total || 0), price: Number(form.price || 0) };
      if (d.shifts.length) body.freeShifts = form.freeShifts;
      const res = await api.put('/lockers/settings', body);
      toast.success(res.data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleShift = (id, on) => setForm((f) => ({ ...f, freeShifts: on ? [...new Set([...f.freeShifts, id])] : f.freeShifts.filter((x) => x !== id) }));

  return (
    <>
      <PageHeader
        title="Lockers"
        description="Lockers are free for students on Full Day or Full Night plans. Others pay the monthly locker price."
        actions={
          <Button icon={Plus} onClick={() => setApproving({ student: null })} disabled={!d.freeNumbers.length}>
            Give a locker
          </Button>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Lockers" value={d.summary.total} icon={Lock} />
        <StatCard label="In use" value={d.summary.occupied} tone="amber" />
        <StatCard label="Free" value={d.summary.available} tone="green" />
        <StatCard label="Requests" value={d.summary.pending} tone="violet" />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'requests', label: `Requests${d.pending.length ? ` (${d.pending.length})` : ''}` },
          { key: 'active', label: 'Lockers in use' },
          { key: 'settings', label: 'Settings' },
        ]}
      />

      {tab === 'requests' && (
        <Card flush>
          {d.pending.length ? (
            <ul className="divide-y divide-slate-100">
              {d.pending.map((r) => (
                <li key={r._id} className="flex flex-wrap items-center gap-3 p-4">
                  <Avatar src={r.student?.avatar} name={r.student?.name} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{r.student?.name}</p>
                    <p className="text-sm text-slate-500">
                      Requested {formatDate(r.createdAt)}
                      {r.note ? ` · "${r.note}"` : ''}
                    </p>
                  </div>
                  <Badge tone={r.freeEligible ? 'green' : 'amber'}>{r.freeEligible ? 'Free (full day / night plan)' : `${formatCurrency(d.settings.price)} / month`}</Badge>
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" onClick={() => setApproving({ request: r, student: r.student, free: r.freeEligible })} disabled={!d.freeNumbers.length}>
                      Approve
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setDeclining(r)}>
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Lock} title="No locker requests" description="Students can ask for a locker from the website or the app." />
          )}
        </Card>
      )}

      {tab === 'active' && (
        <Card flush>
          {d.active.length ? (
            <ul className="divide-y divide-slate-100">
              {d.active.map((l) => (
                <li key={l._id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="flex size-11 items-center justify-center rounded-lg bg-blue-50 text-lg font-semibold text-primary">{l.lockerNumber}</div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{l.student?.name}</p>
                    <p className="text-sm text-slate-500">
                      {l.free ? 'Free' : formatCurrency(l.amount)} · till {formatDate(l.validUntil)}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setReleasing(l)}>
                    Release
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Lock} title="No lockers in use" />
          )}
        </Card>
      )}

      {tab === 'settings' && form && (
        <Card title="Locker settings" description="Only the library owner can change these.">
          <form onSubmit={saveSettings} className="max-w-xl space-y-4">
            <Input label="Number of lockers" type="number" min="0" max="2000" value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} hint="Set 0 to stop offering lockers." />
            <Input
              label="Locker price per month (Rs.)"
              type="number"
              min="0"
              step="1"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
              hint="Charged when a locker is given to a student without a Full Day or Full Night plan. A paid locker is valid for 30 days."
            />
            {d.shifts.length ? (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">Free locker with these shifts</p>
                {d.shifts.map((s) => (
                  <Toggle key={s._id} label={s.name} description={`${s.startTime} - ${s.endTime}`} checked={form.freeShifts.includes(String(s._id))} onChange={(on) => toggleShift(String(s._id), on)} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">Plans without fixed hours (full-day access) get a free locker.</p>
            )}
            <Button type="submit" loading={saving}>
              Save locker settings
            </Button>
          </form>
        </Card>
      )}

      <ApproveModal
        target={approving}
        freeNumbers={d.freeNumbers}
        price={d.settings.price}
        busy={busy}
        onClose={() => setApproving(null)}
        onSubmit={async (body, student) => {
          const ok = await run(() => (approving.request ? api.post(`/lockers/${approving.request._id}/approve`, body) : api.post('/lockers/assign', { ...body, studentId: student._id })));
          if (ok) setApproving(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(declining)}
        onClose={() => setDeclining(null)}
        title="Decline this locker request?"
        reasonLabel="Reason (sent to the student)"
        confirmLabel="Decline request"
        tone="danger"
        loading={busy}
        onConfirm={async (reason) => {
          if (await run(() => api.post(`/lockers/${declining._id}/reject`, { reason: reason || undefined }))) setDeclining(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(releasing)}
        onClose={() => setReleasing(null)}
        title={`Release locker ${releasing?.lockerNumber || ''}?`}
        message={`${releasing?.student?.name || 'The student'} will no longer have this locker.`}
        confirmLabel="Release"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (await run(() => api.post(`/lockers/${releasing._id}/release`, {}))) setReleasing(null);
        }}
      />
    </>
  );
}

function ApproveModal({ target, freeNumbers, price, busy, onClose, onSubmit }) {
  const [student, setStudent] = useState(null);
  const [number, setNumber] = useState('');
  const [method, setMethod] = useState('cash');
  const [status, setStatus] = useState('paid');

  useEffect(() => {
    if (target) {
      setStudent(target.student || null);
      setNumber(String(freeNumbers[0] || ''));
      setMethod('cash');
      setStatus('paid');
    }
  }, [target, freeNumbers]);

  const direct = target && !target.request;
  const showPayment = target?.free !== true && price > 0;
  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={direct ? 'Give a locker' : `Locker for ${target?.student?.name || ''}`}
      description={target?.free ? 'Free with their Full Day / Full Night plan.' : target?.free === false ? `${formatCurrency(price)} for 30 days.` : 'Free with a Full Day / Full Night plan; otherwise the monthly price is charged.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!student} onClick={() => onSubmit({ lockerNumber: number ? Number(number) : undefined, paymentMethod: method, paymentStatus: status }, student)}>
            Give locker {number}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {direct && <StudentPicker value={student} onChange={setStudent} autoFocus required />}
        <Select label="Locker number" value={number} onChange={(e) => setNumber(e.target.value)} options={freeNumbers.map((n) => ({ value: String(n), label: `Locker ${n}` }))} />
        {showPayment && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Payment method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
              ]}
            />
            <Select
              label="Payment"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[
                { value: 'paid', label: 'Received now' },
                { value: 'pending', label: 'Collect later' },
              ]}
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
