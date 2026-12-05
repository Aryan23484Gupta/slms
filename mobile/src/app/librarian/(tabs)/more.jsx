import { Linking, Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useUnreadCount } from '../../../hooks/useUnreadCount';
import { APP_NAME, WEB_URL } from '../../../config';
import { colors } from '../../../theme';
import { BellIcon, CreditCardIcon, ExternalLinkIcon, HourglassIcon, KeyRoundIcon, LayersIcon, LogOutIcon, SettingsIcon, Share2Icon, ShieldCheckIcon, UserRoundIcon } from '../../../components/icons';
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
      <Card flush>
        <ListItem icon={ShieldCheckIcon} iconTone="amber" title="Payment verification" subtitle="Approve or reject UPI payments (UTR)" onPress={() => router.push('/librarian/verification')} />
        <Divider />
        <ListItem icon={HourglassIcon} iconTone="violet" title="Membership requests" subtitle="Plans chosen by students" onPress={() => router.push('/librarian/requests')} />
        <Divider />
        <ListItem icon={CreditCardIcon} iconTone="green" title="Payments" subtitle="Confirm cash payments, receipts" onPress={() => router.push('/librarian/payments')} />
        <Divider />
        <ListItem icon={LayersIcon} iconTone="blue" title="Membership plans" subtitle="Prices, durations, benefits" onPress={() => router.push('/librarian/plans')} />
        <Divider />
        <ListItem icon={SettingsIcon} iconTone="gray" title="Library settings" subtitle="Profile, logo, UPI ID, payment methods" onPress={() => router.push('/librarian/settings')} />
        <Divider />
        <ListItem icon={ShieldCheckIcon} iconTone="green" title="Verify an ID card" onPress={() => router.push('/librarian/verify')} />
        <Divider />
        <ListItem icon={BellIcon} iconTone="violet" title="Notifications" right={unread ? <Badge tone="red">{unread}</Badge> : null} onPress={() => router.push('/librarian/notifications')} />
        {WEB_URL ? (
          <>
            <Divider />
            <ListItem icon={ExternalLinkIcon} iconTone="blue" title="Open web dashboard" subtitle="Seats, reports, announcements" onPress={() => Linking.openURL(`${WEB_URL}/librarian/dashboard`)} />
          </>
        ) : null}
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
