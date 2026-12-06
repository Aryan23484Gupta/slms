import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useDebounce, useFetch } from '../../hooks/useFetch';
import { RANGE_PRESETS, capitalize, formatCurrency, formatDateTime, formatDayKey, formatHours, formatMinutes, formatTime, rangeFor } from '../../lib/format';
import { colors } from '../../theme';
import { SearchIcon } from '../../components/icons';
import { BarChart } from '../../components/BarChart';
import { ExportButtons } from '../../components/ExportButtons';
import { SeatSummaryBar } from '../../components/SeatSummaryBar';
import { AppText, Button, Card, Chips, Divider, EmptyState, ErrorState, Loading, Screen, Segmented, Stat, StatGrid, StatusBadge, TextField } from '../../components/ui';

const TABS = [
  { value: 'attendance', label: 'Attendance' },
  { value: 'hours', label: 'Study hours' },
  { value: 'revenue', label: 'Revenue' },
  { value: 'occupancy', label: 'Seats' },
  { value: 'memberships', label: 'Memberships' },
];

/** A two-line row: title + detail on the left, value on the right. */
function Row({ title, detail, value, onPress }) {
  const body = (
    <>
      <View style={styles.flex}>
        <AppText variant="subheading" numberOfLines={1}>
          {title}
        </AppText>
        {detail ? <AppText variant="small">{detail}</AppText> : null}
      </View>
      {typeof value === 'string' || typeof value === 'number' ? (
        <AppText weight="600" color={colors.ink}>
          {value}
        </AppText>
      ) : (
        value || null
      )}
    </>
  );
  if (onPress)
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        {body}
      </Pressable>
    );
  return <View style={styles.row}>{body}</View>;
}

function RowList({ rows, empty = 'Nothing in this period', render }) {
  if (!rows?.length) return <AppText variant="small">{empty}</AppText>;
  return rows.map((r, i) => (
    <View key={i}>
      {i > 0 ? <Divider /> : null}
      {render(r)}
    </View>
  ));
}

function Pager({ pagination, onPage }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <View style={styles.pager}>
      <Button size="sm" variant="secondary" disabled={pagination.page <= 1} onPress={() => onPage(pagination.page - 1)}>
        Previous
      </Button>
      <AppText variant="small">
        Page {pagination.page} of {pagination.totalPages}
      </AppText>
      <Button size="sm" variant="secondary" disabled={pagination.page >= pagination.totalPages} onPress={() => onPage(pagination.page + 1)}>
        Next
      </Button>
    </View>
  );
}

const PERIODS = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
];

function AttendanceReport({ range }) {
  const [view, setView] = useState('summary');
  const [period, setPeriod] = useState('day');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounce(query.trim());
  useEffect(() => setPage(1), [range.from, range.to, search, view]);
  const summary = useFetch(view === 'summary' ? '/reports/attendance' : null, { view: 'summary', period, from: range.from, to: range.to });
  const daily = useFetch(view === 'daily' ? '/reports/attendance' : null, { view: 'daily', from: range.from, to: range.to, search: search || undefined, page, limit: 25 });
  const d = summary.data;
  return (
    <>
      <Segmented
        options={[
          { value: 'summary', label: 'Summary' },
          { value: 'daily', label: 'Student-wise daily' },
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'summary' ? (
        <>
          <Chips options={PERIODS} value={period} onChange={setPeriod} />
          {summary.error ? <ErrorState message={summary.error} onRetry={summary.refetch} /> : null}
          <StatGrid>
            <Stat label="Unique students" value={d?.totals.uniqueStudents ?? '-'} />
            <Stat label="Total visits" value={d?.totals.visits ?? '-'} />
          </StatGrid>
          <StatGrid>
            <Stat label="Avg. daily visitors" value={d?.totals.avgDailyVisitors ?? '-'} hint={d ? `${d.totals.openDays} open days` : undefined} />
            <Stat label="Total study hours" value={d ? formatHours(d.totals.totalHours) : '-'} tone="violet" />
          </StatGrid>
          <Card title="Visits" subtitle="One visit = one student attending on one day">
            {d ? <BarChart data={d.items.map((r) => ({ label: r.label, value: r.visits }))} formatValue={(v) => `${v} visits`} formatTick={String} /> : <Loading />}
          </Card>
          <Card title="By period">
            <RowList rows={[...(d?.items || [])].reverse()} render={(r) => <Row title={r.label} detail={`${r.uniqueStudents} students · ${r.sessions} check-ins · avg ${formatHours(r.avgHoursPerVisit)}/visit`} value={formatHours(r.totalHours)} />} />
          </Card>
          <ExportButtons url="/reports/attendance" params={{ view: 'summary', period, from: range.from, to: range.to }} filename="attendance-summary" />
        </>
      ) : (
        <>
          <TextField value={query} onChangeText={setQuery} placeholder="Search student" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search student" />
          {daily.error ? <ErrorState message={daily.error} onRetry={daily.refetch} /> : null}
          <Card flush>
            {daily.loading && !daily.data ? (
              <Loading />
            ) : (
              <View style={styles.pad}>
                <RowList
                  rows={daily.data?.items}
                  render={(r) => (
                    <Row
                      title={`${r.name} #${r.memberNo ?? '-'}`}
                      detail={`${formatDayKey(r.date)} · ${formatTime(r.firstEntry)} – ${r.isInside ? 'inside' : `${formatTime(r.lastExit)}${r.lastExitNextDay ? ' (+1 day)' : ''}`} · ${r.sessions} visit(s)`}
                      value={formatMinutes(r.totalMinutes)}
                    />
                  )}
                />
              </View>
            )}
          </Card>
          <Pager pagination={daily.pagination} onPage={setPage} />
          <ExportButtons url="/reports/attendance" params={{ view: 'daily', from: range.from, to: range.to, search: search || undefined }} filename="daily-attendance" />
        </>
      )}
    </>
  );
}

const SORTS = [
  { value: '-hours', label: 'Most hours' },
  { value: '-attendance', label: 'Best attendance' },
  { value: 'attendance', label: 'Lowest attendance' },
  { value: 'name', label: 'Name' },
];

function StudyHoursReport({ range }) {
  const [sort, setSort] = useState('-hours');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounce(query.trim());
  useEffect(() => setPage(1), [range.from, range.to, sort, search]);
  const params = { view: 'students', from: range.from, to: range.to, sort, search: search || undefined };
  const { data, pagination, loading, error, refetch } = useFetch('/reports/attendance', { ...params, page, limit: 25 });
  const t = data?.totals;
  return (
    <>
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <StatGrid>
        <Stat label="Students" value={t?.students ?? '-'} />
        <Stat label="Total study hours" value={t ? formatHours(t.totalHours) : '-'} tone="violet" />
      </StatGrid>
      <StatGrid>
        <Stat label="Avg. attendance" value={t ? `${t.avgAttendancePercent}%` : '-'} tone="green" />
        <Stat label="Avg. hours / student" value={t ? formatHours(t.avgHoursPerStudent) : '-'} tone="amber" />
      </StatGrid>
      <TextField value={query} onChangeText={setQuery} placeholder="Search student" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search student" />
      <Chips options={SORTS} value={sort} onChange={setSort} />
      <Card flush>
        {loading && !data ? (
          <Loading />
        ) : (
          <View style={styles.pad}>
            <RowList
              rows={data?.items}
              empty="No students"
              render={(r) => (
                <Row
                  title={`${r.name} #${r.memberNo}`}
                  detail={`${r.daysPresent}/${r.openDays} days (${r.attendancePercent}%) · avg ${formatMinutes(r.avgMinutesPerDay)}/day${r.lastVisit ? ` · last ${formatDateTime(r.lastVisit)}` : ''}`}
                  value={formatHours(r.totalHours)}
                  onPress={() => router.push(`/librarian/student/${r.studentId}`)}
                />
              )}
            />
          </View>
        )}
      </Card>
      <Pager pagination={pagination} onPage={setPage} />
      <ExportButtons url="/reports/attendance" params={params} filename="study-hours" />
    </>
  );
}

function RevenueReport({ range }) {
  const [period, setPeriod] = useState('day');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [range.from, range.to]);
  const { data: d, pagination, error, refetch } = useFetch('/reports/revenue', { from: range.from, to: range.to, period, page, limit: 10 });
  return (
    <>
      <Chips
        options={[
          { value: 'day', label: 'By day' },
          { value: 'month', label: 'By month' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <StatGrid>
        <Stat label="Net revenue" value={d ? formatCurrency(d.totals.net) : '-'} tone="green" />
        <Stat label="Gross collections" value={d ? formatCurrency(d.totals.gross) : '-'} hint={d ? `${d.totals.payments} payments` : undefined} />
      </StatGrid>
      <StatGrid>
        <Stat label="Refunds" value={d ? formatCurrency(d.totals.refunds) : '-'} tone="red" />
        <Stat label="Pending dues (all time)" value={d ? formatCurrency(d.pendingDues.amount) : '-'} tone="amber" hint={d ? `${d.pendingDues.count} payment(s)` : undefined} />
      </StatGrid>
      <Card title="Net revenue" subtitle={period === 'day' ? 'Per day' : 'Per month'}>
        {d ? <BarChart data={d.items.map((r) => ({ label: r.label, value: r.net }))} formatValue={formatCurrency} formatTick={(v) => `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} /> : <Loading />}
      </Card>
      <Card title="By payment method">
        <RowList rows={d?.methods} render={(r) => <Row title={String(r.method).toUpperCase()} detail={`${r.payments} payment(s)`} value={formatCurrency(r.net)} />} />
      </Card>
      <Card title="Top plans & fees">
        <RowList rows={d?.topItems} render={(r) => <Row title={r.description} detail={`${r.payments} payment(s)`} value={formatCurrency(r.net)} />} />
      </Card>
      <Card title="Payments in this period">
        <RowList
          rows={d?.payments}
          render={(p) => (
            <Row
              title={p.student?.name || '-'}
              detail={`${p.receiptNo || ''} · ${formatDateTime(p.paidAt)} · ${String(p.method).toUpperCase()} · ${p.description || capitalize(p.purpose)}`}
              value={
                <View style={styles.right}>
                  <AppText weight="600" color={colors.ink}>
                    {formatCurrency(p.amount)}
                  </AppText>
                  <StatusBadge status={p.status} />
                </View>
              }
            />
          )}
        />
        <Pager pagination={pagination} onPage={setPage} />
      </Card>
      <ExportButtons url="/reports/revenue" params={{ from: range.from, to: range.to, period }} filename="revenue" />
    </>
  );
}

function OccupancyReport({ range }) {
  const { data: d, error, refetch } = useFetch('/reports/occupancy', { from: range.from, to: range.to });
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  if (!d) return <Loading />;
  return (
    <>
      <StatGrid>
        <Stat label="Total seats" value={d.totals.totalSeats} />
        <Stat label="Highest peak" value={`${d.totals.maxPeak} seats`} />
      </StatGrid>
      <StatGrid>
        <Stat label="Avg. daily peak" value={`${d.totals.avgPeakPercent}%`} tone="violet" />
        <Stat label="Avg. utilisation" value={`${d.totals.avgUtilization}%`} tone="green" hint="Seat-hours used ÷ seat-hours open" />
      </StatGrid>
      <Card title="Right now">
        <SeatSummaryBar summary={d.current} />
      </Card>
      <Card title="Daily peak occupancy" subtitle="Highest share of seats in use at the same time">
        <BarChart data={d.days.map((r) => ({ label: r.label, value: r.peakPercent }))} formatValue={(v) => `${v}%`} />
      </Card>
      <Card title="Busy hours" subtitle="Average seats in use by hour of day">
        <BarChart data={d.hourly.map((r) => ({ label: r.label, value: r.avgOccupied }))} formatValue={(v) => `${v} seats`} formatTick={String} />
      </Card>
      <Card title="By floor and room">
        <RowList
          rows={d.areas}
          empty="No seats configured"
          render={(r) => <Row title={r.area} detail={`${r.occupied} occupied · ${r.reserved} reserved · ${r.available} free · ${r.maintenance} maintenance`} value={`${r.total} seats`} />}
        />
      </Card>
      <ExportButtons url="/reports/occupancy" params={{ from: range.from, to: range.to }} filename="occupancy" />
    </>
  );
}

function MembershipReport({ range }) {
  const { data: d, error, refetch } = useFetch('/reports/memberships', { from: range.from, to: range.to });
  const students = useFetch('/reports/students');
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  const s = d?.studentsByStatus || {};
  const st = students.data;
  return (
    <>
      <StatGrid>
        <Stat label="Total students" value={st?.total ?? '-'} />
        <Stat label="Active accounts" value={st?.active ?? '-'} tone="green" hint={st ? `${st.inactive} deactivated` : undefined} />
      </StatGrid>
      <Card title="New registrations" subtitle="Students registered per month (last 6 months)">
        {st ? <BarChart data={st.registrations.map((r) => ({ label: r.label, value: r.count }))} formatValue={(v) => `${v} students`} formatTick={String} /> : <Loading />}
      </Card>
      <StatGrid>
        <Stat label="Active members" value={s.active ?? '-'} tone="green" onPress={() => router.push({ pathname: '/librarian/memberships', params: { status: 'active' } })} />
        <Stat label="Expiring in 7 days" value={d?.expiringSoon ?? '-'} tone="amber" onPress={() => router.push({ pathname: '/librarian/memberships', params: { status: 'expiring' } })} />
      </StatGrid>
      <StatGrid>
        <Stat label="Expired (not renewed)" value={s.expired ?? '-'} tone="red" onPress={() => router.push({ pathname: '/librarian/memberships', params: { status: 'expired' } })} />
        <Stat label="Pending requests" value={d?.pendingRequests ?? '-'} tone="violet" onPress={() => router.push('/librarian/requests')} />
      </StatGrid>
      <Card title="New memberships in this period">
        <RowList rows={d?.newInRange} render={(r) => <Row title={capitalize(r.type)} detail={`${r.count} membership(s)`} value={formatCurrency(r.amount)} />} />
      </Card>
      <Card title="Active members by plan">
        <RowList rows={d?.activeByPlan} empty="No active memberships" render={(r) => <Row title={r.plan} value={`${r.count}`} />} />
      </Card>
      <Card title="Students by membership status">
        <View style={styles.statusGrid}>
          {['active', 'upcoming', 'pending', 'expired', 'cancelled', 'none'].map((k) => (
            <View key={k} style={styles.statusCell}>
              <StatusBadge status={k} />
              <AppText variant="heading">{s[k] ?? '-'}</AppText>
            </View>
          ))}
        </View>
      </Card>
      <AppText variant="label">Export student list</AppText>
      <ExportButtons url="/students" filename="students" />
    </>
  );
}

/** Attendance, study hours, revenue, occupancy and memberships, with PDF / Excel export. */
export default function Reports() {
  const [tab, setTab] = useState('attendance');
  const [preset, setPreset] = useState('30d');
  const range = rangeFor(preset);
  return (
    <Screen>
      <Chips options={TABS} value={tab} onChange={setTab} />
      <Chips options={RANGE_PRESETS} value={preset} onChange={setPreset} />
      <AppText variant="tiny">
        {formatDayKey(range.from)} – {formatDayKey(range.to)}
      </AppText>
      {tab === 'attendance' ? <AttendanceReport range={range} /> : null}
      {tab === 'hours' ? <StudyHoursReport range={range} /> : null}
      {tab === 'revenue' ? <RevenueReport range={range} /> : null}
      {tab === 'occupancy' ? <OccupancyReport range={range} /> : null}
      {tab === 'memberships' ? <MembershipReport range={range} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  pressed: { opacity: 0.6 },
  pad: { paddingHorizontal: 16 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  right: { alignItems: 'flex-end', gap: 4 },
  statusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusCell: { width: '31%', flexGrow: 1, gap: 6, padding: 10, borderRadius: 10, backgroundColor: colors.background },
});
