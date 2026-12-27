import { Expense, EXPENSE_CATEGORIES, Payment, REVENUE_STATUSES, User } from '../models/index.js';
import { searchRegex, toObjectId } from '../utils/http.js';
import { addDaysKey, addMonthsKey, startOfDay } from '../utils/dates.js';

const round2 = (n) => Math.round((n || 0) * 100) / 100;

/**
 * The library's money in and out as one list, newest first (the app's History tab):
 *  - payment: money received from a student (direction "in", dated when it was paid)
 *  - refund:  money given back to a student (direction "out", dated when it was refunded)
 *  - expense: rent, electricity, salaries... (direction "out"; it has a day but no time)
 *
 * Give `month` (YYYY-MM) for one month, or `student` / `category` for one account's whole history.
 * `direction` and `method` narrow the list only; the totals always cover everything in and out.
 */
export async function listTransactions({ library, month, student, category, direction, method, search, skip = 0, limit = 30 }) {
  const tz = library.timezone;
  const first = month ? `${month}-01` : null;
  const next = month ? addMonthsKey(first, 1) : null;
  const range = month ? { $gte: startOfDay(first, tz), $lt: startOfDay(next, tz) } : null;
  const term = String(search || '').trim();

  const paymentMatch = { library: library._id, status: { $in: REVENUE_STATUSES }, amount: { $gt: 0 } };
  const expenseMatch = { library: library._id };
  const and = [];
  if (range) {
    and.push({ $or: [{ paidAt: range }, { 'refunds.refundedAt': range }] });
    expenseMatch.date = { $gte: first, $lte: addDaysKey(next, -1) };
  }
  if (student) paymentMatch.student = toObjectId(student);
  if (category) expenseMatch.category = category;
  if (term) {
    const rx = searchRegex(term);
    const students = await User.find({ library: library._id, role: 'student', name: rx }).distinct('_id');
    and.push({ $or: [{ receiptNo: rx }, { reference: rx }, { utr: searchRegex(term.replace(/[\s-]/g, '') || term) }, { student: { $in: students } }] });
    expenseMatch.$or = [{ note: rx }, { category: { $in: EXPENSE_CATEGORIES.filter((c) => rx.test(c)) } }];
  }
  if (and.length) paymentMatch.$and = and;

  const payments = [
    { $match: paymentMatch },
    {
      $project: {
        student: 1,
        purpose: 1,
        description: 1,
        receiptNo: 1,
        utr: 1,
        entry: {
          $concatArrays: [
            [{ kind: 'payment', direction: 'in', amount: '$amount', method: '$method', at: { $ifNull: ['$paidAt', '$createdAt'] } }],
            {
              $map: {
                input: { $range: [0, { $size: { $ifNull: ['$refunds', []] } }] },
                as: 'i',
                in: {
                  $let: {
                    vars: { r: { $arrayElemAt: ['$refunds', '$$i'] } },
                    in: { kind: 'refund', direction: 'out', refundIndex: '$$i', amount: '$$r.amount', method: { $ifNull: ['$$r.method', '$method'] }, at: '$$r.refundedAt' },
                  },
                },
              },
            },
          ],
        },
      },
    },
    { $unwind: '$entry' },
    { $replaceWith: { $mergeObjects: [{ ref: '$_id', student: '$student', purpose: '$purpose', description: '$description', receiptNo: '$receiptNo', utr: '$utr' }, '$entry'] } },
    // A payment can be received in one month and refunded in another.
    ...(range ? [{ $match: { at: range } }] : []),
  ];
  const expenses = [
    { $match: expenseMatch },
    {
      $project: {
        _id: 0,
        ref: '$_id',
        kind: { $literal: 'expense' },
        direction: { $literal: 'out' },
        amount: 1,
        method: 1,
        category: 1,
        note: 1,
        date: 1,
        at: { $dateFromString: { dateString: { $concat: ['$date', 'T12:00:00'] }, timezone: tz } },
      },
    },
  ];

  const narrow = { ...(direction ? { direction } : {}), ...(method ? { method } : {}) };
  const facet = {
    $facet: {
      items: [{ $match: narrow }, { $sort: { at: -1, ref: -1, kind: -1, refundIndex: -1 } }, { $skip: skip }, { $limit: limit }],
      count: [{ $match: narrow }, { $count: 'n' }],
      months: [
        { $group: { _id: { month: { $dateToString: { format: '%Y-%m', date: '$at', timezone: tz } }, direction: '$direction' }, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      ],
    },
  };
  // One student has no expenses, and an expense category has no student payments.
  const [out] = category
    ? await Expense.aggregate([...expenses, facet])
    : await Payment.aggregate([...payments, ...(student ? [] : [{ $unionWith: { coll: Expense.collection.name, pipeline: expenses } }]), facet]);

  const byMonth = new Map();
  for (const row of out.months) {
    const entry = byMonth.get(row._id.month) || { month: row._id.month, received: 0, paidOut: 0, count: 0 };
    entry[row._id.direction === 'in' ? 'received' : 'paidOut'] = round2(row.amount);
    entry.count += row.count;
    byMonth.set(entry.month, entry);
  }
  const months = [...byMonth.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
  const sum = (key) => round2(months.reduce((total, x) => total + x[key], 0));

  const items = await User.populate(out.items, { path: 'student', select: 'name memberNo mobile avatar', options: { lean: true } });
  return {
    items: items.map((x) => ({ ...x, _id: `${x.kind}-${x.ref}${x.kind === 'refund' ? `-${x.refundIndex}` : ''}` })),
    total: out.count[0]?.n || 0,
    summary: { received: sum('received'), paidOut: sum('paidOut'), count: months.reduce((total, x) => total + x.count, 0) },
    months,
  };
}
