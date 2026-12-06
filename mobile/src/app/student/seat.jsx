import { StyleSheet, View } from 'react-native';
import { useFetch } from '../../hooks/useFetch';
import { colors } from '../../theme';
import { formatDate, formatTime } from '../../lib/format';
import { ArmchairIcon } from '../../components/icons';
import { SeatSummaryBar } from '../../components/SeatSummaryBar';
import { AppText, Badge, Card, ErrorState, Loading, Screen } from '../../components/ui';

function SeatTile({ label, seat, note }) {
  return (
    <View style={styles.tile}>
      <View style={styles.seatIcon}>
        <ArmchairIcon color={colors.primary} size={22} />
      </View>
      <View style={styles.flex}>
        <AppText variant="small">{label}</AppText>
        <AppText variant="title">{seat?.number || '-'}</AppText>
        {seat && (seat.floor || seat.room || !seat.number) ? <AppText variant="small">{[seat.floor, seat.room].filter(Boolean).join(' · ') || 'Main area'}</AppText> : null}
        {note ? <AppText variant="tiny">{note}</AppText> : null}
      </View>
    </View>
  );
}

export default function StudentSeat() {
  const { data: d, loading, error, refresh, refreshing } = useFetch('/me/seat', null, { refetchOnFocus: true });
  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;
  const fixed = d.seatType === 'fixed';

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <View style={styles.status}>
          {d.isInside ? <Badge tone="green" dot>Inside since {formatTime(d.checkIn)}</Badge> : <Badge>Not inside</Badge>}
          <Badge tone={fixed ? 'amber' : 'blue'}>{fixed ? 'Fixed seat plan' : 'Any free seat'}</Badge>
        </View>
        {d.current ? <SeatTile label="You're sitting at" seat={d.current} /> : null}
        {d.reserved ? <SeatTile label="Your reserved seat" seat={d.reserved} note={d.reserved.reservedUntil ? `Reserved until ${formatDate(d.reserved.reservedUntil)}` : undefined} /> : null}
        {d.shifts?.length
          ? d.shifts.map((x) => <SeatTile key={x.name} label={`${x.name} shift · ${x.timeText}`} seat={x.seatNumber ? { number: x.seatNumber } : null} note={x.seatNumber ? 'Booked for your shift' : 'Any free seat in your shift'} />)
          : null}
        {!d.current && !d.reserved && !d.shifts?.length ? (
          <AppText variant="small" style={styles.note}>
            {fixed ? 'Your fixed seat is assigned at the desk when your plan starts.' : 'A free seat is given to you when you check in at the desk.'}
          </AppText>
        ) : null}
      </Card>
      <Card title="Seats in the library now">
        <SeatSummaryBar summary={d.librarySeats} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  status: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexDirection: 'row', gap: 14, alignItems: 'center', marginTop: 16 },
  seatIcon: { width: 52, height: 52, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  note: { marginTop: 14 },
});
