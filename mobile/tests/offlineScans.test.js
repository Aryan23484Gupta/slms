import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { applySyncResults, newScanId, planOfflineScan, readScanCode } from '../src/lib/offlineScanLogic.js';

const LIB = 'a'.repeat(24);
const S1 = 'b'.repeat(24);
const S2 = 'c'.repeat(24);
const qr = (student, lib = LIB) => `SLMS1.${student}.${lib}.1.signaturesignaturesignature1234`;
const roster = { libraryId: LIB, students: [{ _id: S1, name: 'Asha', inside: false }, { _id: S2, name: 'Ravi', inside: true }] };

describe('offline scans', () => {
  test('ids match the server rule', () => {
    for (let i = 0; i < 50; i += 1) assert.match(newScanId(), /^[A-Za-z0-9_-]{8,64}$/);
    assert.notEqual(newScanId(), newScanId());
  });

  test('reads codes without the server', () => {
    assert.deepEqual(readScanCode(qr(S1)), { kind: 'student-qr', studentId: S1, libraryId: LIB });
    assert.equal(readScanCode('https://x.test/verify/' + 'A'.repeat(32)).kind, 'id-card');
    assert.equal(readScanCode('A'.repeat(32)).kind, 'id-card');
    assert.equal(readScanCode('hello').kind, 'unknown');
    assert.equal(readScanCode('').kind, 'unknown');
  });

  test('predicts check-in or check-out from the roster and waiting scans', () => {
    assert.deepEqual(planOfflineScan({ qrData: qr(S1), roster }), { student: roster.students[0], action: 'check-in' });
    assert.equal(planOfflineScan({ qrData: qr(S2), roster }).action, 'check-out');
    const now = Date.now();
    const pending = [{ studentId: S1, expected: 'check-in', scannedAt: new Date(now - 10 * 60_000).toISOString() }];
    assert.equal(planOfflineScan({ qrData: qr(S1), roster, pending, now }).action, 'check-out');
    assert.equal(planOfflineScan({ qrData: qr(S1), roster, pending, now, mode: 'check-in' }).action, 'check-in');
  });

  test('a second scan within the cooldown is a duplicate', () => {
    const now = Date.now();
    const pending = [{ studentId: S1, expected: 'check-in', scannedAt: new Date(now - 5_000).toISOString() }];
    assert.equal(planOfflineScan({ qrData: qr(S1), roster, pending, now }).duplicate, true);
  });

  test('refuses codes that can never work here', () => {
    assert.equal(planOfflineScan({ qrData: 'hello', roster }).error, 'INVALID_QR');
    assert.equal(planOfflineScan({ qrData: qr(S1, 'd'.repeat(24)), roster }).error, 'WRONG_LIBRARY');
    assert.equal(planOfflineScan({ qrData: qr('e'.repeat(24)), roster }).error, 'STUDENT_NOT_FOUND');
    // Without a saved roster the scan is still kept; the server decides later.
    assert.deepEqual(planOfflineScan({ qrData: qr(S1), roster: null }), { student: null, action: 'check-in' });
    assert.deepEqual(planOfflineScan({ qrData: 'A'.repeat(32), roster }), { student: null, action: null });
  });

  test('applies the sync answer', () => {
    const pending = [{ id: 'one', scannedAt: 't1', name: 'Asha' }, { id: 'two', scannedAt: 't2' }, { id: 'three', scannedAt: 't3' }, { id: 'four', scannedAt: 't4' }];
    const out = applySyncResults(pending, [
      { id: 'one', ok: true },
      { id: 'two', ok: false, code: 'MEMBERSHIP_INACTIVE', message: 'No membership', student: { name: 'Ravi' } },
      { id: 'three', ok: false, retry: true },
    ]);
    assert.equal(out.recorded, 1);
    assert.deepEqual(out.pending.map((p) => p.id), ['three', 'four']);
    assert.deepEqual(out.problems, [{ id: 'two', scannedAt: 't2', name: 'Ravi', code: 'MEMBERSHIP_INACTIVE', message: 'No membership' }]);
  });
});
