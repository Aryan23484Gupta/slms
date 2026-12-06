import { Linking, StyleSheet, View } from 'react-native';
import { colors, radius } from '../theme';
import { WEEKDAYS, currentWeekday, durationLabel, formatClock, formatCurrency, todaysHours } from '../lib/format';
import { ClockIcon, MailIcon, MapPinIcon, PhoneIcon } from './icons';
import { LibraryLogo, placeOf } from './LibraryCard';
import { SeatSummaryBar } from './SeatSummaryBar';
import { AppText, Badge, Card, ListItem } from './ui';

export function LibraryHeader({ library }) {
  return (
    <View style={styles.header}>
      <LibraryLogo library={library} size={56} />
      <View style={styles.flex}>
        <AppText variant="title" style={styles.name}>
          {library.name}
        </AppText>
        <AppText variant="small">{placeOf(library)}</AppText>
        <View style={styles.badges}>
          {library.is24x7 ? <Badge tone="violet">Open 24x7</Badge> : library.isOpenNow !== undefined ? <Badge tone={library.isOpenNow ? 'green' : 'gray'} dot>{library.isOpenNow ? 'Open now' : 'Closed now'}</Badge> : null}
          {library.code ? <Badge tone="blue">Code {library.code}</Badge> : null}
        </View>
      </View>
    </View>
  );
}

export function ContactCard({ library }) {
  const mapsQuery = encodeURIComponent([library.name, library.address, placeOf(library), library.pincode].filter(Boolean).join(', '));
  return (
    <Card flush>
      <ListItem icon={MapPinIcon} iconTone="blue" title={library.address || 'Address'} subtitle={[placeOf(library), library.pincode].filter(Boolean).join(' - ')} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`)} accessibilityLabel="Open in maps" />
      {library.contactNumber ? <ListItem icon={PhoneIcon} iconTone="green" title={library.contactNumber} subtitle="Call the library" onPress={() => Linking.openURL(`tel:${library.contactNumber}`)} /> : null}
      {library.email ? <ListItem icon={MailIcon} iconTone="violet" title={library.email} subtitle="Email" onPress={() => Linking.openURL(`mailto:${library.email}`)} /> : null}
      <ListItem icon={ClockIcon} iconTone="amber" title={todaysHours(library) || 'Opening hours'} subtitle="Today" chevron={false} />
    </Card>
  );
}

export function HoursCard({ library }) {
  if (library.is24x7) {
    return (
      <Card title="Opening hours">
        <AppText>Open 24 hours, every day.</AppText>
      </Card>
    );
  }
  const today = currentWeekday();
  const days = [...(library.schedule || [])].sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7));
  return (
    <Card title="Opening hours">
      {days.map((d) => (
        <View key={d.day} style={styles.hoursRow}>
          <AppText weight={d.day === today ? '700' : '400'} color={d.day === today ? colors.ink : colors.text} style={styles.flex}>
            {WEEKDAYS[d.day]}
          </AppText>
          <AppText weight={d.day === today ? '700' : '400'} color={d.isOpen ? colors.ink : colors.muted}>
            {d.isOpen ? `${formatClock(d.open)} - ${formatClock(d.close)}` : 'Closed'}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

export function FacilitiesCard({ library }) {
  if (!library.facilities?.length) return null;
  return (
    <Card title="Facilities">
      <View style={styles.chips}>
        {library.facilities.map((f) => (
          <View key={f} style={styles.chip}>
            <AppText variant="small" color={colors.text}>
              {f}
            </AppText>
          </View>
        ))}
      </View>
    </Card>
  );
}

export function PlanRow({ plan, right }) {
  const hours = plan.accessRules?.fullDay === false ? `${formatClock(plan.accessRules.startTime)} - ${formatClock(plan.accessRules.endTime)}` : 'Full day';
  return (
    <View style={styles.plan}>
      <View style={styles.flex}>
        <View style={styles.planTitle}>
          <AppText variant="subheading">{plan.name}</AppText>
          {plan.seatType === 'fixed' ? <Badge tone="amber">Fixed seat</Badge> : null}
        </View>
        <AppText variant="small">
          {plan.isShift ? 'per month' : durationLabel(plan.durationDays)} · {hours}
        </AppText>
        {plan.description ? <AppText variant="small">{plan.description}</AppText> : null}
        {plan.benefits?.length ? <AppText variant="small">{plan.benefits.map((b) => `• ${b}`).join('\n')}</AppText> : null}
      </View>
      <View style={styles.planRight}>
        <AppText variant="heading">{formatCurrency(plan.price)}</AppText>
        {right || null}
      </View>
    </View>
  );
}

export function PlansCard({ plans, payments }) {
  const methods = payments ? [payments.cash && 'cash at the desk', payments.upi && 'UPI (verified by the library)', payments.online && 'online payment'].filter(Boolean) : [];
  return (
    <Card title={plans?.[0]?.isShift ? 'Shifts & prices' : 'Membership plans'}>
      {plans?.length ? plans.map((p, i) => <View key={p._id} style={i > 0 && styles.divided}><PlanRow plan={p} /></View>) : <AppText variant="small">This library has not published plans yet. Contact the library for prices.</AppText>}
      {methods.length ? <AppText variant="tiny" style={styles.payBy}>Pay by: {methods.join(', ')}</AppText> : null}
    </Card>
  );
}

export function SeatsCard({ library }) {
  return (
    <Card title="Seats right now">
      <SeatSummaryBar summary={library.seatSummary} />
    </Card>
  );
}

export function RulesCard({ library }) {
  const rules = library.rules || [];
  const entry = library.settings?.entryRules;
  const policy = library.settings?.membershipPolicy;
  if (!rules.length && !entry && !policy) return null;
  return (
    <Card title="Rules & policies">
      <View style={styles.rules}>
        {rules.map((r) => (
          <AppText key={r}>• {r}</AppText>
        ))}
        {entry ? <AppText variant="small">Entry: {entry}</AppText> : null}
        {policy ? <AppText variant="small">Membership: {policy}</AppText> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  payBy: { marginTop: 10 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  name: { fontSize: 21 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  hoursRow: { flexDirection: 'row', paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.divider },
  plan: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  planTitle: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  planRight: { alignItems: 'flex-end', gap: 6 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  rules: { gap: 6 },
});
