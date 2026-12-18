import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useDebounce, usePagedList } from '../../../hooks/useFetch';
import { colors } from '../../../theme';
import { SearchIcon, UsersIcon } from '../../../components/icons';
import { GroupedList } from '../../../components/GroupedList';
import { AppText, Avatar, Badge, Chips, EmptyState, Page, TextField } from '../../../components/ui';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Disabled' },
];
export const placeOf = (lib) => [lib?.city?.name, lib?.state?.name].filter(Boolean).join(', ');

/** Platform admin: every librarian with their library. Opened from the Librarians card on the home screen. */
export default function AdminLibrarians() {
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const search = useDebounce(query.trim(), 350);
  const params = useMemo(() => ({ status: status || undefined, search: search || undefined }), [status, search]);
  const list = usePagedList('/admin/librarians', params);
  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            <TextField value={query} onChangeText={setQuery} placeholder="Name, email or mobile" icon={SearchIcon} autoCorrect={false} autoCapitalize="none" accessibilityLabel="Search librarians" />
            <Chips options={FILTERS} value={status} onChange={setStatus} />
          </>
        }
        renderRow={(u) => (
          <Pressable onPress={() => router.push(`/admin/librarians/${u._id}`)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <Avatar uri={u.avatar} name={u.name} size={40} />
            <View style={styles.flex}>
              <AppText variant="subheading" numberOfLines={1}>
                {u.name}
              </AppText>
              <AppText variant="small" numberOfLines={1}>
                {u.library ? `${u.library.name} · ${placeOf(u.library)}` : 'No library yet'}
              </AppText>
              <AppText variant="tiny" numberOfLines={1}>
                {u.mobile} · {u.email}
              </AppText>
            </View>
            <View style={styles.badges}>
              <Badge tone={u.isOwner ? 'blue' : 'gray'}>{u.isOwner ? 'Owner' : 'Staff'}</Badge>
              {u.isActive === false ? <Badge tone="red">Disabled</Badge> : null}
            </View>
          </Pressable>
        )}
        empty={<EmptyState icon={UsersIcon} title="No librarians found" />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  badges: { alignItems: 'flex-end', gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
});
