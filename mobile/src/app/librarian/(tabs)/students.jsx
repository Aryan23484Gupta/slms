import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { usePagedList, useDebounce } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { formatDate } from '../../../lib/format';
import { SearchIcon, UsersIcon } from '../../../components/icons';
import { GroupedList } from '../../../components/GroupedList';
import { AppText, Avatar, Badge, Chips, EmptyState, Page, StatusBadge, TextField } from '../../../components/ui';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring soon' },
  { value: 'pending', label: 'Pending' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'none', label: 'No plan' },
  { value: 'removed', label: 'Removed' },
];

export default function Students() {
  const [query, setQuery] = useState('');
  // The home screen cards open this list with ?filter=active or ?filter=all.
  const { filter: linked } = useLocalSearchParams();
  const [filter, setFilter] = useState(linked && linked !== 'all' ? String(linked) : '');
  useEffect(() => {
    if (linked) setFilter(linked === 'all' ? '' : String(linked));
  }, [linked]);
  const search = useDebounce(query.trim(), 350);
  // "Removed" is an enrollment filter; the others filter by membership status.
  const params = useMemo(
    () => ({ search: search || undefined, ...(filter === 'removed' ? { enrollment: 'removed' } : { membership: filter || undefined }), sort: 'name' }),
    [search, filter],
  );
  const list = usePagedList('/students', params);

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            <TextField value={query} onChangeText={setQuery} placeholder="Name, membership ID, mobile or email" icon={SearchIcon} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel="Search students" />
            <Chips options={FILTERS} value={filter} onChange={setFilter} />
            {list.total ? (
              <AppText variant="small">
                {list.total} {list.total === 1 ? 'student' : 'students'}
              </AppText>
            ) : null}
          </>
        }
        inset={68}
        renderRow={(s) => (
          <Pressable onPress={() => router.push(`/librarian/student/${s._id}`)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <Avatar uri={s.avatar} name={s.name} size={40} />
            <View style={styles.flex}>
              <AppText variant="subheading" numberOfLines={1}>
                {s.name}
              </AppText>
              <AppText variant="small" numberOfLines={1}>
                {s.membershipId || `#${s.memberNo}`} · {s.mobile}
              </AppText>
              <View style={styles.badges}>
                <StatusBadge status={s.enrollment?.status === 'removed' ? 'removed' : s.isActive === false ? 'inactive' : s.membership?.status || 'none'} />
                {s.membership?.planName ? <AppText variant="tiny">{s.membership.planName}</AppText> : null}
                {s.presence ? <Badge tone="green">Inside</Badge> : null}
                {s.membership?.endDate && ['active', 'upcoming', 'expired'].includes(s.membership.status) ? <AppText variant="tiny">{s.membership.status === 'expired' ? 'ended' : 'till'} {formatDate(s.membership.endDate)}</AppText> : null}
                <AppText variant="tiny">joined {formatDate(s.joinedAt || s.createdAt)}</AppText>
              </View>
            </View>
          </Pressable>
        )}
        empty={<EmptyState icon={UsersIcon} title={search || filter ? 'No students match' : 'No students yet'} message={search || filter ? 'Try another search or filter.' : 'Students appear here when they join from the app or you add them at the desk.'} />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  badges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
});
