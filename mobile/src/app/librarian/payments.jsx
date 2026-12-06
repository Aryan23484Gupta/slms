import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { usePagedList } from '../../hooks/useFetch';
import { shareReceipt } from '../../lib/files';
import { formatCurrency, formatDate, todayKey } from '../../lib/format';
import { WalletIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { PaymentRow, hasReceipt } from '../../components/PaymentRow';
import { AppText, Banner, Button, EmptyState, Page, Segmented, Sheet, TextField } from '../../components/ui';

const VIEWS = [
  { value: 'pending', label: 'To confirm' },
  { value: 'all', label: 'All payments' },
];
const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];

function ConfirmSheet({ payment, onClose, onConfirmed }) {
  const toast = useToast();
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (!payment) return;
    setMethod(payment.method === 'upi' ? 'upi' : 'cash');
    setReference('');
  }, [payment]);

  const confirm = async () => {
    setBusy('confirm');
    try {
      const { data } = await api.patch(`/payments/${payment._id}/confirm`, { method, ...(reference.trim() ? { reference: reference.trim() } : {}) });
      toast.success(data.message);
      onConfirmed(payment._id);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remind = async () => {
    setBusy('remind');
    try {
      const { data } = await api.post(`/payments/${payment._id}/remind`);
      toast.success(data.message || 'Reminder sent');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet
      visible={Boolean(payment)}
      onClose={onClose}
      title={payment ? `Confirm ${formatCurrency(payment.amount)}` : ''}
      subtitle={payment ? `${payment.student?.name || ''} · ${payment.description || 'Payment'}` : ''}
      footer={
        <>
          <Button onPress={confirm} loading={busy === 'confirm'} disabled={Boolean(busy)}>
            I have received the money
          </Button>
          <Button variant="ghost" onPress={remind} loading={busy === 'remind'} disabled={Boolean(busy)}>
            Send a payment reminder instead
          </Button>
        </>
      }
    >
      {payment?.method === 'online' ? <Banner tone="info" message="This was an unfinished online payment. Confirm it only if the student paid you directly." /> : null}
      <AppText variant="label">Received by</AppText>
      <Segmented options={METHODS} value={method} onChange={setMethod} />
      {method === 'upi' ? <TextField label="UPI reference (optional)" value={reference} onChangeText={setReference} autoCapitalize="characters" /> : null}
      {payment?.dueDate ? <AppText variant="small">Due {formatDate(payment.dueDate)}</AppText> : null}
      <AppText variant="small">Confirming creates a receipt and starts any membership waiting for this payment.</AppText>
    </Sheet>
  );
}

export default function LibrarianPayments() {
  const params = useLocalSearchParams();
  const navigation = useNavigation();
  const toast = useToast();
  // "Collected today" on the home screen opens the payments received today.
  const today = params.range === 'today';
  const [view, setView] = useState(today ? 'all' : 'pending');
  const [confirming, setConfirming] = useState(null);
  const query = useMemo(
    () => (today ? { from: todayKey(), to: todayKey() } : { status: view === 'pending' ? 'pending' : undefined, student: params.student || undefined }),
    [today, view, params.student],
  );
  const list = usePagedList('/payments', query);
  const summary = list.extra?.summary;

  useEffect(() => {
    if (today) navigation.setOptions({ title: 'Collected today' });
    else if (params.name) navigation.setOptions({ title: `Payments · ${params.name}` });
  }, [today, params.name, navigation]);

  const needsUtrCheck = (p) => p.status === 'pending' && p.method === 'upi' && p.verification?.status === 'submitted';
  const verify = (p) => router.push({ pathname: '/librarian/verification', params: { payment: p._id } });

  const open = async (p) => {
    if (needsUtrCheck(p)) {
      verify(p);
      return;
    }
    if (p.status === 'pending') {
      setConfirming(p);
      return;
    }
    if (!hasReceipt(p)) return;
    try {
      await shareReceipt(p);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            {today ? null : <Segmented options={VIEWS} value={view} onChange={setView} />}
            {summary ? (
              <AppText variant="small">
                {summary.count} {summary.count === 1 ? 'payment' : 'payments'} · {formatCurrency(summary.amount)}
                {today ? ` received today${summary.refunded ? ` · ${formatCurrency(summary.refunded)} refunded` : ''}` : view === 'pending' ? ' due' : ''}
              </AppText>
            ) : null}
          </>
        }
        renderRow={(p) => (
          <View>
            <PaymentRow payment={p} showStudent onPress={() => open(p)} />
            {p.status === 'pending' ? (
              <View style={styles.rowAction}>
                {needsUtrCheck(p) ? (
                  <Button size="sm" variant="success" onPress={() => verify(p)}>
                    Verify UTR
                  </Button>
                ) : (
                  <Button size="sm" onPress={() => setConfirming(p)}>
                    Confirm payment
                  </Button>
                )}
              </View>
            ) : null}
          </View>
        )}
        empty={<EmptyState icon={WalletIcon} title={today ? 'No payments received today' : view === 'pending' ? 'Nothing to confirm' : 'No payments yet'} message={view === 'pending' ? 'Cash and UPI requests from students appear here.' : undefined} />}
      />
      <ConfirmSheet
        payment={confirming}
        onClose={() => setConfirming(null)}
        onConfirmed={(paymentId) => {
          setConfirming(null);
          if (view === 'pending') list.setItems((items) => items.filter((p) => p._id !== paymentId));
          else list.refresh();
        }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  rowAction: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingBottom: 12, marginTop: -4 },
});
