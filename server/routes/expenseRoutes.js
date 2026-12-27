import { Router } from 'express';
import { body, query } from 'express-validator';
import * as expenses from '../controllers/expenseController.js';
import { librarianOnly, libraryOwnerOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { EXPENSE_CATEGORIES, EXPENSE_METHODS } from '../models/index.js';
import { dayKeyBody, idParam, optionalText } from '../validators/common.js';

const router = Router();
router.use(...librarianOnly);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthQuery = query('month').optional({ values: 'falsy' }).matches(MONTH).withMessage('month must be YYYY-MM');
const categoryRule = (required) => {
  const chain = body('category');
  if (!required) chain.optional();
  return chain.isIn(EXPENSE_CATEGORIES).withMessage(`Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`);
};
const amountRule = (required) => {
  const chain = body('amount');
  if (!required) chain.optional();
  return chain.isFloat({ min: 1, max: 10000000 }).withMessage('Enter an amount between 1 and 1,00,00,000').toFloat();
};
// A real calendar day (rejects 2026-02-31), not too far in the past or future.
const realDay = (value) => {
  if (!value) return true;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && value >= '2000-01-01' && value <= '2099-12-31';
};
const methodRule = body('method').optional().isIn(EXPENSE_METHODS).withMessage('Payment method must be cash or UPI');
const dateRule = dayKeyBody('date').custom(realDay).withMessage('Enter a valid date');

router.get('/', validate([monthQuery, query('category').optional({ values: 'falsy' }).isIn(EXPENSE_CATEGORIES).withMessage('Unknown category')]), expenses.list);
router.get('/summary', validate([monthQuery, query('months').optional().isInt({ min: 1, max: 12 }).withMessage('months must be 1-12')]), expenses.summary);
// Only the library's owner may add, edit or delete expenses; other librarians can view them.
const ownerOnly = libraryOwnerOnly('Only the library owner can add or change expenses');
router.post('/', ownerOnly, validate([categoryRule(true), amountRule(true), dateRule, methodRule, optionalText('note', 'Note', 300)]), expenses.create);
router.put('/:id', ownerOnly, validate([idParam(), categoryRule(false), amountRule(false), dateRule, methodRule, optionalText('note', 'Note', 300)]), expenses.update);
router.delete('/:id', ownerOnly, validate([idParam()]), expenses.remove);

export default router;
