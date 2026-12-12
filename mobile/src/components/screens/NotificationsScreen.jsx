import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { usePagedList } from '../../hooks/useFetch';
import { refreshUnreadCount } from '../../hooks/useUnreadCount';
import { appRouteFor } from '../../lib/links';
import { formatDateTime } from '../../lib/format';
import { colors } from '../../theme';
import { BellIcon, Trash2Icon } from '../icons';
import { GroupedList } from '../GroupedList';
import { AppText, Button, EmptyState, IconButton, Page } from '../ui';

export function NotificationsScreen() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const list = usePagedList('/notifications');
  const unread = list.extra?.unread ?? list.items.filter((n) => !n.isRead).length;

  const markRead = (id) =>
    list.setItems((items) => items.map((n) => (id === 'all' || n._id === id ? { ...n, isRead: true } : n)));

  const open = async (n) => {
    if (!n.isRead) {
      markRead(n._id);
      api.patch(`/notifications/${n._id}/read`).then(refreshUnreadCount).catch(() => {});
    }
    const route = appRouteFor(n.link, user?.role);
    if (route) router.push(route);
  };

  const readAll = async () => {
    try {
      await api.patch('/notifications/read-all');
      markRead('all');
      refreshUnreadCount();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear all notifications?', message: 'Every notification in this list is deleted. This cannot be undone.', confirmLabel: 'Clear all', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.delete('/notifications');
      list.setItems([]);
      list.refresh();
      refreshUnreadCount();
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          list.items.length ? (
            <View style={styles.header}>
              <AppText variant="small" style={styles.flex}>
                {unread ? `${unread} unread` : 'All caught up'}
              </AppText>
              {unread ? (
                <Button variant="ghost" size="sm" onPress={readAll}>
                  Mark all as read
                </Button>
              ) : null}
              <IconButton icon={Trash2Icon} onPress={clearAll} accessibilityLabel="Clear all notifications" color={colors.muted} />
            </View>
          ) : null
        }
        renderRow={(n) => (
          <Pressable onPress={() => open(n)} accessibilityRole="button" accessibilityState={{ selected: !n.isRead }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={[styles.dot, !n.isRead && styles.dotUnread]} />
            <View style={styles.flex}>
              <AppText variant="subheading" weight={n.isRead ? '500' : '700'}>
                {n.title}
              </AppText>
              <AppText variant="small" color={colors.text}>
                {n.message}
              </AppText>
              <AppText variant="tiny">{formatDateTime(n.createdAt)}</AppText>
            </View>
          </Pressable>
        )}
        empty={<EmptyState icon={BellIcon} title="No notifications yet" message="Membership reminders and payment confirmations show up here. Library announcements are under the megaphone icon." />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  header: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  dotUnread: { backgroundColor: colors.primary },
});
