import mongoose from 'mongoose';

const { Schema } = mongoose;

export const EXPENSE_CATEGORIES = ['rent', 'electricity', 'salary', 'internet', 'maintenance', 'other'];
export const EXPENSE_METHODS = ['cash', 'upi'];

/**
 * A running cost of the library (rent, electricity bill, staff salary...), logged by a librarian.
 * `date` is the day the money went out, as a YYYY-MM-DD key in the library's time zone, so a month's
 * expenses are simply the keys between YYYY-MM-01 and YYYY-MM-31. Monthly profit = net revenue - expenses.
 */
const expenseSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amount: { type: Number, required: true, min: 0 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // How it was paid. Missing on expenses added before this was recorded.
    method: { type: String, enum: EXPENSE_METHODS },
    note: { type: String, trim: true, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
expenseSchema.index({ library: 1, date: -1, createdAt: -1 });
expenseSchema.set('toJSON', { versionKey: false });

export const Expense = mongoose.model('Expense', expenseSchema, 'expenses');
