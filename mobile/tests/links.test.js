import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appRouteFor, createScanGate, tokenFromResetLink } from '../src/lib/links.js';

describe('notification links open the right screen', () => {
  test('student links', () => {
    assert.equal(appRouteFor('/student/membership', 'student'), '/student/membership');
    assert.equal(appRouteFor('/student/dashboard', 'student'), '/student');
    assert.equal(appRouteFor('/student/payments?x=1', 'student'), '/student/payments');
    assert.equal(appRouteFor('/student/announcements', 'student'), '/student/announcements');
    assert.equal(appRouteFor('/librarian/payments', 'student'), null);
  });

  test('librarian links', () => {
    assert.equal(appRouteFor('/librarian/memberships?tab=requests', 'librarian'), '/librarian/requests');
    assert.equal(appRouteFor('/librarian/payments/verification', 'librarian'), '/librarian/verification');
    assert.equal(appRouteFor('/librarian/students/0123456789abcdef01234567', 'librarian'), '/librarian/student/0123456789abcdef01234567');
    assert.equal(appRouteFor('/librarian/memberships?tab=expiring', 'librarian'), '/librarian/memberships?status=expiring');
    assert.equal(appRouteFor('/librarian/memberships', 'librarian'), '/librarian/memberships');
    assert.equal(appRouteFor('/librarian/reports', 'librarian'), '/librarian/reports');
    assert.equal(appRouteFor('/librarian/seats', 'librarian'), '/librarian/seats');
    assert.equal(appRouteFor('/librarian/unknown', 'librarian'), null);
    assert.equal(appRouteFor(null, 'librarian'), null);
  });
});

describe('admin links and password reset links', () => {
  test('admin links', () => {
    assert.equal(appRouteFor('/admin/libraries', 'admin'), '/admin');
    assert.equal(appRouteFor('/admin/libraries', 'librarian'), null);
  });

  test('reset token from a pasted link or a bare token', () => {
    const token = 'a'.repeat(64);
    assert.equal(tokenFromResetLink(`https://library.example.com/reset-password?token=${token}`), token);
    assert.equal(tokenFromResetLink(`  ${token}  `), token);
    assert.equal(tokenFromResetLink('https://library.example.com/reset-password'), '');
    assert.equal(tokenFromResetLink('hello'), '');
  });
});

describe('scanner duplicate guard', () => {
  test('ignores the same code for 5 seconds, accepts other codes', () => {
    let now = 0;
    const gate = createScanGate(5000, () => now);
    assert.equal(gate('A'), true);
    now = 2000;
    assert.equal(gate('A'), false);
    assert.equal(gate('B'), true);
    now = 3000;
    assert.equal(gate('A'), true, 'A is accepted again after another code');
    now = 9000;
    assert.equal(gate('A'), true);
  });
});
