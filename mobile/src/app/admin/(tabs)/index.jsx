import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useDebounce, useFetch, usePagedList } from '../../../hooks/useFetch';
import { formatDate } from '../../../lib/format';
import { adPlanState } from '../../../lib/adLayout';
import { colors } from '../../../theme';
import { Building2Icon, SearchIcon } from '../../../components/icons';
import { GroupedList } from '../../../components/GroupedList';
import { AppText, Badge, Chips, EmptyState, Page, Stat, StatGrid, StatusBadge, TextField } from '../../../components/ui';

/** Platform admin: verify and approve libraries before students can find them. */
export default function AdminLibraries() {
  const [status, setStatus] = useState('pending');
  const [query, setQuery] = useState('');
  const search = useDebounce(query.trim(), 350);
  const stats = useFetch('/admin/stats', null, { refetchOnFocus: true });
  const params = useMemo(() => ({ status: status || undefined, search: search || undefined }), [status, search]);
  const list = usePagedList('/admin/libraries', params);
  const s = stats.data?.libraries;
  const count = (n) => (n === undefined ? '' : ` (${n})`);
  const filters = [
    { value: 'pending', label: `Pending${count(s?.pending)}` },
    { value: 'approved', label: `Approved${count(s?.approved)}` },
    { value: 'rejected', label: `Rejected${count(s?.rejected)}` },
    { value: 'suspended', label: `Suspended${count(s?.suspended)}` },
    { value: '', label: `All${count(s?.total)}` },
  ];

  return (
    <Page>
      <GroupedList
        list={{ ...list, refresh: () => { list.refresh(); stats.refetch(); } }}
        header={
          <>
            <StatGrid>
              <Stat label="Pending review" value={s?.pending ?? '-'} tone="amber" icon={Building2Icon} onPress={() => setStatus('pending')} />
              <Stat label="Approved" value={s?.approved ?? '-'} tone="green" onPress={() => setStatus('approved')} />
            </StatGrid>
            <StatGrid>
              <Stat label="Students on platform" value={stats.data?.students ?? '-'} />
              <Stat label="Librarians" value={stats.data?.librarians ?? '-'} tone="violet" hint="Tap to open" onPress={() => router.push('/admin/librarians')} />
            </StatGrid>
            <TextField value={query} onChangeText={setQuery} placeholder="Name, Library ID, code or PIN code" icon={SearchIcon} autoCorrect={false} autoCapitalize="none" accessibilityLabel="Search libraries" />
            <Chips options={filters} value={status} onChange={setStatus} />
          </>
        }
        renderRow={(l) => (
          <Pressable onPress={() => router.push(`/admin/library/${l._id}`)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.flex}>
              <AppText variant="subheading" numberOfLines={1}>
                {l.name}
              </AppText>
              <AppText variant="small" numberOfLines={1}>
                {l.libraryId} · {[l.city?.name, l.state?.name].filter(Boolean).join(', ')}
              </AppText>
              <AppText variant="tiny" numberOfLines={1}>
                {l.owner?.name} · {l.owner?.mobile} · registered {formatDate(l.createdAt)}
              </AppText>
            </View>
            <View style={styles.badges}>
              <StatusBadge status={l.status} />
              <AdPlanBadge lib={l} />
            </View>
          </Pressable>
        )}
        empty={<EmptyState icon={Building2Icon} title="No libraries in this list" />}
      />
    </Page>
  );
}

/** Paid (ad-free) till a date, plan expired, or free (shows ads). */
function AdPlanBadge({ lib }) {
  const { state, tone, paidUntil } = adPlanState(lib);
  const label = state === 'paid' ? `Ad-free till ${formatDate(paidUntil)}` : state === 'expired' ? 'Ad plan expired' : 'Free (ads)';
  return <Badge tone={tone}>{label}</Badge>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  badges: { alignItems: 'flex-end', gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
});
