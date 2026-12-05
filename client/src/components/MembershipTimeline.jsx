import { formatCurrency, formatDate, formatDateTime } from '../utils/format.js';
import { EmptyState, Skeleton } from './ui/index.js';

const TITLES = {
  applied: 'Applied for a plan',
  activated: 'Membership activated',
  assigned: 'Plan assigned',
  renewed: 'Membership renewed',
  plan_changed: 'Plan changed',
  cancelled: 'Membership cancelled',
  reactivated: 'Membership reactivated',
  expired: 'Membership expired',
  payment_submitted: 'Payment details submitted',
  payment_approved: 'Payment approved',
  payment_rejected: 'Payment rejected',
  student_removed: 'Removed from the library',
  student_restored: 'Restored to the library',
};

const TONES = {
  cancelled: 'bg-red-500',
  payment_rejected: 'bg-red-500',
  student_removed: 'bg-red-500',
  expired: 'bg-slate-400',
  payment_submitted: 'bg-amber-500',
  applied: 'bg-amber-500',
};

const CANCEL_TYPES = { librarian: 'by the library', student: 'by the student', plan_change: 'replaced by a plan change', removal: 'student removed', refund: 'after a refund', payment: 'payment failed', system: 'automatically' };

/** One-line description of a membership history event. Mirrors mobile/src/lib/format.js#eventSummary. */
export function eventSummary(e) {
  const d = e.details || {};
  switch (e.type) {
    case 'applied':
      return `${d.plan || 'Plan'} · ${formatCurrency(d.amount)} · ${String(d.method || '').toUpperCase()}`;
    case 'activated':
      return `${d.plan || 'Plan'} · ${formatDate(d.startDate)} - ${formatDate(d.endDate)}`;
    case 'assigned':
    case 'renewed':
      return `${d.plan || 'Plan'} · ${formatCurrency(d.amount)} (${d.paymentStatus === 'paid' ? 'paid' : 'payment pending'}) · ${formatDate(d.startDate)} - ${formatDate(d.endDate)}`;
    case 'plan_changed':
      return `${d.from} (${formatCurrency(d.fromPrice)}) → ${d.to} (${formatCurrency(d.toPrice)}) · credit ${formatCurrency(d.credit)} · charged ${formatCurrency(d.charged)}`;
    case 'cancelled':
      return `${d.plan || 'Plan'}${d.cancelType ? ` · ${CANCEL_TYPES[d.cancelType] || d.cancelType}` : ''}`;
    case 'reactivated':
      return d.mode === 'resume' ? `Original period resumed, valid till ${formatDate(d.endDate)}` : `New ${d.plan || ''} period · ${formatCurrency(d.amount)}`;
    case 'expired':
      return `${d.plan || 'Plan'} ended ${formatDate(d.endDate)}`;
    case 'payment_submitted':
      return `UTR ${d.utr} · ${formatCurrency(d.amount)}${d.resubmission ? ' (resubmitted)' : ''}`;
    case 'payment_approved':
      return `${formatCurrency(d.amount)}${d.utr ? ` · UTR ${d.utr}` : ''}${d.receiptNo ? ` · receipt ${d.receiptNo}` : ''}`;
    case 'payment_rejected':
      return `${d.utr ? `UTR ${d.utr} · ` : ''}${formatCurrency(d.amount)}`;
    case 'student_removed':
      return d.cancelledMemberships ? `${d.cancelledMemberships} open membership(s) cancelled` : '';
    default:
      return '';
  }
}

export default function MembershipTimeline({ events, loading }) {
  if (loading && !events) return <Skeleton className="h-40" />;
  if (!events?.length) return <EmptyState title="No history yet" description="Plan changes, payments, cancellations and removals appear here." />;
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {events.map((e) => {
        const summary = eventSummary(e);
        return (
          <li key={e._id} className="relative">
            <span className={`absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-white ${TONES[e.type] || 'bg-primary'}`} />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-medium text-slate-900">{TITLES[e.type] || e.type}</p>
              <time className="text-xs text-slate-500">{formatDateTime(e.createdAt)}</time>
            </div>
            {summary && <p className="text-sm text-slate-600">{summary}</p>}
            {e.reason && <p className="text-sm text-slate-600">Reason: {e.reason}</p>}
            {e.actorName && <p className="text-xs text-slate-400">By {e.actorName}</p>}
          </li>
        );
      })}
    </ol>
  );
}
