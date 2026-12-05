import { useState } from 'react';
import { CreditCard, Download } from 'lucide-react';
import { downloadFile, getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, DataTable, EmptyState, PageHeader, Pagination, StatusBadge } from '../../components/ui/index.js';
import { capitalize, formatCurrency, formatDateTime, paymentDisplayStatus } from '../../utils/format.js';
import { Link } from 'react-router-dom';

export default function StudentPayments() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const { data, body, pagination, loading } = useFetch('/me/payments', { page, limit: 20 });
  const receipt = (p) => downloadFile(`/payments/receipt/${p._id}`, {}, `receipt-${p.receiptNo}.pdf`).catch((err) => toast.error(getErrorMessage(err)));
  return (
    <>
      <PageHeader title="Payment history" description="Your fees, receipts and refunds." />
      {body?.summary?.pendingCount > 0 && (
        <Alert tone="warning" className="mb-5" title={`${formatCurrency(body.summary.pendingAmount)} pending`}>
          Cash payments are made at the library desk. For UPI, pay and submit the UTR from <Link to="/student/membership" className="font-medium underline">My membership</Link>. Receipts appear once the librarian confirms or verifies the payment.
        </Alert>
      )}
      <Card flush>
        <DataTable
          columns={[
            { key: 'receiptNo', header: 'Receipt', render: (p) => p.receiptNo || '-' },
            { key: 'date', header: 'Date', render: (p) => formatDateTime(p.paidAt || p.createdAt) },
            { key: 'description', header: 'For', render: (p) => p.description || capitalize(p.purpose) },
            {
              key: 'method',
              header: 'Method',
              render: (p) => (
                <span>
                  {p.method.toUpperCase()}
                  {(p.utr || p.reference) && <span className="block text-xs text-slate-500">UTR/Ref {p.utr || p.reference}</span>}
                </span>
              ),
            },
            { key: 'amount', header: 'Amount', render: (p) => <span className="tabular">{formatCurrency(p.amount)}{p.refundedAmount > 0 && <span className="block text-xs text-danger">Refunded {formatCurrency(p.refundedAmount)}</span>}</span> },
            {
              key: 'status',
              header: 'Status',
              render: (p) => (
                <div>
                  <StatusBadge status={paymentDisplayStatus(p)} />
                  {p.verification?.status === 'rejected' && p.status === 'pending' && <p className="mt-1 max-w-56 text-xs text-danger">{p.verification.rejectionReason}</p>}
                </div>
              ),
            },
            {
              key: 'receipt',
              header: '',
              render: (p) =>
                ['paid', 'partially_refunded', 'refunded'].includes(p.status) && (
                  <Button size="xs" variant="ghost" icon={Download} onClick={() => receipt(p)}>
                    Receipt
                  </Button>
                ),
            },
          ]}
          rows={data || []}
          loading={loading}
          minWidth={780}
          empty={<EmptyState icon={CreditCard} title="No payments yet" />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </>
  );
}
