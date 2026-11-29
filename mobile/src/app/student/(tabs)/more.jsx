import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useUnreadCount } from '../../../hooks/useUnreadCount';
import { APP_NAME } from '../../../config';
import { ArmchairIcon, BellIcon, CreditCardIcon, KeyRoundIcon, LibraryIcon, LogOutIcon, UserRoundIcon } from '../../../components/icons';
import { AppText, Avatar, Badge, Card, Divider, ListItem, Screen } from '../../../components/ui';

export default function StudentMore() {
  const { user, library, signOut } = useAuth();
  const confirm = useConfirm();
  const unread = useUnreadCount();

  const logout = async () => {
    if (await confirm({ title: 'Sign out?', message: 'Your entry QR code will be removed from this phone.', confirmLabel: 'Sign out', tone: 'danger' })) await signOut();
  };

  return (
    <Screen tabs>
      <Card onPress={() => router.push('/student/profile')} accessibilityLabel="Edit profile">
        <View style={styles.profile}>
          <Avatar uri={user?.avatar} name={user?.name} size={52} />
          <View style={styles.flex}>
            <AppText variant="heading">{user?.name}</AppText>
            <AppText variant="small">
              Member no. {user?.memberNo ?? '-'} · {library?.name}
            </AppText>
          </View>
        </View>
      </Card>
      <Card flush>
        <ListItem icon={CreditCardIcon} iconTone="green" title="Payments & receipts" onPress={() => router.push('/student/payments')} />
        <Divider />
        <ListItem icon={ArmchairIcon} iconTone="amber" title="My seat" onPress={() => router.push('/student/seat')} />
        <Divider />
        <ListItem icon={LibraryIcon} iconTone="blue" title="Library info" subtitle="Hours, contact, rules" onPress={() => router.push('/student/library')} />
        <Divider />
        <ListItem icon={BellIcon} iconTone="violet" title="Notifications" right={unread ? <Badge tone="red">{unread}</Badge> : null} onPress={() => router.push('/student/notifications')} />
      </Card>
      <Card flush>
        <ListItem icon={UserRoundIcon} title="Profile" onPress={() => router.push('/student/profile')} />
        <Divider />
        <ListItem icon={KeyRoundIcon} title="Change password" onPress={() => router.push('/student/password')} />
        <Divider />
        <ListItem icon={LogOutIcon} title="Sign out" danger chevron={false} onPress={logout} />
      </Card>
      <AppText variant="tiny" align="center">
        {APP_NAME} · version 1.0.0
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
});
