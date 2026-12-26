import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Armchair, Camera, CalendarCheck, Clock, CreditCard, Gift, IdCard, Megaphone, TriangleAlert } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useAuth } from '../../context/AuthContext.jsx';
import QrCodeCard from '../../components/QrCodeCard.jsx';
import ImageUploadDialog from '../../components/ImageUploadDialog.jsx';
import { StreakDashboardCard } from '../../components/StudyStreak.jsx';
import AdSlot from '../../components/AdSlot.jsx';
import { Alert, Avatar, Badge, Button, Card, EmptyState, ErrorState, PageHeader, StatCard, StatusBadge } from '../../components/ui/index.js';
import { formatClock, formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime } from '../../utils/format.js';

export default function StudentDashboard() {
  const { user, library, updateUser } = useAuth();
  const [photoOpen, setPhotoOpen] = useState(false);
  const { data: d, error, refetch } = useFetch('/me/dashboard');
  const qr = useFetch('/me/qr');
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  const m = d?.membership || {};
  const live = ['active', 'upcoming', 'suspended'].includes(m.status);

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <button type="button" onClick={() => setPhotoOpen(true)} className="group relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-primary" aria-label={user?.avatar ? 'Change profile photo' : 'Add a profile photo'} title={user?.avatar ? 'Change profile photo' : 'Add a profile photo'}>
              <Avatar src={user?.avatar} name={user?.name} size="md" />
              <span className="absolute -right-1 -bottom-1 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm group-hover:text-primary">
                <Camera className="size-3" aria-hidden />
              </span>
            </button>
            <span className="min-w-0">{`Welcome, ${user?.name?.split(' ')[0] || 'Student'}`}</span>
          </span>
        }
        description={library ? `${library.name} · Member no. ${user?.memberNo}` : undefined}
        actions={
          <>
            <Button as={Link} to="/student/referrals" variant="secondary" icon={Gift}>
              Refer & earn
            </Button>
            <Button as={Link} to="/student/id-card" variant="secondary" icon={IdCard}>
              View ID card
            </Button>
          </>
        }
      />
      <ImageUploadDialog
        open={photoOpen}
        onClose={() => setPhotoOpen(false)}
        title="Profile photo"
        uploadUrl="/auth/me/avatar"
        removeUrl="/auth/me/avatar"
        field="avatar"
        currentUrl={user?.avatar}
        name={user?.name}
        onDone={(data) => data?.user && updateUser({ ...data.user, avatar: data.user.avatar || null })}
      />
      {d?.student?.enrollment === 'removed' && (
        <Alert tone="error" className="mb-5" title="You have been removed from this library">
          {d.student.removalReason ? `Reason: ${d.student.removalReason}. ` : ''}Library access is disabled. Your payment history and receipts remain available.
        </Alert>
      )}

      {d && !live && d.student?.enrollment !== 'removed' && (
        <Alert
          tone={m.status === 'pending' ? 'info' : 'warning'}
          className="mb-5"
          title={m.status === 'pending' ? 'Your membership request is pending' : m.status === 'expired' ? 'Your membership has expired' : 'You do not have an active membership'}
          action={
            <Button as={Link} to="/student/membership" size="sm">
              {m.status === 'pending' ? 'View request' : 'Choose a plan'}
            </Button>
          }
        >
          {m.status === 'pending' ? 'Complete the payment (cash at the desk, or UPI with the UTR number) to activate it.' : 'You need an active plan to check in at the library.'}
        </Alert>
      )}
      {d?.payments.pendingCount > 0 && m.status !== 'pending' && (
        <Alert tone="warning" className="mb-5" title={`Payment due: ${formatCurrency(d.payments.pendingAmount)}`}>
          Pay at the library desk, or by UPI from My membership.
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Membership" value={d ? <StatusBadge status={m.status || 'none'} /> : ''} icon={IdCard} loading={!d} hint={m.planName} />
        <StatCard
          label="Valid till"
          value={live ? formatDate(m.endDate) : '-'}
          icon={CalendarCheck}
          tone={live && m.daysLeft <= 3 ? 'amber' : 'blue'}
          loading={!d}
          hint={live ? `${m.daysLeft} day${m.daysLeft === 1 ? '' : 's'} left` : undefined}
        />
        <StatCard label="Study time this month" value={d ? formatMinutes(d.studyTime.monthMinutes) : ''} icon={Clock} tone="violet" loading={!d} hint={d ? `${d.studyTime.monthDays} day(s) · ${formatMinutes(d.studyTime.totalMinutes)} total` : undefined} />
        <StatCard label="Payment status" value={d ? (d.payments.pendingCount ? formatCurrency(d.payments.pendingAmount) : 'All paid') : ''} icon={CreditCard} tone={d?.payments.pendingCount ? 'amber' : 'green'} loading={!d} hint={d?.payments.last ? `Last paid ${formatDate(d.payments.last.paidAt)}` : undefined} />
      </div>

      <StreakDashboardCard />

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {m.shifts?.length > 0 && (
            <Card
              title="My shift"
              actions={
                <Link to="/student/membership" className="text-xs font-medium text-primary hover:underline">
                  Request shift change
                </Link>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {m.shifts.map((s) => (
                  <div key={s.shift} className="rounded-lg border border-slate-200 p-3">
                    <p className="font-semibold text-slate-900">{s.name}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                      <Clock className="size-4 text-slate-400" aria-hidden /> {formatClock(s.startTime)} - {formatClock(s.endTime)}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                      <Armchair className="size-4 text-slate-400" aria-hidden /> {s.seatNumber ? `Seat ${s.seatNumber}` : 'Seat to be assigned'}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-500">Status</p>
                  <StatusBadge status={m.status} />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Price</p>
                  <p className="font-medium text-slate-900">{m.amount != null ? formatCurrency(m.amount) : '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Start</p>
                  <p className="font-medium text-slate-900">{formatDate(m.startDate)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Expiry</p>
                  <p className="font-medium text-slate-900">{formatDate(m.endDate)}</p>
                </div>
              </div>
              {m.status === 'suspended' && <Alert tone="error" className="mt-3">Your membership is suspended{m.suspendReason ? `: ${m.suspendReason}` : ''}. Please contact the library.</Alert>}
              {d.shiftRequest?.status === 'pending' && (
                <p className="mt-3 text-xs text-slate-500">
                  Shift change to {d.shiftRequest.toShiftName} requested - waiting for the librarian.
                </p>
              )}
            </Card>
          )}
          <Card title="Today">
            {d ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">Status</p>
                  <p className="mt-1">{d.today.isInside ? <Badge tone="green" dot>Inside since {formatTime(d.today.checkIn)}</Badge> : <Badge>Not inside</Badge>}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Studied today</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{formatMinutes(d.today.minutes)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Seat</p>
                  <p className="mt-1 flex items-center gap-1.5 text-lg font-semibold text-slate-900">
                    <Armchair className="size-4 text-slate-400" />
                    {d.today.seatNumber || d.seat.reserved?.number || '-'}
                  </p>
                  {!d.today.seatNumber && d.seat.reserved && <p className="text-xs text-slate-500">Your fixed seat</p>}
                </div>
              </div>
            ) : (
              <div className="h-16 animate-pulse rounded bg-slate-100" />
            )}
            {m.accessRules?.fullDay === false && (
              <p className="mt-4 flex items-center gap-2 text-sm text-slate-600">
                <TriangleAlert className="size-4 text-amber-500" /> Your plan allows entry between {formatClock(m.accessRules.startTime)} and {formatClock(m.accessRules.endTime)}.
              </p>
            )}
          </Card>
          <AdSlot placement="student_home" className="" />
          <Card title="Announcements" flush actions={<Link to="/student/notifications" className="text-xs font-medium text-primary hover:underline">All notifications</Link>}>
            {d?.announcements?.length ? (
              <ul className="divide-y divide-slate-100">
                {d.announcements.map((a) => (
                  <li key={a._id} className="flex gap-3 px-5 py-3">
                    <Megaphone className="mt-0.5 size-4 shrink-0 text-slate-400" />
                    <div>
                      <p className="text-sm font-medium text-slate-900">{a.title}</p>
                      <p className="text-sm text-slate-600">{a.message}</p>
                      <p className="mt-1 text-xs text-slate-400">{formatDateTime(a.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Megaphone} title="No announcements" />
            )}
          </Card>
          <Card title="Recent notifications" flush>
            {d?.notifications?.length ? (
              <ul className="divide-y divide-slate-100">
                {d.notifications.map((n) => (
                  <li key={n._id} className="px-5 py-3">
                    <p className="text-sm font-medium text-slate-900">{n.title}</p>
                    <p className="text-sm text-slate-600">{n.message}</p>
                    <p className="mt-1 text-xs text-slate-400">{formatDateTime(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No notifications yet" />
            )}
          </Card>
        </div>
        <Card title="Your entry QR code" description="Show this at the library desk to check in and out." className="order-first lg:order-none">
          <QrCodeCard data={qr.data} loading={qr.loading} />
        </Card>
      </div>
    </>
  );
}
