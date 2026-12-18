import { useState } from 'react';
import { Copy, Fingerprint, KeyRound, Pencil, Plus, Trash2, Wifi, WifiOff } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { useFetch } from '../hooks/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, Modal, Pagination, Select, Toggle } from './ui/index.js';
import { formatDateTime } from '../utils/format.js';

/*
 * Fingerprint attendance (eSSL / ZKTeco), next to QR check-in on the Entry & exit page.
 *  - Cloud (ADMS): the device pushes punches straight to SLMS (Menu > Comm > Cloud Server Setting).
 *  - LAN bridge: a small program on the library PC reads the device on the LAN and uploads punches.
 * Each punch goes through the same check-in / check-out rules as a QR scan.
 */
export const RESULT_LABELS = {
  'check-in': { label: 'Checked in', tone: 'green' },
  'check-out': { label: 'Checked out', tone: 'blue' },
  duplicate: { label: 'Repeat (ignored)', tone: 'slate' },
  unmatched: { label: 'No student with this ID', tone: 'amber' },
  rejected: { label: 'Not allowed', tone: 'red' },
  stale: { label: 'Too old', tone: 'slate' },
  error: { label: 'Error', tone: 'red' },
};
const MODE_OPTIONS = [
  { value: 'adms', label: 'Cloud (ADMS) - device sends punches itself' },
  { value: 'bridge', label: 'LAN bridge - program on the library PC' },
];
const MATCH_OPTIONS = [
  { value: 'memberNo', label: 'Member number (enrol students with their member no.)' },
  { value: 'fingerprintId', label: 'Fingerprint ID (set on each student profile)' },
];

function copy(text, toast) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success('Copied'),
    () => toast.error('Could not copy. Select and copy it by hand.'),
  );
}

function KeyDialog({ shown, onClose }) {
  const toast = useToast();
  return (
    <Modal open={Boolean(shown)} onClose={onClose} title="Bridge key" description="Shown only once. Paste it into config.json of the bridge program." footer={<Button onClick={onClose}>Done</Button>}>
      {shown && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 p-3 text-xs text-slate-800">{shown.key}</code>
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => copy(shown.key, toast)} aria-label="Copy key" />
          </div>
          <p className="text-xs text-slate-500">
            Device serial: <b>{shown.device.serialNumber}</b>. Cloud (ADMS) devices do not need this key. If you lose it, use Reset key.
          </p>
        </div>
      )}
    </Modal>
  );
}

function DeviceDialog({ device, onClose, onSaved, onKey }) {
  const toast = useToast();
  const isNew = device && !device._id;
  const [form, setForm] = useState({ name: '', serialNumber: '', mode: 'adms', isActive: true });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState(null);
  if (device && openedFor !== device) {
    setOpenedFor(device);
    setErrors({});
    setForm({ name: device.name || '', serialNumber: device.serialNumber || '', mode: device.mode || 'adms', isActive: device.isActive !== false });
  }
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      if (isNew) {
        const { data } = await api.post('/biometric/devices', { name: form.name, serialNumber: form.serialNumber, mode: form.mode });
        toast.success(data.message);
        onKey({ key: data.data.bridgeKey, device: data.data.device });
      } else {
        const { data } = await api.patch(`/biometric/devices/${device._id}`, { name: form.name, mode: form.mode, isActive: form.isActive });
        toast.success(data.message);
      }
      onSaved();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={Boolean(device)}
      onClose={onClose}
      title={isNew ? 'Add fingerprint device' : 'Edit device'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} placeholder="Main gate" />
        <Input
          label="Serial number"
          required
          disabled={!isNew}
          value={form.serialNumber}
          onChange={(e) => setForm({ ...form, serialNumber: e.target.value.toUpperCase() })}
          error={errors.serialNumber}
          placeholder="e.g. CQZ7224460123"
          hint="On the device: Menu > System Info > Device Info. For a LAN bridge any code like BRIDGE-0001 works."
        />
        <Select label="How it connects" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} options={MODE_OPTIONS} error={errors.mode} />
        {!isNew && <Toggle label="Active" description="Paused devices are refused by the server." checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} />}
      </div>
    </Modal>
  );
}

function SetupHelp({ server, devices }) {
  const toast = useToast();
  const hasAdms = devices.some((d) => d.mode === 'adms');
  const hasBridge = devices.some((d) => d.mode === 'bridge');
  const row = (label, value) => (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-28 shrink-0 text-slate-500">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded bg-slate-100 px-2 py-1 text-xs">{value}</code>
      <Button size="xs" variant="secondary" icon={Copy} onClick={() => copy(value, toast)} aria-label={`Copy ${label}`} />
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className={`rounded-lg border p-4 ${hasAdms ? 'border-primary/30 bg-blue-50/40' : 'border-slate-200'}`}>
        <p className="mb-2 font-semibold text-slate-900">Option 1: Cloud (ADMS)</p>
        <p className="mb-3 text-xs text-slate-600">On the device: Menu &gt; Comm. &gt; Cloud Server Setting. Turn on, enter these values, then restart the device.</p>
        <div className="space-y-1.5">
          {row('Server address', server.admsHost)}
          {row('Port', server.admsPort)}
        </div>
        <p className="mt-2 text-xs text-slate-500">Turn on HTTPS / SSL if the device has it. Older devices without HTTPS should use option 2.</p>
      </div>
      <div className={`rounded-lg border p-4 ${hasBridge ? 'border-primary/30 bg-blue-50/40' : 'border-slate-200'}`}>
        <p className="mb-2 font-semibold text-slate-900">Option 2: LAN bridge</p>
        <p className="mb-3 text-xs text-slate-600">For devices on the library Wi-Fi/LAN (port 4370). Run the SLMS bridge program on a PC in the library; it uploads punches every 30 seconds.</p>
        <div className="space-y-1.5">{row('Server', server.baseUrl)}</div>
        <p className="mt-2 text-xs text-slate-500">The bridge folder ships with SLMS (bridge/README.md has the steps). Use the device&apos;s serial and bridge key in config.json.</p>
      </div>
    </div>
  );
}

function PunchLog({ devices }) {
  const [result, setResult] = useState('');
  const [device, setDevice] = useState('');
  const [page, setPage] = useState(1);
  const { data, pagination, loading } = useFetch('/biometric/punches', { result: result || undefined, device: device || undefined, page, limit: 30 });
  return (
    <Card
      flush
      title="Fingerprint punches"
      description="Every punch the devices sent, and what SLMS did with it. Kept for 90 days."
      actions={
        <div className="flex flex-wrap gap-2">
          <Select className="w-44" aria-label="Filter by result" value={result} onChange={(e) => (setResult(e.target.value), setPage(1))} options={[{ value: '', label: 'All results' }, ...Object.entries(RESULT_LABELS).map(([value, r]) => ({ value, label: r.label }))]} />
          {devices.length > 1 && <Select className="w-40" aria-label="Filter by device" value={device} onChange={(e) => (setDevice(e.target.value), setPage(1))} options={[{ value: '', label: 'All devices' }, ...devices.map((d) => ({ value: d._id, label: d.name }))]} />}
        </div>
      }
    >
      <DataTable
        columns={[
          { key: 'time', header: 'Punch time', render: (p) => formatDateTime(p.punchTime) },
          { key: 'user', header: 'Device user', render: (p) => <span className="tabular">{p.deviceUserId}</span> },
          { key: 'student', header: 'Student', render: (p) => (p.student ? `${p.student.name} (#${p.student.memberNo})` : '-') },
          { key: 'result', header: 'Result', render: (p) => { const r = RESULT_LABELS[p.result] || { label: p.result }; return <Badge tone={r.tone}>{r.label}</Badge>; } },
          { key: 'message', header: 'Details', render: (p) => <span className="text-xs text-slate-600">{p.message || '-'}</span> },
          { key: 'device', header: 'Device', render: (p) => p.device?.name || '-' },
        ]}
        rows={data || []}
        loading={loading}
        minWidth={860}
        empty={<EmptyState icon={Fingerprint} title="No punches yet" description="Punches appear here a few seconds after a student places a finger." />}
      />
      <Pagination pagination={pagination} onPageChange={setPage} />
    </Card>
  );
}

export default function FingerprintPanel() {
  const toast = useToast();
  const { data, loading, error, refetch } = useFetch('/biometric');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [shownKey, setShownKey] = useState(null);
  const [busy, setBusy] = useState(false);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (loading && !data) return <div className="h-64 animate-pulse rounded-xl bg-slate-100" />;
  const { settings, devices = [], server, last24h = {}, canEdit } = data;

  const saveSettings = async (patch) => {
    setBusy(true);
    try {
      const { data: res } = await api.put('/biometric/settings', patch);
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.delete(`/biometric/devices/${deleting._id}`);
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };
  const resetKey = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`/biometric/devices/${resetting._id}/key`);
      toast.success(res.message);
      setShownKey({ key: res.data.bridgeKey, device: res.data.device });
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setResetting(null);
    }
  };

  return (
    <div className="space-y-5">
      <Card title="Fingerprint attendance" description="eSSL / ZKTeco machines. Each punch checks the student in, the next one checks them out, with the same membership and shift rules as QR. QR check-in keeps working.">
        <div className="space-y-4">
          <Toggle label="Use fingerprint attendance" description={canEdit ? 'Off: punches are logged but not counted.' : 'Only the library owner can change this.'} checked={settings.enabled} disabled={!canEdit || busy} onChange={(v) => saveSettings({ enabled: v })} />
          <div className="grid gap-4 md:grid-cols-2">
            <Select label="Match device user to student by" value={settings.matchBy} disabled={!canEdit || busy} onChange={(e) => saveSettings({ matchBy: e.target.value })} options={MATCH_OPTIONS} />
            <Select
              label="Ignore repeat punches within"
              value={String(settings.debounceSeconds)}
              disabled={!canEdit || busy}
              onChange={(e) => saveSettings({ debounceSeconds: Number(e.target.value) })}
              options={[30, 60, 120, 300, 600].map((s) => ({ value: String(s), label: s < 60 ? `${s} seconds` : `${s / 60} minute${s > 60 ? 's' : ''}` }))}
            />
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-slate-500">Last 24 hours:</span>
            {Object.keys(last24h).length ? Object.entries(last24h).map(([k, n]) => <Badge key={k} tone={RESULT_LABELS[k]?.tone}>{RESULT_LABELS[k]?.label || k}: {n}</Badge>) : <span className="text-slate-500">no punches</span>}
          </div>
        </div>
      </Card>

      <Card
        flush
        title="Devices"
        actions={
          canEdit && (
            <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
              Add device
            </Button>
          )
        }
      >
        <DataTable
          columns={[
            { key: 'name', header: 'Device', render: (d) => <div><p className="font-medium text-slate-900">{d.name}</p><p className="text-xs text-slate-500">{d.serialNumber}</p></div> },
            { key: 'mode', header: 'Connection', render: (d) => (d.mode === 'bridge' ? 'LAN bridge' : 'Cloud (ADMS)') },
            {
              key: 'status',
              header: 'Status',
              render: (d) =>
                !d.isActive ? <Badge tone="slate">Paused</Badge> : d.online ? <Badge tone="green" dot><Wifi className="mr-1 inline size-3" />Online</Badge> : <Badge tone="amber"><WifiOff className="mr-1 inline size-3" />{d.lastSeenAt ? 'Offline' : 'Never connected'}</Badge>,
            },
            { key: 'seen', header: 'Last seen', render: (d) => (d.lastSeenAt ? formatDateTime(d.lastSeenAt) : '-') },
            { key: 'punches', header: 'Punches', render: (d) => `${d.punchCount || 0}${d.lastPunchAt ? ` · last ${formatDateTime(d.lastPunchAt)}` : ''}` },
            {
              key: 'actions',
              header: '',
              render: (d) =>
                canEdit && (
                  <div className="flex gap-1">
                    <Button size="xs" variant="secondary" icon={Pencil} onClick={() => setEditing(d)} aria-label="Edit" />
                    {d.mode === 'bridge' && <Button size="xs" variant="secondary" icon={KeyRound} onClick={() => setResetting(d)} aria-label="Reset bridge key" />}
                    <Button size="xs" variant="danger-outline" icon={Trash2} onClick={() => setDeleting(d)} aria-label="Remove" />
                  </div>
                ),
            },
          ]}
          rows={devices}
          minWidth={820}
          empty={<EmptyState icon={Fingerprint} title="No fingerprint device yet" description={canEdit ? 'Add your eSSL / ZKTeco machine with its serial number.' : 'Ask the library owner to add one.'} />}
        />
      </Card>

      <Card title="How to connect">
        <SetupHelp server={server} devices={devices} />
        <p className="mt-3 text-xs text-slate-500">
          Enrol each student on the machine with their {settings.matchBy === 'fingerprintId' ? 'fingerprint ID (set on the student profile)' : 'member number'} as the user ID. Students still check out automatically when their shift ends.
        </p>
      </Card>

      <PunchLog devices={devices} />

      <DeviceDialog device={editing} onClose={() => setEditing(null)} onSaved={refetch} onKey={setShownKey} />
      <KeyDialog shown={shownKey} onClose={() => setShownKey(null)} />
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} loading={busy} tone="danger" title="Remove this device?" message="It can no longer send punches. Attendance it recorded stays." confirmLabel="Remove" onConfirm={remove} />
      <ConfirmDialog open={Boolean(resetting)} onClose={() => setResetting(null)} loading={busy} title="Create a new bridge key?" message="The old key stops working at once. Paste the new key into the bridge program." confirmLabel="Reset key" onConfirm={resetKey} />
    </div>
  );
}
