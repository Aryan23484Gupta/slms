import { useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { formatDateTime } from '../lib/format';
import { colors } from '../theme';
import { FingerprintIcon, KeyRoundIcon, PencilIcon, PlusIcon, Share2Icon, Trash2Icon } from './icons';
import { AppText, Badge, Button, Card, Chips, Dialog, EmptyState, ErrorState, Loading, Segmented, SelectField, Sheet, TextField, Toggle } from './ui';

/*
 * Fingerprint attendance (eSSL / ZKTeco) inside the Attendance tab, next to QR check-in.
 * Option 1 Cloud (ADMS): the machine sends punches to SLMS itself.
 * Option 2 LAN bridge: the SLMS bridge program on the library PC reads the machine and uploads.
 * Same API and rules as the website's Entry & exit > Fingerprint tab.
 */
const RESULT = {
  'check-in': { label: 'Checked in', tone: 'green' },
  'check-out': { label: 'Checked out', tone: 'blue' },
  duplicate: { label: 'Repeat', tone: 'gray' },
  unmatched: { label: 'No student', tone: 'amber' },
  rejected: { label: 'Not allowed', tone: 'red' },
  stale: { label: 'Too old', tone: 'gray' },
  error: { label: 'Error', tone: 'red' },
};
const MODES = [
  { value: 'adms', label: 'Cloud (ADMS)' },
  { value: 'bridge', label: 'LAN bridge' },
];
const MATCH = [
  { value: 'memberNo', label: 'Member number', hint: 'Enrol students with their member no.' },
  { value: 'fingerprintId', label: 'Fingerprint ID', hint: 'Set on each student profile' },
];
const DEBOUNCE = [30, 60, 120, 300, 600].map((s) => ({ value: String(s), label: s < 60 ? `${s} seconds` : `${s / 60} minute${s > 60 ? 's' : ''}` }));
const RESULT_FILTERS = [{ value: '', label: 'All' }, ...Object.entries(RESULT).map(([value, r]) => ({ value, label: r.label }))];

const share = (message) => Share.share({ message }).catch(() => {});

function DeviceSheet({ device, onClose, onSaved, onKey }) {
  const toast = useToast();
  const isNew = device && !device._id;
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!device) return;
    setErrors({});
    setForm({ name: device.name || '', serialNumber: device.serialNumber || '', mode: device.mode || 'adms', isActive: device.isActive !== false });
  }, [device]);
  if (!device || !form) return null;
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
    <Sheet
      visible
      onClose={onClose}
      title={isNew ? 'Add fingerprint device' : 'Edit device'}
      footer={
        <Button loading={busy} onPress={save} full>
          Save
        </Button>
      }
    >
      <View style={styles.form}>
        <TextField label="Name" required value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} error={errors.name} placeholder="Main gate" maxLength={60} />
        <TextField
          label="Serial number"
          required
          editable={isNew}
          value={form.serialNumber}
          onChangeText={(v) => setForm({ ...form, serialNumber: v.toUpperCase() })}
          error={errors.serialNumber}
          autoCapitalize="characters"
          autoCorrect={false}
          hint="Device menu > System Info > Device Info. For a LAN bridge any code like BRIDGE-0001 works."
        />
        <Segmented options={MODES} value={form.mode} onChange={(v) => setForm({ ...form, mode: v })} />
        {!isNew ? <Toggle label="Active" description="Paused devices are refused by the server." value={form.isActive} onValueChange={(v) => setForm({ ...form, isActive: v })} /> : null}
      </View>
    </Sheet>
  );
}

function Punches({ devices }) {
  const [result, setResult] = useState('');
  const [limit, setLimit] = useState(20);
  const { data, loading } = useFetch('/biometric/punches', { result: result || undefined, limit }, { cache: false });
  const rows = data || [];
  return (
    <Card title="Recent punches" subtitle="What SLMS did with each punch. Kept for 90 days.">
      <Chips options={RESULT_FILTERS} value={result} onChange={(v) => (setResult(v), setLimit(20))} />
      {loading && !data ? <Loading /> : null}
      {!loading && !rows.length ? <AppText variant="small" style={styles.gapTop}>No punches yet.</AppText> : null}
      {rows.map((p) => {
        const r = RESULT[p.result] || { label: p.result, tone: 'gray' };
        return (
          <View key={p._id} style={styles.punch}>
            <View style={styles.flex}>
              <AppText weight="600" numberOfLines={1}>
                {p.student ? `${p.student.name} (#${p.student.memberNo})` : `Device user ${p.deviceUserId}`}
              </AppText>
              <AppText variant="tiny" color={colors.muted}>
                {formatDateTime(p.punchTime)}
                {devices.length > 1 && p.device?.name ? ` · ${p.device.name}` : ''}
              </AppText>
              {p.message ? (
                <AppText variant="tiny" color={colors.muted} numberOfLines={2}>
                  {p.message}
                </AppText>
              ) : null}
            </View>
            <Badge tone={r.tone}>{r.label}</Badge>
          </View>
        );
      })}
      {rows.length >= limit && limit < 100 ? (
        <Button variant="secondary" size="sm" onPress={() => setLimit((n) => Math.min(100, n + 20))} style={styles.gapTop}>
          Show more
        </Button>
      ) : null}
    </Card>
  );
}

export function FingerprintPanel() {
  const toast = useToast();
  const { data, loading, error, refresh, refetch } = useFetch('/biometric', null, { refetchOnFocus: true, cache: false });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [shownKey, setShownKey] = useState(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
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
  const run = async (fn, after) => {
    setBusy(true);
    try {
      const { data: res } = await fn();
      toast.success(res.message);
      after?.(res);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Card title="Fingerprint attendance" subtitle="Each punch checks the student in; the next one checks them out. Same membership and shift rules as QR. QR keeps working.">
        <View style={styles.form}>
          <Toggle label="Use fingerprint attendance" description={canEdit ? 'Off: punches are logged but not counted.' : 'Only the library owner can change this.'} value={settings.enabled} disabled={!canEdit || busy} onValueChange={(v) => saveSettings({ enabled: v })} />
          <SelectField label="Match device user to student by" value={settings.matchBy} options={MATCH} disabled={!canEdit || busy} onChange={(v) => saveSettings({ matchBy: v })} />
          <SelectField label="Ignore repeat punches within" value={String(settings.debounceSeconds)} options={DEBOUNCE} disabled={!canEdit || busy} onChange={(v) => saveSettings({ debounceSeconds: Number(v) })} />
          <View style={styles.badges}>
            <AppText variant="tiny" color={colors.muted}>
              Last 24 hours:
            </AppText>
            {Object.keys(last24h).length ? (
              Object.entries(last24h).map(([k, n]) => (
                <Badge key={k} tone={RESULT[k]?.tone || 'gray'}>
                  {`${RESULT[k]?.label || k}: ${n}`}
                </Badge>
              ))
            ) : (
              <AppText variant="tiny" color={colors.muted}>
                no punches
              </AppText>
            )}
          </View>
        </View>
      </Card>

      <Card title="Devices" action={canEdit ? <Button size="sm" icon={PlusIcon} onPress={() => setEditing({})}>Add</Button> : null}>
        {!devices.length ? <EmptyState icon={FingerprintIcon} title="No fingerprint device yet" message={canEdit ? 'Add your eSSL / ZKTeco machine with its serial number.' : 'Ask the library owner to add one.'} /> : null}
        {devices.map((d) => (
          <View key={d._id} style={styles.device}>
            <View style={styles.flex}>
              <AppText weight="600">{d.name}</AppText>
              <AppText variant="tiny" color={colors.muted}>
                {d.serialNumber} · {d.mode === 'bridge' ? 'LAN bridge' : 'Cloud (ADMS)'}
              </AppText>
              <AppText variant="tiny" color={colors.muted}>
                {d.lastSeenAt ? `Last seen ${formatDateTime(d.lastSeenAt)}` : 'Never connected'} · {d.punchCount || 0} punches
              </AppText>
            </View>
            <Badge tone={!d.isActive ? 'gray' : d.online ? 'green' : 'amber'}>{!d.isActive ? 'Paused' : d.online ? 'Online' : 'Offline'}</Badge>
            {canEdit ? (
              <View style={styles.deviceActions}>
                <Button size="sm" variant="secondary" icon={PencilIcon} onPress={() => setEditing(d)} accessibilityLabel="Edit device" />
                {d.mode === 'bridge' ? <Button size="sm" variant="secondary" icon={KeyRoundIcon} onPress={() => setResetting(d)} accessibilityLabel="Reset bridge key" /> : null}
                <Button size="sm" variant="danger-outline" icon={Trash2Icon} onPress={() => setDeleting(d)} accessibilityLabel="Remove device" />
              </View>
            ) : null}
          </View>
        ))}
      </Card>

      <Card title="How to connect">
        <AppText weight="600">Option 1: Cloud (ADMS)</AppText>
        <AppText variant="small">On the machine: Menu &gt; Comm. &gt; Cloud Server Setting. Enter:</AppText>
        <AppText selectable style={styles.code}>
          {`Server: ${server.admsHost}\nPort: ${server.admsPort}`}
        </AppText>
        <AppText variant="tiny" color={colors.muted}>
          Turn on HTTPS if the machine has it. Older machines without HTTPS should use option 2.
        </AppText>
        <AppText weight="600" style={styles.gapTop}>
          Option 2: LAN bridge
        </AppText>
        <AppText variant="small">For machines on the library Wi-Fi/LAN (port 4370). Run the SLMS bridge program on a PC in the library with this server address, the device serial and its bridge key.</AppText>
        <AppText selectable style={styles.code}>
          {server.baseUrl}
        </AppText>
        <Button variant="secondary" size="sm" icon={Share2Icon} onPress={() => share(`SLMS fingerprint setup\nADMS server: ${server.admsHost}\nPort: ${server.admsPort}\nBridge server: ${server.baseUrl}`)} style={styles.gapTop}>
          Share setup details
        </Button>
        <AppText variant="tiny" color={colors.muted} style={styles.gapTop}>
          Enrol each student on the machine with their {settings.matchBy === 'fingerprintId' ? 'fingerprint ID (set on the student profile)' : 'member number'} as the user ID. Students are still checked out automatically when their shift ends.
        </AppText>
      </Card>

      <Punches devices={devices} />

      <DeviceSheet device={editing} onClose={() => setEditing(null)} onSaved={refetch} onKey={setShownKey} />
      <Sheet visible={Boolean(shownKey)} onClose={() => setShownKey(null)} title="Bridge key" subtitle="Shown only once. Put it in config.json of the bridge program.">
        {shownKey ? (
          <View style={styles.form}>
            <AppText selectable style={styles.code}>
              {shownKey.key}
            </AppText>
            <AppText variant="small">Device serial: {shownKey.device.serialNumber}. Cloud (ADMS) machines do not need this key.</AppText>
            <Button icon={Share2Icon} onPress={() => share(`SLMS bridge key for ${shownKey.device.serialNumber}: ${shownKey.key}`)}>
              Share key
            </Button>
          </View>
        ) : null}
      </Sheet>
      <Dialog
        visible={Boolean(deleting)}
        title="Remove this device?"
        message="It can no longer send punches. Attendance it recorded stays."
        confirmLabel="Remove"
        tone="danger"
        loading={busy}
        onConfirm={() => run(() => api.delete(`/biometric/devices/${deleting._id}`), () => setDeleting(null))}
        onCancel={() => setDeleting(null)}
      />
      <Dialog
        visible={Boolean(resetting)}
        title="Create a new bridge key?"
        message="The old key stops working at once."
        confirmLabel="Reset key"
        loading={busy}
        onConfirm={() =>
          run(
            () => api.post(`/biometric/devices/${resetting._id}/key`),
            (res) => {
              setResetting(null);
              setShownKey({ key: res.data.bridgeKey, device: res.data.device });
            },
          )
        }
        onCancel={() => setResetting(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  form: { gap: 12 },
  flex: { flex: 1, gap: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  device: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  deviceActions: { flexDirection: 'row', gap: 6, width: '100%', justifyContent: 'flex-end' },
  punch: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  code: { fontFamily: 'monospace', fontSize: 13, backgroundColor: colors.divider, color: colors.ink, padding: 10, borderRadius: 8, marginTop: 6 },
  gapTop: { marginTop: 8 },
});
