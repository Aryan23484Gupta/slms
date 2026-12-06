import { Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useUnreadCount } from '../../../hooks/useUnreadCount';
import { APP_NAME, WEB_URL } from '../../../config';
import { colors } from '../../../theme';
import { ActivityIcon, ArmchairIcon, BadgeCheckIcon, BellIcon, CalendarClockIcon, ChartColumnIcon, CreditCardIcon, DoorOpenIcon, HourglassIcon, IdCardIcon, KeyRoundIcon, LayersIcon, ListChecksIcon, LogOutIcon, MegaphoneIcon, ScrollTextIcon, SettingsIcon, Share2Icon, ShieldCheckIcon, UserRoundIcon } from '../../../components/icons';
import { LibraryLogo } from '../../../components/LibraryCard';
import { AppText, Badge, Button, Card, Divider, ListItem, Screen, StatusBadge } from '../../../components/ui';

export default function LibrarianMore() {
  const { user, library, signOut } = useAuth();
  const confirm = useConfirm();
  const unread = useUnreadCount();

  const shareCode = () =>
    Share.share({
      message: `Join ${library?.name} on ${APP_NAME}: open the app, choose "I'm a student" and enter the library code ${library?.code}.${WEB_URL ? ` Or visit ${WEB_URL}/libraries/${library?.code}` : ''}`,
    }).catch(() => {});

  const logout = async () => {
    if (await confirm({ title: 'Sign out?', confirmLabel: 'Sign out', tone: 'danger' })) await signOut();
  };

  return (
    <Screen tabs>
      <Card>
        <View style={styles.library}>
          <LibraryLogo library={library} size={52} />
          <View style={styles.flex}>
            <AppText variant="heading">{library?.name}</AppText>
            <AppText variant="small">Library ID {library?.libraryId}</AppText>
            <View style={styles.badges}>
              <StatusBadge status={library?.status} />
              {library?.code ? <Badge tone="blue">Join code {library.code}</Badge> : null}
            </View>
          </View>
        </View>
        {library?.code ? (
          <Button variant="soft" icon={Share2Icon} onPress={shareCode} style={styles.share}>
            Share join code with students
          </Button>
        ) : null}
      </Card>
      <AppText variant="label">Daily work</AppText>
      <Card flush>
        <ListItem icon={ShieldCheckIcon} iconTone="amber" title="Payment verification" subtitle="Approve or reject UPI payments (UTR)" onPress={() => router.push('/librarian/verification')} />
        <Divider />
        <ListItem icon={HourglassIcon} iconTone="violet" title="Membership requests" subtitle="Plans chosen by students" onPress={() => router.push('/librarian/requests')} />
        <Divider />
        <ListItem icon={CreditCardIcon} iconTone="green" title="Payments" subtitle="Confirm cash payments, receipts" onPress={() => router.push('/librarian/payments')} />
        <Divider />
        <ListItem icon={IdCardIcon} iconTone="blue" title="Memberships" subtitle="Active, expiring, expired, export" onPress={() => router.push('/librarian/memberships')} />
        <Divider />
        <ListItem icon={ArmchairIcon} iconTone="amber" title="Seats" subtitle="Layout, assign, release, maintenance" onPress={() => router.push('/librarian/seats')} />
        <Divider />
        <ListItem icon={CalendarClockIcon} iconTone="violet" title="Shift management" subtitle="Shifts, shift attendance, change requests" onPress={() => router.push('/librarian/shifts')} />
        <Divider />
        <ListItem icon={BadgeCheckIcon} iconTone="green" title="Verify an ID card" onPress={() => router.push('/librarian/verify')} />
        <Divider />
        <ListItem icon={MegaphoneIcon} iconTone="red" title="Announcements" subtitle="Send notices to all students" onPress={() => router.push('/librarian/announcements')} />
        <Divider />
        <ListItem icon={ChartColumnIcon} iconTone="violet" title="Reports" subtitle="Attendance, revenue, occupancy, PDF/Excel" onPress={() => router.push('/librarian/reports')} />
        <Divider />
        <ListItem icon={BellIcon} iconTone="violet" title="Notifications" right={unread ? <Badge tone="red">{unread}</Badge> : null} onPress={() => router.push('/librarian/notifications')} />
      </Card>
      <AppText variant="label">Library setup</AppText>
      <Card flush>
        <ListItem icon={LayersIcon} iconTone="blue" title="Membership plans" subtitle="Prices, durations, benefits" onPress={() => router.push('/librarian/plans')} />
        <Divider />
        <ListItem icon={SettingsIcon} iconTone="gray" title="Library profile & payments" subtitle="Profile, logo, UPI ID, payment methods" onPress={() => router.push('/librarian/settings')} />
        <Divider />
        <ListItem icon={CalendarClockIcon} iconTone="blue" title="Hours & holidays" onPress={() => router.push('/librarian/hours')} />
        <Divider />
        <ListItem icon={DoorOpenIcon} iconTone="green" title="Seating & entry rules" onPress={() => router.push({ pathname: '/librarian/rules', params: { section: 'seating' } })} />
        <Divider />
        <ListItem icon={ListChecksIcon} iconTone="amber" title="Membership & notification policies" onPress={() => router.push({ pathname: '/librarian/rules', params: { section: 'policies' } })} />
        <Divider />
        <ListItem icon={ScrollTextIcon} iconTone="violet" title="Facilities & rules" onPress={() => router.push('/librarian/facilities')} />
        <Divider />
        <ListItem icon={ActivityIcon} iconTone="gray" title="Activity log" onPress={() => router.push('/librarian/activity')} />
      </Card>
      <Card flush>
        <ListItem icon={UserRoundIcon} title="Profile" subtitle={user?.email} onPress={() => router.push('/librarian/profile')} />
        <Divider />
        <ListItem icon={KeyRoundIcon} title="Change password" onPress={() => router.push('/librarian/password')} />
        <Divider />
        <ListItem icon={LogOutIcon} title="Sign out" danger chevron={false} onPress={logout} />
      </Card>
      <AppText variant="tiny" align="center" color={colors.faint}>
        {APP_NAME} · version 1.0.0
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  library: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  share: { marginTop: 14 },
});
