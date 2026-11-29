import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { ColumnChart, SeatSegmentedBar, TrendChart } from '../../components/charts/Charts.jsx';
import { Button, Card, DataTable, DateRangeFilter, EmptyState, ErrorState, ExportButtons, Input, PageHeader, Pagination, Select, StatCard, StatusBadge, Tabs, rangeFor } from '../../components/ui/index.js';
import { capitalize, formatCompact, formatCurrency, formatDateTime, formatDayKey, formatHours, formatMinutes, formatTime } from '../../utils/format.js';

const TABS = [
  { key: 'attendance', label: 'Attendance' },
  { key: 'study-hours', label: 'Study hours' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'occupancy', label: 'Seat occupancy' },
  { key: 'memberships', label: 'Students & memberships' },
];

const Loading = () => <div className="h-64 animate-pulse rounded-xl bg-slate-100" />;

function AttendanceReport({ range }) {
  const [period, setPeriod] = useState('day');
  const [view, setView] = useState('summary');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  useEffect(() => setPage(1), [range.from, range.to, view, debounced]);
  const summary = useFetch(view === 'summary' ? '/reports/attendance' : null, { view: 'summary', period, from: range.from, to: range.to });
  const daily = useFetch(view === 'daily' ? '/reports/attendance' : null, { view: 'daily', from: range.from, to: range.to, search: debounced || undefined, page, limit: 25 });

  const toggles = (
    <div className="flex flex-wrap gap-2">
      <Select
        value={view}
        onChange={(e) => setView(e.target.value)}
        aria-label="View"
        className="w-56"
        options={[
          { value: 'summary', label: 'Summary by period' },
          { value: 'daily', label: 'Student-wise daily detail' },
        ]}
      />
      {view === 'summary' && (
        <Select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Period"
          className="w-36"
          options={[
            { value: 'day', label: 'Daily' },
            { value: 'week', label: 'Weekly' },
            { value: 'month', label: 'Monthly' },
          ]}
        />
      )}
    </div>
  );

  if (view === 'daily') {
    const columns = [
      { key: 'date', header: 'Date', render: (r) => formatDayKey(r.date) },
      { key: 'name', header: 'Student', render: (r) => <span className="font-medium text-slate-900">{r.name}</span> },
      { key: 'memberNo', header: 'No.', render: (r) => `#${r.memberNo ?? '-'}` },
      { key: 'first', header: 'First entry', render: (r) => formatTime(r.firstEntry) },
      { key: 'last', header: 'Last exit', render: (r) => (r.isInside ? <StatusBadge status="in" /> : `${formatTime(r.lastExit)}${r.lastExitNextDay ? ' (+1 day)' : ''}`) },
      { key: 'sessions', header: 'Visits', render: (r) => r.sessions },
      { key: 'time', header: 'Study time', render: (r) => formatMinutes(r.totalMinutes) },
    ];
    return (
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row md:items-center">
          {toggles}
          <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student" aria-label="Search student" className="flex-1" />
          <ExportButtons url="/reports/attendance" params={{ view: 'daily', from: range.from, to: range.to, search: debounced || undefined }} filename="daily-attendance" />
        </div>
        <DataTable columns={columns} rows={daily.data?.items || []} loading={daily.loading} minWidth={820} rowKey={(r) => `${r.date}-${r.studentId}`} empty={<EmptyState title="No attendance in this period" />} />
        <Pagination pagination={daily.pagination} onPageChange={setPage} />
      </Card>
    );
  }

  const d = summary.data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {toggles}
        <ExportButtons url="/reports/attendance" params={{ view: 'summary', period, from: range.from, to: range.to }} filename="attendance-summary" />
      </div>
      {summary.error && <ErrorState message={summary.error} onRetry={summary.refetch} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Unique students" value={d?.totals.uniqueStudents} loading={!d} />
        <StatCard label="Total visits" value={d?.totals.visits} loading={!d} />
        <StatCard label="Avg. daily visitors" value={d?.totals.avgDailyVisitors} loading={!d} hint={d ? `${d.totals.openDays} open days` : undefined} />
        <StatCard label="Total study hours" value={d ? formatHours(d.totals.totalHours) : ''} loading={!d} tone="violet" />
      </div>
      <Card title="Visits" description="One visit = one student attending on one day">
        {d ? <ColumnChart data={d.items} xKey="label" yKey="visits" seriesName="Visits" labelFormatter={(l, row) => `${l} · ${row.uniqueStudents} students`} /> : <Loading />}
      </Card>
      <Card flush>
        <DataTable
          columns={[
            { key: 'label', header: period === 'day' ? 'Date' : period === 'week' ? 'Week' : 'Month' },
            { key: 'uniqueStudents', header: 'Unique students' },
            { key: 'visits', header: 'Visits' },
            { key: 'sessions', header: 'Check-ins' },
            { key: 'totalHours', header: 'Study hours', render: (r) => formatHours(r.totalHours) },
            { key: 'avgHoursPerVisit', header: 'Avg / visit', render: (r) => formatHours(r.avgHoursPerVisit) },
          ]}
          rows={[...(d?.items || [])].reverse()}
          rowKey={(r) => r.period}
          loading={summary.loading}
          minWidth={600}
        />
      </Card>
    </div>
  );
}

function StudyHoursReport({ range }) {
  const [sort, setSort] = useState('-hours');
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [range.from, range.to, sort, debounced]);
  const params = { view: 'students', from: range.from, to: range.to, sort, search: debounced || undefined };
  const { data, pagination, loading } = useFetch('/reports/attendance', { ...params, page, limit: 25 });
  const columns = [
    { key: 'memberNo', header: 'No.', sortKey: 'memberNo', render: (r) => `#${r.memberNo}` },
    { key: 'name', header: 'Student', sortKey: 'name', render: (r) => <Link to={`/librarian/students/${r.studentId}`} className="font-medium text-slate-900 hover:text-primary">{r.name}</Link> },
    { key: 'days', header: 'Days present', sortKey: 'days', render: (r) => `${r.daysPresent} / ${r.openDays}` },
    { key: 'attendance', header: 'Attendance', sortKey: 'attendance', render: (r) => `${r.attendancePercent}%` },
    { key: 'hours', header: 'Total hours', sortKey: 'hours', render: (r) => formatHours(r.totalHours) },
    { key: 'average', header: 'Avg / day', sortKey: 'average', render: (r) => formatMinutes(r.avgMinutesPerDay) },
    { key: 'last', header: 'Last visit', render: (r) => (r.lastVisit ? formatDateTime(r.lastVisit) : '-') },
    { key: 'membership', header: 'Membership', render: (r) => <StatusBadge status={r.membershipStatus} /> },
  ];
  const t = data?.totals;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Students" value={t?.students} loading={!t} />
        <StatCard label="Total study hours" value={t ? formatHours(t.totalHours) : ''} loading={!t} tone="violet" />
        <StatCard label="Avg. attendance" value={t ? `${t.avgAttendancePercent}%` : ''} loading={!t} tone="green" />
        <StatCard label="Avg. hours / student" value={t ? formatHours(t.avgHoursPerStudent) : ''} loading={!t} tone="slate" />
      </div>
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row">
          <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student" aria-label="Search student" className="flex-1" />
          <ExportButtons url="/reports/attendance" params={params} filename="study-hours" />
        </div>
        <DataTable columns={columns} rows={data?.items || []} loading={loading} sort={sort} onSort={setSort} rowKey={(r) => r.studentId} minWidth={900} empty={<EmptyState title="No students" />} />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </div>
  );
}

function RevenueReport({ range }) {
  const [period, setPeriod] = useState('day');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [range.from, range.to]);
  const { data: d, pagination, loading, error, refetch } = useFetch('/reports/revenue', { from: range.from, to: range.to, period, page, limit: 10 });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Group by"
          className="w-40"
          options={[
            { value: 'day', label: 'By day' },
            { value: 'month', label: 'By month' },
          ]}
        />
        <ExportButtons url="/reports/revenue" params={{ from: range.from, to: range.to, period }} filename="revenue" />
      </div>
      {error && <ErrorState message={error} onRetry={refetch} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Net revenue" value={formatCurrency(d?.totals.net)} loading={!d} tone="green" />
        <StatCard label="Gross collections" value={formatCurrency(d?.totals.gross)} loading={!d} hint={d ? `${d.totals.payments} payments` : undefined} />
        <StatCard label="Refunds" value={formatCurrency(d?.totals.refunds)} loading={!d} tone="red" />
        <StatCard label="Pending dues (all time)" value={formatCurrency(d?.pendingDues.amount)} loading={!d} tone="amber" hint={d ? `${d.pendingDues.count} payment(s)` : undefined} />
      </div>
      <Card title="Net revenue" description={period === 'day' ? 'Per day' : 'Per month'}>
        {d ? (
          <TrendChart data={d.items} xKey="label" yKey="net" seriesName="Net revenue" valueFormatter={(v) => formatCurrency(v)} yTickFormatter={(v) => `₹${formatCompact(v)}`} />
        ) : (
          <Loading />
        )}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="By payment method">
          <DataTable
            columns={[
              { key: 'method', header: 'Method', render: (r) => r.method.toUpperCase() },
              { key: 'payments', header: 'Payments' },
              { key: 'net', header: 'Net amount', render: (r) => formatCurrency(r.net) },
            ]}
            rows={d?.methods || []}
            rowKey={(r) => r.method}
            minWidth={320}
          />
        </Card>
        <Card title="Top plans & fees">
          <DataTable
            columns={[
              { key: 'description', header: 'Item' },
              { key: 'payments', header: 'Payments' },
              { key: 'net', header: 'Net amount', render: (r) => formatCurrency(r.net) },
            ]}
            rows={d?.topItems || []}
            rowKey={(r) => r.description}
            minWidth={320}
            empty={<EmptyState title="No payments in this period" />}
          />
        </Card>
      </div>
      <Card title="Payments in this period" flush>
        <DataTable
          columns={[
            { key: 'receiptNo', header: 'Receipt' },
            { key: 'paidAt', header: 'Paid on', render: (p) => formatDateTime(p.paidAt) },
            { key: 'student', header: 'Student', render: (p) => p.student?.name },
            { key: 'description', header: 'For', render: (p) => p.description || capitalize(p.purpose) },
            { key: 'method', header: 'Method', render: (p) => p.method.toUpperCase() },
            { key: 'amount', header: 'Amount', render: (p) => formatCurrency(p.amount) },
            { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          ]}
          rows={d?.payments || []}
          loading={loading}
          minWidth={820}
          empty={<EmptyState title="No payments in this period" />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </div>
  );
}

function OccupancyReport({ range }) {
  const { data: d, loading, error, refetch } = useFetch('/reports/occupancy', { from: range.from, to: range.to });
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <ExportButtons url="/reports/occupancy" params={{ from: range.from, to: range.to }} filename="occupancy" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total seats" value={d?.totals.totalSeats} loading={!d} />
        <StatCard label="Highest peak" value={d ? `${d.totals.maxPeak} seats` : ''} loading={!d} />
        <StatCard label="Avg. daily peak" value={d ? `${d.totals.avgPeakPercent}%` : ''} loading={!d} tone="violet" />
        <StatCard label="Avg. utilisation" value={d ? `${d.totals.avgUtilization}%` : ''} loading={!d} tone="green" hint="Seat-hours used ÷ seat-hours open" />
      </div>
      <Card title="Right now">{d ? <SeatSegmentedBar summary={d.current} /> : <Loading />}</Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Daily peak occupancy" description="Highest number of seats in use at the same time (% of all seats)">
          {d ? <ColumnChart data={d.days} xKey="label" yKey="peakPercent" seriesName="Peak occupancy" valueFormatter={(v) => `${v}%`} yTickFormatter={(v) => `${v}%`} labelFormatter={(l, row) => `${l} · ${row.peakOccupied} seats`} /> : <Loading />}
        </Card>
        <Card title="Busy hours" description="Average seats in use by hour of day">
          {d ? <ColumnChart data={d.hourly} xKey="label" yKey="avgOccupied" seriesName="Seats in use" allowDecimals /> : <Loading />}
        </Card>
      </div>
      <Card title="By floor and room" flush>
        <DataTable
          columns={[
            { key: 'area', header: 'Area' },
            { key: 'total', header: 'Seats' },
            { key: 'occupied', header: 'Occupied' },
            { key: 'reserved', header: 'Reserved' },
            { key: 'available', header: 'Available' },
            { key: 'maintenance', header: 'Maintenance' },
          ]}
          rows={d?.areas || []}
          rowKey={(r) => r.area}
          loading={loading}
          minWidth={600}
          empty={<EmptyState title="No seats configured" />}
        />
      </Card>
    </div>
  );
}

function MembershipReport({ range }) {
  const { data: d, error, refetch } = useFetch('/reports/memberships', { from: range.from, to: range.to });
  const students = useFetch('/reports/students');
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  const s = d?.studentsByStatus || {};
  const st = students.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <StatCard label="Total students" value={st?.total} loading={!st} />
          <StatCard label="Active accounts" value={st?.active} loading={!st} tone="green" hint={st ? `${st.inactive} deactivated` : undefined} />
        </div>
        <Card title="New registrations" description="Students registered per month (last 6 months, not affected by the date filter)" className="lg:col-span-2">
          {st ? <ColumnChart data={st.registrations} xKey="label" yKey="count" seriesName="Registrations" height={200} /> : <Loading />}
        </Card>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active members" value={s.active} loading={!d} tone="green" />
        <StatCard label="Expiring in 7 days" value={d?.expiringSoon} loading={!d} tone="amber" />
        <StatCard label="Expired (not renewed)" value={s.expired} loading={!d} tone="red" />
        <StatCard label="Pending requests" value={d?.pendingRequests} loading={!d} tone="slate" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="New memberships in this period">
          <DataTable
            columns={[
              { key: 'type', header: 'Type', render: (r) => capitalize(r.type) },
              { key: 'count', header: 'Count' },
              { key: 'amount', header: 'Value', render: (r) => formatCurrency(r.amount) },
            ]}
            rows={d?.newInRange || []}
            rowKey={(r) => r.type}
            minWidth={320}
          />
        </Card>
        <Card title="Active members by plan">
          <DataTable columns={[{ key: 'plan', header: 'Plan' }, { key: 'count', header: 'Members' }]} rows={d?.activeByPlan || []} rowKey={(r) => r.plan} minWidth={280} empty={<EmptyState title="No active memberships" />} />
        </Card>
      </div>
      <Card title="Students by membership status">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {['active', 'upcoming', 'pending', 'expired', 'cancelled', 'none'].map((k) => (
            <div key={k} className="rounded-lg bg-slate-50 p-3">
              <StatusBadge status={k} />
              <p className="mt-2 text-lg font-semibold text-slate-900">{s[k] ?? '-'}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <ExportButtons url="/students" filename="students" />
          <Button as={Link} to="/librarian/memberships?tab=memberships" variant="secondary" size="sm">
            Membership list & export
          </Button>
          <Button as={Link} to="/librarian/students?membership=expired" variant="ghost" size="sm">
            Students with expired plans
          </Button>
        </div>
      </Card>
    </div>
  );
}

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'attendance';
  const [range, setRange] = useState({ preset: '30d', ...rangeFor('30d') });
  return (
    <>
      <PageHeader title="Reports" description="Attendance, study hours, revenue, occupancy and memberships. Export any view as PDF or Excel." />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={TABS} />
      <div className="mb-5">
        <DateRangeFilter value={range} onChange={setRange} presets={['7d', '30d', 'month', 'lastMonth', '90d']} />
      </div>
      {tab === 'attendance' && <AttendanceReport range={range} />}
      {tab === 'study-hours' && <StudyHoursReport range={range} />}
      {tab === 'revenue' && <RevenueReport range={range} />}
      {tab === 'occupancy' && <OccupancyReport range={range} />}
      {tab === 'memberships' && <MembershipReport range={range} />}
    </>
  );
}
