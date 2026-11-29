import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { dayDiff, formatDayKey, formatMinutes, formatTime } from '../lib/format';
import { AppText, Badge } from './ui';

/** One visit: date, in/out times ("+1 day" when it ran past midnight), duration and seat. */
export function VisitRow({ visit, name }) {
  const inside = visit.status === 'in';
  const nextDay = visit.checkOut ? dayDiff(visit.checkIn, visit.checkOut) : 0;
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        {name ? (
          <AppText variant="subheading" numberOfLines={1}>
            {name}
          </AppText>
        ) : null}
        <AppText variant={name ? 'small' : 'subheading'} color={name ? colors.muted : colors.ink}>
          {formatDayKey(visit.date, { weekday: 'short', day: '2-digit', month: 'short' })}
        </AppText>
        <AppText variant="small">
          {formatTime(visit.checkIn)} → {visit.checkOut ? `${formatTime(visit.checkOut)}${nextDay > 0 ? ` (+${nextDay} day)` : ''}` : 'now'}
          {visit.seatNumber ? ` · Seat ${visit.seatNumber}` : ''}
        </AppText>
        {visit.autoClosed ? (
          <AppText variant="tiny" color={colors.warningText}>
            Checked out automatically (no exit scan)
          </AppText>
        ) : null}
      </View>
      {inside ? (
        <Badge tone="green" dot>
          Inside
        </Badge>
      ) : (
        <AppText variant="subheading">{formatMinutes(visit.durationMinutes)}</AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
});
