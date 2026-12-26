import { useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useFetch } from '../../hooks/useFetch';
import { colors } from '../../theme';
import { formatMinutes, plural } from '../../lib/format';
import { featuredBadges, goalMessage, holidayNote, ordinal, weekMessage } from '../../lib/streaks';
import { CalendarOffIcon, Share2Icon, TargetIcon, TrendingUpIcon, TrophyIcon } from '../../components/icons';
import { HeaderTitle } from '../../components/HeaderTitle';
import { BadgeIcon, Flame, GoalRing, GoalSheet, WeekStrip } from '../../components/StudyStreak';
import { AppText, Badge, Button, Card, ErrorState, IconButton, ListItem, Loading, Screen, Sheet } from '../../components/ui';

function boardLine(board) {
  if (!board.visible) return { title: 'Monthly Top 10', text: 'Your name is hidden from the list' };
  if (!board.rank) return { title: 'Monthly Top 10', text: 'Study this month to join the list' };
  return { title: `You are ${ordinal(board.rank)} this month`, text: `${board.shift ? `${board.shift.name} · ` : ''}${formatMinutes(board.minutes)} studied` };
}

/** Student: today's goal, the current streak, this week, badges and the way to the leaderboard. */
export default function StudyStreak() {
  const { library } = useAuth();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch('/me/streak', null, { refetchOnFocus: true });
  const [goalOpen, setGoalOpen] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);

  const share = () =>
    Share.share({ message: `I'm on a ${d.streak.current}-day study streak${library?.name ? ` at ${library.name}` : ''}! ${formatMinutes(d.week.minutes)} studied this week.` }).catch(() => {});

  const header = (
    <Stack.Screen
      options={{
        title: 'My study streak',
        headerTitle: () => <HeaderTitle title="My study streak" subtitle={library?.name} />,
        headerRight: d?.streak.current ? () => <IconButton icon={Share2Icon} onPress={share} color={colors.ink} accessibilityLabel="Share my streak" /> : undefined,
      }}
    />
  );
  if (!d) {
    return (
      <>
        {header}
        {loading || !error ? <Loading /> : <ErrorState message={error} onRetry={refresh} />}
      </>
    );
  }

  const goal = goalMessage(d.today, d.streak.current);
  const note = holidayNote(d.week.days, d.today.date);
  const board = boardLine(d.board);

  return (
    <>
      {header}
      <Screen onRefresh={refresh} refreshing={refreshing} contentStyle={styles.gap}>
        <Card>
          <View style={styles.goal}>
            <GoalRing minutes={d.today.minutes} goal={d.today.goalMinutes} />
            <View style={styles.flex}>
              <AppText variant="small">Today's goal</AppText>
              <AppText variant="title">{goal.title}</AppText>
              <AppText variant="small" color={colors.text}>
                {goal.text}
              </AppText>
              <Pressable onPress={() => setGoalOpen(true)} accessibilityRole="button" hitSlop={10} style={styles.change}>
                <TargetIcon color={colors.primary} size={15} />
                <AppText variant="label" color={colors.primary}>
                  Change goal
                </AppText>
              </Pressable>
            </View>
          </View>
        </Card>

        <Card>
          <View style={styles.streak}>
            <Flame size={42} active={d.streak.current > 0} />
            <View style={styles.flex}>
              <AppText style={styles.big}>{plural(d.streak.current, 'day')}</AppText>
              <AppText variant="small">Current streak</AppText>
            </View>
            <View style={styles.best}>
              <AppText variant="heading">{plural(d.streak.best, 'day')}</AppText>
              <AppText variant="small">Best streak</AppText>
            </View>
          </View>
          <WeekStrip days={d.week.days} today={d.today.date} />
          {note ? (
            <View style={styles.note}>
              <CalendarOffIcon color={colors.muted} size={15} />
              <AppText variant="small" style={styles.flex}>
                {note}
              </AppText>
            </View>
          ) : null}
        </Card>

        <Card
          title="Badges"
          action={
            <Button variant="ghost" size="sm" onPress={() => setBadgesOpen(true)}>
              See all
            </Button>
          }
        >
          <View style={styles.badges}>
            {featuredBadges(d.badges).map((b) => (
              <View key={b.key} style={styles.badge} accessible accessibilityLabel={`${b.label}: ${b.earned ? 'earned' : `${b.progress} of ${b.target}`}`}>
                <BadgeIcon badge={b} />
                <AppText style={[styles.badgeLabel, !b.earned && { color: colors.muted }]} align="center" numberOfLines={2} maxFontSizeMultiplier={1.2}>
                  {b.label}
                </AppText>
                <AppText variant="tiny" maxFontSizeMultiplier={1.2}>
                  {b.earned ? 'Earned' : `${b.progress} of ${b.target}`}
                </AppText>
              </View>
            ))}
          </View>
        </Card>

        <Card flush onPress={() => router.push('/student/leaderboard')} accessibilityLabel={`${board.title}. ${board.text}`}>
          <ListItem icon={TrophyIcon} iconTone="blue" title={board.title} subtitle={board.text} chevron style={styles.row} />
        </Card>
        <Card flush>
          <ListItem icon={TrendingUpIcon} iconTone="green" title={`${formatMinutes(d.week.minutes)} this week`} subtitle={weekMessage(d.week)} style={styles.row} />
        </Card>
      </Screen>

      <GoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} current={d.today.goalMinutes} limits={d.goalLimits} onSaved={refetch} />
      <Sheet visible={badgesOpen} onClose={() => setBadgesOpen(false)} title="Badges" subtitle={`${d.badges.filter((b) => b.earned).length} of ${d.badges.length} earned`}>
        {d.badges.map((b) => (
          <View key={b.key} style={styles.badgeRow}>
            <BadgeIcon badge={b} size={44} />
            <View style={styles.flex}>
              <AppText variant="subheading">{b.label}</AppText>
              <AppText variant="small">{b.description}</AppText>
            </View>
            {b.earned ? <Badge tone="green">Earned</Badge> : <AppText variant="small">{`${b.progress} of ${b.target}`}</AppText>}
          </View>
        ))}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 12 },
  goal: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9, alignSelf: 'flex-start' },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  big: { fontSize: 27, lineHeight: 34, fontWeight: '700', color: colors.ink },
  best: { alignItems: 'flex-end' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12 },
  badges: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  badge: { flex: 1, alignItems: 'center', gap: 3 },
  badgeLabel: { fontSize: 12.5, fontWeight: '600', color: colors.ink, marginTop: 4 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  row: { backgroundColor: 'transparent' },
});
