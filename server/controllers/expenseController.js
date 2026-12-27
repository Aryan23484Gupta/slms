import { Expense, EXPENSE_CATEGORIES, Payment, REVENUE_STATUSES } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { addDaysKey, addMonthsKey, dateKey, startOfDay } from '../utils/dates.js';
import { audit } from '../services/audit.js';

const round2 = (n) => Math.round((n || 0) * 100) / 100;
const NET = { $subtract: ['$amount', { $ifNull: ['$refundedAmount', 0] }] };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthLabel = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** First and last day keys of a YYYY-MM month. */
function monthBounds(ym) {
  const first = `${ym}-01`;
  return { first, last: addDaysKey(addMonthsKey(first, 1), -1) };
}

/** Same rule as requireLibraryOwner: libraries without a recorded owner let any of their librarians edit. */
const canEdit = (req) => !req.library.owner || String(req.library.owner) === String(req.user._id);

const currentMonth = (library) => dateKey(new Date(), library.timezone).slice(0, 7);
const monthOf = (value, library) => (MONTH.test(String(value || '')) ? String(value) : currentMonth(library));

function pickFields(body) {
  const out = {};
  if (body.category !== undefined) out.category = body.category;
  if (body.amount !== undefined) out.amount = round2(body.amount);
  if (body.date !== undefined) out.date = body.date;
  if (body.method !== undefined) out.method = body.method;
  if (body.note !== undefined) out.note = body.note || undefined;
  return out;
}

// ---------------------------------------------------------------- list / add / edit / delete

/** GET /expenses?month=YYYY-MM&category= - one month's expenses, newest first, with the month's total. */
export async function list(req, res) {
  const month = monthOf(req.query.month, req.library);
  const { first, last } = monthBounds(month);
  const filter = { library: req.libraryId, date: { $gte: first, $lte: last } };
  if (EXPENSE_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  const [items, total, sums] = await Promise.all([
    Expense.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(limit).populate('createdBy', 'name').lean(),
    Expense.countDocuments(filter),
    Expense.aggregate([{ $match: filter }, { $group: { _id: null, amount: { $sum: '$amount' } } }]),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { month, totals: { amount: round2(sums[0]?.amount), count: total }, canEdit: canEdit(req) });
}

export async function create(req, res) {
  const expense = await Expense.create({
    ...pickFields(req.body),
    date: req.body.date || dateKey(new Date(), req.library.timezone),
    library: req.libraryId,
    createdBy: req.user._id,
  });
  await audit(req, 'expense.create', { entityType: 'Expense', entityId: expense._id, details: { category: expense.category, amount: expense.amount, date: expense.date } });
  return sendSuccess(res, expense, 'Expense added', 201);
}

export async function update(req, res) {
  const expense = await Expense.findOne({ _id: req.params.id, library: req.libraryId });
  if (!expense) throw ApiError.notFound('Expense not found');
  const before = { category: expense.category, amount: expense.amount, date: expense.date };
  expense.set({ ...pickFields(req.body), updatedBy: req.user._id });
  if (req.body.note === '' || req.body.note === null) expense.note = undefined;
  await expense.save();
  await audit(req, 'expense.update', { entityType: 'Expense', entityId: expense._id, details: { before, after: { category: expense.category, amount: expense.amount, date: expense.date } } });
  return sendSuccess(res, expense, 'Expense updated');
}

export async function remove(req, res) {
  const expense = await Expense.findOneAndDelete({ _id: req.params.id, library: req.libraryId });
  if (!expense) throw ApiError.notFound('Expense not found');
  await audit(req, 'expense.delete', { entityType: 'Expense', entityId: expense._id, details: { category: expense.category, amount: expense.amount, date: expense.date } });
  return sendSuccess(res, { _id: expense._id }, 'Expense deleted');
}

// ---------------------------------------------------------------- profit

/**
 * GET /expenses/summary?month=YYYY-MM&months=6
 * Revenue (net of refunds, same rule as the dashboard), expenses and profit for the month, its
 * expenses by category, and the same three numbers for the `months` months ending with it.
 */
export async function summary(req, res) {
  const library = req.library;
  const tz = library.timezone;
  const month = monthOf(req.query.month, library);
  const count = Math.min(12, Math.max(1, Number.parseInt(req.query.months, 10) || 6));
  const firstMonth = addMonthsKey(`${month}-01`, -(count - 1)).slice(0, 7);
  const months = Array.from({ length: count }, (_, i) => addMonthsKey(`${firstMonth}-01`, i).slice(0, 7));
  const { first: rangeFirst } = monthBounds(firstMonth);
  const { last: rangeLast } = monthBounds(month);
  const { first: monthFirst } = monthBounds(month);

  const [revenueRows, expenseRows, categoryRows] = await Promise.all([
    Payment.aggregate([
      {
        $match: {
          library: req.libraryId,
          status: { $in: REVENUE_STATUSES },
          paidAt: { $gte: startOfDay(rangeFirst, tz), $lt: startOfDay(addDaysKey(rangeLast, 1), tz) },
        },
      },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt', timezone: tz } }, net: { $sum: NET }, count: { $sum: 1 } } },
    ]),
    Expense.aggregate([
      { $match: { library: req.libraryId, date: { $gte: rangeFirst, $lte: rangeLast } } },
      { $group: { _id: { $substrBytes: ['$date', 0, 7] }, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Expense.aggregate([
      { $match: { library: req.libraryId, date: { $gte: monthFirst, $lte: rangeLast } } },
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);

  const revenueBy = new Map(revenueRows.map((r) => [r._id, r]));
  const expenseBy = new Map(expenseRows.map((r) => [r._id, r]));
  const trend = months.map((m) => {
    const revenue = round2(revenueBy.get(m)?.net);
    const expenses = round2(expenseBy.get(m)?.amount);
    return { month: m, label: monthLabel(m), revenue, expenses, profit: round2(revenue - expenses), payments: revenueBy.get(m)?.count || 0, expenseCount: expenseBy.get(m)?.count || 0 };
  });
  const current = trend[trend.length - 1];
  const byCat = new Map(categoryRows.map((r) => [r._id, r]));
  const byCategory = EXPENSE_CATEGORIES.map((category) => ({ category, amount: round2(byCat.get(category)?.amount), count: byCat.get(category)?.count || 0 })).filter((c) => c.count > 0);

  return sendSuccess(res, {
    month,
    label: monthLabel(month),
    isCurrentMonth: month === currentMonth(library),
    revenue: current.revenue,
    expenses: current.expenses,
    profit: current.profit,
    margin: current.revenue > 0 ? Math.round((current.profit / current.revenue) * 1000) / 10 : null,
    byCategory,
    trend,
    categories: EXPENSE_CATEGORIES,
    canEdit: canEdit(req),
  });
}
