import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { colors } from '../../theme';
import { formatCurrency, formatDate } from '../../lib/format';
import { LockIcon } from '../../components/icons';
import { AppText, Badge, Banner, Button, Card, EmptyState, ErrorState, Loading, Screen, TextField } from '../../components/ui';

/** Student: ask for a locker, see the request or the locker number and how long it is valid. */
export default function StudentLocker() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch('/me/locker', null, { refetchOnFocus: true, cache: false });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const request = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/me/locker/request', { note: note.trim() || undefined });
      toast.success(data.message);
      setNote('');
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!(await confirm({ title: 'Cancel locker request?', confirmLabel: 'Cancel request', tone: 'danger' }))) return;
    try {
      const { data } = await api.delete(`/me/locker/request/${d.locker._id}`);
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (!d.enabled && !d.locker) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <EmptyState icon={LockIcon} title="No lockers" message="Your library does not offer lockers in the app yet. Ask at the desk." />
      </Screen>
    );
  }

  const l = d.locker;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {l?.status === 'active' ? (
        <Card>
          <View style={styles.tile}>
            <View style={styles.icon}>
              <LockIcon color={colors.primary} size={22} />
            </View>
            <View style={styles.flex}>
              <AppText variant="small">Your locker</AppText>
              <AppText variant="title">{l.lockerNumber}</AppText>
              <AppText variant="small">Valid till {formatDate(l.validUntil)}</AppText>
            </View>
            <Badge tone={l.free ? 'green' : 'blue'}>{l.free ? 'Free' : formatCurrency(l.amount)}</Badge>
          </View>
        </Card>
      ) : null}

      {l?.status === 'pending' ? (
        <Card title="Locker requested" subtitle={`Sent on ${formatDate(l.createdAt)}. The librarian will give you a locker number.`}>
          {l.note ? <AppText variant="small">"{l.note}"</AppText> : null}
          <Button variant="danger-outline" onPress={cancel} style={styles.top}>
            Cancel request
          </Button>
        </Card>
      ) : null}

      {!l ? (
        <Card title="Get a locker" subtitle={`${d.available} of ${d.total} lockers free right now.`}>
          <View style={styles.form}>
            {d.free ? (
              <Banner tone="success" title="Free for you" message="Lockers are free with your full-day / full-night membership." />
            ) : (
              <Banner
                tone="info"
                title={`${formatCurrency(d.price)} per month`}
                message={d.hasMembership ? 'Lockers are free only with Full Day or Full Night plans. Pay at the desk when the librarian gives you a locker.' : 'Lockers are free with Full Day or Full Night plans. Pay at the desk when the librarian gives you a locker.'}
              />
            )}
            {d.last?.status === 'rejected' ? <AppText variant="small" color={colors.dangerText}>Your last request was declined{d.last.rejectReason ? `: ${d.last.rejectReason}` : '.'}</AppText> : null}
            <TextField label="Note for the librarian (optional)" value={note} onChangeText={setNote} maxLength={300} placeholder="e.g. Need it for books and charger" />
            <Button onPress={request} loading={busy}>
              Request a locker
            </Button>
          </View>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  tile: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  icon: { width: 52, height: 52, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 14 },
  top: { marginTop: 14 },
});
