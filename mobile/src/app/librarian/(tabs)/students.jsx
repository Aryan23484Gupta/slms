import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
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
  { value: 'none', label: 'No plan' },
];

export default function Students() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const search = useDebounce(query.trim(), 350);
  const params = useMemo(() => ({ search: search || undefined, membership: filter || undefined, sort: 'name' }), [search, filter]);
  const list = usePagedList('/students', params);

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            <TextField value={query} onChangeText={setQuery} placeholder="Name, member no., mobile or email" icon={SearchIcon} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel="Search students" />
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
                #{s.memberNo} · {s.mobile}
              </AppText>
              <View style={styles.badges}>
                <StatusBadge status={s.isActive === false ? 'inactive' : s.membership?.status || 'none'} />
                {s.presence ? <Badge tone="green">Inside</Badge> : null}
                {s.membership?.endDate && ['active', 'upcoming'].includes(s.membership.status) ? <AppText variant="tiny">till {formatDate(s.membership.endDate)}</AppText> : null}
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
