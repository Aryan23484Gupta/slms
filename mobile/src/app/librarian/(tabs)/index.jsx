import { useEffect } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { WEB_URL } from '../../../config';
import { formatCurrency, formatDate, formatDayKey, formatMinutes, formatTime } from '../../../lib/format';
import { ArmchairIcon, CreditCardIcon, DoorOpenIcon, IdCardIcon, PhoneIcon, ScanLineIcon, UsersIcon, WalletIcon } from '../../../components/icons';
import { BarChart } from '../../../components/BarChart';
import { LibraryStatusBanner } from '../../../components/LibraryStatusBanner';
import { OfflineBanner } from '../../../components/OfflineBanner';
import { AppText, Avatar, Banner, Button, Card, EmptyState, ErrorState, IconButton, Screen, Stat, StatGrid } from '../../../components/ui';

export default function LibrarianHome() {
  const { library, offline } = useAuth();
  const navigation = useNavigation();
  const { data: d, error, refresh, refreshing } = useFetch(offline ? null : '/reports/dashboard', null, { refetchOnFocus: true });

  useEffect(() => {
    if (library?.name) navigation.setOptions({ headerTitle: library.name });
  }, [library?.name, navigation]);

  const s = d?.stats;
  const daily = (d?.charts?.dailyAttendance || []).map((p) => ({ label: p.date, value: p.visitors }));
  const totalVisits = daily.reduce((sum, p) => sum + p.value, 0);
  const needsSetup = d && (!d.setup?.planCount || !d.setup?.profileComplete);

  return (
    <Screen tabs onRefresh={offline ? undefined : refresh} refreshing={refreshing}>
      <OfflineBanner />
      <LibraryStatusBanner />
      {error && !d && !offline ? <ErrorState message={error} onRetry={refresh} /> : null}

      <View style={styles.quick}>
        <Button icon={ScanLineIcon} size="lg" onPress={() => router.push('/librarian/scan')} style={styles.flex}>
          Scan QR
        </Button>
        <Button icon={DoorOpenIcon} size="lg" variant="secondary" onPress={() => router.push('/librarian/inside')} style={styles.flex}>
          Inside{s ? ` (${s.presentNow})` : ''}
        </Button>
      </View>

      {needsSetup ? (
        <Banner
          tone="info"
          title="Finish setting up your library"
          message={!d.setup.planCount ? 'Add membership plans and seats on the web dashboard so students can join.' : 'Add a description and facilities so students can find you.'}
          action={WEB_URL ? <Button size="sm" variant="secondary" onPress={() => Linking.openURL(`${WEB_URL}/librarian/dashboard`)}>Open web dashboard</Button> : null}
        />
      ) : null}

      <StatGrid>
        <Stat label="Inside now" icon={DoorOpenIcon} tone="green" value={s ? String(s.presentNow) : '-'} hint={s ? `${s.todayVisitors} visited today` : undefined} onPress={() => router.push('/librarian/inside')} />
        <Stat label="Free seats" icon={ArmchairIcon} tone="blue" value={s ? `${s.availableSeats}` : '-'} hint={s ? `of ${s.totalSeats} · ${s.occupiedSeats} occupied` : undefined} />
        <Stat label="Active members" icon={IdCardIcon} tone="violet" value={s ? String(s.activeMemberships) : '-'} hint={s ? `${s.totalStudents} students · ${s.expiredMemberships} expired` : undefined} onPress={() => router.push('/librarian/students')} />
        <Stat label="Pending dues" icon={WalletIcon} tone={s?.pendingPayments?.count ? 'amber' : 'green'} value={s ? formatCurrency(s.pendingPayments.amount) : '-'} hint={s ? `${s.pendingPayments.count} to confirm` : undefined} onPress={() => router.push('/librarian/payments')} />
        <Stat label="Collected today" icon={CreditCardIcon} tone="green" value={s ? formatCurrency(s.todayRevenue) : '-'} hint={s ? `${formatCurrency(s.monthlyRevenue)} this month` : undefined} />
        <Stat label="Students" icon={UsersIcon} tone="gray" value={s ? String(s.totalStudents) : '-'} hint={s ? `${s.activeAccounts} active accounts` : undefined} />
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

      <Card title="Recent activity" flush>
        {d?.recentActivity?.length ? (
          d.recentActivity.map((a, i) => (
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
  quick: { flexDirection: 'row', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  compact: { paddingVertical: 16 },
});
