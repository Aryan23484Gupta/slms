import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { formatCurrency, formatDate } from '../../lib/format';
import { colors } from '../../theme';
import { LockIcon, PlusIcon } from '../../components/icons';
import { ReasonSheet } from '../../components/ReasonSheet';
import { StudentSearchSheet } from '../../components/StudentSearchSheet';
import { AppText, Avatar, Badge, Button, Card, Divider, EmptyState, ErrorState, Loading, Screen, Segmented, Sheet, Stat, StatGrid, TextField, Toggle } from '../../components/ui';

/**
 * Lockers: how many the library has and the monthly price (owner), student requests to approve or
 * decline, and lockers in use. Free with Full Day / Full Night memberships.
 */
export default function Lockers() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch('/lockers', null, { refetchOnFocus: true, cache: false });
  const [tab, setTab] = useState('requests');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(null); // { request } or { student } for a direct assignment
  const [declining, setDeclining] = useState(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (d && !form) setForm({ total: String(d.settings.total || ''), price: String(d.settings.price || ''), freeShifts: d.settings.freeShifts || [] });
  }, [d, form]);

  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const saveSettings = async () => {
    setSaving(true);
    try {
      const body = { total: Number(form.total || 0), price: Number(form.price || 0) };
      if (d.shifts.length) body.freeShifts = form.freeShifts;
      const { data } = await api.put('/lockers/settings', body);
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const release = async (l) => {
    if (!(await confirm({ title: `Release locker ${l.lockerNumber}?`, message: `${l.student?.name} will no longer have this locker.`, confirmLabel: 'Release', tone: 'danger' }))) return;
    try {
      const { data } = await api.post(`/lockers/${l._id}/release`, {});
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const decline = async (reason) => {
    try {
      const { data } = await api.post(`/lockers/${declining._id}/reject`, { reason });
      toast.success(data.message);
      setDeclining(null);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const toggleShift = (id, on) => setForm((f) => ({ ...f, freeShifts: on ? [...new Set([...f.freeShifts, id])] : f.freeShifts.filter((x) => x !== id) }));

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <StatGrid>
        <Stat label="Lockers" value={d.summary.total} icon={LockIcon} tone="blue" />
        <Stat label="In use" value={d.summary.occupied} tone="amber" />
        <Stat label="Free" value={d.summary.available} tone="green" />
        <Stat label="Requests" value={d.summary.pending} tone="violet" />
      </StatGrid>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'requests', label: `Requests${d.pending.length ? ` (${d.pending.length})` : ''}` },
          { value: 'active', label: 'In use' },
          { value: 'settings', label: 'Settings' },
        ]}
      />

      {tab === 'requests' ? (
        <Card flush>
          {d.pending.length ? (
            d.pending.map((r, i) => (
              <View key={r._id}>
                {i ? <Divider /> : null}
                <View style={styles.row}>
                  <Avatar uri={r.student?.avatar} name={r.student?.name} size={40} />
                  <View style={styles.flex}>
                    <AppText variant="subheading" numberOfLines={1}>
                      {r.student?.name}
                    </AppText>
                    <AppText variant="small">Requested {formatDate(r.createdAt)}</AppText>
                    {r.note ? <AppText variant="tiny">"{r.note}"</AppText> : null}
                    <Badge tone={r.freeEligible ? 'green' : 'amber'} style={styles.badge}>
                      {r.freeEligible ? 'Free (full day / night plan)' : `${formatCurrency(d.settings.price)} per month`}
                    </Badge>
                  </View>
                </View>
                <View style={styles.actions}>
                  <Button size="sm" variant="success" onPress={() => setApproving({ request: r, student: r.student, free: r.freeEligible })} disabled={!d.freeNumbers.length}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger-outline" onPress={() => setDeclining(r)}>
                    Decline
                  </Button>
                </View>
              </View>
            ))
          ) : (
            <EmptyState icon={LockIcon} title="No locker requests" message="Students can ask for a locker from their app." />
          )}
        </Card>
      ) : null}

      {tab === 'active' ? (
        <>
          <Button icon={PlusIcon} variant="soft" onPress={() => setPicking(true)} disabled={!d.freeNumbers.length}>
            Give a locker to a student
          </Button>
          <Card flush>
            {d.active.length ? (
              d.active.map((l, i) => (
                <View key={l._id}>
                  {i ? <Divider /> : null}
                  <View style={styles.row}>
                    <View style={styles.number}>
                      <AppText variant="heading">{l.lockerNumber}</AppText>
                    </View>
                    <View style={styles.flex}>
                      <AppText variant="subheading" numberOfLines={1}>
                        {l.student?.name}
                      </AppText>
                      <AppText variant="small">
                        {l.free ? 'Free' : formatCurrency(l.amount)} · till {formatDate(l.validUntil)}
                      </AppText>
                    </View>
                    <Button size="sm" variant="secondary" onPress={() => release(l)}>
                      Release
                    </Button>
                  </View>
                </View>
              ))
            ) : (
              <EmptyState icon={LockIcon} title="No lockers in use" />
            )}
          </Card>
        </>
      ) : null}

      {tab === 'settings' && form ? (
        <Card title="Locker settings" subtitle="Lockers are free for students on Full Day or Full Night plans. Only the library owner can change these.">
          <View style={styles.form}>
            <TextField label="Number of lockers" value={form.total} onChangeText={(v) => setForm({ ...form, total: v.replace(/\D/g, '') })} keyboardType="number-pad" hint="Set 0 to stop offering lockers." />
            <TextField label="Locker price per month (Rs.)" value={form.price} onChangeText={(v) => setForm({ ...form, price: v.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" hint="Charged when a locker is given to a student without a full-day or full-night plan. Valid 30 days." />
            {d.shifts.length ? (
              <>
                <AppText variant="label">Free locker with these shifts</AppText>
                {d.shifts.map((s) => (
                  <Toggle key={s._id} label={s.name} description={`${s.startTime} - ${s.endTime}`} value={form.freeShifts.includes(String(s._id))} onValueChange={(on) => toggleShift(String(s._id), on)} />
                ))}
              </>
            ) : (
              <AppText variant="small">Plans without fixed hours (full-day access) get a free locker.</AppText>
            )}
            <Button onPress={saveSettings} loading={saving}>
              Save locker settings
            </Button>
          </View>
        </Card>
      ) : null}

      <ApproveSheet
        visible={Boolean(approving)}
        target={approving}
        freeNumbers={d.freeNumbers}
        price={d.settings.price}
        onClose={() => setApproving(null)}
        onDone={() => {
          setApproving(null);
          refetch();
        }}
      />
      <StudentSearchSheet
        visible={picking}
        onClose={() => setPicking(false)}
        onAction={(student) => {
          setPicking(false);
          setApproving({ student });
        }}
        title="Give a locker"
        subtitle="Find the student by name, member no. or mobile."
        actionLabel="Choose"
      />
      <ReasonSheet
        visible={Boolean(declining)}
        title="Decline this locker request?"
        label="Reason (sent to the student)"
        confirmLabel="Decline request"
        onConfirm={decline}
        onClose={() => setDeclining(null)}
      />
    </Screen>
  );
}

function ApproveSheet({ visible, target, freeNumbers, price, onClose, onDone }) {
  const toast = useToast();
  const [number, setNumber] = useState('');
  const [status, setStatus] = useState('paid');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setNumber(String(freeNumbers[0] || ''));
      setStatus('paid');
      setMethod('cash');
    }
  }, [visible, freeNumbers]);

  const submit = async () => {
    setBusy(true);
    try {
      const body = { lockerNumber: number ? Number(number) : undefined, paymentMethod: method, paymentStatus: status };
      const { data } = target.request ? await api.post(`/lockers/${target.request._id}/approve`, body) : await api.post('/lockers/assign', { ...body, studentId: target.student._id });
      toast.success(data.message);
      onDone();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const paid = target && target.free === false;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Locker for ${target?.student?.name || 'student'}`}
      subtitle={target?.free ? 'Free with their full-day / full-night plan.' : target?.free === false ? `${formatCurrency(price)} for 30 days.` : 'Free with a full-day / full-night plan, otherwise the monthly price is charged.'}
      footer={
        <Button onPress={submit} loading={busy} disabled={!target}>
          Give locker {number || ''}
        </Button>
      }
    >
      <TextField label="Locker number" value={number} onChangeText={(v) => setNumber(v.replace(/\D/g, ''))} keyboardType="number-pad" hint={`Free lockers: ${freeNumbers.slice(0, 20).join(', ')}${freeNumbers.length > 20 ? '…' : ''}`} />
      {target?.free !== true && price > 0 ? (
        <>
          <AppText variant="label">Payment {paid ? '' : '(if charged)'}</AppText>
          <Segmented value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }]} />
          <Segmented value={status} onChange={setStatus} options={[{ value: 'paid', label: 'Received now' }, { value: 'pending', label: 'Collect later' }]} />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  badge: { marginTop: 4 },
  number: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 14 },
});
