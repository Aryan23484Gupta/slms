import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import api, { getErrorCode, getErrorMessage } from '../../../api/client';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { capitalize, dayKeyOf, formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime, paymentDisplayStatus, todayKey } from '../../../lib/format';
import { dayInputToKey, formatDayInput, joiningDateProblem, keyToDayInput } from '../../../lib/dayInput';
import { scanErrorTitle } from '../../../lib/scanMessages';
import { ArrowLeftRightIcon, CalendarCheckIcon, CreditCardIcon, FingerprintIcon, IdCardIcon, KeyRoundIcon, MailIcon, MessageCircleIcon, PhoneIcon, QrCodeIcon, RefreshCwIcon, RotateCcwIcon, UserMinusIcon, UserPlusIcon, WalletIcon } from '../../../components/icons';
import { AssignPlanSheet } from '../../../components/AssignPlanSheet';
import { ChangePlanSheet } from '../../../components/ChangePlanSheet';
import { MembershipTimeline } from '../../../components/MembershipTimeline';
import { ReactivateSheet } from '../../../components/ReactivateSheet';
import { ReasonSheet } from '../../../components/ReasonSheet';
import { MembershipShiftActions } from '../../../components/MembershipShiftSheets';
import { shiftTime } from '../../../components/ShiftPicker';
import { ImageUploadSheet } from '../../../components/ImageUploadSheet';
import { AppText, Avatar, Badge, Banner, Button, Card, Dialog, Divider, ErrorState, KeyValue, ListItem, Loading, Screen, Sheet, Stat, StatGrid, StatusBadge, TextField } from '../../../components/ui';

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
  const [changeOpen, setChangeOpen] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [reactivating, setReactivating] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [fingerprintOpen, setFingerprintOpen] = useState(false);
  const [joiningOpen, setJoiningOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [qr, setQr] = useState(null);
  const [tempPassword, setTempPassword] = useState(null);
  const [photoOpen, setPhotoOpen] = useState(false);

  useEffect(() => {
    if (d?.student?.name) navigation.setOptions({ title: d.student.name });
  }, [d?.student?.name, navigation]);

  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const s = d.student;
  const m = s.membership || {};
  const recent = d.stats.last30Days;
  const removed = s.enrollment?.status === 'removed';
  const live = ['active', 'upcoming', 'suspended'].includes(m.status);

  const post = async (path, body, after) => {
    try {
      const { data } = await api.post(path, body);
      toast.success(data.message);
      after?.();
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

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
    const ok = await confirm({ title: 'Reset password?', message: `${s.name} will be logged out everywhere and get a temporary password from you.`, confirmLabel: 'Reset password', tone: 'danger' });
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
          <Pressable onPress={() => setPhotoOpen(true)} accessibilityRole="button" accessibilityLabel="Change student photo" hitSlop={6}>
            <Avatar uri={s.avatar} name={s.name} size={60} />
          </Pressable>
          <ImageUploadSheet
            visible={photoOpen}
            onClose={() => setPhotoOpen(false)}
            title={`Photo of ${s.name}`}
            uploadUrl={`/students/${s._id}/avatar`}
            removeUrl={`/students/${s._id}/avatar`}
            field="avatar"
            currentUri={s.avatar}
            name={s.name}
            onDone={() => refetch()}
          />
          <View style={styles.flex}>
            <AppText variant="heading">{s.name}</AppText>
            <AppText variant="small">
              {s.membershipId || `Member no. ${s.memberNo}`}
              {s.studentId ? ` · ${s.idTypeLabel || 'ID'} ${s.idNumberDisplay || s.studentId}` : ''}
            </AppText>
            {s.college ? <AppText variant="small">{s.college}</AppText> : null}
            <View style={styles.badges}>
              {removed ? <StatusBadge status="removed" /> : null}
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

      {removed ? (
        <Banner
          tone="danger"
          title={`Removed ${formatDate(s.enrollment.removedAt)}`}
          message={`${s.enrollment.removalReason ? `Reason: ${s.enrollment.removalReason}. ` : ''}The student cannot check in or buy a plan. Payments and history are kept.`}
          action={
            <Button size="sm" variant="secondary" icon={UserPlusIcon} onPress={() => setRestoring(true)}>
              Restore
            </Button>
          }
        />
      ) : null}

      <Card title="Attendance">
        {d.presence ? (
          <AppText>
            Inside since {formatTime(d.presence.checkIn)}
            {d.presence.seatNumber ? ` · Seat ${d.presence.seatNumber}` : ''}
          </AppText>
        ) : (
          <AppText variant="small">Not inside. Last visit: {d.stats.lastVisit ? formatDateTime(d.stats.lastVisit) : 'never'}.</AppText>
        )}
        <Button style={styles.gapTop} variant={d.presence ? 'secondary' : 'primary'} loading={busy} onPress={() => attendance(d.presence ? 'check-out' : 'check-in')} disabled={s.isActive === false || (removed && !d.presence)}>
          {d.presence ? 'Check out' : 'Check in'}
        </Button>
      </Card>

      <Card title="Membership" action={<StatusBadge status={m.status || 'none'} />}>
        <KeyValue
          items={[
            { label: 'Plan', value: m.planName || '-' },
            m.endDate ? { label: m.status === 'expired' ? 'Ended' : 'Valid till', value: formatDate(m.endDate) } : null,
            m.shifts?.length ? { label: m.shifts.length > 1 ? 'Shifts' : 'Shift', value: m.shifts.map((x) => `${x.name} (${shiftTime(x)})`).join('\n') } : null,
            m.shifts?.length
              ? { label: 'Seat', value: m.shifts.map((x) => (x.seatNumber ? `${x.seatNumber}${m.shifts.length > 1 ? ` in ${x.name}` : ''}` : `No seat${m.shifts.length > 1 ? ` in ${x.name}` : ''}`)).join('\n') }
              : { label: 'Seat', value: d.seats.reserved ? `Reserved: ${d.seats.reserved.number}` : m.seatType === 'fixed' ? 'Fixed seat (not assigned)' : 'Any free seat' },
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
        <View style={styles.planActions}>
          <Button variant="soft" onPress={() => setPlanOpen(true)} disabled={s.isActive === false || removed} style={styles.flex}>
            {live ? 'Renew' : 'Assign a plan'}
          </Button>
          {live ? (
            <Button variant="secondary" icon={ArrowLeftRightIcon} onPress={() => setChangeOpen(true)} disabled={removed} style={styles.flex}>
              Change plan
            </Button>
          ) : null}
        </View>
      </Card>

      <StatGrid>
        <Stat label="Attendance (30 days)" value={`${recent.attendancePercent}%`} hint={`${recent.daysPresent} of ${recent.openDays} open days`} tone="green" />
        <Stat label="Study time (30 days)" value={formatMinutes(recent.totalMinutes)} hint={`avg ${formatMinutes(recent.avgMinutesPerDay)} a day`} tone="violet" />
        <Stat label="All-time study" value={formatMinutes(d.stats.totalMinutes)} hint={`${d.stats.daysPresent} days · ${d.stats.sessions} visits`} />
        <Stat label="Joined" value={formatDate(s.joinedAt || s.createdAt)} hint={s.lastLoginAt ? `Last app login ${formatDate(s.lastLoginAt)}` : 'Not logged in yet'} tone="gray" />
      </StatGrid>

      <Card flush>
        <ListItem icon={CalendarCheckIcon} iconTone="violet" title="Joining date" subtitle={formatDate(s.joinedAt || s.createdAt)} onPress={() => setJoiningOpen(true)} />
        <Divider />
        <ListItem icon={IdCardIcon} iconTone="blue" title="ID card" subtitle="View, download PNG/PDF, issue new QR" onPress={() => router.push(`/librarian/id-card/${s._id}`)} />
        <Divider />
        <ListItem icon={CreditCardIcon} iconTone="green" title="Payments" onPress={() => router.push({ pathname: '/librarian/payments', params: { student: s._id, name: s.name } })} />
        <Divider />
        <ListItem icon={QrCodeIcon} iconTone="blue" title="Show entry QR code" onPress={showQr} />
        <Divider />
        <ListItem icon={RefreshCwIcon} iconTone="amber" title="Issue a new QR code" subtitle="If a printed code was lost" onPress={regenerateQr} />
        <Divider />
        <ListItem icon={KeyRoundIcon} iconTone="red" title="Reset password" onPress={resetPassword} />
        <Divider />
        {!removed ? (
          <>
            <ListItem icon={FingerprintIcon} title="Fingerprint ID" subtitle={s.fingerprintId ? `Device user ${s.fingerprintId}` : `Not set (member no. ${s.memberNo} is used)`} onPress={() => setFingerprintOpen(true)} />
            <Divider />
          </>
        ) : null}
        {removed ? (
          <ListItem icon={UserPlusIcon} iconTone="green" title="Restore to library" onPress={() => setRestoring(true)} />
        ) : (
          <ListItem icon={UserMinusIcon} danger title="Remove from library" subtitle="Keeps payments and history" onPress={() => setRemoving(true)} />
        )}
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
                {ms.change?.fromPlanName ? <AppText variant="tiny">From {ms.change.fromPlanName}</AppText> : null}
                {ms.shifts?.length ? <AppText variant="tiny">{ms.shifts.map((x) => `${x.name}${x.seatNumber ? ` · seat ${x.seatNumber}` : ''}`).join(', ')}</AppText> : null}
                {ms.status === 'suspended' && ms.suspendReason ? <AppText variant="tiny">Suspended: {ms.suspendReason}</AppText> : null}
                <MembershipShiftActions membership={ms} onChanged={refetch} />
                {ms.status === 'cancelled' ? (
                  <AppText variant="tiny">
                    Cancelled {formatDate(ms.cancelledAt)}
                    {ms.cancelledBy?.name ? ` by ${ms.cancelledBy.name}` : ''}
                    {ms.cancelReason ? ` · ${ms.cancelReason}` : ''}
                  </AppText>
                ) : null}
                <View style={styles.rowActions}>
                  {['active', 'upcoming', 'pending', 'suspended'].includes(ms.status) ? (
                    <Button size="sm" variant="danger-outline" onPress={() => setCancelling(ms)}>
                      {ms.status === 'pending' ? 'Decline' : 'Cancel'}
                    </Button>
                  ) : null}
                  {(ms.status === 'expired' || (ms.status === 'cancelled' && !['plan_change', 'student'].includes(ms.cancelType))) && !removed ? (
                    <Button size="sm" variant="ghost" icon={RotateCcwIcon} onPress={() => setReactivating(ms)}>
                      Reactivate
                    </Button>
                  ) : null}
                </View>
              </View>
              <View style={styles.badgeCol}>
                <StatusBadge status={ms.status} />
                {ms.payment ? <StatusBadge status={paymentDisplayStatus(ms.payment)} /> : null}
              </View>
            </View>
          ))
        ) : (
          <AppText variant="small" style={styles.padded}>
            No memberships yet.
          </AppText>
        )}
      </Card>

      <Card title="Activity history" action={<Button size="sm" variant="ghost" onPress={() => setShowHistory((v) => !v)}>{showHistory ? 'Hide' : `Show (${d.history?.length || 0})`}</Button>} flush>
        {showHistory ? <MembershipTimeline events={d.history} /> : null}
      </Card>

      <ChangePlanSheet visible={changeOpen} onClose={() => setChangeOpen(false)} student={s} onDone={refetch} />
      <ReactivateSheet membership={reactivating} onClose={() => setReactivating(null)} onDone={refetch} />
      <ReasonSheet
        visible={Boolean(cancelling)}
        title={cancelling?.status === 'pending' ? 'Decline this request?' : 'Cancel this membership?'}
        message="Entry stops immediately and any fixed seat is released. Record refunds separately under Payments."
        label="Reason (sent to the student)"
        confirmLabel={cancelling?.status === 'pending' ? 'Decline request' : 'Cancel membership'}
        onConfirm={(reason) => post(`/memberships/${cancelling._id}/cancel`, { reason }, () => setCancelling(null))}
        onClose={() => setCancelling(null)}
      />
      <JoiningDateSheet visible={joiningOpen} student={s} onClose={() => setJoiningOpen(false)} onSaved={refetch} />
      <FingerprintIdSheet visible={fingerprintOpen} student={s} onClose={() => setFingerprintOpen(false)} onSaved={refetch} />
      <ReasonSheet
        visible={removing}
        title={`Remove ${s.name}?`}
        message="Open memberships are cancelled, the seat is released, the QR code / ID card and fingerprint ID stop working and the student is logged out and cannot log in. Payments, receipts and attendance history are kept. The student can register again as a new student, and you can restore this record later."
        label="Reason for removal (shared with the student)"
        confirmLabel="Remove student"
        onConfirm={(reason) => post(`/students/${s._id}/remove`, { reason }, () => setRemoving(false))}
        onClose={() => setRemoving(false)}
      />
      <ReasonSheet
        visible={restoring}
        tone="primary"
        optional
        title={`Restore ${s.name}?`}
        message="The student can use the library again. Cancelled memberships stay cancelled: reactivate one or assign a new plan afterwards."
        label="Note (optional)"
        confirmLabel="Restore student"
        onConfirm={(reason) => post(`/students/${s._id}/restore`, reason ? { reason } : {}, () => setRestoring(false))}
        onClose={() => setRestoring(false)}
      />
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
        message={`${tempPassword}\n\nShare it with ${s.name} privately. They should change it after logging in.`}
        confirmLabel="Done"
        cancelLabel="Close"
        onConfirm={() => setTempPassword(null)}
        onCancel={() => setTempPassword(null)}
      />
    </Screen>
  );
}

/** The day the student joined the library, for students who joined before they were added to the app. */
function JoiningDateSheet({ visible, student, onClose, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = student?.joinedAt || student?.createdAt;
  useEffect(() => {
    if (!visible) return;
    setValue(keyToDayInput(dayKeyOf(current)));
    setError('');
  }, [visible, current]);
  const save = async () => {
    const problem = joiningDateProblem(value, todayKey());
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      await api.put(`/students/${student._id}`, { joiningDate: dayInputToKey(value) });
      toast.success('Joining date saved');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Joining date"
      subtitle="The day this student joined your library. Membership dates and fees do not change."
      footer={
        <Button loading={busy} onPress={save} full>
          Save
        </Button>
      }
    >
      <TextField label="Joining date" value={value} onChangeText={(v) => setValue(formatDayInput(v))} error={error} keyboardType="number-pad" placeholder="DD/MM/YYYY" maxLength={10} hint="Day, month and year, for example 01/04/2024" />
    </Sheet>
  );
}

/** The user number this student has on the fingerprint machine (used when the library matches by fingerprint ID). */
function FingerprintIdSheet({ visible, student, onClose, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) setValue(student?.fingerprintId || '');
  }, [visible, student?.fingerprintId]);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/biometric/students/${student._id}`, { fingerprintId: value.trim() });
      toast.success(data.message);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Fingerprint ID"
      subtitle="The user ID this student has on the fingerprint machine. Leave empty to remove it."
      footer={
        <Button loading={busy} onPress={save} full>
          Save
        </Button>
      }
    >
      <TextField label="Fingerprint ID" value={value} onChangeText={(v) => setValue(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={9} placeholder="e.g. 105" hint={`Only needed when the library matches by fingerprint ID. Otherwise the member no. (${student?.memberNo}) is used.`} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  identity: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  badges: { flexDirection: 'row', gap: 6, marginTop: 4 },
  contact: { flexDirection: 'row', gap: 8, marginTop: 14 },
  gapTop: { marginTop: 12 },
  history: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowActions: { flexDirection: 'row', gap: 8, marginTop: 6 },
  badgeCol: { alignItems: 'flex-end', gap: 6 },
  planActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  padded: { padding: 16 },
  qr: { width: 260, height: 260, alignSelf: 'center' },
});
