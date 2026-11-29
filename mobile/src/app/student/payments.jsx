import { useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { usePagedList } from '../../hooks/useFetch';
import { shareReceipt } from '../../lib/files';
import { formatCurrency } from '../../lib/format';
import { CreditCardIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { PaymentRow, hasReceipt } from '../../components/PaymentRow';
import { Banner, EmptyState, Loading, Page } from '../../components/ui';

export default function StudentPayments() {
  const toast = useToast();
  const list = usePagedList('/me/payments');
  const [opening, setOpening] = useState(null);
  const s = list.extra?.summary;

  const open = async (payment) => {
    if (!hasReceipt(payment)) {
      if (payment.status === 'pending') toast.info('Pay at the library desk. A receipt is available once the payment is confirmed.');
      return;
    }
    setOpening(payment._id);
    try {
      await shareReceipt(payment);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setOpening(null);
    }
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={s?.pendingCount ? <Banner tone="warning" title={`Due: ${formatCurrency(s.pendingAmount)}`} message={`${s.pendingCount} pending ${s.pendingCount === 1 ? 'payment' : 'payments'}. Pay at the library desk.`} /> : null}
        renderRow={(p) => <PaymentRow payment={p} onPress={() => open(p)} />}
        empty={<EmptyState icon={CreditCardIcon} title="No payments yet" message="Your membership payments and receipts show up here." />}
      />
      {opening ? <Loading label="Preparing receipt…" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(248,250,252,0.7)' }} /> : null}
    </Page>
  );
}
