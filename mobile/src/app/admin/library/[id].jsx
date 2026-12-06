import { useState } from 'react';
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
import { AppText, Button, Card, ErrorState, KeyValue, Loading, Screen, StatusBadge } from '../../../components/ui';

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
        message={action === 'suspended' ? 'The library disappears from search, students cannot sign in and the librarian cannot make changes.' : 'The librarian can edit the details and resubmit.'}
        label="Reason (sent to the librarian)"
        confirmLabel={action === 'rejected' ? 'Reject' : 'Suspend'}
        onConfirm={(reason) => run(action, reason)}
        onClose={() => setAction(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badges: { flexDirection: 'row', marginTop: 4 },
  reason: { marginTop: 10 },
  actions: { gap: 10 },
});
