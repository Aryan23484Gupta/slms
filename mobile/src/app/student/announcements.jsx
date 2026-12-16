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
import { AdBottom, AdMain, useAds } from '../../components/ads/AdSlot';

const TYPES = { general: 'General', schedule_change: 'Timing change', holiday: 'Holiday', urgent: 'Urgent' };
const TONE = { general: 'blue', schedule_change: 'violet', holiday: 'green', urgent: 'red' };

/** Student: every announcement their library posted. Opening the screen marks them all as seen. */
export default function StudentAnnouncements() {
  const list = usePagedList('/announcements');
  const unread = list.extra?.unread ?? 0;
  const ads = useAds('student_announcements');
  // One sponsored card between items: after the 2nd announcement (or the last one when there are fewer).
  const adAfter = ads?.show && list.items?.length ? Math.min(2, list.items.length) - 1 : -1;

  useEffect(() => {
    if (unread > 0) api.post('/announcements/seen-all').then(refreshAnnouncementCount).catch(() => {});
  }, [unread]);

  return (
    <Page>
      <GroupedList
        list={list}
        renderRow={(a, index) => (
          <>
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
            {index === adAfter ? <AdMain placement="student_announcements" style={styles.adCard} /> : null}
          </>
        )}
        footer={
          <View style={styles.footer}>
            <AdBottom placement="student_announcements" />
          </View>
        }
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
  adCard: { margin: 12 },
  footer: { marginTop: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});
