import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CheckCircle2, CreditCard, IdCard, Smartphone, Wallet } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { payOnline } from '../../services/razorpay.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, PageLoader, Select, StatusBadge } from '../../components/ui/index.js';
import { UpiPayPanel, UtrForm } from '../../components/UpiPayment.jsx';
import ShiftPicker, { shiftTime } from '../../components/ShiftPicker.jsx';
import { ShiftChangeCard } from './ShiftChange.jsx';
import AdSlot from '../../components/AdSlot.jsx';
import { capitalize, durationLabel, formatClock, formatCurrency, formatDate, formatDateTime, paymentDisplayStatus } from '../../utils/format.js';

const accessText = (p) => (p?.accessRules?.fullDay === false ? `${formatClock(p.accessRules.startTime)} - ${formatClock(p.accessRules.endTime)}` : 'Full day');

function MethodOption({ value, selected, onSelect, icon: Icon, title, description, disabled }) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${selected ? 'border-primary bg-primary-soft' : 'border-slate-200 hover:bg-slate-50'} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <input type="radio" name="payment-method" value={value} checked={selected} onChange={() => onSelect(value)} disabled={disabled} className="mt-1 accent-primary" />
      <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <span>
        <span className="block text-sm font-medium text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500">{description}</span>
      </span>
    </label>
  );
}

/** Shift mode: the library sells shifts (monthly price) for a number of months instead of plans. */
function ShiftOffersCard({ data, disabled, pending, onEnroll }) {
  const list = useFetch('/me/shifts');
  const shifts = list.data?.shifts || [];
  return (
    <Card title="Shifts & prices" className="mt-5" description={data.current ? 'Enrolling now books the new membership to start right after your current one ends.' : 'Pick a shift and how many months you want.'}>
      {list.loading && !list.data ? (
        <PageLoader label="Loading shifts..." />
      ) : shifts.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shifts.map((s) => (
            <div key={s._id} className="rounded-xl border border-slate-200 p-4">
              <p className="font-semibold text-slate-900">{s.name}</p>
              <p className="text-xs text-slate-500">{shiftTime(s)}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">
                {formatCurrency(s.price)}
                <span className="text-sm font-normal text-slate-500"> / month</span>
              </p>
              <p className={`text-xs ${s.seatsAvailable > 0 ? 'text-success' : 'text-danger'}`}>{s.seatsAvailable > 0 ? `${s.seatsAvailable} seats free` : 'Full'}</p>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon={Wallet} title="No shifts open" description="Please contact the library for membership options." />
      )}
      {data.plans.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-600">Choose from:</span>
          {data.plans.map((p) => (
            <Badge key={p._id} tone={p.discountPercent ? 'green' : 'slate'}>
              {p.name}
              {p.discountPercent ? ` · ${p.discountPercent}% off` : ''}
            </Badge>
          ))}
        </div>
      )}
      <Button className="mt-4" disabled={disabled || !shifts.length || !data.plans.length} onClick={onEnroll}>
        Choose shift & months
      </Button>
      {pending && <p className="mt-3 text-xs text-slate-500">Finish or cancel your pending request to enroll again.</p>}
      {data.policy && <p className="mt-4 text-xs whitespace-pre-line text-slate-500">Policy: {data.policy}</p>}
    </Card>
  );
}

/**
 * Enrolment: plan summary -> payment method (Cash or UPI). For UPI the form shows the library's UPI ID
 * and QR for the exact price; the student pays, then sends the request with the UTR and amount. A wrong
 * amount or a bad UTR stops the request. The plan starts only after the librarian approves it.
 */
function EnrollDialog({ plan: chosen, data, onClose, onChanged }) {
  const toast = useToast();
  const shiftsMode = Boolean(data.shiftsEnabled);
  // With shifts the student picks the shift and how many months (each month option is a plan).
  const [planId, setPlanId] = useState(null);
  useEffect(() => setPlanId(chosen?._id || null), [chosen]);
  const plan = chosen ? (shiftsMode && data.plans.find((p) => p._id === planId)) || chosen : null;
  const options = data.paymentOptions || {};
  const firstMethod = options.cash ? 'cash' : options.upi ? 'upi' : options.online ? 'online' : '';
  const [method, setMethod] = useState(firstMethod);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState([]);
  const shiftOptions = useFetch(plan && shiftsMode ? '/me/shifts' : null, plan ? { planId: plan._id } : undefined, { keepPrevious: false });
  const shiftList = shiftOptions.data?.shifts || [];
  const needShift = shiftsMode && choice.length === 0;
  // Price shown to the student; the server recalculates it from the plan and the shifts.
  const price = plan ? (shiftsMode ? choice.reduce((sum, c) => sum + (shiftList.find((s) => s._id === c.shiftId)?.planPrice || 0), 0) : plan.price) : 0;
  // Earned refer & earn rewards are taken off automatically (the server works out the same amount).
  const reward = data.referralRewards;
  const finalPrice = Math.max(0, price - (reward?.discount || 0));
  const shiftIds = choice.map((c) => c.shiftId).join(',');
  const upiWithUtr = Boolean(plan) && method === 'upi' && !needShift && finalPrice > 0;
  const upi = useFetch(upiWithUtr ? '/me/membership/upi' : null, upiWithUtr ? { planId: plan._id, shiftIds: shiftIds || undefined } : undefined, { keepPrevious: false });

  const close = () => {
    setMethod(firstMethod);
    setChoice([]);
    onClose();
  };

  const sendRequest = async () => {
    setBusy(true);
    try {
      if (method === 'online') {
        const result = await payOnline({ planId: plan._id });
        toast.success(result.message || 'Payment successful');
        close();
      } else {
        const { data: res } = await api.post('/me/membership/request', { planId: plan._id, method, ...(shiftsMode ? { shifts: choice } : {}) });
        toast.success(res.message);
        onChanged();
        close();
      }
    } catch (err) {
      if (!err.dismissed) toast.error(getErrorMessage(err, err.message));
    } finally {
      setBusy(false);
      if (method === 'online') onChanged();
    }
  };

  return (
    <Modal
      open={Boolean(plan)}
      onClose={close}
      title={shiftsMode ? 'Join a shift' : 'Join membership plan'}
      description={data.library?.name}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          {!upiWithUtr && (
            <Button onClick={sendRequest} loading={busy} disabled={!method || needShift}>
              {method === 'online' ? `Pay ${formatCurrency(finalPrice)}` : 'Send request'}
            </Button>
          )}
        </>
      }
    >
      {plan && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">{data.library?.name}</p>
                {shiftsMode ? (
                  <Select
                    label="How many months?"
                    value={plan._id}
                    onChange={(e) => setPlanId(e.target.value)}
                    options={data.plans.map((p) => ({ value: p._id, label: `${p.name}${p.discountPercent ? ` · ${p.discountPercent}% off` : ''}` }))}
                    className="mt-1 w-56"
                  />
                ) : (
                  <>
                    <p className="text-lg font-semibold text-slate-900">{plan.name}</p>
                    <p className="text-sm text-slate-500">
                      {durationLabel(plan.durationDays)} · {accessText(plan)} · {plan.seatType === 'fixed' ? 'Fixed seat' : 'Any free seat'}
                    </p>
                  </>
                )}
              </div>
              <div className="text-right">
                {reward?.discount > 0 && !(shiftsMode && needShift) && price > finalPrice && <p className="text-sm text-slate-400 line-through">{formatCurrency(price)}</p>}
                <p className="text-2xl font-semibold text-slate-900">{shiftsMode && needShift ? '—' : formatCurrency(finalPrice)}</p>
              </div>
            </div>
            {reward && (
              <Alert tone="success" className="mt-3">
                Referral reward applied:{' '}
                {[reward.discount > 0 && `${formatCurrency(Math.min(reward.discount, price || reward.discount))} off`, reward.bonusDays > 0 && `${reward.bonusDays} bonus day${reward.bonusDays === 1 ? '' : 's'} added`].filter(Boolean).join(' and ')}
              </Alert>
            )}
            {shiftsMode && <p className="mt-1 text-xs text-slate-500">Price = shift price per month x {plan.months || 1} month{plan.months === 1 ? '' : 's'}{plan.discountPercent ? `, less ${plan.discountPercent}%` : ''}. Choose your shift below.</p>}
            {(plan.benefits?.length > 0 || plan.description) && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                {plan.description && <p className="text-sm text-slate-600">{plan.description}</p>}
                {plan.benefits?.length > 0 && (
                  <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                    {plan.benefits.map((b) => (
                      <li key={b} className="flex items-center gap-2 text-sm text-slate-700">
                        <CheckCircle2 className="size-4 text-success" aria-hidden /> {b}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {data.current && <p className="mt-3 text-xs text-slate-500">This {shiftsMode ? 'membership' : 'plan'} will start right after your current plan ends ({formatDate(data.current.endDate)}).</p>}
          </div>
          {shiftsMode && (
            <div className="space-y-3">
              {shiftOptions.loading && !shiftOptions.data && <PageLoader label="Loading shifts..." />}
              {shiftOptions.error && <Alert tone="error">{shiftOptions.error}</Alert>}
              {shiftOptions.data && (
                <ShiftPicker
                  shifts={shiftList}
                  allowMultiple={shiftOptions.data.allowMultipleShifts}
                  value={choice}
                  onChange={setChoice}
                  seatUrl={(id) => `/me/shifts/${id}/seats`}
                  seatParams={{ planId: plan._id }}
                />
              )}
              {choice.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-3 text-sm">
                  {choice.map((c) => {
                    const s = shiftList.find((x) => x._id === c.shiftId);
                    return s ? (
                      <p key={c.shiftId} className="flex justify-between gap-2 text-slate-600">
                        <span>
                          {s.name} · {shiftTime(s)}
                        </span>
                        <span>
                          {s.fullPrice > s.planPrice && <span className="mr-1 text-xs text-slate-400 line-through">{formatCurrency(s.fullPrice)}</span>}
                          {formatCurrency(s.planPrice)}
                        </span>
                      </p>
                    ) : null;
                  })}
                  <p className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-900">
                    <span>Total for {plan.months ? plan.name : durationLabel(plan.durationDays)}</span>
                    <span>{formatCurrency(price)}</span>
                  </p>
                </div>
              )}
            </div>
          )}
          <fieldset className="space-y-2">
            <legend className="label">Payment method</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {options.cash && <MethodOption value="cash" selected={method === 'cash'} onSelect={setMethod} icon={Banknote} title="Cash" description="Send the request now and pay at the library desk. The librarian confirms it." />}
              {options.upi && <MethodOption value="upi" selected={method === 'upi'} onSelect={setMethod} icon={Smartphone} title="UPI" description="Pay the library's UPI ID, then enter the UTR and amount here. The librarian verifies it." />}
            </div>
            {options.online && finalPrice > 0 && !shiftsMode && (
              <MethodOption value="online" selected={method === 'online'} onSelect={setMethod} icon={CreditCard} title="Pay online (Razorpay)" description="Cards, UPI and net banking. The plan starts as soon as the payment gateway verifies it." />
            )}
            {!options.upi && !options.cash && !options.online && <Alert tone="warning">This library has not set up any payment method yet. Please contact the library.</Alert>}
          </fieldset>
          {upiWithUtr && (
            <div className="space-y-5 border-t border-slate-100 pt-5">
              {upi.loading && <PageLoader label="Loading the library's UPI details..." />}
              {upi.error && <Alert tone="error">{upi.error}</Alert>}
              {upi.data && (
                <>
                  <UpiPayPanel upi={upi.data} />
                  <div className="border-t border-slate-100 pt-5">
                    <h3 className="mb-3 text-sm font-semibold text-slate-900">After paying, enter the UTR and amount to send your request</h3>
                    <UtrForm
                      amount={price}
                      requireScreenshot={upi.data.requireScreenshot}
                      endpoint="/me/membership/request"
                      extraFields={{ planId: plan._id, method: 'upi', ...(shiftsMode ? { shifts: JSON.stringify(choice) } : {}) }}
                      submitLabel="Send request"
                      onSubmitted={() => {
                        onChanged();
                        close();
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Pay / resubmit for an existing pending UPI request. */
function PayPendingDialog({ pending, onClose, onChanged }) {
  const payment = pending?.payment;
  const { data: upi, loading, error, refetch } = useFetch(payment ? `/me/payments/${payment._id}/upi` : null);
  return (
    <Modal open={Boolean(pending)} onClose={onClose} title="Pay by UPI" description={pending ? `${pending.planSnapshot.name} · ${formatCurrency(pending.amount)}` : ''} size="lg" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {loading && !upi ? (
        <PageLoader />
      ) : error && !upi ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : upi && payment ? (
        <div className="space-y-6">
          <UpiPayPanel upi={upi} />
          <div className="border-t border-slate-100 pt-5">
            <UtrForm
              paymentId={payment._id}
              amount={payment.amount}
              requireScreenshot={upi.requireScreenshot}
              rejectedReason={payment.verification?.status === 'rejected' ? payment.verification.rejectionReason : undefined}
              onSubmitted={() => {
                onChanged();
                onClose();
              }}
            />
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function PendingRequest({ pending, data, onPay, onCancel, busy, onPayOnline }) {
  const pay = pending.payment;
  const status = paymentDisplayStatus(pay);
  const isUpi = pay?.method === 'upi';
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-slate-900">
          {pending.planSnapshot.name} · {formatCurrency(pending.amount)}
        </p>
        <StatusBadge status={status} />
      </div>
      {isUpi && status === 'awaiting_payment' && <p className="text-slate-600">Pay by UPI and submit the UTR number to complete your request.</p>}
      {isUpi && status === 'pending_verification' && (
        <Alert tone="info" title="Waiting for the librarian">
          UTR {pay.utr} submitted {pay.verification?.submittedAt ? `on ${formatDateTime(pay.verification.submittedAt)}` : ''}. Your plan starts once the payment is verified.
        </Alert>
      )}
      {isUpi && status === 'rejected' && (
        <Alert tone="error" title="Payment rejected">
          {pay.verification?.rejectionReason || 'The librarian could not verify the payment.'} You can submit the correct UTR again.
        </Alert>
      )}
      {pay?.method === 'cash' && <p className="text-slate-600">Pay by cash at the library desk. The librarian will confirm it and activate your plan.</p>}
      {pay?.method === 'online' && <p className="text-slate-600">Online payment not completed yet.</p>}
      <div className="flex flex-wrap gap-2">
        {isUpi && ['awaiting_payment', 'rejected'].includes(status) && (
          <Button size="sm" icon={Smartphone} onClick={onPay}>
            {status === 'rejected' ? 'Resubmit UTR' : 'Pay & submit UTR'}
          </Button>
        )}
        {pay?.method === 'online' && data.onlinePaymentsEnabled && (
          <Button size="sm" icon={CreditCard} loading={busy} onClick={onPayOnline}>
            Pay now
          </Button>
        )}
        {status !== 'pending_verification' && (
          <Button size="sm" variant="danger-outline" onClick={onCancel}>
            Cancel request
          </Button>
        )}
      </div>
    </div>
  );
}

export default function StudentMembership() {
  const toast = useToast();
  const { data: d, loading, error, refetch } = useFetch('/me/membership');
  const [choosing, setChoosing] = useState(null);
  const [paying, setPaying] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;

  const online = async (args) => {
    setBusy(true);
    try {
      const result = await payOnline(args);
      toast.success(result.message || 'Payment successful');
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
  const removed = d.enrollment?.status === 'removed';
  const lastCancelled = !current && d.summary?.status === 'cancelled' ? d.cancelled?.[0] : null;

  return (
    <>
      <PageHeader
        title="My membership"
        description="Your plan, validity, payments and membership history."
        actions={
          <Button as={Link} to="/student/id-card" variant="secondary" icon={IdCard}>
            View ID card
          </Button>
        }
      />
      {removed && (
        <Alert tone="error" title="You have been removed from this library" className="mb-5">
          {d.enrollment.reason ? `Reason: ${d.enrollment.reason}. ` : ''}You cannot use the library or buy a plan. Your payment history and receipts are still available. Contact the library if you think this is a mistake.
        </Alert>
      )}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Current plan" className="lg:col-span-2">
          {current ? (
            <>
              <KeyValue
                items={[
                  { label: 'Plan', value: current.planSnapshot?.name },
                  { label: 'Status', value: <StatusBadge status={current.status} /> },
                  { label: 'Valid from', value: formatDate(current.startDate) },
                  { label: 'Valid till (expiry)', value: formatDate(current.endDate) },
                  ...(current.shifts?.length
                    ? [
                        { label: 'Shift', value: current.shifts.map((s) => s.name).join(' + ') },
                        { label: 'Shift timing', value: current.shifts.map((s) => `${formatClock(s.startTime)} - ${formatClock(s.endTime)}`).join(', ') },
                        { label: 'Seat', value: current.shifts.map((s) => (s.seatNumber ? `${s.seatNumber}${current.shifts.length > 1 ? ` (${s.name})` : ''}` : 'To be assigned')).join(', ') },
                        { label: 'Membership price', value: formatCurrency(current.amount) },
                      ]
                    : [
                        { label: 'Seat', value: current.planSnapshot?.seatType === 'fixed' ? 'Fixed (reserved) seat' : 'Any free seat' },
                        { label: 'Access', value: accessText(current.planSnapshot) },
                      ]),
                ]}
              />
              {d.upcoming.length > 0 && (
                <Alert tone="success" className="mt-4">
                  Renewal booked: {d.upcoming.map((u) => `${u.planSnapshot.name} from ${formatDate(u.startDate)} to ${formatDate(u.endDate)}`).join('; ')}
                </Alert>
              )}
            </>
          ) : lastCancelled ? (
            <Alert tone="warning" title={`Your ${lastCancelled.planName} membership was cancelled`}>
              {lastCancelled.cancelledAt ? `Cancelled on ${formatDate(lastCancelled.cancelledAt)}. ` : ''}
              {lastCancelled.reason ? `Reason: ${lastCancelled.reason}. ` : ''}{d.shiftsEnabled ? 'Choose a shift below to join again.' : 'Choose a plan below to join again.'}
            </Alert>
          ) : (
            <EmptyState icon={IdCard} title={d.summary?.status === 'expired' ? 'Your membership has expired' : 'No active membership'} description={`Choose a ${d.shiftsEnabled ? 'shift and months' : 'plan'} below. Your membership starts once the payment is confirmed.`} />
          )}
        </Card>
        <Card title="Membership request">
          {pending ? (
            <PendingRequest pending={pending} data={d} busy={busy} onPay={() => setPaying(pending)} onCancel={() => setCancelling(true)} onPayOnline={() => online({ paymentId: pending.payment._id })} />
          ) : (
            <p className="text-sm text-slate-500">No pending requests. Pick a {d.shiftsEnabled ? 'shift' : 'plan'} below to renew or start a membership.</p>
          )}
        </Card>
      </div>

      {(current || d.upcoming.length > 0) && d.shiftsEnabled && <ShiftChangeCard data={d} onChanged={refetch} />}

      {d.shiftsEnabled ? (
        <ShiftOffersCard data={d} disabled={Boolean(pending) || removed} onEnroll={() => setChoosing(d.plans[0])} pending={pending} />
      ) : (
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
                  {p.accessRules?.fullDay === false ? ` · ${accessText(p)}` : ''}
                </p>
                {p.description && <p className="mt-2 text-sm text-slate-600">{p.description}</p>}
                {p.benefits?.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {p.benefits.map((b) => (
                      <li key={b} className="flex items-center gap-1.5 text-xs text-slate-600">
                        <CheckCircle2 className="size-3.5 text-success" aria-hidden /> {b}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex-1" />
                <Button className="mt-4" size="sm" disabled={Boolean(pending) || removed} onClick={() => setChoosing(p)}>
                  Choose plan
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Wallet} title="No plans available" description="Please contact the library for membership options." />
        )}
        {pending && <p className="mt-3 text-xs text-slate-500">Finish or cancel your pending request to choose another plan.</p>}
        {d.policy && <p className="mt-4 text-xs whitespace-pre-line text-slate-500">Policy: {d.policy}</p>}
      </Card>
      )}

      <Card title="History" className="mt-5" flush>
        <DataTable
          columns={[
            { key: 'plan', header: 'Plan', render: (m) => m.planSnapshot?.name },
            { key: 'shift', header: 'Shift / seat', render: (m) => (m.shifts?.length ? m.shifts.map((s) => `${s.name}${s.seatNumber ? ` (${s.seatNumber})` : ''}`).join(', ') : 'Full day') },
            { key: 'type', header: 'Type', render: (m) => capitalize(m.type) },
            { key: 'period', header: 'Period', render: (m) => (m.status === 'pending' ? 'On activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`) },
            { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
            { key: 'payment', header: 'Payment', render: (m) => (m.payment ? <StatusBadge status={paymentDisplayStatus(m.payment)} /> : '-') },
            {
              key: 'status',
              header: 'Status',
              render: (m) => (
                <div>
                  <StatusBadge status={m.status} />
                  {m.status === 'cancelled' && m.cancelReason && <p className="mt-1 max-w-56 text-xs text-slate-500">{m.cancelReason}</p>}
                </div>
              ),
            },
          ]}
          rows={d.history}
          minWidth={720}
          empty={<EmptyState title="No memberships yet" />}
        />
      </Card>
      <AdSlot placement="student_history" />

      <EnrollDialog plan={choosing} data={d} onClose={() => setChoosing(null)} onChanged={refetch} />
      <PayPendingDialog pending={paying} onClose={() => setPaying(null)} onChanged={refetch} />
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onConfirm={cancelRequest} loading={busy} tone="danger" title="Cancel this request?" confirmLabel="Cancel request" />
    </>
  );
}
