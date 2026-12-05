import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { durationLabel, formatClock, formatCurrency } from '../../lib/format';
import { colors } from '../../theme';
import { LayersIcon } from '../../components/icons';
import { AppText, Badge, Banner, Button, Card, EmptyState, ErrorState, Loading, Screen, Segmented, Sheet, StatusBadge, TextField, Toggle } from '../../components/ui';

const SEATS = [
  { value: 'flexible', label: 'Any free seat' },
  { value: 'fixed', label: 'Fixed seat' },
];
const STATUS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Hidden' },
];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const BLANK = { name: '', durationDays: '30', price: '', description: '', benefits: '', seatType: 'flexible', fullDay: true, startTime: '06:00', endTime: '14:00', status: 'active' };

function PlanSheet({ plan, visible, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!visible) return;
    setErrors({});
    setForm(
      plan
        ? {
            name: plan.name,
            durationDays: String(plan.durationDays),
            price: String(plan.price),
            description: plan.description || '',
            benefits: (plan.benefits || []).join('\n'),
            seatType: plan.seatType || 'flexible',
            fullDay: plan.accessRules?.fullDay !== false,
            startTime: plan.accessRules?.startTime || '06:00',
            endTime: plan.accessRules?.endTime || '14:00',
            status: plan.status,
          }
        : BLANK,
    );
  }, [visible, plan]);

  const save = async () => {
    const found = {};
    if (!form.name.trim()) found.name = 'Enter a plan name';
    if (!(Number(form.durationDays) >= 1 && Number(form.durationDays) <= 1095)) found.durationDays = 'Duration must be 1-1095 days';
    if (form.price === '' || Number(form.price) < 0) found.price = 'Enter the price';
    if (!form.fullDay && (!TIME.test(form.startTime) || !TIME.test(form.endTime))) found.accessRules = 'Use 24-hour times like 06:00 and 14:00';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    const body = {
      name: form.name.trim(),
      durationDays: Number(form.durationDays),
      price: Number(form.price),
      description: form.description.trim(),
      benefits: form.benefits
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean),
      seatType: form.seatType,
      accessRules: { fullDay: form.fullDay, ...(form.fullDay ? {} : { startTime: form.startTime, endTime: form.endTime }) },
      status: form.status,
    };
    try {
      const { data } = plan ? await api.put(`/memberships/plans/${plan._id}`, body) : await api.post('/memberships/plans', body);
      toast.success(data.message);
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
      visible={visible}
      onClose={onClose}
      title={plan ? `Edit ${plan.name}` : 'New plan'}
      footer={
        <Button onPress={save} loading={busy}>
          Save plan
        </Button>
      }
    >
      <TextField label="Plan name" required value={form.name} onChangeText={set('name')} error={errors.name} maxLength={80} />
      <View style={styles.row}>
        <TextField label="Duration (days)" required value={form.durationDays} onChangeText={(v) => set('durationDays')(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.durationDays} style={styles.flex} />
        <TextField label="Price (₹)" required value={form.price} onChangeText={(v) => set('price')(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.price} style={styles.flex} />
      </View>
      <TextField label="Description" value={form.description} onChangeText={set('description')} multiline maxLength={1000} />
      <TextField label="Benefits" value={form.benefits} onChangeText={set('benefits')} multiline hint="One per line (e.g. AC hall, Wi-Fi, Locker). Up to 15." error={errors.benefits} />
      <AppText variant="label">Seat</AppText>
      <Segmented options={SEATS} value={form.seatType} onChange={set('seatType')} />
      <Toggle label="Full-day access" description="Turn off for shift plans (entry only between the times below)." value={form.fullDay} onValueChange={set('fullDay')} />
      {!form.fullDay ? (
        <View style={styles.row}>
          <TextField label="Entry from (HH:MM)" value={form.startTime} onChangeText={set('startTime')} style={styles.flex} maxLength={5} />
          <TextField label="Entry until (HH:MM)" value={form.endTime} onChangeText={set('endTime')} style={styles.flex} maxLength={5} />
        </View>
      ) : null}
      {errors.accessRules || errors['accessRules.startTime'] || errors['accessRules.endTime'] ? (
        <AppText variant="small" color={colors.dangerText}>
          {errors.accessRules || errors['accessRules.startTime'] || errors['accessRules.endTime']}
        </AppText>
      ) : null}
      <AppText variant="label">Visibility</AppText>
      <Segmented options={STATUS} value={form.status} onChange={set('status')} />
      <AppText variant="tiny">Changing a plan never changes existing memberships: they keep the price and duration they were bought with.</AppText>
    </Sheet>
  );
}

export default function Plans() {
  const { data, loading, error, refresh, refreshing, refetch } = useFetch('/memberships/plans', null, { refetchOnFocus: true });
  const { data: library } = useFetch('/libraries/mine');
  const [editing, setEditing] = useState(undefined);
  const owner = library?.isOwner !== false;

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {!owner ? <Banner tone="info" message="Only the library owner can create or change plans and prices." /> : null}
      {owner ? (
        <Button icon={LayersIcon} onPress={() => setEditing(null)}>
          New plan
        </Button>
      ) : null}
      {data.length ? (
        data.map((p) => (
          <Card key={p._id} title={p.name} subtitle={`${durationLabel(p.durationDays)} · ${formatCurrency(p.price)}`} action={<StatusBadge status={p.status} />} onPress={owner ? () => setEditing(p) : undefined}>
            <View style={styles.badges}>
              <Badge tone={p.seatType === 'fixed' ? 'amber' : 'blue'}>{p.seatType === 'fixed' ? 'Fixed seat' : 'Any free seat'}</Badge>
              <Badge>{p.accessRules?.fullDay === false ? `${formatClock(p.accessRules.startTime)} - ${formatClock(p.accessRules.endTime)}` : 'Full day'}</Badge>
            </View>
            {p.description ? <AppText variant="small">{p.description}</AppText> : null}
            {p.benefits?.length ? <AppText variant="small">{p.benefits.map((b) => `• ${b}`).join('\n')}</AppText> : null}
            <AppText variant="tiny">{p.activeMembers ?? 0} active member(s)</AppText>
          </Card>
        ))
      ) : (
        <EmptyState icon={LayersIcon} title="No plans yet" message="Create daily, monthly or custom plans. Students see active plans in the app and on your library page." />
      )}
      <PlanSheet visible={editing !== undefined} plan={editing} onClose={() => setEditing(undefined)} onSaved={refetch} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
});
