import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CreditCard, IndianRupee, Search, Users, Wallet } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { Avatar, Button, Card, EmptyState, ErrorState, Input, PageHeader, StatCard, StatusBadge } from '../../components/ui/index.js';
import { capitalize, formatCurrency, formatDate, formatDateTime, paymentDisplayStatus } from '../../utils/format.js';

/** Right-hand panel: every payment of the selected student. */
function StudentPayments({ studentId, onBack }) {
  const { data, loading, error, refetch } = useFetch(`/reports/revenue/students/${studentId}`, null, { keepPrevious: false });
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  const st = data?.student;
  const sum = data?.summary;
  return (
    <Card
      flush
      title={
        <span className="flex items-center gap-2">
          <button type="button" onClick={onBack} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Back to students">
            <ArrowLeft className="size-4" />
          </button>
          {st?.name || 'Loading...'}
        </span>
      }
      description={st ? `#${st.memberNo ?? '-'}${st.mobile ? ` · ${st.mobile}` : ''}` : undefined}
      actions={
        st && (
          <Link to={`/librarian/students/${st._id}`} className="text-xs font-medium text-primary hover:underline">
            Open profile
          </Link>
        )
      }
    >
      <div className="grid grid-cols-3 gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <p className="text-xs text-slate-500">Total received</p>
          <p className="text-lg font-semibold text-success">{sum ? formatCurrency(sum.total) : '-'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Paid payments</p>
          <p className="text-lg font-semibold text-slate-900">{sum ? sum.received : '-'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Refunded</p>
          <p className="text-lg font-semibold text-slate-900">{sum ? formatCurrency(sum.refunds) : '-'}</p>
        </div>
      </div>
      {loading && !data ? (
        <div className="space-y-2 p-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : data?.payments?.length ? (
        <ul className="divide-y divide-slate-100">
          {data.payments.map((p) => (
            <li key={p._id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-slate-800">{p.description || capitalize(p.purpose || 'Payment')}</p>
                <p className="truncate text-xs text-slate-500">
                  {formatDateTime(p.paidAt || p.createdAt)} · {String(p.method || '').toUpperCase()}
                  {p.receiptNo ? ` · ${p.receiptNo}` : ''}
                  {p.utr ? ` · UTR ${p.utr}` : ''}
                  {p.refundedAmount ? ` · refunded ${formatCurrency(p.refundedAmount)}` : ''}
                </p>
              </div>
              <span className="text-sm font-medium whitespace-nowrap text-slate-900">{formatCurrency(p.amount)}</span>
              <StatusBadge status={paymentDisplayStatus(p)} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={CreditCard} title="No payments for this student" />
      )}
    </Card>
  );
}

/** Total revenue broken down by student; selecting a student lists all their payments. */
export default function Revenue() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('student');
  const [search, setSearch] = useState('');
  const { data, loading, error, refetch } = useFetch('/reports/revenue/students');

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const items = data?.items || [];
    if (!term) return items;
    return items.filter((r) => r.student?.name?.toLowerCase().includes(term) || String(r.student?.memberNo ?? '').includes(term) || r.student?.mobile?.includes(term));
  }, [data, search]);

  const select = (id) => setParams(id ? { student: id } : {}, { replace: false });

  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader
        title="Total revenue"
        description="Money received from each student, all time, after refunds"
        actions={
          <>
            <Button as={Link} to="/librarian/dashboard" variant="secondary" icon={ArrowLeft}>
              Dashboard
            </Button>
            <Button as={Link} to="/librarian/expenses" variant="secondary" icon={Wallet}>
              Expenses & profit
            </Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="Total revenue" value={formatCurrency(data?.total)} icon={IndianRupee} tone="green" loading={!data} />
        <StatCard label="Paying students" value={data?.students} icon={Users} loading={!data} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={selected ? 'hidden lg:block' : ''}>
          <Card flush title="Students" description="Tap a student to see their payments">
            <div className="border-b border-slate-100 px-5 py-3">
              <Input icon={Search} placeholder="Search name, member no. or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {loading && !data ? (
              <div className="space-y-2 p-5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : rows.length ? (
              <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                {rows.map((r) => {
                  const id = String(r.student?._id);
                  const active = id === selected;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => select(id)}
                        className={`flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-slate-50 ${active ? 'bg-primary-soft' : ''}`}
                        aria-current={active ? 'true' : undefined}
                      >
                        <Avatar src={r.student?.avatar} name={r.student?.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className={`truncate text-sm ${active ? 'font-semibold text-primary' : 'text-slate-800'}`}>{r.student?.name || 'Student'}</p>
                          <p className="truncate text-xs text-slate-500">
                            {r.payments} payment{r.payments === 1 ? '' : 's'}
                            {r.lastPaidAt ? ` · last ${formatDate(r.lastPaidAt, { year: undefined })}` : ''}
                          </p>
                        </div>
                        <span className="text-sm font-semibold whitespace-nowrap text-slate-900">{formatCurrency(r.total)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState icon={IndianRupee} title={search ? 'No matching students' : 'No payments received yet'} />
            )}
          </Card>
        </div>
        <div className={selected ? '' : 'hidden lg:block'}>
          {selected ? (
            <StudentPayments key={selected} studentId={selected} onBack={() => select(null)} />
          ) : (
            <Card>
              <EmptyState icon={CreditCard} title="Select a student" description="Their payments will show here." />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
