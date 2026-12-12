import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { useOnlinePayment } from '../../../hooks/useOnlinePayment';
import { colors, radius } from '../../../theme';
import { capitalize, durationLabel, formatClock, formatCurrency, formatDate, formatDateTime, paymentDisplayStatus } from '../../../lib/format';
import { CheckIcon, CreditCardIcon, HistoryIcon, IdCardIcon, QrCodeIcon, WalletIcon } from '../../../components/icons';
import { PlanRow } from '../../../components/LibraryInfo';
import { RazorpayCheckout } from '../../../components/RazorpayCheckout';
import { UpiPayPanel, UtrForm } from '../../../components/UpiPayment';
import { ShiftPicker, shiftTime } from '../../../components/ShiftPicker';
import { ShiftChangeCard } from '../../../components/ShiftChange';
import { AppText, Badge, Banner, Button, Card, EmptyState, ErrorState, KeyValue, Loading, Screen, SelectField, Sheet, StatusBadge } from '../../../components/ui';

const access = (snap) => (snap?.accessRules?.fullDay === false ? `${formatClock(snap.accessRules.startTime)} - ${formatClock(snap.accessRules.endTime)}` : 'Full day');

function MethodOption({ selected, onPress, icon: Icon, title, description }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} style={[styles.method, selected && styles.methodOn]}>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>
      <Icon color={colors.primary} size={18} />
      <View style={styles.flex}>
        <AppText variant="subheading">{title}</AppText>
        <AppText variant="small">{description}</AppText>
      </View>
    </Pressable>
  );
}

/** Plan summary -> payment method -> (UPI) pay + submit UTR. Same steps as the website. */
/** Shift mode: shifts with their monthly price, the month options and one button to enroll. */
function ShiftOffers({ data, pending, onChoose }) {
  const list = useFetch('/me/shifts');
  const shifts = list.data?.shifts || [];
  return (
    <Card title="Shifts & prices" subtitle={data.current ? 'Enrolling now starts right after your current membership ends.' : 'Pick a shift and how many months you want.'}>
      {list.loading && !list.data ? <Loading label="Loading shifts" /> : null}
      {shifts.map((s, i) => (
        <View key={s._id} style={[styles.offer, i > 0 && styles.divided]}>
          <View style={styles.flex}>
            <AppText variant="subheading">{s.name}</AppText>
            <AppText variant="small">
              {shiftTime(s)} · {s.seatsAvailable > 0 ? `${s.seatsAvailable} seats free` : 'Full'}
            </AppText>
          </View>
          <AppText variant="heading">
            {formatCurrency(s.price)}
            <AppText variant="small">/mo</AppText>
          </AppText>
        </View>
      ))}
      {list.data && !shifts.length ? <AppText variant="small">No shifts are open right now. Please contact the library.</AppText> : null}
      {data.plans.length ? (
        <View style={styles.chips}>
          {data.plans.map((p) => (
            <Badge key={p._id} tone={p.discountPercent ? 'green' : 'gray'}>
              {`${p.name}${p.discountPercent ? ` · ${p.discountPercent}% off` : ''}`}
            </Badge>
          ))}
        </View>
      ) : null}
      <Button style={styles.gapTop} disabled={Boolean(pending) || !shifts.length || !data.plans.length} onPress={onChoose}>
        Choose shift & months
      </Button>
      {pending ? (
        <AppText variant="tiny" style={styles.gapSmall}>
          Finish or cancel your pending request to enroll again.
        </AppText>
      ) : null}
      {data.policy ? (
        <AppText variant="tiny" style={styles.gapTop}>
          Policy: {data.policy}
        </AppText>
      ) : null}
    </Card>
  );
}

function EnrollSheet({ plan: picked, data, onClose, onChanged, online }) {
  const toast = useToast();
  const options = data.paymentOptions || {};
  // Libraries with shifts: the student picks a shift (and seat) and how many months; the price
  // is the shift's monthly price x months (less any discount). Each month option is a plan.
  const shiftsMode = Boolean(data.shiftsEnabled);
  const [planId, setPlanId] = useState(null);
  useEffect(() => setPlanId(picked?._id || null), [picked]);
  const plan = picked ? (shiftsMode && data.plans.find((p) => p._id === planId)) || picked : null;
  const monthOptions = shiftsMode ? data.plans.map((p) => ({ value: p._id, label: `${p.name}${p.discountPercent ? ` · ${p.discountPercent}% off` : ''}` })) : [];
  const shiftOptions = useFetch(plan && shiftsMode ? '/me/shifts' : null, plan ? { planId: plan._id } : null);
  const [choice, setChoice] = useState([]);
  useEffect(() => setChoice([]), [picked?._id]);
  const chosen = (shiftOptions.data?.shifts || []).filter((s) => choice.some((c) => c.shiftId === s._id));
  const price = shiftsMode ? chosen.reduce((sum, s) => sum + (s.planPrice || 0), 0) : plan?.price || 0;
  const ready = !shiftsMode || choice.length > 0;
  // Earned refer & earn rewards are taken off automatically (the server works out the same amount).
  const reward = data.referralRewards;
  const finalPrice = Math.max(0, price - (reward?.discount || 0));
  const rewardText = reward ? [reward.discount > 0 && `${formatCurrency(Math.min(reward.discount, price || reward.discount))} off`, reward.bonusDays > 0 && `${reward.bonusDays} bonus day${reward.bonusDays === 1 ? '' : 's'} added`].filter(Boolean).join(' and ') : '';
  const shiftIds = choice.map((c) => c.shiftId).join(',');
  const first = options.cash ? 'cash' : options.upi ? 'upi' : options.online && finalPrice > 0 && !shiftsMode ? 'online' : '';
  const [method, setMethod] = useState(first);
  const [busy, setBusy] = useState(false);
  const upiWithUtr = Boolean(plan) && ready && method === 'upi' && finalPrice > 0;
  const upi = useFetch(upiWithUtr ? '/me/membership/upi' : null, upiWithUtr ? { planId: plan._id, ...(shiftIds ? { shiftIds } : {}) } : null);

  const close = () => {
    setMethod(first);
    setChoice([]);
    onClose();
  };

  const go = async () => {
    if (method === 'online') {
      const chosen = plan;
      close();
      online.start({ planId: chosen._id });
      return;
    }
    setBusy(true);
    try {
      const { data: res } = await api.post('/me/membership/request', { planId: plan._id, method, ...(shiftsMode ? { shifts: choice } : {}) });
      toast.success(res.message);
      onChanged();
      close();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={Boolean(plan)}
      onClose={close}
      title={shiftsMode ? 'Join a shift' : plan?.name || ''}
      subtitle={plan ? `${data.library?.name || ''} · ${shiftsMode && !ready ? 'choose a shift' : formatCurrency(finalPrice)}` : ''}
      footer={
        upiWithUtr ? null : (
          <Button onPress={go} loading={busy || online.busy} disabled={!method || !ready}>
            {method === 'online' ? `Pay ${formatCurrency(finalPrice)}` : 'Send request'}
          </Button>
        )
      }
    >
      {plan ? (
        <>
          {shiftsMode ? (
            <SelectField
              label="How many months?"
              value={plan._id}
              options={monthOptions}
              onChange={(v) => setPlanId(v)}
              hint={`Shift price per month x ${plan.months || 1}${plan.discountPercent ? `, less ${plan.discountPercent}%` : ''}`}
            />
          ) : null}
          <View style={styles.summary}>
            {shiftsMode ? null : (
              <AppText variant="small">
                {durationLabel(plan.durationDays)} · {access(plan)} · {plan.seatType === 'fixed' ? 'Fixed seat' : 'Any free seat'}
              </AppText>
            )}
            {plan.description ? <AppText variant="small">{plan.description}</AppText> : null}
            {plan.benefits?.map((b) => (
              <View key={b} style={styles.benefit}>
                <CheckIcon color={colors.success} size={16} />
                <AppText variant="small" color={colors.text}>
                  {b}
                </AppText>
              </View>
            ))}
            {data.current ? <AppText variant="tiny">Starts right after your current plan ends ({formatDate(data.current.endDate)}).</AppText> : null}
          </View>
          {rewardText ? <Banner tone="success" title="Referral reward applied" message={`${rewardText}${reward.discount > 0 && ready ? `. You pay ${formatCurrency(finalPrice)}.` : '.'}`} /> : null}
          {shiftsMode ? (
            shiftOptions.loading && !shiftOptions.data ? (
              <Loading label="Loading shifts" />
            ) : shiftOptions.error && !shiftOptions.data ? (
              <ErrorState message={shiftOptions.error} onRetry={shiftOptions.refresh} />
            ) : (
              <>
                <ShiftPicker
                  shifts={shiftOptions.data?.shifts || []}
                  allowMultiple={shiftOptions.data?.allowMultipleShifts}
                  value={choice}
                  onChange={setChoice}
                  seatUrl={(id) => `/me/shifts/${id}/seats`}
                  seatParams={{ planId: plan._id }}
                />
                {ready ? (
                  <View style={styles.total}>
                    <AppText variant="subheading" style={styles.flex}>
                      Total for {plan.months ? plan.name : durationLabel(plan.durationDays)}
                    </AppText>
                    <AppText variant="heading">{formatCurrency(price)}</AppText>
                  </View>
                ) : null}
              </>
            )
          ) : null}
          <AppText variant="label">Payment method</AppText>
          {options.cash ? <MethodOption selected={method === 'cash'} onPress={() => setMethod('cash')} icon={WalletIcon} title="Cash" description="Send the request and pay at the library desk. The librarian confirms it." /> : null}
          {options.upi ? <MethodOption selected={method === 'upi'} onPress={() => setMethod('upi')} icon={QrCodeIcon} title="UPI" description="Pay the library's UPI ID, then enter the UTR and amount here. The librarian verifies it." /> : null}
          {options.online && finalPrice > 0 && !shiftsMode ? <MethodOption selected={method === 'online'} onPress={() => setMethod('online')} icon={CreditCardIcon} title="Pay online" description="Cards, UPI and net banking through Razorpay. The plan starts once the gateway verifies the payment." /> : null}
          {!first ? <Banner tone="warning" message="This library has not set up a payment method yet. Please contact the library." /> : null}
          {upiWithUtr ? (
            <>
              {upi.loading && !upi.data ? <Loading label="Loading the library's UPI details" /> : null}
              {upi.error && !upi.data ? <ErrorState message={upi.error} onRetry={upi.refresh} /> : null}
              {upi.data ? (
                <>
                  <UpiPayPanel upi={upi.data} />
                  <AppText variant="label">After paying, enter the UTR and amount to send your request</AppText>
                  <UtrForm
                    amount={finalPrice}
                    requireScreenshot={upi.data.requireScreenshot}
                    endpoint="/me/membership/request"
                    extraFields={{ planId: plan._id, method: 'upi', ...(shiftsMode ? { shifts: JSON.stringify(choice) } : {}) }}
                    submitLabel="Send request"
                    onSubmitted={() => {
                      onChanged();
                      close();
                    }}
                  />
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

/** Pay or resubmit the UTR for an existing pending UPI request. */
function PayPendingSheet({ pending, onClose, onChanged }) {
  const payment = pending?.payment;
  const { data: upi, loading, error, refresh } = useFetch(payment ? `/me/payments/${payment._id}/upi` : null);
  return (
    <Sheet visible={Boolean(pending)} onClose={onClose} title="Pay by UPI" subtitle={pending ? `${pending.planSnapshot.name} · ${formatCurrency(pending.amount)}` : ''}>
      {loading && !upi ? <Loading /> : null}
      {error && !upi ? <ErrorState message={error} onRetry={refresh} /> : null}
      {upi && payment ? (
        <>
          <UpiPayPanel upi={upi} />
          <UtrForm
            paymentId={payment._id}
            amount={payment.amount}
            requireScreenshot={upi.requireScreenshot}
            rejectedReason={payment.verification?.status === 'rejected' ? payment.verification.rejectionReason || 'The library could not verify the payment.' : undefined}
            onSubmitted={() => {
              onChanged();
              onClose();
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}

export default function StudentMembership() {
  const { offline } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch('/me/membership', null, { refetchOnFocus: true });
  const [choosing, setChoosing] = useState(null);
  const [paying, setPaying] = useState(null);
  const online = useOnlinePayment({ toast, onDone: refetch });

  if (loading && !d) return <Loading />;
  if (error && !d) return offline ? <EmptyState icon={IdCardIcon} title="You're offline" message="Your membership will show here once the app has loaded it online." /> : <ErrorState message={error} onRetry={refresh} />;

  const current = d.current;
  const pending = d.pendingRequest;
  const pay = pending?.payment;
  const payStatus = paymentDisplayStatus(pay);
  const isUpi = pay?.method === 'upi';
  const removed = d.enrollment?.status === 'removed';
  const lastCancelled = !current && d.summary?.status === 'cancelled' ? d.cancelled?.[0] : null;

  const cancelRequest = async () => {
    const ok = await confirm({ title: 'Cancel this request?', message: `${pending.planSnapshot.name} · ${formatCurrency(pending.amount)}`, confirmLabel: 'Cancel request', cancelLabel: 'Keep it', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.delete(`/me/membership/request/${pending._id}`);
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Screen tabs onRefresh={refresh} refreshing={refreshing}>
      {removed ? (
        <Banner
          tone="danger"
          title="You have been removed from this library"
          message={`${d.enrollment.reason ? `Reason: ${d.enrollment.reason}. ` : ''}You cannot use the library or buy a plan. Your payments and receipts are still available.`}
        />
      ) : null}
      {lastCancelled ? <Banner tone="warning" title={`${lastCancelled.planName} was cancelled`} message={`On ${formatDate(lastCancelled.cancelledAt)}${lastCancelled.reason ? `. Reason: ${lastCancelled.reason}` : ''}`} /> : null}

      <Card title="Current plan" action={<Button size="sm" variant="ghost" icon={IdCardIcon} onPress={() => router.push('/student/id-card')}>ID card</Button>}>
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
                      { label: current.shifts.length > 1 ? 'Shifts' : 'Shift', value: current.shifts.map((x) => x.name).join(' + ') },
                      { label: 'Timing', value: current.shifts.map((x) => shiftTime(x)).join('\n') },
                      { label: 'Seat', value: current.shifts.map((x) => (x.seatNumber ? `${x.seatNumber}${current.shifts.length > 1 ? ` (${x.name})` : ''}` : 'Any free seat')).join('\n') },
                      { label: 'Price paid', value: formatCurrency(current.amount) },
                    ]
                  : [
                      { label: 'Seat', value: current.planSnapshot?.seatType === 'fixed' ? 'Fixed (reserved) seat' : 'Any free seat' },
                      { label: 'Entry', value: access(current.planSnapshot) },
                    ]),
              ]}
            />
            {current.status === 'suspended' ? <Banner tone="danger" style={styles.gapTop} title="Membership suspended" message={`${current.suspendReason ? `Reason: ${current.suspendReason}. ` : ''}You cannot check in until the library resumes it.`} /> : null}
            {d.upcoming.length ? (
              <Banner tone="success" style={styles.gapTop} title="Renewal booked" message={d.upcoming.map((u) => `${u.planSnapshot.name}: ${formatDate(u.startDate)} to ${formatDate(u.endDate)}`).join('\n')} />
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={IdCardIcon}
            title={d.summary?.status === 'expired' ? 'Your membership has expired' : 'No active membership'}
            message={removed ? undefined : `Choose a ${d.shiftsEnabled ? 'shift and months' : 'plan'} below. It starts once your payment is confirmed.`}
            style={styles.compact}
          />
        )}
      </Card>

      {(current || d.upcoming.length > 0) && d.shiftsEnabled && !removed ? <ShiftChangeCard data={d} onChanged={refetch} /> : null}

      {pending ? (
        <Card title="Membership request" action={<StatusBadge status={payStatus} />}>
          <AppText variant="subheading">
            {pending.planSnapshot.name} · {formatCurrency(pending.amount)}
          </AppText>
          {isUpi && payStatus === 'awaiting_payment' ? <AppText variant="small" style={styles.gapSmall}>Pay by UPI and submit the UTR number to complete your request.</AppText> : null}
          {isUpi && payStatus === 'pending_verification' ? (
            <Banner
              tone="info"
              style={styles.gapTop}
              title="Waiting for the librarian"
              message={`UTR ${pay.utr} submitted${pay.verification?.submittedAt ? ` on ${formatDateTime(pay.verification.submittedAt)}` : ''}. Your plan starts once the payment is verified.`}
            />
          ) : null}
          {isUpi && payStatus === 'rejected' ? <Banner tone="danger" style={styles.gapTop} title="Payment rejected" message={`${pay.verification?.rejectionReason || 'The librarian could not verify the payment.'} You can submit the correct UTR again.`} /> : null}
          {pay?.method === 'cash' ? <AppText variant="small" style={styles.gapSmall}>Pay by cash at the library desk. The librarian will confirm it and your plan starts.</AppText> : null}
          {pay?.method === 'online' ? <AppText variant="small" style={styles.gapSmall}>Online payment not completed yet.</AppText> : null}
          <View style={styles.actions}>
            {isUpi && ['awaiting_payment', 'rejected'].includes(payStatus) ? (
              <Button size="sm" icon={QrCodeIcon} onPress={() => setPaying(pending)}>
                {payStatus === 'rejected' ? 'Resubmit UTR' : 'Pay & submit UTR'}
              </Button>
            ) : null}
            {pay?.method === 'online' && d.onlinePaymentsEnabled ? (
              <Button size="sm" icon={CreditCardIcon} loading={online.busy} onPress={() => online.start({ paymentId: pay._id })}>
                Pay now
              </Button>
            ) : null}
            {payStatus !== 'pending_verification' ? (
              <Button size="sm" variant="danger-outline" onPress={cancelRequest}>
                Cancel request
              </Button>
            ) : null}
          </View>
        </Card>
      ) : null}

      {!removed && d.shiftsEnabled ? <ShiftOffers data={d} pending={pending} onChoose={() => setChoosing(d.plans[0])} /> : null}
      {!removed && !d.shiftsEnabled ? (
        <Card title="Plans" subtitle={current ? 'A plan bought now starts right after your current plan ends.' : undefined}>
          {d.plans.length ? (
            d.plans.map((p, i) => (
              <View key={p._id} style={i > 0 && styles.divided}>
                <PlanRow
                  plan={p}
                  right={
                    <Button size="sm" variant="soft" disabled={Boolean(pending)} onPress={() => setChoosing(p)}>
                      Choose
                    </Button>
                  }
                />
              </View>
            ))
          ) : (
            <AppText variant="small">No plans are available right now. Please contact the library.</AppText>
          )}
          {pending ? (
            <AppText variant="tiny" style={styles.gapSmall}>
              Finish or cancel your pending request to choose another plan.
            </AppText>
          ) : null}
          {d.policy ? (
            <AppText variant="tiny" style={styles.gapTop}>
              Policy: {d.policy}
            </AppText>
          ) : null}
        </Card>
      ) : null}

      <Card title="Memberships" flush action={<Button size="sm" variant="ghost" icon={HistoryIcon} onPress={() => router.push('/student/history')}>History</Button>}>
        {d.history.length ? (
          d.history.map((m, i) => (
            <View key={m._id} style={[styles.history, i > 0 && styles.divided]}>
              <View style={styles.flex}>
                <AppText variant="subheading">{m.planSnapshot?.name}</AppText>
                <AppText variant="small">
                  {capitalize(m.type)} · {m.status === 'pending' ? 'Starts on activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`}
                </AppText>
                <AppText variant="small">{formatCurrency(m.amount)}</AppText>
                {m.shifts?.length ? <AppText variant="tiny">{m.shifts.map((x) => `${x.name}${x.seatNumber ? ` · seat ${x.seatNumber}` : ''}`).join(', ')}</AppText> : null}
                {m.status === 'cancelled' && m.cancelReason ? <AppText variant="tiny">Cancelled: {m.cancelReason}</AppText> : null}
              </View>
              <View style={styles.historyBadges}>
                <StatusBadge status={m.status} />
                {m.payment ? <StatusBadge status={paymentDisplayStatus(m.payment)} /> : null}
              </View>
            </View>
          ))
        ) : (
          <EmptyState title="No memberships yet" style={styles.compact} />
        )}
      </Card>

      <EnrollSheet plan={choosing} data={d} onClose={() => setChoosing(null)} onChanged={refetch} online={online} />
      <PayPendingSheet pending={paying} onClose={() => setPaying(null)} onChanged={refetch} />
      <RazorpayCheckout order={online.order} onResult={online.handleResult} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  offer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  flex: { flex: 1, gap: 2 },
  compact: { paddingVertical: 12 },
  gapTop: { marginTop: 12 },
  gapSmall: { marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  history: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  historyBadges: { alignItems: 'flex-end', gap: 6 },
  summary: { gap: 6, padding: 14, borderRadius: radius.lg, backgroundColor: colors.divider },
  total: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.lg, backgroundColor: colors.primarySoft },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  method: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  methodOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
