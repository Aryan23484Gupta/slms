import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import api from '../../api/client';
import { usePagedList } from '../../hooks/useFetch';
import { refreshAnnouncementCount } from '../../hooks/useAnnouncementUnread';
import { formatDateTime } from '../../lib/format';
import { colors } from '../../theme';
import { MegaphoneIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { AppText, Badge, EmptyState, Page } from '../../components/ui';

const TYPES = { general: 'General', schedule_change: 'Timing change', holiday: 'Holiday', urgent: 'Urgent' };
const TONE = { general: 'blue', schedule_change: 'violet', holiday: 'green', urgent: 'red' };

/** Student: every announcement their library posted. Opening the screen marks them all as seen. */
export default function StudentAnnouncements() {
  const list = usePagedList('/announcements');
  const unread = list.extra?.unread ?? 0;

  useEffect(() => {
    if (unread > 0) api.post('/announcements/seen-all').then(refreshAnnouncementCount).catch(() => {});
  }, [unread]);

  return (
    <Page>
      <GroupedList
        list={list}
        renderRow={(a) => (
          <View style={styles.row}>
            <View style={[styles.dot, a.isNew && styles.dotNew]} />
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                <AppText variant="subheading" weight={a.isNew ? '700' : '500'}>
                  {a.title}
                </AppText>
                <Badge tone={TONE[a.type] || 'blue'}>{TYPES[a.type] || TYPES.general}</Badge>
              </View>
              <AppText variant="small" color={colors.text}>
                {a.message}
              </AppText>
              <AppText variant="tiny">
                {formatDateTime(a.createdAt)}
                {a.createdBy?.name ? ` · by ${a.createdBy.name}` : ''}
              </AppText>
            </View>
          </View>
        )}
        empty={<EmptyState icon={MegaphoneIcon} title="No announcements yet" message="Notices from your library show up here." />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 4 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  dotNew: { backgroundColor: colors.primary },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});
