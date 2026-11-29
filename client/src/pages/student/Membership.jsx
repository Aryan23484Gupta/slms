import { useState } from 'react';
import { CreditCard, IdCard, Wallet } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { payOnline } from '../../services/razorpay.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, PageLoader, Select, StatusBadge } from '../../components/ui/index.js';
import { capitalize, durationLabel, formatClock, formatCurrency, formatDate } from '../../utils/format.js';
import { PAYMENT_METHODS } from '../../utils/constants.js';

export default function StudentMembership() {
  const toast = useToast();
  const { data: d, loading, error, refetch } = useFetch('/me/membership');
  const [choosing, setChoosing] = useState(null);
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;

  const requestAtDesk = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/me/membership/request', { planId: choosing._id, method });
      toast.success(data.message);
      setChoosing(null);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const online = async (args) => {
    setBusy(true);
    try {
      const result = await payOnline(args);
      toast.success(result.message || 'Payment successful');
      setChoosing(null);
    } catch (err) {
      if (!err.dismissed) toast.error(getErrorMessage(err, err.message));
    } finally {
      setBusy(false);
      refetch();
    }
  };

  const cancelRequest = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete(`/me/membership/request/${d.pendingRequest._id}`);
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };

  const current = d.current;
  const pending = d.pendingRequest;
  const pendingOnline = pending?.payment?.method === 'online';

  return (
    <>
      <PageHeader title="My membership" description="Your plan, renewals and membership history." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Current plan" className="lg:col-span-2">
          {current ? (
            <>
              <KeyValue
                items={[
                  { label: 'Plan', value: current.planSnapshot?.name },
                  { label: 'Status', value: <StatusBadge status={current.status} /> },
                  { label: 'Started', value: formatDate(current.startDate) },
                  { label: 'Valid till', value: formatDate(current.endDate) },
                  { label: 'Seat', value: current.planSnapshot?.seatType === 'fixed' ? 'Fixed (reserved) seat' : 'Any free seat' },
                  { label: 'Access', value: current.planSnapshot?.accessRules?.fullDay === false ? `${formatClock(current.planSnapshot.accessRules.startTime)} - ${formatClock(current.planSnapshot.accessRules.endTime)}` : 'Full day' },
                ]}
              />
              {d.upcoming.length > 0 && (
                <Alert tone="success" className="mt-4">
                  Renewal booked: {d.upcoming.map((u) => `${u.planSnapshot.name} from ${formatDate(u.startDate)} to ${formatDate(u.endDate)}`).join('; ')}
                </Alert>
              )}
            </>
          ) : (
            <EmptyState icon={IdCard} title={d.summary?.status === 'expired' ? 'Your membership has expired' : 'No active membership'} description="Choose a plan below. Your membership starts once the payment is confirmed." />
          )}
        </Card>
        <Card title="Membership request">
          {pending ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium text-slate-900">
                {pending.planSnapshot.name} · {formatCurrency(pending.amount)}
              </p>
              <p className="text-slate-600">{pendingOnline ? 'Online payment not completed yet.' : `Pay by ${pending.payment?.method?.toUpperCase()} at the library desk. The librarian will confirm it and activate your plan.`}</p>
              <div className="flex flex-wrap gap-2">
                {pendingOnline && d.onlinePaymentsEnabled && (
                  <Button size="sm" icon={CreditCard} loading={busy} onClick={() => online({ paymentId: pending.payment._id })}>
                    Pay now
                  </Button>
                )}
                <Button size="sm" variant="danger-outline" onClick={() => setCancelling(true)}>
                  Cancel request
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No pending requests. Pick a plan below to renew or start a membership.</p>
          )}
        </Card>
      </div>

      <Card title="Available plans" className="mt-5" description={current ? 'Buying a plan now books it to start right after your current plan ends.' : undefined}>
        {d.plans.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {d.plans.map((p) => (
              <div key={p._id} className="flex flex-col rounded-xl border border-slate-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  {p.seatType === 'fixed' && <Badge tone="amber">Fixed seat</Badge>}
                </div>
                <p className="mt-2 text-2xl font-semibold text-slate-900">{formatCurrency(p.price)}</p>
                <p className="text-xs text-slate-500">
                  {durationLabel(p.durationDays)}
                  {p.accessRules?.fullDay === false ? ` · ${formatClock(p.accessRules.startTime)}-${formatClock(p.accessRules.endTime)}` : ''}
                </p>
                {p.description && <p className="mt-2 text-sm text-slate-600">{p.description}</p>}
                <Button className="mt-4" size="sm" disabled={Boolean(pending)} onClick={() => setChoosing(p)}>
                  Choose plan
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No plans available" description="Please contact the library for membership options." />
        )}
        {d.policy && <p className="mt-4 text-xs whitespace-pre-line text-slate-500">Policy: {d.policy}</p>}
      </Card>

      <Card title="History" className="mt-5" flush>
        <DataTable
          columns={[
            { key: 'plan', header: 'Plan', render: (m) => m.planSnapshot?.name },
            { key: 'type', header: 'Type', render: (m) => capitalize(m.type) },
            { key: 'period', header: 'Period', render: (m) => (m.status === 'pending' ? 'On activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`) },
            { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
            { key: 'payment', header: 'Payment', render: (m) => (m.payment ? <StatusBadge status={m.payment.status} /> : '-') },
            { key: 'status', header: 'Status', render: (m) => <StatusBadge status={m.status} /> },
          ]}
          rows={d.history}
          minWidth={640}
          empty={<EmptyState title="No memberships yet" />}
        />
      </Card>

      <Modal
        open={Boolean(choosing)}
        onClose={() => setChoosing(null)}
        title={choosing ? `${choosing.name} · ${formatCurrency(choosing.price)}` : ''}
        description={choosing ? durationLabel(choosing.durationDays) : ''}
        size="sm"
        footer={
          <Button variant="secondary" onClick={() => setChoosing(null)} disabled={busy}>
            Close
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Wallet className="size-4 text-primary" /> Pay at the library desk
            </p>
            <p className="mt-1 text-xs text-slate-500">Send a request now and pay by cash or UPI at the desk. The plan activates when the librarian confirms the payment.</p>
            <div className="mt-3 flex gap-2">
              <Select value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS} aria-label="Payment method" className="flex-1" />
              <Button loading={busy} onClick={requestAtDesk}>
                Send request
              </Button>
            </div>
          </div>
          {d.onlinePaymentsEnabled && choosing?.price > 0 && (
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                <CreditCard className="size-4 text-primary" /> Pay online now
              </p>
              <p className="mt-1 text-xs text-slate-500">UPI, cards and net banking via Razorpay. Your plan activates as soon as the payment is verified.</p>
              <Button className="mt-3 w-full" loading={busy} onClick={() => online({ planId: choosing._id })}>
                Pay {formatCurrency(choosing.price)}
              </Button>
            </div>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onConfirm={cancelRequest} loading={busy} tone="danger" title="Cancel this request?" confirmLabel="Cancel request" />
    </>
  );
}
