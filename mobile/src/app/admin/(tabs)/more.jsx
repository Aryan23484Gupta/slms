import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useUnreadCount } from '../../../hooks/useUnreadCount';
import { APP_NAME } from '../../../config';
import { colors } from '../../../theme';
import { BellIcon, KeyRoundIcon, LogOutIcon, UserRoundIcon } from '../../../components/icons';
import { AppText, Avatar, Badge, Card, Divider, ListItem, Screen } from '../../../components/ui';

export default function AdminMore() {
  const { user, signOut } = useAuth();
  const confirm = useConfirm();
  const unread = useUnreadCount();
  const logout = async () => {
    if (await confirm({ title: 'Sign out?', confirmLabel: 'Sign out', tone: 'danger' })) await signOut();
  };
  return (
    <Screen tabs>
      <Card>
        <View style={styles.profile}>
          <Avatar uri={user?.avatar} name={user?.name} size={52} />
          <View style={styles.flex}>
            <AppText variant="heading">{user?.name}</AppText>
            <AppText variant="small">Platform admin · {user?.email}</AppText>
          </View>
        </View>
      </Card>
      <Card flush>
        <ListItem icon={BellIcon} iconTone="violet" title="Notifications" right={unread ? <Badge tone="red">{unread}</Badge> : null} onPress={() => router.push('/admin/notifications')} />
        <Divider />
        <ListItem icon={UserRoundIcon} title="Profile" onPress={() => router.push('/admin/profile')} />
        <Divider />
        <ListItem icon={KeyRoundIcon} title="Change password" onPress={() => router.push('/admin/password')} />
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
  flex: { flex: 1 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
});
