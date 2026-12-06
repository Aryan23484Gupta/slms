import { Platform, StyleSheet, View } from 'react-native';
import { usePagedList } from '../../hooks/useFetch';
import { formatDateTime } from '../../lib/format';
import { colors } from '../../theme';
import { ActivityIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { AppText, EmptyState, Page } from '../../components/ui';

/** Security-relevant actions in the library (logins, changes, payments, approvals). */
export default function ActivityLog() {
  const list = usePagedList('/audit-logs', null, { limit: 25 });
  return (
    <Page>
      <GroupedList
        list={list}
        header={<AppText variant="small">Logins, changes, payments and approvals in your library.</AppText>}
        renderRow={(a) => (
          <View style={styles.row}>
            <AppText variant="subheading" style={styles.mono}>
              {a.action}
            </AppText>
            <AppText variant="small">
              {a.actor ? `${a.actor.name} (${a.actor.role})` : 'System'} · {formatDateTime(a.createdAt)}
            </AppText>
            {a.ip ? <AppText variant="tiny">IP {a.ip}</AppText> : null}
          </View>
        )}
        empty={<EmptyState icon={ActivityIcon} title="No activity yet" />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2, backgroundColor: colors.surface },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 14 },
});
