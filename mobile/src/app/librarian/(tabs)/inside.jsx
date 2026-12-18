import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import api, { getErrorMessage } from '../../../api/client';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { colors, radius } from '../../../theme';
import { formatMinutes, formatTime } from '../../../lib/format';
import { DoorOpenIcon, SearchIcon } from '../../../components/icons';
import { AppText, Avatar, Button, EmptyState, ErrorState, Page, StatusBadge, TextField } from '../../../components/ui';

/** Re-renders every minute so "inside for" durations stay current. */
function useMinuteTick() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export default function Inside() {
  const navigation = useNavigation();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useMinuteTick();
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  const { data, loading, error, refresh, refreshing, setBody } = useFetch('/attendance/present', null, { refetchOnFocus: true });

  const sessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data || [];
    if (!q) return list;
    return list.filter((s) => `${s.student?.name} ${s.student?.memberNo} ${s.student?.mobile} ${s.seatNumber || ''}`.toLowerCase().includes(q));
  }, [data, query]);

  useEffect(() => {
    navigation.setOptions({ headerTitle: data ? `Inside now (${data.length})` : 'Inside now' });
  }, [data, navigation]);

  const checkOut = async (session) => {
    const ok = await confirm({ title: `Check out ${session.student?.name}?`, message: `Inside since ${formatTime(session.checkIn)}.`, confirmLabel: 'Check out' });
    if (!ok) return;
    setBusyId(session._id);
    try {
      const { data: res } = await api.post('/attendance/check-out', { studentId: session.student._id });
      toast.success(res.message);
      setBody((body) => (body ? { ...body, data: body.data.filter((s) => s._id !== session._id) } : body));
    } catch (err) {
      toast.error(getErrorMessage(err));
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Page>
      <FlatList
        data={sessions}
        keyExtractor={(s) => s._id}
        ListHeaderComponent={
          data?.length ? (
            <TextField value={query} onChangeText={setQuery} placeholder="Search name, member no. or seat" icon={SearchIcon} autoCorrect={false} style={styles.search} accessibilityLabel="Search students inside" />
          ) : null
        }
        renderItem={({ item: s }) => (
          <View style={styles.card}>
            <Pressable onPress={() => router.push(`/librarian/student/${s.student._id}`)} accessibilityRole="button" style={styles.who}>
              <Avatar uri={s.student?.avatar} name={s.student?.name} size={44} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1}>
                  {s.student?.name}
                </AppText>
                <AppText variant="small">
                  #{s.student?.memberNo} · in at {formatTime(s.checkIn)}{s.method === 'fingerprint' ? ' · Fingerprint' : s.method === 'qr' ? ' · QR' : ''}
                  {s.seatNumber ? ` · Seat ${s.seatNumber}` : ''}
                </AppText>
                <View style={styles.meta}>
                  <AppText variant="small" weight="600" color={colors.ink}>
                    {formatMinutes((now - new Date(s.checkIn).getTime()) / 60000)}
                  </AppText>
                  {s.student?.membership?.status && s.student.membership.status !== 'active' ? <StatusBadge status={s.student.membership.status} /> : null}
                </View>
              </View>
            </Pressable>
            <Button size="sm" variant="secondary" loading={busyId === s._id} onPress={() => checkOut(s)}>
              Check out
            </Button>
          </View>
        )}
        ListEmptyComponent={
          error && !data ? (
            <ErrorState message={error} onRetry={refresh} />
          ) : loading && !data ? (
            <ActivityIndicator color={colors.primary} style={styles.spinner} />
          ) : (
            <EmptyState icon={DoorOpenIcon} title={query ? 'No one matches your search' : 'No one is inside right now'} message={query ? undefined : 'Students appear here when they check in.'} />
          )
        }
        refreshing={refreshing}
        onRefresh={refresh}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  content: { padding: 16, gap: 10 },
  search: { marginBottom: 4 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 12 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  spinner: { marginTop: 32 },
});
