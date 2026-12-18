import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import api, { getErrorMessage } from '../../../api/client';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { formatDate, formatDateTime } from '../../../lib/format';
import { colors } from '../../../theme';
import { CircleCheckIcon } from '../../../components/icons';
import { LibraryLogo } from '../../../components/LibraryCard';
import { ReasonSheet } from '../../../components/ReasonSheet';
import { AdVisibilitySwitches } from '../../../components/AdVisibilitySwitches';
import { AppText, Badge, Button, Card, ErrorState, KeyValue, Loading, Screen, SelectField, Segmented, StatusBadge, TextField } from '../../../components/ui';

/** Review one library registration: approve, reject, suspend or reactivate. */
export default function LibraryReview() {
  const { id } = useLocalSearchParams();
  const toast = useToast();
  const { data: lib, loading, error, refresh, refreshing, refetch } = useFetch(`/admin/libraries/${id}`);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (status, reason) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/libraries/${id}/status`, { status, reason: reason || undefined });
      toast.success(data.message);
      setAction(null);
      if (status === 'approved') router.back();
      else refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !lib) return <Loading />;
  if (error && !lib) return <ErrorState message={error} onRetry={refresh} />;

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <View style={styles.head}>
          <LibraryLogo library={lib} size={52} />
          <View style={styles.flex}>
            <AppText variant="heading">{lib.name}</AppText>
            <AppText variant="small">
              {lib.libraryId} · registered {formatDate(lib.createdAt)}
            </AppText>
            <View style={styles.badges}>
              <StatusBadge status={lib.status} />
            </View>
          </View>
        </View>
        {lib.statusReason ? (
          <AppText variant="small" style={styles.reason}>
            Reason: {lib.statusReason}
          </AppText>
        ) : null}
      </Card>
      <Card title="Details">
        <KeyValue
          items={[
            { label: 'Address', value: [lib.address, lib.city?.name, lib.state?.name].filter(Boolean).join(', ') + (lib.pincode ? ` - ${lib.pincode}` : '') },
            { label: 'Library contact', value: lib.contactNumber || '-' },
            { label: 'Owner', value: lib.owner?.name || '-' },
            { label: 'Owner email', value: lib.owner?.email || '-' },
            { label: 'Owner mobile', value: lib.owner?.mobile || '-' },
            { label: 'Owner last login', value: lib.owner?.lastLoginAt ? formatDateTime(lib.owner.lastLoginAt) : 'Never' },
            lib.counts ? { label: 'Seats / plans / students', value: `${lib.counts.seats} / ${lib.counts.plans} / ${lib.counts.students}` } : null,
            { label: 'Join code', value: lib.code || '-' },
          ]}
        />
      </Card>
      <AdsPlanCard lib={lib} onSaved={refetch} />
      {lib.description ? (
        <Card title="About">
          <AppText>{lib.description}</AppText>
        </Card>
      ) : null}
      <AppText variant="tiny" color={colors.muted}>
        Before approving, verify that the library exists: call the contact number and check the address and the owner's identity. Every decision is recorded in the audit log and the librarian is notified.
      </AppText>
      <View style={styles.actions}>
        {lib.status === 'pending' ? (
          <>
            <Button variant="success" icon={CircleCheckIcon} loading={busy && !action} onPress={() => run('approved')}>
              Approve
            </Button>
            <Button variant="danger-outline" onPress={() => setAction('rejected')}>
              Reject
            </Button>
          </>
        ) : null}
        {lib.status === 'approved' ? (
          <Button variant="danger-outline" onPress={() => setAction('suspended')}>
            Suspend
          </Button>
        ) : null}
        {['rejected', 'suspended'].includes(lib.status) ? (
          <Button variant="success" loading={busy} onPress={() => run('approved')}>
            {lib.status === 'suspended' ? 'Reactivate' : 'Approve'}
          </Button>
        ) : null}
      </View>
      <ReasonSheet
        visible={Boolean(action)}
        title={action === 'rejected' ? 'Reject this registration?' : 'Suspend this library?'}
        message={action === 'suspended' ? 'The library disappears from search, students cannot log in and the librarian cannot make changes.' : 'The librarian can edit the details and resubmit.'}
        label="Reason (sent to the librarian)"
        confirmLabel={action === 'rejected' ? 'Reject' : 'Suspend'}
        onConfirm={(reason) => run(action, reason)}
        onClose={() => setAction(null)}
      />
    </Screen>
  );
}

const LIBRARY_AD_SOURCES = [
  { value: 'inherit', label: 'Same as main switch' },
  { value: 'off', label: 'Off (no ads)' },
  { value: 'local', label: 'Local only' },
  { value: 'google', label: 'Google only' },
  { value: 'both', label: 'Both' },
];
const istDay = (v) => (v ? new Date(new Date(v).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : '');

/** Ads source for this library and its "Remove ads" plan (paid until a date = no librarian ads). */
function AdsPlanCard({ lib, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({
      adSource: lib.adSource || 'inherit',
      tier: lib.adPlan?.tier || 'free',
      paidUntil: istDay(lib.adPlan?.paidUntil),
      note: lib.adPlan?.note || '',
    });
  }, [lib]);
  if (!form) return null;

  const paidUntil = lib.adPlan?.paidUntil ? new Date(lib.adPlan.paidUntil) : null;
  const active = lib.adPlan?.tier === 'paid' && paidUntil && paidUntil > new Date();
  const expired = lib.adPlan?.tier === 'paid' && paidUntil && paidUntil <= new Date();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const extend = () => {
    const base = paidUntil && paidUntil > new Date() ? paidUntil : new Date();
    setForm((f) => ({ ...f, tier: 'paid', paidUntil: istDay(new Date(base.getTime() + 30 * 86400000)) }));
  };

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/libraries/${lib._id}/ads`, {
        adSource: form.adSource,
        tier: form.tier,
        paidUntil: form.tier === 'paid' ? form.paidUntil || undefined : form.paidUntil || null,
        note: form.note,
      });
      toast.success(data.message || 'Library ads updated');
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Ads & plan">
      <View style={styles.badges}>
        <Badge tone={active ? 'green' : expired ? 'red' : 'gray'}>
          {active ? `Paid until ${formatDate(paidUntil)}` : expired ? `Plan expired ${formatDate(paidUntil)}` : 'Free plan (shows ads)'}
        </Badge>
      </View>
      <AdVisibilitySwitches lib={lib} onSaved={onSaved} />
      <View style={styles.form}>
        <SelectField label="Ad source for this library" value={form.adSource} options={LIBRARY_AD_SOURCES} onChange={set('adSource')} />
        <Segmented
          options={[
            { value: 'free', label: 'Free (ads)' },
            { value: 'paid', label: 'Paid (no librarian ads)' },
          ]}
          value={form.tier}
          onChange={set('tier')}
        />
        {form.tier === 'paid' ? (
          <TextField label="Paid until (YYYY-MM-DD)" value={form.paidUntil} onChangeText={set('paidUntil')} hint="Hides librarian ads until this day; students still see ads. Ads come back by themselves after it." />
        ) : null}
        <TextField label="Note" value={form.note} onChangeText={set('note')} placeholder="e.g. Paid ₹499 by UPI" maxLength={300} />
        <View style={styles.row}>
          <Button variant="secondary" size="sm" onPress={extend}>
            +30 days paid
          </Button>
          <Button size="sm" loading={busy} onPress={save}>
            Save ads & plan
          </Button>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12, marginTop: 10 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  flex: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badges: { flexDirection: 'row', marginTop: 4 },
  reason: { marginTop: 10 },
  actions: { gap: 10 },
});
