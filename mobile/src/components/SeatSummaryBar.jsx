import { StyleSheet, View } from 'react-native';
import { colors, seatColors } from '../theme';
import { AppText } from './ui';

const ORDER = [
  ['available', 'Available'],
  ['occupied', 'Occupied'],
  ['reserved', 'Reserved'],
  ['maintenance', 'Maintenance'],
];

/** Seat availability as one segmented bar with a labelled legend (identity never relies on colour alone). */
export function SeatSummaryBar({ summary }) {
  const total = summary?.total || 0;
  if (!total) return <AppText variant="small">No seats set up yet.</AppText>;
  const parts = ORDER.map(([key, label]) => ({ key, label, count: summary[key] || 0 })).filter((p) => p.count > 0);
  return (
    <View style={styles.wrap} accessibilityLabel={parts.map((p) => `${p.count} ${p.label.toLowerCase()}`).join(', ')}>
      <View style={styles.bar}>
        {parts.map((p) => (
          <View key={p.key} style={{ flex: p.count, backgroundColor: seatColors[p.key] }} />
        ))}
      </View>
      <View style={styles.legend}>
        {ORDER.map(([key, label]) => (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: seatColors[key] }]} />
            <AppText variant="small">
              {label}{' '}
              <AppText variant="small" weight="700" color={colors.ink}>
                {summary[key] || 0}
              </AppText>
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  bar: { flexDirection: 'row', height: 12, borderRadius: 4, overflow: 'hidden', gap: 2, backgroundColor: colors.surface },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
});
