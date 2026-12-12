import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, IndianRupee, Pencil, Percent, Plus, ReceiptText, Trash2, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, Modal, PageHeader, Select, StatCard, Textarea } from '../../components/ui/index.js';
import { formatCurrency, formatDayKey } from '../../utils/format.js';

export const EXPENSE_CATEGORIES = [
  { value: 'rent', label: 'Rent' },
  { value: 'electricity', label: 'Electricity' },
  { value: 'salary', label: 'Staff salary' },
  { value: 'internet', label: 'Internet / Wi-Fi' },
  { value: 'maintenance', label: 'Repairs & maintenance' },
  { value: 'other', label: 'Other' },
];
const categoryLabel = (value) => EXPENSE_CATEGORIES.find((c) => c.value === value)?.label || value;

/** "-₹8,500" rather than "₹-8,500". */
const money = (n) => (Number(n) < 0 ? `-${formatCurrency(Math.abs(n))}` : formatCurrency(n));

const pad = (n) => String(n).padStart(2, '0');
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const thisMonth = () => todayKey().slice(0, 7);
function shiftMonth(ym, by) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
const monthTitle = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleString('en-IN', { month: 'long', year: 'numeric' });

const emptyForm = (month) => ({ category: 'rent', amount: '', date: month === thisMonth() ? todayKey() : `${month}-01`, note: '' });

function ExpenseDialog({ open, onClose, editing, month, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => (editing ? { category: editing.category, amount: String(editing.amount), date: editing.date, note: editing.note || '' } : emptyForm(month)));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const payload = { category: form.category, amount: Number(form.amount), date: form.date, note: form.note.trim() };
    try {
      const { data: res } = editing ? await api.put(`/expenses/${editing._id}`, payload) : await api.post('/expenses', payload);
      toast.success(res.message);
      onSaved(res.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit expense' : 'Add expense'}
      description="Money spent on running the library."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="expense-form" loading={saving}>
            {editing ? 'Save' : 'Add expense'}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={submit} className="space-y-4">
        <Select label="Category" options={EXPENSE_CATEGORIES} value={form.category} onChange={set('category')} error={errors.category} required />
        <Input label="Amount (₹)" type="number" inputMode="decimal" min="1" step="0.01" value={form.amount} onChange={set('amount')} error={errors.amount} required placeholder="e.g. 8000" />
        <Input label="Date paid" type="date" value={form.date} onChange={set('date')} error={errors.date} required />
        <Textarea label="Note" value={form.note} onChange={set('note')} error={errors.note} maxLength={300} rows={2} placeholder="Optional, e.g. December rent" />
      </form>
    </Modal>
  );
}

/** Expenses (rent, electricity, salaries...) and monthly profit = revenue received - expenses. */
export default function Expenses() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') || '') ? params.get('month') : thisMonth();
  const [category, setCategory] = useState('');
  const [dialog, setDialog] = useState(null); // { editing } when open
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const summary = useFetch('/expenses/summary', { month, months: 6 });
  const list = useFetch('/expenses', { month, category: category || undefined, limit: 200 });
  const s = summary.data;
  const items = list.data || [];
  const maxCategory = useMemo(() => Math.max(1, ...(s?.byCategory || []).map((c) => c.amount)), [s]);

  const setMonth = (ym) => setParams(ym === thisMonth() ? {} : { month: ym });
  const reload = () => {
    summary.refetch();
    list.refetch();
  };

  const remove = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.delete(`/expenses/${deleting._id}`);
      toast.success(res.message);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  if (summary.error && !s) return <ErrorState message={summary.error} onRetry={summary.refetch} />;

  const profit = s?.profit ?? 0;
  // Only the library owner can add, edit or delete expenses (the server enforces it too).
  const canEdit = Boolean(s?.canEdit ?? list.body?.canEdit);
  const atLatest = month >= thisMonth();

  return (
    <>
      <PageHeader
        title="Expenses & profit"
        description="Log rent, electricity, salaries and other costs. Profit = money received from students - expenses."
        actions={
          canEdit ? (
            <Button icon={Plus} onClick={() => setDialog({ editing: null })}>
              Add expense
            </Button>
          ) : null
        }
      >
        {s && !canEdit ? <p className="mt-1 text-xs text-slate-500">Only the library owner can add or change expenses.</p> : null}
      </PageHeader>

      <div className="mb-4 flex items-center gap-2">
        <Button variant="secondary" size="icon" icon={ChevronLeft} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month" />
        <p className="min-w-36 text-center text-sm font-semibold text-slate-900">{monthTitle(month)}</p>
        <Button variant="secondary" size="icon" icon={ChevronRight} onClick={() => setMonth(shiftMonth(month, 1))} disabled={atLatest} aria-label="Next month" />
        {!atLatest && (
          <Button variant="link" onClick={() => setMonth(thisMonth())}>
            This month
          </Button>
        )}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Revenue" value={money(s?.revenue)} icon={IndianRupee} tone="green" loading={!s} hint={s?.isCurrentMonth ? 'So far this month' : undefined} to="/librarian/revenue" />
        <StatCard label="Expenses" value={money(s?.expenses)} icon={Wallet} tone="amber" loading={!s} />
        <StatCard label={profit < 0 ? 'Loss' : 'Profit'} value={money(profit)} icon={profit < 0 ? TrendingDown : TrendingUp} tone={profit < 0 ? 'red' : 'green'} loading={!s} />
        <StatCard label="Profit margin" value={s?.margin == null ? '-' : `${s.margin}%`} icon={Percent} tone="violet" loading={!s} hint={s?.margin == null ? 'No revenue this month' : undefined} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card
          className="lg:col-span-3 lg:self-start"
          flush
          title="Expenses this month"
          description={list.body?.totals ? `${list.body.totals.count} item${list.body.totals.count === 1 ? '' : 's'} · ${formatCurrency(list.body.totals.amount)}` : undefined}
          actions={<Select aria-label="Filter by category" className="w-44" options={EXPENSE_CATEGORIES} placeholder="All categories" value={category} onChange={(e) => setCategory(e.target.value)} />}
        >
          {list.error && !list.data ? (
            <div className="p-5">
              <ErrorState message={list.error} onRetry={list.refetch} />
            </div>
          ) : list.loading && !list.data ? (
            <div className="space-y-2 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : items.length ? (
            <ul className="divide-y divide-slate-100">
              {items.map((x) => (
                <li key={x._id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{categoryLabel(x.category)}</p>
                    <p className="truncate text-xs text-slate-500">
                      {formatDayKey(x.date)}
                      {x.note ? ` · ${x.note}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-semibold whitespace-nowrap text-slate-900">{formatCurrency(x.amount)}</span>
                  {canEdit && (
                    <div className="flex shrink-0">
                      <Button variant="ghost" size="icon" icon={Pencil} onClick={() => setDialog({ editing: x })} aria-label={`Edit ${categoryLabel(x.category)} expense`} />
                      <Button variant="ghost" size="icon" icon={Trash2} onClick={() => setDeleting(x)} aria-label={`Delete ${categoryLabel(x.category)} expense`} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={ReceiptText}
              title={category ? 'No expenses in this category' : 'No expenses logged for this month'}
              description="Add rent, electricity bills, staff salaries and other costs to see your real profit."
              action={
                canEdit ? (
                  <Button size="sm" icon={Plus} onClick={() => setDialog({ editing: null })}>
                    Add expense
                  </Button>
                ) : undefined
              }
            />
          )}
        </Card>

        <div className="space-y-5 lg:col-span-2">
          <Card title="Where the money went">
            {s?.byCategory?.length ? (
              <ul className="space-y-3">
                {s.byCategory.map((c) => (
                  <li key={c.category}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="text-slate-700">{categoryLabel(c.category)}</span>
                      <span className="font-medium text-slate-900">{formatCurrency(c.amount)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (c.amount / maxCategory) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">{s ? 'Nothing spent this month yet.' : 'Loading...'}</p>
            )}
          </Card>

          <Card title="Last 6 months" flush>
            <div className="overflow-x-auto">
              <table className="table-base w-full">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="text-right">Revenue</th>
                    <th className="text-right">Expenses</th>
                    <th className="text-right">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {(s?.trend || []).map((t) => (
                    <tr key={t.month} className={t.month === month ? 'bg-primary-soft' : ''}>
                      <td>
                        <button type="button" className="text-left hover:underline" onClick={() => setMonth(t.month)}>
                          {t.label}
                        </button>
                      </td>
                      <td className="tabular text-right">{formatCurrency(t.revenue)}</td>
                      <td className="tabular text-right">{formatCurrency(t.expenses)}</td>
                      <td className="tabular text-right font-medium">
                        <span className={t.profit < 0 ? 'text-danger' : 'text-success'}>{money(t.profit)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Revenue is money received after refunds, the same as on the{' '}
              <Link to="/librarian/dashboard" className="text-primary hover:underline">
                dashboard
              </Link>
              .
            </p>
          </Card>
        </div>
      </div>

      {dialog && (
        <ExpenseDialog
          key={dialog.editing?._id || 'new'}
          open
          editing={dialog.editing}
          month={month}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDialog(null);
            const savedMonth = saved?.date?.slice(0, 7);
            if (savedMonth && savedMonth !== month) setMonth(savedMonth);
            else reload();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        tone="danger"
        title="Delete expense?"
        message={deleting ? `${categoryLabel(deleting.category)} · ${formatCurrency(deleting.amount)} on ${formatDayKey(deleting.date)}` : ''}
        confirmLabel="Delete"
      />
    </>
  );
}
