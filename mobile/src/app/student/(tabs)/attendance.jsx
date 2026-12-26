import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useFetch, usePagedList } from '../../../hooks/useFetch';
import { colors, radius } from '../../../theme';
import { formatDayKey, formatHours, formatMinutes, plural, todayKey } from '../../../lib/format';
import { CalendarCheckIcon } from '../../../components/icons';
import { BarChart } from '../../../components/BarChart';
import { AdSlot } from '../../../components/ads/AdSlot';
import { VisitRow } from '../../../components/VisitRow';
import { AppText, Card, Chips, EmptyState, ErrorState, Page, Screen, Segmented, Stat, StatGrid } from '../../../components/ui';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

const PERIODS = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
];

function Visits() {
  const [days, setDays] = useState(30);
  const params = useMemo(() => ({ from: todayKey(-(days - 1)), to: todayKey() }), [days]);
  const list = usePagedList('/me/attendance', params);
  const s = list.extra?.summary;

  const header = (
    <View style={styles.header}>
      <Chips options={RANGES} value={days} onChange={setDays} />
      <StatGrid>
        <Stat label="Days present" value={s ? `${s.daysPresent}` : '-'} hint={s ? `of ${plural(s.openDays, 'open day')}` : undefined} />
        <Stat label="Attendance" value={s ? `${s.attendancePercent}%` : '-'} tone="green" />
        <Stat label="Study time" value={s ? formatMinutes(s.totalMinutes) : '-'} tone="violet" />
        <Stat label="Average per day" value={s ? formatMinutes(s.avgMinutesPerDay) : '-'} tone="amber" />
      </StatGrid>
      <AppText variant="label" color={colors.muted} style={styles.listTitle}>
        VISITS
      </AppText>
    </View>
  );

  return (
    <FlatList
      data={list.items}
      keyExtractor={(v) => v._id}
      renderItem={({ item, index }) => (
        <View style={[styles.rowWrap, index === 0 && styles.first, index === list.items.length - 1 && styles.last]}>
          {index > 0 ? <View style={styles.separator} /> : null}
          <VisitRow visit={item} />
        </View>
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={
        list.error ? <ErrorState message={list.error} onRetry={list.retry} /> : list.loading ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : <EmptyState icon={CalendarCheckIcon} title="No visits in this period" message="Your check-ins at the library desk show up here." />
      }
      ListFooterComponent={
        <>
          {list.loading && list.items.length ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
          {list.items.length ? (
            <View style={styles.adFooter}>
              <AdSlot placement="student_study_hours" />
            </View>
          ) : null}
        </>
      }
      onEndReached={list.loadMore}
      onEndReachedThreshold={0.4}
      refreshing={list.refreshing}
      onRefresh={list.refresh}
      contentContainerStyle={styles.content}
    />
  );
}

const LABELS = {
  day: { short: (k) => String(Number(k.slice(8, 10))), full: (k) => formatDayKey(k, { weekday: 'short', day: '2-digit', month: 'short' }) },
  week: { short: (k) => formatDayKey(k, { day: '2-digit', month: 'short' }), full: (k) => `Week of ${formatDayKey(k, { day: '2-digit', month: 'short' })}` },
  month: { short: (k) => formatDayKey(`${k}-15`, { month: 'short' }), full: (k) => formatDayKey(`${k}-15`, { month: 'long', year: 'numeric' }) },
};

function StudyHours() {
  const [period, setPeriod] = useState('day');
  const { data, error, refresh, refreshing } = useFetch('/me/study-hours', { period });
  const labels = LABELS[period];
  const s = data?.summary;
  const series = (data?.period === period ? data.series : []).map((p) => ({ label: p.period, value: p.hours }));
  const summary = s ? `${formatHours(s.totalHours)} in total` : '';

  return (
    <Screen tabs onRefresh={refresh} refreshing={refreshing}>
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />
      {error && !data ? <ErrorState message={error} onRetry={refresh} /> : null}
      <Card title="Study hours" subtitle={period === 'day' ? 'Last 30 days' : period === 'week' ? 'Last 12 weeks' : 'Last 12 months'}>
        <BarChart data={series} formatValue={(v) => `${v} h`} formatTick={(v) => `${Math.round(v * 10) / 10}`} formatLabel={labels.short} formatFullLabel={labels.full} summary={summary} emptyText="No study time recorded yet" />
      </Card>
      <StatGrid>
        <Stat label="Total" value={s ? formatHours(s.totalHours) : '-'} />
        <Stat label="Average per day" value={s ? formatHours(s.avgHoursPerDay) : '-'} tone="violet" />
        <Stat label="Best day" value={s?.bestDay ? formatHours(s.bestDay.hours) : '-'} hint={s?.bestDay ? formatDayKey(s.bestDay.date) : undefined} tone="green" />
        <Stat label="Current streak" value={s ? plural(s.streak, 'day') : '-'} hint={s ? `${s.attendancePercent}% attendance` : undefined} tone="amber" onPress={() => router.push('/student/streak')} />
      </StatGrid>
      <AdSlot placement="student_study_hours" />
    </Screen>
  );
}

export default function StudentAttendance() {
  const [view, setView] = useState('visits');
  return (
    <Page>
      <View style={styles.switcher}>
        <Segmented
          options={[
            { value: 'visits', label: 'Visits' },
            { value: 'hours', label: 'Study hours' },
          ]}
          value={view}
          onChange={setView}
        />
      </View>
      {view === 'visits' ? <Visits /> : <StudyHours />}
    </Page>
  );
}

const styles = StyleSheet.create({
  adFooter: { marginTop: 12, gap: 12 },
  switcher: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.background },
  content: { padding: 16, paddingTop: 12 },
  header: { gap: 14, marginBottom: 10 },
  listTitle: { marginTop: 4, letterSpacing: 0.6, fontSize: 12 },
  rowWrap: { backgroundColor: colors.surface, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  first: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  separator: { height: 1, backgroundColor: colors.divider, marginLeft: 16 },
  spinner: { marginVertical: 24 },
});
