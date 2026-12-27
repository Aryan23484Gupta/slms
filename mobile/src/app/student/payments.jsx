import { useToast } from '../../context/ToastContext';
import { useDocuments } from '../../hooks/useDocuments';
import { usePagedList } from '../../hooks/useFetch';
import { formatCurrency } from '../../lib/format';
import { CreditCardIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { PaymentRow, hasReceipt } from '../../components/PaymentRow';
import { Banner, EmptyState, Page } from '../../components/ui';

export default function StudentPayments() {
  const toast = useToast();
  const list = usePagedList('/me/payments');
  const { openReceipt } = useDocuments();
  const s = list.extra?.summary;

  const open = (payment) => {
    if (!hasReceipt(payment)) {
      if (payment.status === 'pending') toast.info('Pay at the library desk. A receipt is available once the payment is confirmed.');
      return;
    }
    openReceipt(payment);
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={s?.pendingCount ? <Banner tone="warning" title={`Due: ${formatCurrency(s.pendingAmount)}`} message={`${s.pendingCount} pending ${s.pendingCount === 1 ? 'payment' : 'payments'}. Pay at the library desk.`} /> : null}
        renderRow={(p) => <PaymentRow payment={p} onPress={() => open(p)} />}
        empty={<EmptyState icon={CreditCardIcon} title="No payments yet" message="Your membership payments and receipts show up here." />}
      />
    </Page>
  );
}
