import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useFetch } from '../hooks/useFetch';
import { todayKey } from '../lib/format';
import { colors, radius, seatColors } from '../theme';
import { ChevronRightIcon } from './icons';
import { AppText, Badge, Button, Card } from './ui';

/**
 * Free places in a shift today. A shift is full when its capacity is used up, even if seats are
 * still unbooked, so the smaller of "unbooked seats" and "capacity left" is what a new student can get.
 */
export function shiftFreeCount(s) {
  return s.seatsTotal ? Math.min(s.seatsAvailable, s.capacityLeft) : s.capacityLeft;
}

/** Active shifts only, for the free seat views. */
export const activeShifts = (data) => (data?.shifts || []).filter((s) => s.status === 'active');

/** One-line summary for the home screen card, e.g. "Morning 12 · Evening 30". */
export function shiftFreeSummary(shifts) {
  return shifts.map((s) => `${s.name} ${shiftFreeCount(s)}`).join(' · ');
}

function FreeSeatNumbers({ shiftId }) {
  const today = todayKey();
  const { data, loading, error } = useFetch(`/shifts/${shiftId}/seats`, { from: today, to: today });
  if (loading && !data) return <ActivityIndicator color={colors.primary} style={styles.loader} />;
  if (error && !data) return <AppText variant="tiny" color={colors.dangerText}>{error}</AppText>;
  const free = (data?.seats || []).filter((s) => s.state === 'available');
  if (!free.length) return <AppText variant="tiny">No unbooked seats in this shift today.</AppText>;
  return (
    <View style={styles.seats}>
      {free.map((s) => (
        <View key={s._id} style={styles.seat}>
          <AppText variant="tiny" weight="600" color={colors.ink}>
            {s.number}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** "Free seats by shift" card: free places per active shift today, with the free seat numbers on tap. */
export function ShiftFreeSeats() {
  const { data, loading } = useFetch('/shifts', null, { refetchOnFocus: true });
  const [open, setOpen] = useState(null);
  const shifts = activeShifts(data);
  if (!loading && !shifts.length) return null;

  return (
    <Card title="Free seats by shift" subtitle="Today. Tap a shift to see which seats are free." flush>
      {loading && !data ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : (
        shifts.map((s, i) => {
          const free = shiftFreeCount(s);
          const isOpen = open === s._id;
          return (
            <View key={s._id} style={[styles.item, i > 0 && styles.divided]}>
              <Pressable onPress={() => setOpen(isOpen ? null : s._id)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <View style={styles.flex}>
                  <AppText variant="subheading" numberOfLines={1}>
                    {s.name}
                  </AppText>
                  <AppText variant="tiny">
                    {s.timeText}
                    {s.seatsTotal ? ` · ${s.seatsBooked} of ${s.seatsTotal} seats booked` : ` · ${s.enrolled} of ${s.capacity} places used`}
                  </AppText>
                </View>
                <Badge tone={free > 0 ? 'green' : 'red'}>{free > 0 ? `${free} free` : 'Full'}</Badge>
                <ChevronRightIcon size={16} color={colors.faint} style={isOpen ? styles.open : null} />
              </Pressable>
              {isOpen ? (
                <View style={styles.detail}>
                  {s.seatsTotal && s.capacityLeft < s.seatsAvailable ? (
                    <AppText variant="tiny" color={colors.warningText}>
                      {`Only ${s.capacityLeft} more student(s) can join: the shift's capacity is ${s.capacity}.`}
                    </AppText>
                  ) : null}
                  <FreeSeatNumbers shiftId={s._id} />
                </View>
              ) : null}
            </View>
          );
        })
      )}
      <View style={styles.footer}>
        <Button variant="ghost" size="sm" onPress={() => router.push('/librarian/shifts')}>
          Manage shifts
        </Button>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loader: { paddingVertical: 12 },
  item: { paddingHorizontal: 16, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pressed: { opacity: 0.7 },
  open: { transform: [{ rotate: '90deg' }] },
  detail: { marginTop: 8, gap: 6 },
  seats: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  seat: { borderWidth: 1.5, borderColor: seatColors.available, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  footer: { alignItems: 'flex-start', paddingHorizontal: 8, paddingBottom: 8 },
});
