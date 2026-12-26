import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import api, { getErrorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { colors, radius } from '../../theme';
import { formatDayKey, formatMinutes } from '../../lib/format';
import { daysLeftText, targetText } from '../../lib/streaks';
import { CrownIcon, InfoIcon, TrophyIcon } from '../../components/icons';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Flame } from '../../components/StudyStreak';
import { AppText, Avatar, Card, EmptyState, ErrorState, IconButton, Loading, Screen, Segmented, Sheet, Toggle } from '../../components/ui';

const MEDALS = [
  { color: '#d97706', height: 72, size: 62 },
  { color: '#7c8aa0', height: 50, size: 52 },
  { color: '#b0672f', height: 36, size: 52 },
];

/** First three places. The winner stands in the middle. */
function Podium({ entries }) {
  return (
    <View style={styles.podium}>
      {[1, 0, 2].map((i) => {
        const e = entries[i];
        const medal = MEDALS[i];
        if (!e) return <View key={i} style={styles.flex} />;
        return (
          <View key={i} style={styles.place} accessible accessibilityLabel={`Rank ${e.rank}: ${e.name}${e.isMe ? ' (you)' : ''}, ${formatMinutes(e.minutes)}`}>
            {i === 0 ? <CrownIcon color="#f59e0b" fill="#fcd34d" size={24} /> : null}
            <View style={[styles.ring, { borderColor: medal.color }]}>
              <Avatar uri={e.avatar} name={e.name} size={medal.size - 6} />
            </View>
            <AppText style={styles.placeName} numberOfLines={1} color={e.isMe ? colors.primaryDark : colors.ink}>
              {e.isMe ? 'You' : e.name}
            </AppText>
            <AppText variant="small" maxFontSizeMultiplier={1.2}>
              {formatMinutes(e.minutes)}
            </AppText>
            <View style={[styles.block, { height: medal.height, backgroundColor: medal.color }]}>
              <AppText style={styles.blockText} maxFontSizeMultiplier={1.2}>
                {e.rank}
              </AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Row({ entry, target, divided }) {
  const me = entry.isMe;
  return (
    <View style={[styles.row, divided && styles.divided, me && styles.rowMe]} accessible accessibilityLabel={`Rank ${entry.rank}: ${entry.name}${me ? ' (you)' : ''}, ${formatMinutes(entry.minutes)}`}>
      <AppText variant="label" color={me ? colors.primaryDark : colors.muted} style={styles.rank}>
        {entry.rank}
      </AppText>
      <Avatar uri={entry.avatar} name={entry.name} size={32} />
      <View style={styles.flex}>
        <View style={styles.nameRow}>
          <AppText variant="subheading" weight="500" numberOfLines={1} style={styles.shrink}>
            {entry.name}
          </AppText>
          {me ? (
            <View style={styles.you}>
              <AppText style={styles.youText} maxFontSizeMultiplier={1.2}>
                You
              </AppText>
            </View>
          ) : null}
        </View>
        {me && target ? (
          <AppText variant="tiny" color={colors.primaryDark}>
            {targetText(target)}
          </AppText>
        ) : null}
      </View>
      {entry.streak ? (
        <View style={styles.streak}>
          <Flame size={14} />
          <AppText variant="small">{entry.streak}</AppText>
        </View>
      ) : null}
      <AppText variant="label" color={me ? colors.primaryDark : colors.ink} style={styles.hours}>
        {formatMinutes(entry.minutes)}
      </AppText>
    </View>
  );
}

/** Student: who studied the most this month, in their shift or in the whole library. */
export default function Leaderboard() {
  const { user, library } = useAuth();
  const toast = useToast();
  // 'library', or the id of one of the student's shifts. Unset = the first shift.
  const [tab, setTab] = useState(null);
  const params = tab === 'library' ? { scope: 'library' } : tab ? { scope: 'shift', shiftId: tab } : { scope: 'shift' };
  const { data, loading, error, refresh, refreshing, refetch, setBody } = useFetch('/me/leaderboard', params, { refetchOnFocus: true });
  const [infoOpen, setInfoOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Keep the tabs in place while the other list loads.
  const [shifts, setShifts] = useState([]);
  if (data && data.shifts !== shifts && JSON.stringify(data.shifts) !== JSON.stringify(shifts)) setShifts(data.shifts);

  const setVisible = async (visible) => {
    setSaving(true);
    const show = (value) => setBody((b) => (b?.data ? { ...b, data: { ...b.data, me: { ...b.data.me, visible: value } } } : b));
    show(visible); // move the switch at once
    try {
      const res = await api.put('/me/leaderboard/visibility', { visible });
      toast.success(res.data.message);
      await refetch();
    } catch (err) {
      show(!visible);
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const me = data?.me;
  const rest = data?.entries.slice(3) || [];
  const outside = me?.rank && !data.entries.some((e) => e.isMe) ? { rank: me.rank, name: user?.name, avatar: user?.avatar, minutes: me.minutes, streak: 0, isMe: true } : null;
  const onPodium = data?.entries.slice(0, 3).some((e) => e.isMe);
  const status = !me ? '' : !me.visible ? `Your name is hidden. You studied ${formatMinutes(me.minutes)} this month.` : !me.rank ? 'You are not on the list yet. Your next visit puts you on it.' : onPodium && me.target ? `You are ${targetText(me.target)}.` : '';

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Top 10',
          headerTitle: () => <HeaderTitle title="Top 10" subtitle={library?.name} />,
          headerRight: () => <IconButton icon={InfoIcon} onPress={() => setInfoOpen(true)} color={colors.ink} accessibilityLabel="How the Top 10 works" />,
        }}
      />
      <Screen onRefresh={refresh} refreshing={refreshing} contentStyle={styles.gap}>
        {shifts.length ? (
          <Segmented
            options={[...shifts.map((s) => ({ value: s._id, label: shifts.length > 1 ? s.name : 'My shift' })), { value: 'library', label: 'Whole library' }]}
            value={tab || shifts[0]._id}
            onChange={setTab}
          />
        ) : null}
        {!data ? (
          loading || !error ? <Loading style={styles.loading} /> : <ErrorState message={error} onRetry={refresh} />
        ) : (
          <>
            <View style={styles.month}>
              <AppText variant="heading">{formatDayKey(`${data.month}-15`, { month: 'long', year: 'numeric' })}</AppText>
              <AppText variant="small">{daysLeftText(data.daysLeft)}</AppText>
            </View>
            {data.entries.length ? (
              <View>
                <Podium entries={data.entries} />
                {rest.length || outside ? (
                  <View style={styles.list}>
                    {rest.map((e, i) => (
                      <Row key={`${i}-${e.name}`} entry={e} target={me.target} divided={i > 0} />
                    ))}
                    {outside ? <Row entry={outside} target={me.target} divided={rest.length > 0} /> : null}
                  </View>
                ) : (
                  <View style={styles.floor} />
                )}
              </View>
            ) : (
              <Card>
                <EmptyState icon={TrophyIcon} title="No study hours yet this month" message="The first students to check in show up here." />
              </Card>
            )}
            {status ? (
              <AppText variant="small" align="center">
                {status}
              </AppText>
            ) : null}
            <Card>
              <Toggle label="Show my name" description="Turn off to hide yourself from this list" value={me.visible} onValueChange={setVisible} disabled={saving} />
            </Card>
          </>
        )}
      </Screen>
      <Sheet visible={infoOpen} onClose={() => setInfoOpen(false)} title="How the Top 10 works">
        <AppText>Students are ranked by the hours they studied at the library this month, from check-in to check-out. The list starts again on the 1st.</AppText>
        <AppText>"My shift" counts only hours in your own shift, so everyone on it has the same time available.</AppText>
        <AppText>Remember to check out. A visit that the library closes because it ran too long is not counted here.</AppText>
        <AppText>Only students of your library can see this list. The flame shows each student's current streak.</AppText>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  gap: { gap: 12 },
  loading: { paddingVertical: 80 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 },
  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  place: { flex: 1, alignItems: 'center' },
  ring: { borderWidth: 3, borderRadius: 40, marginBottom: 5 },
  placeName: { fontSize: 13.5, fontWeight: '600', maxWidth: '100%' },
  block: { alignSelf: 'stretch', marginTop: 6, borderTopLeftRadius: 9, borderTopRightRadius: 9, alignItems: 'center', justifyContent: 'center' },
  blockText: { color: '#ffffff', fontSize: 20, fontWeight: '700' },
  list: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, overflow: 'hidden' },
  floor: { height: 1, backgroundColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 8, minHeight: 49 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  rowMe: { backgroundColor: colors.primarySoft, minHeight: 58 },
  rank: { minWidth: 20, textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  you: { backgroundColor: colors.primary, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 1 },
  youText: { color: '#ffffff', fontSize: 11, fontWeight: '600' },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 3, minWidth: 34 },
  hours: { minWidth: 66, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
