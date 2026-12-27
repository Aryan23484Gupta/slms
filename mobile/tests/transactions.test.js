import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dayTitle, groupTransactions, partyName, purposeLabel, shiftMonth, transactionDay, transactionWhen } from '../src/lib/transactions.js';
import { appRouteFor } from '../src/lib/links.js';
import { todayKey } from '../src/lib/format.js';

const payment = { kind: 'payment', direction: 'in', at: '2026-12-25T20:00:00Z', purpose: 'renewal', student: { name: 'Aryan Gupta' } };
const expense = { kind: 'expense', direction: 'out', at: '2026-12-25T06:30:00Z', date: '2026-12-25', category: 'internet', note: 'December bill' };

describe('transaction history', () => {
  test('days follow India time, and expenses keep their own day', () => {
    assert.equal(transactionDay(payment), '2026-12-26', '1:30 am on the 26th in India');
    assert.equal(transactionDay(expense), '2026-12-25');
    assert.match(transactionWhen(payment), /26 Dec 2026, 1:30/);
    assert.equal(transactionWhen(expense).includes(':'), false, 'no made-up time');
    assert.equal(dayTitle(todayKey()), 'Today');
    assert.equal(dayTitle(todayKey(-1)), 'Yesterday');
  });

  test('groups by day or by month in list order', () => {
    const older = { ...payment, at: '2026-11-30T10:00:00Z' };
    assert.deepEqual(groupTransactions([payment, expense, older]).map((g) => [g.key, g.data.length]), [['2026-12-26', 1], ['2026-12-25', 1], ['2026-11-30', 1]]);
    assert.deepEqual(groupTransactions([payment, expense, older], 'month').map((g) => [g.key, g.data.length]), [['2026-12', 2], ['2026-11', 1]]);
    assert.deepEqual(groupTransactions([]), []);
  });

  test('labels', () => {
    assert.equal(partyName(payment), 'Aryan Gupta');
    assert.equal(partyName({ kind: 'refund' }), 'Deleted student');
    assert.equal(partyName(expense), 'Internet / Wi-Fi');
    assert.equal(purposeLabel(payment), 'Renewal');
    assert.equal(purposeLabel({ kind: 'payment', purpose: 'other', description: 'Shift change' }), 'Shift change');
    assert.equal(purposeLabel(expense), 'December bill');
  });

  test('month arrows cross the year', () => {
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
  });

  test('attendance notifications open the Inside screen, which is no longer a tab', () => {
    assert.equal(appRouteFor('/librarian/attendance', 'librarian'), '/librarian/inside-now');
  });
});
