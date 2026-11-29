import { useEffect, useState } from 'react';
import { Image, Linking, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import api, { getErrorCode, getErrorMessage } from '../../../api/client';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { capitalize, formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime } from '../../../lib/format';
import { scanErrorTitle } from '../../../lib/scanMessages';
import { KeyRoundIcon, MailIcon, MessageCircleIcon, PhoneIcon, QrCodeIcon, RefreshCwIcon, WalletIcon } from '../../../components/icons';
import { AssignPlanSheet } from '../../../components/AssignPlanSheet';
import { AppText, Avatar, Badge, Banner, Button, Card, Dialog, Divider, ErrorState, KeyValue, ListItem, Loading, Screen, Sheet, Stat, StatGrid, StatusBadge } from '../../../components/ui';

function ContactButton({ icon: Icon, label, onPress }) {
  return (
    <Button variant="soft" size="sm" icon={Icon} onPress={onPress} style={styles.flex} accessibilityLabel={label}>
      {label}
    </Button>
  );
}

export default function StudentProfile() {
  const { id } = useLocalSearchParams();
  const navigation = useNavigation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch(`/students/${id}`, null, { refetchOnFocus: true });
  const [busy, setBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [qr, setQr] = useState(null);
  const [tempPassword, setTempPassword] = useState(null);

  useEffect(() => {
    if (d?.student?.name) navigation.setOptions({ title: d.student.name });
  }, [d?.student?.name, navigation]);

  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const s = d.student;
  const m = s.membership || {};
  const recent = d.stats.last30Days;

  const attendance = async (action) => {
    setBusy(true);
    try {
      const { data } = await api.post(action === 'check-in' ? '/attendance/check-in' : '/attendance/check-out', { studentId: s._id });
      toast.success(data.message);
      if (data.data?.warning) toast.info(data.data.warning);
      refetch();
    } catch (err) {
      toast.error(`${scanErrorTitle(getErrorCode(err))}: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const showQr = async () => {
    try {
      const { data } = await api.get(`/students/${s._id}/qr`);
      setQr(data.data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const regenerateQr = async () => {
    const ok = await confirm({ title: 'Issue a new QR code?', message: 'Printed or saved copies of the old code will stop working. The student’s app picks up the new code automatically.', confirmLabel: 'Issue new code', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.post(`/students/${s._id}/qr/regenerate`);
      setQr(data.data);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const resetPassword = async () => {
    const ok = await confirm({ title: 'Reset password?', message: `${s.name} will be signed out everywhere and get a temporary password from you.`, confirmLabel: 'Reset password', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.post(`/students/${s._id}/reset-password`);
      setTempPassword(data.data.tempPassword);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const phone = String(s.mobile || '').replace(/\D/g, '');

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <View style={styles.identity}>
          <Avatar uri={s.avatar} name={s.name} size={60} />
          <View style={styles.flex}>
            <AppText variant="heading">{s.name}</AppText>
            <AppText variant="small">
              Member no. {s.memberNo}
              {s.studentId ? ` · ID ${s.studentId}` : ''}
            </AppText>
            {s.college ? <AppText variant="small">{s.college}</AppText> : null}
            <View style={styles.badges}>
              {s.isActive === false ? <StatusBadge status="inactive" /> : null}
              {d.presence ? <Badge tone="green" dot>Inside</Badge> : null}
            </View>
          </View>
        </View>
        <View style={styles.contact}>
          <ContactButton icon={PhoneIcon} label="Call" onPress={() => Linking.openURL(`tel:${phone}`)} />
          <ContactButton icon={MessageCircleIcon} label="WhatsApp" onPress={() => Linking.openURL(`https://wa.me/91${phone.slice(-10)}`)} />
          <ContactButton icon={MailIcon} label="Email" onPress={() => Linking.openURL(`mailto:${s.email}`)} />
        </View>
      </Card>

      <Card title="Attendance">
        {d.presence ? (
          <AppText>
            Inside since {formatTime(d.presence.checkIn)}
            {d.presence.seatNumber ? ` · Seat ${d.presence.seatNumber}` : ''}
          </AppText>
        ) : (
          <AppText variant="small">Not inside. Last visit: {d.stats.lastVisit ? formatDateTime(d.stats.lastVisit) : 'never'}.</AppText>
        )}
        <Button style={styles.gapTop} variant={d.presence ? 'secondary' : 'primary'} loading={busy} onPress={() => attendance(d.presence ? 'check-out' : 'check-in')} disabled={s.isActive === false}>
          {d.presence ? 'Check out' : 'Check in'}
        </Button>
      </Card>

      <Card title="Membership" action={<StatusBadge status={m.status || 'none'} />}>
        <KeyValue
          items={[
            { label: 'Plan', value: m.planName || '-' },
            m.endDate ? { label: m.status === 'expired' ? 'Ended' : 'Valid till', value: formatDate(m.endDate) } : null,
            { label: 'Seat', value: d.seats.reserved ? `Reserved: ${d.seats.reserved.number}` : m.seatType === 'fixed' ? 'Fixed seat (not assigned)' : 'Any free seat' },
          ]}
        />
        {d.pendingPayments.count ? (
          <Banner
            tone="warning"
            style={styles.gapTop}
            title={`Due: ${formatCurrency(d.pendingPayments.amount)}`}
            message={`${d.pendingPayments.count} pending ${d.pendingPayments.count === 1 ? 'payment' : 'payments'}`}
            action={
              <Button size="sm" variant="secondary" icon={WalletIcon} onPress={() => router.push({ pathname: '/librarian/payments', params: { student: s._id, name: s.name } })}>
                Review
              </Button>
            }
          />
        ) : null}
        <Button style={styles.gapTop} variant="soft" onPress={() => setPlanOpen(true)} disabled={s.isActive === false}>
          {['active', 'upcoming'].includes(m.status) ? 'Renew membership' : 'Assign a plan'}
        </Button>
      </Card>

      <StatGrid>
        <Stat label="Attendance (30 days)" value={`${recent.attendancePercent}%`} hint={`${recent.daysPresent} of ${recent.openDays} open days`} tone="green" />
        <Stat label="Study time (30 days)" value={formatMinutes(recent.totalMinutes)} hint={`avg ${formatMinutes(recent.avgMinutesPerDay)} a day`} tone="violet" />
        <Stat label="All-time study" value={formatMinutes(d.stats.totalMinutes)} hint={`${d.stats.daysPresent} days · ${d.stats.sessions} visits`} />
        <Stat label="Joined" value={formatDate(s.createdAt)} hint={s.lastLoginAt ? `Last app sign-in ${formatDate(s.lastLoginAt)}` : 'Not signed in yet'} tone="gray" />
      </StatGrid>

      <Card flush>
        <ListItem icon={QrCodeIcon} iconTone="blue" title="Show entry QR code" onPress={showQr} />
        <Divider />
        <ListItem icon={RefreshCwIcon} iconTone="amber" title="Issue a new QR code" subtitle="If a printed code was lost" onPress={regenerateQr} />
        <Divider />
        <ListItem icon={KeyRoundIcon} iconTone="red" title="Reset password" onPress={resetPassword} />
      </Card>

      <Card title="Membership history" flush>
        {d.memberships.length ? (
          d.memberships.map((ms, i) => (
            <View key={ms._id} style={[styles.history, i > 0 && styles.divided]}>
              <View style={styles.flex}>
                <AppText variant="subheading">{ms.planSnapshot?.name}</AppText>
                <AppText variant="small">
                  {capitalize(ms.type)} · {ms.status === 'pending' ? 'Starts when paid' : `${formatDate(ms.startDate)} - ${formatDate(ms.endDate)}`} · {formatCurrency(ms.amount)}
                </AppText>
              </View>
              <StatusBadge status={ms.status} />
            </View>
          ))
        ) : (
          <AppText variant="small" style={styles.padded}>
            No memberships yet.
          </AppText>
        )}
      </Card>

      <AssignPlanSheet visible={planOpen} onClose={() => setPlanOpen(false)} student={s} onDone={refetch} />
      <Sheet visible={Boolean(qr)} onClose={() => setQr(null)} title="Entry QR code" subtitle={`${s.name} · #${s.memberNo}`}>
        {qr?.qr ? <Image source={{ uri: qr.qr }} style={styles.qr} resizeMode="contain" accessibilityLabel="Student QR code" /> : null}
        <AppText variant="small" align="center">
          The student can also open this code in their own app.
        </AppText>
      </Sheet>
      <Dialog
        visible={Boolean(tempPassword)}
        title="Temporary password"
        message={`${tempPassword}\n\nShare it with ${s.name} privately. They should change it after signing in.`}
        confirmLabel="Done"
        cancelLabel="Close"
        onConfirm={() => setTempPassword(null)}
        onCancel={() => setTempPassword(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  identity: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  badges: { flexDirection: 'row', gap: 6, marginTop: 4 },
  contact: { flexDirection: 'row', gap: 8, marginTop: 14 },
  gapTop: { marginTop: 12 },
  history: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  padded: { padding: 16 },
  qr: { width: 260, height: 260, alignSelf: 'center' },
});
