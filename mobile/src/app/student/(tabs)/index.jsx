import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { formatClock, formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime, plural } from '../../../lib/format';
import { ArmchairIcon, CalendarCheckIcon, ClockIcon, CreditCardIcon, IdCardIcon, MegaphoneIcon, QrCodeIcon, TriangleAlertIcon } from '../../../components/icons';
import { OfflineBanner } from '../../../components/OfflineBanner';
import { AppText, Badge, Banner, Button, Card, EmptyState, ErrorState, Screen, Skeleton, Stat, StatGrid, StatusBadge } from '../../../components/ui';

export default function StudentHome() {
  const { user, library, offline } = useAuth();
  const navigation = useNavigation();
  const { data: d, error, refresh, refreshing } = useFetch(offline ? null : '/me/dashboard', null, { refetchOnFocus: true });

  useEffect(() => {
    if (library?.name) navigation.setOptions({ headerTitle: library.name });
  }, [library?.name, navigation]);

  const m = d?.membership || user?.membership || {};
  const live = ['active', 'upcoming'].includes(m.status);

  return (
    <Screen tabs onRefresh={offline ? undefined : refresh} refreshing={refreshing}>
      <OfflineBanner />
      <View>
        <AppText variant="title">Hi, {user?.name?.split(' ')[0] || 'there'}</AppText>
        <AppText variant="small">Member no. {user?.memberNo ?? '-'}</AppText>
      </View>

      {error && !d && !offline ? <ErrorState message={error} onRetry={refresh} /> : null}

      {d?.student?.enrollment === 'removed' ? (
        <Banner
          tone="danger"
          title="You have been removed from this library"
          message={`${d.student.removalReason ? `Reason: ${d.student.removalReason}. ` : ''}Your entry QR is disabled. Payments and receipts are still available.`}
        />
      ) : null}
      {d && !live && d.student?.enrollment !== 'removed' ? (
        <Banner
          tone={m.status === 'pending' ? 'info' : 'warning'}
          title={m.status === 'pending' ? 'Your membership request is pending' : m.status === 'expired' ? 'Your membership has expired' : "You don't have an active membership"}
          message={m.status === 'pending' ? 'Complete the payment (cash at the desk, or UPI with your UTR). It starts once the library confirms it.' : 'You need an active plan to check in at the library.'}
          action={
            <Button size="sm" onPress={() => router.push('/student/membership')}>
              {m.status === 'pending' ? 'View request' : 'Choose a plan'}
            </Button>
          }
        />
      ) : null}
      {d?.payments?.pendingCount > 0 && m.status !== 'pending' ? (
        <Banner tone="warning" title={`Payment due: ${formatCurrency(d.payments.pendingAmount)}`} message="Pay at the desk, or by UPI if the library accepts it." action={<Button size="sm" variant="secondary" onPress={() => router.push('/student/payments')}>View payments</Button>} />
      ) : null}

      <Button variant="secondary" icon={IdCardIcon} onPress={() => router.push('/student/id-card')}>
        My ID card
      </Button>
      <Button icon={QrCodeIcon} size="lg" onPress={() => router.push('/student/qr')}>
        Show my entry QR code
      </Button>

      <StatGrid>
        <Stat label="Membership" icon={IdCardIcon} value={d || offline ? <StatusBadge status={m.status || 'none'} /> : <Skeleton width={70} height={22} />} hint={m.planName} />
        <Stat
          label="Valid till"
          icon={CalendarCheckIcon}
          tone={live && d?.membership?.daysLeft <= 3 ? 'amber' : 'blue'}
          value={live ? formatDate(m.endDate) : '-'}
          hint={live && d ? `${plural(d.membership.daysLeft, 'day')} left` : undefined}
        />
        <Stat label="Studied this month" icon={ClockIcon} tone="violet" value={d ? formatMinutes(d.studyTime.monthMinutes) : '-'} hint={d ? `${plural(d.studyTime.monthDays, 'day')} · ${formatMinutes(d.studyTime.totalMinutes)} in total` : undefined} />
        <Stat
          label="Payments"
          icon={CreditCardIcon}
          tone={d?.payments?.pendingCount ? 'amber' : 'green'}
          value={d ? (d.payments.pendingCount ? formatCurrency(d.payments.pendingAmount) : 'All paid') : '-'}
          hint={d?.payments?.last ? `Last paid ${formatDate(d.payments.last.paidAt)}` : undefined}
          onPress={() => router.push('/student/payments')}
        />
      </StatGrid>

      <Card title="Today">
        {d ? (
          <View style={styles.today}>
            <View style={styles.todayCell}>
              <AppText variant="tiny">Status</AppText>
              {d.today.isInside ? <Badge tone="green" dot>Inside since {formatTime(d.today.checkIn)}</Badge> : <Badge>Not inside</Badge>}
            </View>
            <View style={styles.todayCell}>
              <AppText variant="tiny">Studied today</AppText>
              <AppText variant="heading">{formatMinutes(d.today.minutes)}</AppText>
            </View>
            <View style={styles.todayCell}>
              <AppText variant="tiny">Seat</AppText>
              <View style={styles.seatRow}>
                <ArmchairIcon color={colors.faint} size={16} />
                <AppText variant="heading">{d.today.seatNumber || d.seat?.reserved?.number || '-'}</AppText>
              </View>
              {!d.today.seatNumber && d.seat?.reserved ? <AppText variant="tiny">Your fixed seat</AppText> : null}
            </View>
          </View>
        ) : offline ? (
          <AppText variant="small">Connect to the internet to see today's details.</AppText>
        ) : (
          <Skeleton height={48} />
        )}
        {m.accessRules?.fullDay === false ? (
          <View style={styles.access}>
            <TriangleAlertIcon color={colors.warning} size={16} />
            <AppText variant="small" style={styles.flex}>
              Your plan allows entry between {formatClock(m.accessRules.startTime)} and {formatClock(m.accessRules.endTime)}.
            </AppText>
          </View>
        ) : null}
      </Card>

      <Card title="Announcements" action={<Button variant="ghost" size="sm" onPress={() => router.push('/student/notifications')}>All notifications</Button>}>
        {d?.announcements?.length ? (
          d.announcements.map((a, i) => (
            <View key={a._id} style={[styles.item, i > 0 && styles.divided]}>
              <MegaphoneIcon color={colors.faint} size={18} />
              <View style={styles.flex}>
                <AppText variant="subheading">{a.title}</AppText>
                <AppText variant="small" color={colors.text}>
                  {a.message}
                </AppText>
                <AppText variant="tiny">{formatDateTime(a.createdAt)}</AppText>
              </View>
            </View>
          ))
        ) : (
          <EmptyState title="No announcements" style={styles.compactEmpty} />
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  today: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  todayCell: { minWidth: 96, flexGrow: 1, gap: 6 },
  seatRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  access: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  item: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  compactEmpty: { paddingVertical: 12 },
});
