import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useDebounce, useFetch, usePagedList } from '../../hooks/useFetch';
import { capitalize, formatCurrency, formatDate, paymentDisplayStatus } from '../../lib/format';
import { colors } from '../../theme';
import { IdCardIcon, SearchIcon } from '../../components/icons';
import { ExportButtons } from '../../components/ExportButtons';
import { GroupedList } from '../../components/GroupedList';
import { AppText, Avatar, Chips, EmptyState, Page, StatusBadge, TextField } from '../../components/ui';

const STATUS_FILTERS = [
  { value: 'active', label: 'Active now' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'upcoming', label: 'Starting later' },
  { value: 'pending', label: 'Pending' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
];

/** Every student membership with filters and export. Tap one to renew or change it on the student's page. */
export default function Memberships() {
  const params = useLocalSearchParams();
  const [status, setStatus] = useState(typeof params.status === 'string' ? params.status : 'active');
  const [query, setQuery] = useState('');
  const search = useDebounce(query.trim(), 350);
  const [shift, setShift] = useState('');
  const shiftList = useFetch('/shifts');
  const shifts = shiftList.data?.shifts || [];
  const filters = useMemo(() => ({ status: status || undefined, search: search || undefined, shift: shift || undefined }), [status, search, shift]);
  const list = usePagedList('/memberships', filters);

  return (
    <Page>
      <GroupedList
        list={list}
        inset={68}
        header={
          <>
            <TextField value={query} onChangeText={setQuery} placeholder="Name, membership ID or mobile" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search memberships" />
            <Chips options={STATUS_FILTERS} value={status} onChange={setStatus} />
            {shifts.length ? <Chips options={[{ value: '', label: 'All shifts' }, ...shifts.map((x) => ({ value: x._id, label: x.name }))]} value={shift} onChange={setShift} /> : null}
            <ExportButtons url="/memberships" params={filters} filename="memberships" />
            {list.total ? <AppText variant="small">{list.total} membership(s)</AppText> : null}
          </>
        }
        renderRow={(m) => (
          <Pressable onPress={() => m.student?._id && router.push(`/librarian/student/${m.student._id}`)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <Avatar uri={m.student?.avatar} name={m.student?.name} size={40} />
            <View style={styles.flex}>
              <AppText variant="subheading" numberOfLines={1}>
                {m.student?.name} <AppText variant="small">#{m.student?.memberNo}</AppText>
              </AppText>
              <AppText variant="small" numberOfLines={1}>
                {m.planSnapshot?.name} · {capitalize(m.type)}
              </AppText>
              <AppText variant="tiny">
                {formatDate(m.startDate)} – {formatDate(m.endDate)}
              </AppText>
              {m.shifts?.length ? (
                <AppText variant="tiny" numberOfLines={1}>
                  {m.shifts.map((x) => `${x.name}${x.seatNumber ? ` · seat ${x.seatNumber}` : ''}`).join(', ')}
                </AppText>
              ) : null}
              <View style={styles.badges}>
                <StatusBadge status={m.status} />
                {m.payment ? <StatusBadge status={paymentDisplayStatus(m.payment)} /> : null}
              </View>
            </View>
            <AppText variant="subheading">{formatCurrency(m.amount)}</AppText>
          </Pressable>
        )}
        empty={<EmptyState icon={IdCardIcon} title="No memberships in this view" />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
});
