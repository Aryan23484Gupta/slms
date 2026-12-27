// The library's money in and out (GET /payments/history): payments, refunds and expenses.
import { capitalize, formatDate, formatDayKey, formatTime, todayKey } from './format.js';

export const EXPENSE_CATEGORIES = [
  { value: 'rent', label: 'Rent' },
  { value: 'electricity', label: 'Electricity' },
  { value: 'salary', label: 'Staff salary' },
  { value: 'internet', label: 'Internet / Wi-Fi' },
  { value: 'maintenance', label: 'Repairs & maintenance' },
  { value: 'other', label: 'Other' },
];
export const categoryLabel = (value) => EXPENSE_CATEGORIES.find((c) => c.value === value)?.label || capitalize(value || 'Expense');

const METHODS = { cash: 'Cash', upi: 'UPI', online: 'Online' };
/** "Cash", "UPI" or "Online"; empty for expenses saved before the method was recorded. */
export const methodLabel = (method) => METHODS[method] || '';

export const FROM_LABELS = { payment: 'Received from', refund: 'Refund to', expense: 'Paid for' };
/** The other side of a transaction: the student, or what the expense was for. */
export const partyName = (tx) => (tx.kind === 'expense' ? categoryLabel(tx.category) : tx.student?.name || 'Deleted student');
/** What the money was for. */
export const purposeLabel = (tx) => (tx.kind === 'expense' ? tx.note || 'Expense' : !tx.purpose || tx.purpose === 'other' ? tx.description || 'Payment' : capitalize(tx.purpose));

// India is always UTC+05:30.
const dayKeyOf = (value) => new Date(new Date(value).getTime() + 330 * 60_000).toISOString().slice(0, 10);
/** The calendar day (YYYY-MM-DD, India) a transaction belongs to. */
export const transactionDay = (tx) => tx.date || dayKeyOf(tx.at);

/** "26 Dec 2026, 9:42 am", or only the day for expenses. */
export const transactionWhen = (tx) => (tx.kind === 'expense' ? formatDayKey(tx.date) : `${formatDate(tx.at)}, ${formatTime(tx.at)}`);

export function dayTitle(key) {
  if (key === todayKey()) return 'Today';
  if (key === todayKey(-1)) return 'Yesterday';
  return formatDayKey(key);
}

export const monthTitle = (ym, month = 'long') => formatDayKey(`${ym}-01`, { month, year: 'numeric' });

export function shiftMonth(ym, by) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Groups a newest-first list into [{ key, data }], one group per day or per month. */
export function groupTransactions(items, by = 'day') {
  const groups = [];
  for (const tx of items) {
    const key = by === 'month' ? transactionDay(tx).slice(0, 7) : transactionDay(tx);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.data.push(tx);
    else groups.push({ key, data: [tx] });
  }
  return groups;
}
