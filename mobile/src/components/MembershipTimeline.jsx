import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { EVENT_TITLES, eventSummary, formatDateTime } from '../lib/format';
import { AppText, EmptyState } from './ui';

const DOT = {
  cancelled: colors.danger,
  payment_rejected: colors.danger,
  student_removed: colors.danger,
  expired: colors.faint,
  payment_submitted: '#d97706',
  applied: '#d97706',
};

/** Membership history (plan changes, payments, cancellations, removals). Same data as the web. */
export function MembershipTimeline({ events }) {
  if (!events?.length) return <EmptyState title="No history yet" message="Plan changes, payments and cancellations appear here." style={styles.empty} />;
  return (
    <View>
      {events.map((e, i) => {
        const summary = eventSummary(e);
        return (
          <View key={e._id} style={[styles.row, i > 0 && styles.divided]}>
            <View style={[styles.dot, { backgroundColor: DOT[e.type] || colors.primary }]} />
            <View style={styles.flex}>
              <AppText variant="subheading">{EVENT_TITLES[e.type] || e.type}</AppText>
              {summary ? <AppText variant="small">{summary}</AppText> : null}
              {e.reason ? <AppText variant="small">Reason: {e.reason}</AppText> : null}
              <AppText variant="tiny">
                {formatDateTime(e.createdAt)}
                {e.actorName ? ` · ${e.actorName}` : ''}
              </AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  empty: { paddingVertical: 16 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
});
