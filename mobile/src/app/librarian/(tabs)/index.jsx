import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { formatCurrency, formatDate, formatDateTime, formatDayKey, formatMinutes, formatTime, paymentDisplayStatus } from '../../../lib/format';
import { ArmchairIcon, ChevronRightIcon, CircleCheckIcon, CircleXIcon, CreditCardIcon, DoorOpenIcon, HourglassIcon, IdCardIcon, LockIcon, PhoneIcon, ScanLineIcon, ShieldCheckIcon, UserPlusIcon, UsersIcon, WalletIcon } from '../../../components/icons';
import { BarChart } from '../../../components/BarChart';
import { LibraryStatusBanner } from '../../../components/LibraryStatusBanner';
import { AppText, Avatar, Banner, Button, Card, EmptyState, ErrorState, IconButton, Screen, Stat, StatGrid, StatusBadge } from '../../../components/ui';

/** The home screen's recent lists show only the latest few items. */
const RECENT_LIMIT = 3;
const recent = (list) => (list || []).slice(0, RECENT_LIMIT);

export default function LibrarianHome() {
  const { user, library } = useAuth();
  const navigation = useNavigation();
  const { data: d, error, refresh, refreshing } = useFetch('/reports/dashboard', null, { refetchOnFocus: true });
  // Free locker count: the same overview the Lockers screen uses.
  const lockerOverview = useFetch('/lockers', null, { refetchOnFocus: true });
  const lockers = lockerOverview.data?.summary;
  const refreshAll = () => {
    refresh();
    lockerOverview.refresh();
  };

  useEffect(() => {
    if (library?.name) navigation.setOptions({ headerTitle: library.name });
  }, [library?.name, navigation]);

  const s = d?.stats;
  const daily = (d?.charts?.dailyAttendance || []).map((p) => ({ label: p.date, value: p.visitors }));
  const totalVisits = daily.reduce((sum, p) => sum + p.value, 0);
  const needsSetup = d && (!d.setup?.planCount || !d.setup?.profileComplete);

  return (
    <Screen tabs onRefresh={refreshAll} refreshing={refreshing}>
      <Pressable onPress={() => router.push('/librarian/profile')} style={({ pressed }) => [styles.me, pressed && styles.mePressed]} accessibilityRole="button" accessibilityLabel="Open profile" testID="home-profile">
        <Avatar uri={user?.avatar} name={user?.name} size={40} />
        <View style={styles.flex}>
          <AppText variant="subheading" numberOfLines={1}>
            {user?.name}
          </AppText>
          <AppText variant="small" numberOfLines={1}>
            Profile & settings
          </AppText>
        </View>
        <ChevronRightIcon color={colors.faint} size={18} />
      </Pressable>
      <LibraryStatusBanner />
      {error && !d ? <ErrorState message={error} onRetry={refresh} /> : null}

      <View style={styles.quick}>
        <Button icon={ScanLineIcon} size="lg" onPress={() => router.push('/librarian/scan')} style={styles.flex}>
          Scan QR
        </Button>
        <Button icon={UserPlusIcon} size="lg" variant="secondary" onPress={() => router.push('/librarian/add-student')} style={styles.flex}>
          Add student
        </Button>
      </View>

      {s?.pendingVerifications ? (
        <Banner
          tone="warning"
          title={`${s.pendingVerifications} UPI payment${s.pendingVerifications > 1 ? 's' : ''} to verify · ${formatCurrency(s.pendingVerificationAmount)}`}
          message="Memberships start only after you approve the UTR."
          action={
            <Button size="sm" variant="secondary" onPress={() => router.push('/librarian/verification')}>
              Verify
            </Button>
          }
        />
      ) : null}
      {needsSetup ? (
        <Banner
          tone="info"
          title="Finish setting up your library"
          message={!d.setup.planCount ? 'Add shifts with prices and seats so students can join.' : 'Add a description and facilities so students can find you.'}
          action={<Button size="sm" variant="secondary" onPress={() => router.push(!d.setup.planCount ? '/librarian/shifts' : '/librarian/facilities')}>{!d.setup.planCount ? 'Add shifts' : 'Add facilities'}</Button>}
        />
      ) : null}

      {/* Key numbers in a fixed order: 1 Inside now, 2 Students, 3 Free seats, 4 Free locker, 5 Pending dues, 6 Collected today. */}
      <StatGrid>
        <Stat label="Inside now" icon={DoorOpenIcon} tone="green" value={s ? String(s.presentNow) : '-'} hint={s ? `${s.todayVisitors} visited today` : undefined} onPress={() => router.push('/librarian/inside')} />
        <Stat label="Students" icon={UsersIcon} tone="gray" value={s ? String(s.totalStudents) : '-'} hint={s ? `${s.activeAccounts} active accounts` : undefined} onPress={() => router.navigate({ pathname: '/librarian/students', params: { filter: 'all' } })} />
        <Stat label="Free seats" icon={ArmchairIcon} tone="blue" value={s ? `${s.availableSeats}` : '-'} hint={s ? `of ${s.totalSeats} · ${s.occupiedSeats} occupied` : undefined} onPress={() => router.push('/librarian/seats')} />
        <Stat label="Free locker" icon={LockIcon} tone="violet" value={lockers ? String(lockers.available) : '-'} hint={lockers ? (lockers.total ? `of ${lockers.total} · ${lockers.occupied} in use` : 'No lockers set up') : undefined} onPress={() => router.push('/librarian/lockers')} />
        <Stat label="Pending dues" icon={WalletIcon} tone={s?.pendingPayments?.count ? 'amber' : 'green'} value={s ? formatCurrency(s.pendingPayments.amount) : '-'} hint={s ? `${s.pendingPayments.count} to confirm` : undefined} onPress={() => router.push('/librarian/payments')} />
        <Stat label="Collected today" icon={CreditCardIcon} tone="green" value={s ? formatCurrency(s.todayRevenue) : '-'} hint={s ? `${formatCurrency(s.monthlyRevenue)} this month` : undefined} onPress={() => router.push({ pathname: '/librarian/payments', params: { range: 'today' } })} />
      </StatGrid>

      <AppText variant="label">Memberships & payments</AppText>
      <StatGrid>
        <Stat label="Active students" icon={UsersIcon} tone="green" value={s ? String(s.activeStudents) : '-'} hint={s ? `${s.expiredStudents} expired · ${s.removedStudents} removed` : undefined} onPress={() => router.navigate({ pathname: '/librarian/students', params: { filter: 'active' } })} />
        <Stat label="Pending applications" icon={HourglassIcon} tone="amber" value={s ? String(s.pendingApplications) : '-'} hint={s ? `${s.cancelledMemberships} cancelled memberships` : undefined} onPress={() => router.push('/librarian/requests')} />
        <Stat label="To verify (UPI)" icon={ShieldCheckIcon} tone="amber" value={s ? String(s.pendingVerifications) : '-'} hint={s ? `${s.awaitingUtr} awaiting UTR` : undefined} onPress={() => router.push('/librarian/verification')} />
        <Stat label="Approved / rejected" icon={CircleCheckIcon} tone="green" value={s ? `${s.approvedPayments} / ${s.rejectedPayments}` : '-'} hint="UPI payments" onPress={() => router.push('/librarian/verification')} />
        <Stat label="Total revenue" icon={WalletIcon} tone="green" value={s ? formatCurrency(s.totalRevenue) : '-'} hint="All time · tap for student-wise" onPress={() => router.push('/librarian/revenue')} />
        <Stat label="Cancelled" icon={CircleXIcon} tone="gray" value={s ? String(s.cancelledMemberships) : '-'} hint="Memberships" />
      </StatGrid>
      <Card title="Daily visitors" subtitle="Last 14 days">
        <BarChart
          data={daily}
          formatValue={(v) => `${v} ${v === 1 ? 'student' : 'students'}`}
          formatTick={(v) => String(Math.round(v))}
          formatLabel={(k) => String(Number(k.slice(8, 10)))}
          formatFullLabel={(k) => formatDayKey(k, { weekday: 'short', day: '2-digit', month: 'short' })}
          summary={d ? `${totalVisits} visits in 14 days` : ''}
          emptyText="No visits yet"
        />
      </Card>

      <Card title="Memberships ending this week" flush>
        {d?.upcomingExpirations?.length ? (
          d.upcomingExpirations.map((m, i) => (
            <View key={m._id} style={[styles.row, i > 0 && styles.divided]}>
              <View style={styles.flex}>
                <AppText variant="subheading" onPress={() => m.student?._id && router.push(`/librarian/student/${m.student._id}`)}>
                  {m.student?.name || 'Student'}
                </AppText>
                <AppText variant="small">
                  {m.planSnapshot?.name} · ends {formatDate(m.endDate)}
                </AppText>
              </View>
              {m.student?.mobile ? <IconButton icon={PhoneIcon} color={colors.primary} onPress={() => Linking.openURL(`tel:${m.student.mobile}`)} accessibilityLabel={`Call ${m.student.name}`} /> : null}
            </View>
          ))
        ) : (
          <EmptyState title="No memberships end in the next 7 days" style={styles.compact} />
        )}
      </Card>

      <Card title="Recent payments" flush action={<Button size="sm" variant="ghost" onPress={() => router.push('/librarian/payments')}>All</Button>}>
        {d?.recentPayments?.length ? (
          recent(d.recentPayments).map((p, i) => (
            <View key={p._id} style={[styles.row, i > 0 && styles.divided]}>
              <Avatar uri={p.student?.avatar} name={p.student?.name} size={36} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1}>
                  {p.student?.name || 'Student'}
                </AppText>
                <AppText variant="small" numberOfLines={1}>
                  {String(p.method || '').toUpperCase()}
                  {p.utr ? ` · UTR ${p.utr}` : ''} · {formatDateTime(p.paidAt || p.updatedAt)}
                </AppText>
              </View>
              <View style={styles.payRight}>
                <AppText variant="subheading">{formatCurrency(p.amount)}</AppText>
                <StatusBadge status={paymentDisplayStatus(p)} />
              </View>
            </View>
          ))
        ) : (
          <EmptyState title="No payments yet" style={styles.compact} />
        )}
      </Card>
      <Card title="Recent registrations" flush action={<Button size="sm" variant="ghost" onPress={() => router.navigate({ pathname: '/librarian/students', params: { filter: 'all' } })}>All</Button>}>
        {d?.recentStudents?.length ? (
          recent(d.recentStudents).map((st, i) => (
            <View key={st._id} style={[styles.row, i > 0 && styles.divided]}>
              <Avatar uri={st.avatar} name={st.name} size={36} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1} onPress={() => router.push(`/librarian/student/${st._id}`)}>
                  {st.name}
                </AppText>
                <AppText variant="small">Joined {formatDate(st.createdAt)}</AppText>
              </View>
              <StatusBadge status={st.membership?.status || 'none'} />
            </View>
          ))
        ) : (
          <EmptyState title="No students yet" style={styles.compact} />
        )}
      </Card>
      <Card title="Recent activity" flush>
        {d?.recentActivity?.length ? (
          recent(d.recentActivity).map((a, i) => (
            <View key={`${a._id}-${a.type}`} style={[styles.row, i > 0 && styles.divided]}>
              <Avatar uri={a.student?.avatar} name={a.student?.name} size={36} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1}>
                  {a.student?.name || 'Student'}
                </AppText>
                <AppText variant="small">
                  {a.type === 'check-in' ? 'Checked in' : a.autoClosed ? 'Checked out automatically' : 'Checked out'} at {formatTime(a.at)}
                  {a.seatNumber ? ` · Seat ${a.seatNumber}` : ''}
                  {a.type === 'check-out' && a.durationMinutes ? ` · ${formatMinutes(a.durationMinutes)}` : ''}
                </AppText>
              </View>
            </View>
          ))
        ) : (
          <EmptyState title="No check-ins yet" style={styles.compact} />
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4, paddingHorizontal: 4, borderRadius: 12 },
  mePressed: { backgroundColor: colors.divider },
  quick: { flexDirection: 'row', gap: 10 },
  payRight: { alignItems: 'flex-end', gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  compact: { paddingVertical: 16 },
});
