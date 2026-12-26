import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { formatClock, formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime, plural } from '../../../lib/format';
import { ArmchairIcon, CalendarCheckIcon, ClockIcon, CreditCardIcon, IdCardIcon, MegaphoneIcon, QrCodeIcon, TriangleAlertIcon } from '../../../components/icons';
import { shiftTime } from '../../../components/ShiftPicker';
import { ImageUploadSheet } from '../../../components/ImageUploadSheet';
import { StreakHomeCard } from '../../../components/StudyStreak';
import { AdBottom, AdMain } from '../../../components/ads/AdSlot';
import { AppText, Avatar, Badge, Banner, Button, Card, EmptyState, ErrorState, Screen, Skeleton, Stat, StatGrid, StatusBadge } from '../../../components/ui';

export default function StudentHome() {
  const { user, library, offline, updateUser } = useAuth();
  const [photoOpen, setPhotoOpen] = useState(false);
  const navigation = useNavigation();
  const { data: d, error, refresh, refreshing } = useFetch('/me/dashboard', null, { refetchOnFocus: true });

  useEffect(() => {
    if (library?.name) navigation.setOptions({ headerTitle: library.name });
  }, [library?.name, navigation]);

  const m = d?.membership || user?.membership || {};
  const live = ['active', 'upcoming', 'suspended'].includes(m.status);
  const shifts = d?.membership?.shifts || m.shifts || [];

  return (
    <Screen tabs onRefresh={refresh} refreshing={refreshing}>
      <View style={styles.hello}>
        <Pressable onPress={() => setPhotoOpen(true)} accessibilityRole="button" accessibilityLabel={user?.avatar ? 'Change profile photo' : 'Add a profile photo'} hitSlop={6}>
          <Avatar uri={user?.avatar} name={user?.name} size={52} />
        </Pressable>
        <View style={styles.helloText}>
          <AppText variant="title">Hi, {user?.name?.split(' ')[0] || 'there'}</AppText>
          <AppText variant="small">Member no. {user?.memberNo ?? '-'}</AppText>
        </View>
      </View>
      <ImageUploadSheet
        visible={photoOpen}
        onClose={() => setPhotoOpen(false)}
        title="Profile photo"
        uploadUrl="/auth/me/avatar"
        removeUrl="/auth/me/avatar"
        field="avatar"
        currentUri={user?.avatar}
        name={user?.name}
        onDone={(data) => updateUser({ avatar: data?.user?.avatar || null })}
      />

      {error && !d ? <ErrorState message={error} onRetry={refresh} /> : null}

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
      {m.status === 'suspended' ? <Banner tone="danger" title="Membership suspended" message={`${d?.membership?.suspendReason ? `Reason: ${d.membership.suspendReason}. ` : ''}You cannot check in until the library resumes it.`} /> : null}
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

      <StreakHomeCard />

      {live && shifts.length ? (
        <Card title={shifts.length > 1 ? 'My shifts' : 'My shift'} action={<StatusBadge status={m.status} />}>
          {shifts.map((x, i) => (
            <View key={String(x.shift)} style={[styles.shiftRow, i > 0 && styles.divided]}>
              <ClockIcon color={colors.primary} size={18} />
              <View style={styles.flex}>
                <AppText variant="subheading">{x.name}</AppText>
                <AppText variant="small">{shiftTime(x)}</AppText>
              </View>
              <View style={styles.seatRow}>
                <ArmchairIcon color={colors.faint} size={16} />
                <AppText variant="subheading">{x.seatNumber || 'Any seat'}</AppText>
              </View>
            </View>
          ))}
          <AppText variant="tiny" style={styles.shiftMeta}>
            {d?.membership?.amount != null ? `${formatCurrency(d.membership.amount)} · ` : ''}
            {m.startDate ? `${formatDate(m.startDate)} - ` : ''}
            {formatDate(m.endDate)}
          </AppText>
          {d?.shiftRequest?.status === 'pending' ? (
            <AppText variant="small" style={styles.shiftMeta}>
              Shift change to {d.shiftRequest.toShiftName} is waiting for the librarian.
            </AppText>
          ) : null}
          <Button size="sm" variant="ghost" onPress={() => router.push('/student/membership')} style={styles.shiftMeta}>
            Change shift
          </Button>
        </Card>
      ) : null}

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

      <AdMain placement="student_home" />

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
      <AdBottom placement="student_home" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hello: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  helloText: { flex: 1 },
  today: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  todayCell: { minWidth: 96, flexGrow: 1, gap: 6 },
  seatRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  access: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  item: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  compactEmpty: { paddingVertical: 12 },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  shiftMeta: { marginTop: 6 },
});
