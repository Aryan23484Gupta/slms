import { Linking, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useFetch } from '../../../hooks/useFetch';
import { formatDate, formatDateTime } from '../../../lib/format';
import { adPlanState } from '../../../lib/adLayout';
import { MailIcon, PhoneIcon } from '../../../components/icons';
import { AdVisibilitySwitches } from '../../../components/AdVisibilitySwitches';
import { AppText, Avatar, Badge, Button, Card, ErrorState, KeyValue, Loading, Screen, Stat, StatGrid, StatusBadge } from '../../../components/ui';

/** One librarian: account and contact, their library and its numbers, and the library's ad switches. */
export default function LibrarianDetails() {
  const { id } = useLocalSearchParams();
  const { data: u, loading, error, refresh, refreshing, refetch } = useFetch(`/admin/librarians/${id}`);
  if (loading && !u) return <Loading />;
  if (error && !u) return <ErrorState message={error} onRetry={refresh} />;
  const lib = u.library;
  const plan = lib ? adPlanState(lib) : null;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <View style={styles.head}>
          <Avatar uri={u.avatar} name={u.name} size={56} />
          <View style={styles.flex}>
            <AppText variant="heading">{u.name}</AppText>
            <View style={styles.badges}>
              <Badge tone={u.isOwner ? 'blue' : 'gray'}>{u.isOwner ? 'Owner' : 'Staff'}</Badge>
              <Badge tone={u.isActive === false ? 'red' : 'green'}>{u.isActive === false ? 'Disabled' : 'Active'}</Badge>
            </View>
          </View>
        </View>
        <View style={styles.actions}>
          {u.mobile ? (
            <Button variant="secondary" size="sm" icon={PhoneIcon} onPress={() => Linking.openURL(`tel:${u.mobile}`)}>
              Call
            </Button>
          ) : null}
          {u.email ? (
            <Button variant="secondary" size="sm" icon={MailIcon} onPress={() => Linking.openURL(`mailto:${u.email}`)}>
              Email
            </Button>
          ) : null}
        </View>
      </Card>
      <Card title="Account">
        <KeyValue
          items={[
            { label: 'Email', value: u.email || '-' },
            { label: 'Mobile', value: u.mobile || '-' },
            { label: 'Joined', value: formatDate(u.createdAt) },
            { label: 'Last login', value: u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never' },
          ]}
        />
      </Card>
      {lib ? (
        <>
          <StatGrid>
            <Stat label="Students" value={u.counts?.students ?? 0} />
            <Stat label="Active members" value={u.counts?.activeStudents ?? 0} tone="green" />
          </StatGrid>
          <StatGrid>
            <Stat label="Librarians" value={u.counts?.staff ?? 0} tone="violet" />
            <Stat label="Seats" value={lib.seatSummary?.total ?? '-'} tone="amber" />
          </StatGrid>
          <Card title="Library">
            <View style={styles.badges}>
              <StatusBadge status={lib.status} />
            </View>
            <KeyValue
              items={[
                { label: 'Name', value: lib.name },
                { label: 'Library ID', value: lib.libraryId || '-' },
                { label: 'Join code', value: lib.code || '-' },
                { label: 'Address', value: [lib.address, lib.city?.name, lib.state?.name, lib.pincode].filter(Boolean).join(', ') || '-' },
                { label: 'Library contact', value: [lib.contactNumber, lib.email].filter(Boolean).join(' · ') || '-' },
                { label: 'Registered', value: formatDate(lib.createdAt) },
                { label: 'Approved', value: lib.approvedAt ? formatDate(lib.approvedAt) : 'Not yet' },
                lib.statusReason ? { label: 'Status reason', value: lib.statusReason } : null,
              ]}
            />
          </Card>
          <Card title="Ads for this library">
            {plan ? (
              <View style={styles.badges}>
                <Badge tone={plan.tone}>{plan.state === 'paid' ? `Ad-free till ${formatDate(plan.paidUntil)}` : plan.state === 'expired' ? 'Ad plan expired' : 'Free (ads)'}</Badge>
              </View>
            ) : null}
            <AdVisibilitySwitches lib={lib} onSaved={refetch} />
          </Card>
        </>
      ) : (
        <Card>
          <AppText variant="small">This librarian has no library yet.</AppText>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  flex: { flex: 1, gap: 4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
