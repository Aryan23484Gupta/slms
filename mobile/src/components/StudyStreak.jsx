import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { colors, tones } from '../theme';
import { formatDayKey, formatMinutes, plural } from '../lib/format';
import { goalMessage } from '../lib/streaks';
import { CheckIcon, ChevronRightIcon, ClockIcon, FlameIcon, LockIcon, MinusIcon, MoonIcon, PlusIcon, SunriseIcon, XIcon } from './icons';
import { AppText, Button, Card, IconButton, Sheet } from './ui';

export const FLAME = '#f59e0b';

export function Flame({ size = 20, active = true }) {
  const color = active ? FLAME : colors.borderStrong;
  return <FlameIcon color={color} fill={color} size={size} />;
}

/** Progress ring for today's goal. */
export function GoalRing({ minutes, goal, size = 116 }) {
  const stroke = 11;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const part = goal ? Math.min(1, minutes / goal) : 0;
  return (
    <View style={{ width: size, height: size }} accessibilityRole="progressbar" accessibilityLabel={`${formatMinutes(minutes)} of ${formatMinutes(goal)} goal`} accessibilityValue={{ min: 0, max: 100, now: Math.round(part * 100) }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={stroke} fill="none" />
        {part > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={part >= 1 ? colors.success : colors.primary}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${length * part} ${length}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.ringText]}>
        <AppText style={styles.ringValue} maxFontSizeMultiplier={1.1}>
          {formatMinutes(minutes)}
        </AppText>
        <AppText variant="tiny" maxFontSizeMultiplier={1.1}>
          of {formatMinutes(goal)}
        </AppText>
      </View>
    </View>
  );
}

const DAY_LABEL = { met: 'goal reached', running: 'in progress', holiday: 'weekly holiday', upcoming: 'upcoming', missed: 'goal not reached', none: 'before you joined' };

/** Monday to Sunday with a tick for every day that reached the goal. */
export function WeekStrip({ days, today }) {
  return (
    <View style={styles.week}>
      {days.map((d) => {
        const name = formatDayKey(d.date, { weekday: 'short' });
        return (
          <View key={d.date} style={styles.day} accessible accessibilityLabel={`${name}: ${DAY_LABEL[d.status]}${d.minutes ? `, ${formatMinutes(d.minutes)}` : ''}`}>
            <AppText variant="small" maxFontSizeMultiplier={1.2} weight={d.date === today ? '700' : undefined}>
              {name}
            </AppText>
            <View style={[styles.dayDot, d.status === 'met' && styles.dayMet, d.status === 'running' && styles.dayRunning]}>
              {d.status === 'met' ? (
                <CheckIcon color="#ffffff" size={18} strokeWidth={3} />
              ) : d.status === 'missed' ? (
                <XIcon color={colors.faint} size={16} />
              ) : (
                <AppText variant="label" color={d.status === 'running' ? colors.primaryDark : colors.muted} maxFontSizeMultiplier={1.1}>
                  {Number(d.date.slice(8))}
                </AppText>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const BADGE_LOOK = {
  streak: { icon: FlameIcon, tone: 'amber' },
  hours: { icon: ClockIcon, tone: 'violet' },
  early: { icon: SunriseIcon, tone: 'green' },
  night: { icon: MoonIcon, tone: 'blue' },
};

export function BadgeIcon({ badge, size = 52 }) {
  const look = BADGE_LOOK[badge.key.split('_')[0]] || BADGE_LOOK.streak;
  const t = tones[look.tone];
  const Icon = badge.earned ? look.icon : LockIcon;
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }, badge.earned ? { backgroundColor: t.bg } : styles.badgeLocked]}>
      <Icon color={badge.earned ? t.fg : colors.faint} size={size * 0.45} />
    </View>
  );
}

/** Change the daily goal in half-hour steps. */
export function GoalSheet({ visible, onClose, current, limits, onSaved }) {
  const toast = useToast();
  const [minutes, setMinutes] = useState(current);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) setMinutes(current);
  }, [visible, current]);
  const move = (by) => setMinutes((m) => Math.min(limits.max, Math.max(limits.min, m + by)));

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put('/me/study-goal', { minutes });
      toast.success(data.message);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Daily goal"
      subtitle="How long do you want to study each day?"
      footer={
        <Button onPress={save} loading={busy} disabled={minutes === current}>
          Save goal
        </Button>
      }
    >
      <View style={styles.stepper}>
        <IconButton icon={MinusIcon} onPress={() => move(-limits.step)} disabled={minutes <= limits.min} accessibilityLabel="Less time" style={styles.step} />
        <AppText style={styles.stepValue} accessibilityLiveRegion="polite">
          {formatMinutes(minutes)}
        </AppText>
        <IconButton icon={PlusIcon} onPress={() => move(limits.step)} disabled={minutes >= limits.max} accessibilityLabel="More time" style={styles.step} />
      </View>
      <AppText variant="small" align="center">
        The new goal counts from today. Earlier days keep their old goal.
      </AppText>
    </Sheet>
  );
}

/** Home screen card. Shows nothing until the streak has loaded, so Home never breaks because of it. */
export function StreakHomeCard() {
  const { data: d } = useFetch('/me/streak', null, { refetchOnFocus: true });
  if (!d) return null;
  const { title } = goalMessage(d.today, d.streak.current);
  return (
    <Card onPress={() => router.push('/student/streak')} accessibilityLabel={`Study streak ${plural(d.streak.current, 'day')}. Today: ${title}`}>
      <View style={styles.home}>
        <Flame size={34} active={d.streak.current > 0} />
        <View style={styles.flex}>
          <AppText variant="subheading">{d.streak.current ? `${d.streak.current}-day study streak` : 'Start a study streak'}</AppText>
          <AppText variant="small">
            Today: {formatMinutes(d.today.minutes)} of {formatMinutes(d.today.goalMinutes)}
          </AppText>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${Math.min(100, (d.today.minutes / d.today.goalMinutes) * 100)}%` }, d.today.met && { backgroundColor: colors.success }]} />
          </View>
        </View>
        <ChevronRightIcon color={colors.faint} size={18} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  ringText: { alignItems: 'center', justifyContent: 'center' },
  ringValue: { fontSize: 18, fontWeight: '700', color: colors.ink },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 5 },
  dayDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.divider },
  dayMet: { backgroundColor: FLAME },
  dayRunning: { backgroundColor: 'transparent', borderWidth: 2.5, borderColor: colors.primary },
  badge: { alignItems: 'center', justifyContent: 'center' },
  badgeLocked: { backgroundColor: colors.divider, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 10 },
  step: { borderWidth: 1, borderColor: colors.borderStrong },
  stepValue: { fontSize: 30, fontWeight: '700', color: colors.ink, minWidth: 130, textAlign: 'center' },
  home: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.divider, marginTop: 8, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
});
