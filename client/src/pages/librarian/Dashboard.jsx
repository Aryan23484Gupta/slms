import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Armchair,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  Circle,
  CreditCard,
  IdCard,
  IndianRupee,
  LogIn,
  LogOut,
  Lock,
  Hourglass,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  UserMinus,
  XCircle,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { activeShifts, shiftFreeSummary } from '../../components/ShiftFreeSeats.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { LibrarianAdsStrip } from '../../components/AdSlot.jsx';
import { ColumnChart, SeatSegmentedBar } from '../../components/charts/Charts.jsx';
import { Alert, Avatar, Button, Card, EmptyState, ErrorState, PageHeader, StatCard, StatusBadge } from '../../components/ui/index.js';
import { formatCompact, formatCurrency, formatDate, formatDateTime, formatDayKey, formatMinutes, formatTime, paymentDisplayStatus } from '../../utils/format.js';

/** The dashboard's recent lists show only the latest few items. */
const RECENT_LIMIT = 3;
const recent = (list) => (list || []).slice(0, RECENT_LIMIT);

function SetupChecklist({ stats, setup }) {
  const steps = [
    { done: Boolean(setup?.profileComplete), label: 'Complete your library profile', to: '/librarian/settings' },
    { done: stats.totalSeats > 0, label: 'Add seats', to: '/librarian/seats' },
    { done: Boolean(setup?.planCount), label: 'Create shifts and prices', to: '/librarian/shifts' },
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
  // Free locker count comes from the existing lockers overview (same data as the Lockers page).
  const lockers = useFetch('/lockers');
  const lockerSummary = lockers.data?.summary;
  const lockerHint = lockerSummary ? (lockerSummary.total ? `of ${lockerSummary.total} · ${lockerSummary.occupied} in use` : 'No lockers set up') : undefined;
  // Free seats per shift (today), same numbers as Shift Management. Empty when the library has no shifts.
  const shiftList = useFetch('/shifts');
  const shifts = activeShifts(shiftList.data);

  useEffect(() => {
    const timer = setInterval(() => {
      refetch();
      lockers.refetch();
      shiftList.refetch();
    }, 60_000);
    return () => clearInterval(timer);
  }, [refetch, lockers.refetch, shiftList.refetch]);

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
            <Button variant="secondary" icon={RefreshCw} onClick={() => (refetch(), lockers.refetch(), shiftList.refetch())} loading={loading && Boolean(data)}>
              Refresh
            </Button>
            <Button as={Link} to="/librarian/students?new=1" variant="secondary" icon={UserPlus}>
              Add student
            </Button>
            <Button as={Link} to="/librarian/shifts?tab=attendance" variant="secondary" icon={CalendarCheck}>
              Attendance
            </Button>
            <Button as={Link} to="/librarian/attendance" icon={ScanLine}>
              Check-in desk
            </Button>
          </>
        }
      />

      {data && <SetupChecklist stats={s} setup={data.setup} />}
      {s.pendingVerifications > 0 && (
        <Alert
          tone="warning"
          className="mb-5"
          title={`${s.pendingVerifications} UPI payment${s.pendingVerifications > 1 ? 's' : ''} waiting for verification · ${formatCurrency(s.pendingVerificationAmount)}`}
          action={
            <Button as={Link} to="/librarian/payments/verification" size="sm" variant="secondary">
              Verify
            </Button>
          }
        >
          Memberships start only after you approve the UTR.
        </Alert>
      )}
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

      {/* Key numbers, in the order librarians check them: 1 Inside now, 2 Students, 3 Free seats, 4 Free locker, 5 Pending dues, 6 Collected today. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard to="/librarian/attendance?view=inside" label="Inside now" value={s.presentNow} icon={UserCheck} tone="green" loading={!data} hint={data ? `${s.todayVisitors} visited today` : undefined} />
        <StatCard to="/librarian/students" label="Students" value={formatCompact(s.totalStudents)} icon={Users} loading={!data} hint={data ? `${s.activeAccounts} active accounts` : undefined} />
        <StatCard to="/librarian/seats" label="Free seats" value={s.availableSeats} icon={Armchair} tone="green" loading={!data} hint={data ? (shifts.length ? `By shift: ${shiftFreeSummary(shifts)}` : `of ${s.totalSeats} · ${s.occupiedSeats} occupied`) : undefined} />
        <StatCard to="/librarian/lockers" label="Free locker" value={lockerSummary ? lockerSummary.available : '-'} icon={Lock} tone="blue" loading={!lockers.data && !lockers.error} hint={lockerHint} />
        <StatCard to="/librarian/payments?status=pending" label="Pending dues" value={formatCurrency(s.pendingPayments?.amount || 0)} icon={Wallet} tone={s.pendingPayments?.count ? 'amber' : 'green'} loading={!data} hint={data ? `${s.pendingPayments?.count || 0} to confirm` : undefined} />
        <StatCard to="/librarian/payments?range=today" label="Collected today" value={formatCurrency(s.todayRevenue)} icon={IndianRupee} tone="green" loading={!data} hint={data ? `${formatCurrency(s.monthlyRevenue)} this month` : undefined} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Today's visitors" value={s.todayVisitors} icon={LogIn} loading={!data} />
        <StatCard to="/librarian/seats" label="Total seats" value={s.totalSeats} icon={Armchair} tone="slate" loading={!data} hint={data ? `${s.reservedSeats} reserved · ${s.maintenanceSeats} blocked` : undefined} />
        <StatCard to="/librarian/seats" label="Occupied seats" value={s.occupiedSeats} icon={Armchair} tone="blue" loading={!data} />
        <StatCard to="/librarian/students?membership=active" label="Active memberships" value={s.activeMemberships} icon={IdCard} tone="violet" loading={!data} />
        <StatCard to="/librarian/students?membership=expired" label="Expired memberships" value={s.expiredMemberships} icon={CalendarClock} tone="red" loading={!data} hint="Not yet renewed" />
      </div>
      <h2 className="mt-6 mb-3 text-sm font-semibold text-slate-700">Memberships & payment verification</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard to="/librarian/students?membership=active" label="Active students" value={s.activeStudents} icon={UserCheck} tone="green" loading={!data} hint={data && s.removedStudents ? `${s.removedStudents} removed` : undefined} />
        <StatCard to="/librarian/students?membership=expired" label="Expired students" value={s.expiredStudents} icon={CalendarClock} tone="red" loading={!data} />
        <StatCard label="Cancelled memberships" value={s.cancelledMemberships} icon={XCircle} tone="slate" loading={!data} />
        <StatCard to="/librarian/memberships?tab=requests" label="Pending applications" value={s.pendingApplications} icon={Hourglass} tone="amber" loading={!data} />
        <StatCard to="/librarian/payments/verification" label="Pending verifications" value={s.pendingVerifications} icon={ShieldCheck} tone="amber" loading={!data} hint={data && s.awaitingUtr ? `${s.awaitingUtr} awaiting UTR` : undefined} />
        <StatCard to="/librarian/payments/verification?tab=approved" label="Approved UPI payments" value={s.approvedPayments} icon={CheckCircle2} tone="green" loading={!data} />
        <StatCard to="/librarian/payments/verification?tab=rejected" label="Rejected UPI payments" value={s.rejectedPayments} icon={XCircle} tone="red" loading={!data} />
        <StatCard to="/librarian/revenue" label="Total revenue" value={formatCurrency(s.totalRevenue)} icon={IndianRupee} tone="green" loading={!data} hint="All time · tap for student-wise" />
        <StatCard to="/librarian/students?enrollment=removed" label="Removed students" value={s.removedStudents} icon={UserMinus} tone="slate" loading={!data} />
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
              {recent(data.recentActivity).map((a) => (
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
              {recent(data.recentStudents).map((st) => (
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

      <Card title="Recent payments" flush className="mt-5" actions={<Link to="/librarian/payments" className="text-xs font-medium text-primary hover:underline">All payments</Link>}>
        {data?.recentPayments?.length ? (
          <ul className="divide-y divide-slate-100">
            {recent(data.recentPayments).map((p) => (
              <li key={p._id} className="flex items-center gap-3 px-5 py-2.5">
                <Avatar src={p.student?.avatar} name={p.student?.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-800">{p.student?.name || 'Student'}</p>
                  <p className="truncate text-xs text-slate-500">
                    {p.description || 'Payment'} · {p.method.toUpperCase()}
                    {p.utr ? ` · UTR ${p.utr}` : ''} · {formatDateTime(p.paidAt || p.updatedAt)}
                  </p>
                </div>
                <span className="text-sm font-medium whitespace-nowrap text-slate-900">{formatCurrency(p.amount)}</span>
                <StatusBadge status={paymentDisplayStatus(p)} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={CreditCard} title="No payments yet" />
        )}
      </Card>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button as={Link} to="/librarian/payments/verification" variant="secondary" icon={ShieldCheck}>
          Verify payments
        </Button>
        <Button as={Link} to="/librarian/memberships?tab=requests" variant="secondary" icon={Hourglass}>
          Membership requests
        </Button>
        <Button as={Link} to="/librarian/students?new=1" variant="secondary" icon={UserPlus}>
          Add student
        </Button>
        <Button as={Link} to="/librarian/payments?record=1" variant="secondary" icon={CreditCard}>
          Record payment
        </Button>
        <Button as={Link} to="/librarian/shifts" variant="secondary" icon={CalendarClock}>
          Shift management
        </Button>
      </div>
      <LibrarianAdsStrip />
    </>
  );
}
