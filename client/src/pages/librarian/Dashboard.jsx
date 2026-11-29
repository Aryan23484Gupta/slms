import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Armchair,
  CalendarClock,
  CheckCircle2,
  Circle,
  CreditCard,
  IdCard,
  IndianRupee,
  LogIn,
  LogOut,
  RefreshCw,
  ScanLine,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { ColumnChart, SeatSegmentedBar } from '../../components/charts/Charts.jsx';
import { Alert, Avatar, Button, Card, EmptyState, ErrorState, PageHeader, StatCard, StatusBadge } from '../../components/ui/index.js';
import { formatCompact, formatCurrency, formatDate, formatDayKey, formatMinutes, formatTime } from '../../utils/format.js';

function SetupChecklist({ stats, setup }) {
  const steps = [
    { done: Boolean(setup?.profileComplete), label: 'Complete your library profile', to: '/librarian/settings' },
    { done: stats.totalSeats > 0, label: 'Add seats', to: '/librarian/seats' },
    { done: Boolean(setup?.planCount), label: 'Create membership plans', to: '/librarian/memberships' },
    { done: stats.totalStudents > 0, label: 'Register your first student', to: '/librarian/students?new=1' },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Card title="Get your library ready" description="Finish these steps so students can join and check in." className="mb-5">
      <ul className="grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.label}>
            <Link to={s.to} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
              {s.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-slate-300" />}
              <span className={s.done ? 'text-slate-400 line-through' : 'text-slate-700'}>{s.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function LibrarianDashboard() {
  const { library } = useAuth();
  const { data, loading, error, refetch } = useFetch('/reports/dashboard');

  useEffect(() => {
    const timer = setInterval(refetch, 60_000);
    return () => clearInterval(timer);
  }, [refetch]);

  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  const s = data?.stats || {};
  const c = data?.charts;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Live overview for ${library?.name || 'your library'}`}
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={refetch} loading={loading && Boolean(data)}>
              Refresh
            </Button>
            <Button as={Link} to="/librarian/attendance" icon={ScanLine}>
              Check-in desk
            </Button>
          </>
        }
      />

      {data && <SetupChecklist stats={s} setup={data.setup} />}
      {s.pendingPayments?.count > 0 && (
        <Alert
          tone="warning"
          className="mb-5"
          title={`${s.pendingPayments.count} pending payment${s.pendingPayments.count > 1 ? 's' : ''} · ${formatCurrency(s.pendingPayments.amount)} due`}
          action={
            <Button as={Link} to="/librarian/payments?status=pending" size="sm" variant="secondary">
              Review
            </Button>
          }
        />
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Registered students" value={formatCompact(s.totalStudents)} icon={Users} loading={!data} hint={data ? `${s.activeAccounts} active accounts` : undefined} />
        <StatCard label="Present now" value={s.presentNow} icon={UserCheck} tone="green" loading={!data} />
        <StatCard label="Today's visitors" value={s.todayVisitors} icon={LogIn} loading={!data} />
        <StatCard label="Total seats" value={s.totalSeats} icon={Armchair} tone="slate" loading={!data} hint={data ? `${s.reservedSeats} reserved · ${s.maintenanceSeats} blocked` : undefined} />
        <StatCard label="Occupied seats" value={s.occupiedSeats} icon={Armchair} tone="blue" loading={!data} />
        <StatCard label="Available seats" value={s.availableSeats} icon={Armchair} tone="green" loading={!data} />
        <StatCard label="Active memberships" value={s.activeMemberships} icon={IdCard} tone="violet" loading={!data} />
        <StatCard label="Expired memberships" value={s.expiredMemberships} icon={CalendarClock} tone="red" loading={!data} hint="Not yet renewed" />
        <StatCard label="Today's revenue" value={formatCurrency(s.todayRevenue)} icon={IndianRupee} tone="green" loading={!data} />
        <StatCard label="This month's revenue" value={formatCurrency(s.monthlyRevenue)} icon={Wallet} tone="green" loading={!data} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Daily attendance" description="Unique visitors per day, last 14 days">
          {c ? (
            <ColumnChart
              data={c.dailyAttendance.map((d) => ({ ...d, tooltipExtra: `${d.sessions} visits · ${d.hours}h studied` }))}
              xKey="date"
              yKey="visitors"
              seriesName="Visitors"
              tickFormatter={(k) => formatDayKey(k, { day: 'numeric', month: 'short', year: undefined })}
              labelFormatter={(k) => formatDayKey(k, { weekday: 'short' })}
            />
          ) : (
            <div className="h-60 animate-pulse rounded-lg bg-slate-100" />
          )}
        </Card>
        <Card title="Seat occupancy" description="Right now">
          {c ? (
            <div className="py-2">
              <SeatSegmentedBar summary={{ total: s.totalSeats, available: s.availableSeats, occupied: s.occupiedSeats, reserved: s.reservedSeats, maintenance: s.maintenanceSeats }} />
              <div className="mt-5 flex flex-wrap gap-2">
                <Button as={Link} to="/librarian/seats" variant="secondary" size="sm">
                  Open seat layout
                </Button>
                <Button as={Link} to="/librarian/reports?tab=occupancy" variant="ghost" size="sm">
                  Occupancy report
                </Button>
              </div>
            </div>
          ) : (
            <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
          )}
        </Card>
        <Card title="Monthly visits" description="Student visits per month (one visit = one student on one day)">
          {c ? (
            <ColumnChart
              data={c.monthlyVisitors.map((m) => ({ ...m, tooltipExtra: `${m.uniqueStudents} unique students` }))}
              xKey="label"
              yKey="visits"
              seriesName="Visits"
            />
          ) : (
            <div className="h-60 animate-pulse rounded-lg bg-slate-100" />
          )}
        </Card>
        <Card title="Revenue" description="Net collections per month (after refunds)">
          {c ? (
            <ColumnChart
              data={c.revenue.map((m) => ({ ...m, tooltipExtra: `${m.payments} payments` }))}
              xKey="label"
              yKey="revenue"
              seriesName="Revenue"
              valueFormatter={(v) => formatCurrency(v)}
              yTickFormatter={(v) => `₹${formatCompact(v)}`}
            />
          ) : (
            <div className="h-60 animate-pulse rounded-lg bg-slate-100" />
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Recent entry & exit" flush actions={<Link to="/librarian/attendance" className="text-xs font-medium text-primary hover:underline">Open desk</Link>}>
          {data?.recentActivity?.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentActivity.map((a) => (
                <li key={`${a._id}-${a.type}`} className="flex items-center gap-3 px-5 py-2.5">
                  {a.type === 'check-in' ? <LogIn className="size-4 text-success" /> : <LogOut className="size-4 text-slate-400" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-800">{a.student?.name || 'Student'}</p>
                    <p className="text-xs text-slate-500">
                      {a.type === 'check-in' ? 'Checked in' : `Checked out · ${formatMinutes(a.durationMinutes)}${a.autoClosed ? ' (auto)' : ''}`}
                      {a.seatNumber ? ` · Seat ${a.seatNumber}` : ''}
                    </p>
                  </div>
                  <span className="text-xs whitespace-nowrap text-slate-400">{formatTime(a.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={ScanLine} title="No activity yet" description="Check-ins and check-outs will appear here." />
          )}
        </Card>
        <Card title="Upcoming expirations" description="Next 7 days" flush>
          {data?.upcomingExpirations?.length ? (
            <ul className="divide-y divide-slate-100">
              {data.upcomingExpirations.map((m) => (
                <li key={m._id}>
                  <Link to={`/librarian/students/${m.student?._id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-800">{m.student?.name}</p>
                      <p className="text-xs text-slate-500">
                        {m.planSnapshot?.name} · {m.student?.mobile}
                      </p>
                    </div>
                    <span className="text-xs font-medium whitespace-nowrap text-amber-700">{formatDate(m.endDate, { year: undefined })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={CalendarClock} title="Nothing expiring this week" />
          )}
        </Card>
        <Card title="Recent registrations" flush actions={<Link to="/librarian/students" className="text-xs font-medium text-primary hover:underline">All students</Link>}>
          {data?.recentStudents?.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentStudents.map((st) => (
                <li key={st._id}>
                  <Link to={`/librarian/students/${st._id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                    <Avatar src={st.avatar} name={st.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-800">{st.name}</p>
                      <p className="text-xs text-slate-500">
                        #{st.memberNo} · joined {formatDate(st.createdAt, { year: undefined })}
                      </p>
                    </div>
                    <StatusBadge status={st.membership?.status || 'none'} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={UserPlus}
              title="No students yet"
              action={
                <Button as={Link} to="/librarian/students?new=1" size="sm" icon={UserPlus}>
                  Add student
                </Button>
              }
            />
          )}
        </Card>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button as={Link} to="/librarian/students?new=1" variant="secondary" icon={UserPlus}>
          Add student
        </Button>
        <Button as={Link} to="/librarian/payments?record=1" variant="secondary" icon={CreditCard}>
          Record payment
        </Button>
      </div>
    </>
  );
}
