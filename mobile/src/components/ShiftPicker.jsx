import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFetch } from '../hooks/useFetch';
import { formatCurrency } from '../lib/format';
import { colors, radius } from '../theme';
import { CircleCheckIcon, ClockIcon } from './icons';
import { AppText, Badge, SelectField } from './ui';

/** "05:00 AM - 11:00 AM" (the server sends timeText). */
export const shiftTime = (s) => s?.timeText || (s?.startTime ? `${s.startTime} - ${s.endTime}` : '');

/** Do two daily windows overlap? Mirrors server/services/shifts.js (overnight shifts wrap). */
export function shiftsOverlap(a, b) {
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const parts = (s) => {
    const st = toMin(s.startTime);
    const en = toMin(s.endTime);
    return en > st
      ? [[st, en]]
      : [
          [st, 1440],
          [0, en],
        ];
  };
  return parts(a).some(([as, ae]) => parts(b).some(([bs, be]) => as < be && bs < ae));
}

/** Seat choice inside one shift: auto-assign or any seat free in that shift for the period. */
export function ShiftSeatField({ shift, url, params, value, onChange, label }) {
  const { data, loading, error } = useFetch(url, params);
  const seats = data?.seats || [];
  const free = seats.filter((s) => s.available ?? s.state === 'available');
  const options = useMemo(
    () => [
      { value: '', label: free.length ? 'Auto-assign (first free seat)' : seats.length ? 'No seat free - join without a seat' : 'No seats set up' },
      ...free.map((s) => ({ value: s._id, label: `Seat ${s.number}`, hint: [s.floor, s.room].filter(Boolean).join(' / ') })),
    ],
    [data], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <SelectField
      label={label || `Seat in ${shift?.name || 'shift'}`}
      value={value || ''}
      options={options}
      onChange={(v) => onChange(v || undefined)}
      searchable={free.length > 8}
      loading={loading && !data}
      error={value && data && !free.some((s) => s._id === value) ? 'This seat is no longer free. Choose another.' : undefined}
      hint={error || (data ? `${free.length} of ${seats.length} seats free in this shift` : undefined)}
    />
  );
}

/**
 * Choose one shift, or several non-overlapping shifts when the library allows it, and a seat in each.
 * `value` is [{ shiftId, seatId }].
 */
export function ShiftPicker({ shifts = [], allowMultiple = false, value = [], onChange, seatUrl, seatParams, priceKey = 'planPrice', allowUnavailableIds = [], hideSeats = false }) {
  const selectedIds = value.map((v) => v.shiftId);
  const toggle = (shift) => {
    if (selectedIds.includes(shift._id)) return onChange(value.filter((v) => v.shiftId !== shift._id));
    if (!allowMultiple) return onChange([{ shiftId: shift._id }]);
    const kept = value.filter((v) => {
      const other = shifts.find((s) => s._id === v.shiftId);
      return other && !shiftsOverlap(other, shift);
    });
    return onChange([...kept, { shiftId: shift._id }]);
  };
  const setSeat = (shiftId, seatId) => onChange(value.map((v) => (v.shiftId === shiftId ? { ...v, seatId } : v)));

  return (
    <View style={styles.wrap}>
      <AppText variant="label">{allowMultiple ? 'Choose one or more shifts' : 'Choose a shift'}</AppText>
      {allowMultiple ? <AppText variant="tiny">Shifts that do not overlap can be combined (for example Morning + Evening).</AppText> : null}
      {shifts.map((s) => {
        const selected = selectedIds.includes(s._id);
        const unavailable = !s.isAvailable && !allowUnavailableIds.includes(s._id);
        return (
          <Pressable
            key={s._id}
            onPress={() => toggle(s)}
            disabled={unavailable && !selected}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected, disabled: unavailable && !selected }}
            accessibilityLabel={`${s.name}, ${shiftTime(s)}`}
            style={[styles.card, selected && styles.selected, unavailable && !selected && styles.disabled]}
          >
            <View style={styles.head}>
              <AppText variant="subheading" style={styles.flex}>
                {s.name}
              </AppText>
              {selected ? <CircleCheckIcon size={20} color={colors.primary} /> : s[priceKey] !== undefined ? <AppText variant="subheading">{formatCurrency(s[priceKey])}</AppText> : null}
            </View>
            <View style={styles.time}>
              <ClockIcon size={14} color={colors.muted} />
              <AppText variant="small">{shiftTime(s)}</AppText>
            </View>
            <View style={styles.badges}>
              {unavailable ? (
                <Badge tone="red">{s.status === 'inactive' ? 'Not available' : 'Full'}</Badge>
              ) : (
                <>
                  <Badge tone="green">{`${s.capacityLeft} place${s.capacityLeft === 1 ? '' : 's'} left`}</Badge>
                  {s.seatsTotal > 0 ? <Badge tone="blue">{`${s.seatsAvailable} seat${s.seatsAvailable === 1 ? '' : 's'} free`}</Badge> : null}
                </>
              )}
            </View>
          </Pressable>
        );
      })}
      {!hideSeats && seatUrl
        ? value.map((v) => {
            const shift = shifts.find((s) => s._id === v.shiftId);
            return shift ? <ShiftSeatField key={v.shiftId} shift={shift} url={seatUrl(v.shiftId)} params={seatParams} value={v.seatId} onChange={(seatId) => setSeat(v.shiftId, seatId)} /> : null;
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  flex: { flex: 1 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, gap: 6, backgroundColor: colors.surface },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabled: { opacity: 0.5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  time: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
