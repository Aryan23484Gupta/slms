import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { useFetch } from '../../../hooks/useFetch';
import { useOnlinePayment } from '../../../hooks/useOnlinePayment';
import { colors, radius } from '../../../theme';
import { capitalize, durationLabel, formatClock, formatCurrency, formatDate } from '../../../lib/format';
import { CreditCardIcon, IdCardIcon, WalletIcon } from '../../../components/icons';
import { PlanRow } from '../../../components/LibraryInfo';
import { RazorpayCheckout } from '../../../components/RazorpayCheckout';
import { AppText, Banner, Button, Card, EmptyState, ErrorState, KeyValue, Loading, Screen, Segmented, Sheet, StatusBadge } from '../../../components/ui';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];

export default function StudentMembership() {
  const { offline } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, loading, error, refresh, refreshing, refetch } = useFetch(offline ? null : '/me/membership', null, { refetchOnFocus: true });
  const [choosing, setChoosing] = useState(null);
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const online = useOnlinePayment({ toast, onDone: refetch });

  if (offline) return <EmptyState icon={IdCardIcon} title="You're offline" message="Connect to the internet to see your membership." />;
  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const current = d.current;
  const pending = d.pendingRequest;
  const pendingOnline = pending?.payment?.method === 'online';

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

  const access = (snap) => (snap?.accessRules?.fullDay === false ? `${formatClock(snap.accessRules.startTime)} - ${formatClock(snap.accessRules.endTime)}` : 'Full day');

  return (
    <Screen tabs onRefresh={refresh} refreshing={refreshing}>
      <Card title="Current plan">
        {current ? (
          <>
            <KeyValue
              items={[
                { label: 'Plan', value: current.planSnapshot?.name },
                { label: 'Status', value: <StatusBadge status={current.status} /> },
                { label: 'Started', value: formatDate(current.startDate) },
                { label: 'Valid till', value: formatDate(current.endDate) },
                { label: 'Seat', value: current.planSnapshot?.seatType === 'fixed' ? 'Fixed (reserved) seat' : 'Any free seat' },
                { label: 'Entry', value: access(current.planSnapshot) },
              ]}
            />
            {d.upcoming.length ? (
              <Banner tone="success" style={styles.gapTop} title="Renewal booked" message={d.upcoming.map((u) => `${u.planSnapshot.name}: ${formatDate(u.startDate)} to ${formatDate(u.endDate)}`).join('\n')} />
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={IdCardIcon}
            title={d.summary?.status === 'expired' ? 'Your membership has expired' : 'No active membership'}
            message="Choose a plan below. It starts once your payment is confirmed."
            style={styles.compact}
          />
        )}
      </Card>

      {pending ? (
        <Card title="Membership request">
          <AppText variant="subheading">
            {pending.planSnapshot.name} · {formatCurrency(pending.amount)}
          </AppText>
          <AppText variant="small" style={styles.gapSmall}>
            {pendingOnline ? 'Online payment not completed yet.' : `Pay by ${String(pending.payment?.method || 'cash').toUpperCase()} at the library desk. The librarian will confirm it and your plan starts.`}
          </AppText>
          <View style={styles.actions}>
            {pendingOnline && d.onlinePaymentsEnabled ? (
              <Button size="sm" icon={CreditCardIcon} loading={online.busy} onPress={() => online.start({ paymentId: pending.payment._id })}>
                Pay now
              </Button>
            ) : null}
            <Button size="sm" variant="danger-outline" onPress={cancelRequest}>
              Cancel request
            </Button>
          </View>
        </Card>
      ) : null}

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

      <Card title="History" flush>
        {d.history.length ? (
          d.history.map((m, i) => (
            <View key={m._id} style={[styles.history, i > 0 && styles.divided]}>
              <View style={styles.flex}>
                <AppText variant="subheading">{m.planSnapshot?.name}</AppText>
                <AppText variant="small">
                  {capitalize(m.type)} · {m.status === 'pending' ? 'Starts on activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`}
                </AppText>
                <AppText variant="small">{formatCurrency(m.amount)}</AppText>
              </View>
              <View style={styles.historyBadges}>
                <StatusBadge status={m.status} />
                {m.payment ? <StatusBadge status={m.payment.status} /> : null}
              </View>
            </View>
          ))
        ) : (
          <EmptyState title="No memberships yet" style={styles.compact} />
        )}
      </Card>

      <Sheet visible={Boolean(choosing)} onClose={() => setChoosing(null)} title={choosing ? `${choosing.name} · ${formatCurrency(choosing.price)}` : ''} subtitle={choosing ? durationLabel(choosing.durationDays) : ''}>
        <View style={styles.option}>
          <View style={styles.optionTitle}>
            <WalletIcon color={colors.primary} size={18} />
            <AppText variant="subheading">Pay at the library desk</AppText>
          </View>
          <AppText variant="small">Send a request now and pay by cash or UPI at the desk. Your plan starts when the librarian confirms the payment.</AppText>
          <Segmented options={METHODS} value={method} onChange={setMethod} />
          <Button onPress={requestAtDesk} loading={busy}>
            Send request
          </Button>
        </View>
        {d.onlinePaymentsEnabled && choosing?.price > 0 ? (
          <View style={styles.option}>
            <View style={styles.optionTitle}>
              <CreditCardIcon color={colors.primary} size={18} />
              <AppText variant="subheading">Pay online now</AppText>
            </View>
            <AppText variant="small">UPI, cards and net banking through Razorpay. Your plan starts as soon as the payment is verified.</AppText>
            <Button
              variant="secondary"
              loading={online.busy}
              onPress={() => {
                const plan = choosing;
                setChoosing(null);
                online.start({ planId: plan._id });
              }}
            >
              Pay {formatCurrency(choosing.price)}
            </Button>
          </View>
        ) : null}
      </Sheet>
      <RazorpayCheckout order={online.order} onResult={online.handleResult} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  compact: { paddingVertical: 12 },
  gapTop: { marginTop: 12 },
  gapSmall: { marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  history: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  historyBadges: { alignItems: 'flex-end', gap: 6 },
  option: { gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  optionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
