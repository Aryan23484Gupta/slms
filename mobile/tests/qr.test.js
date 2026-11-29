import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { qrPath } from '../src/lib/qr.js';

const PAYLOAD = 'SLMS1.65a1f0c2b3d4e5f601234567.65a1f0c2b3d4e5f601234568.1.0123456789abcdef0123456789abcdef';

describe('offline QR drawing', () => {
  test('includes a 4-module quiet zone and the finder patterns', () => {
    const qr = qrPath(PAYLOAD);
    assert.equal(qr.size, qr.modules + 8);
    assert.ok(qr.modules >= 21 && (qr.modules - 17) % 4 === 0, 'valid QR version size');
    // Top-left finder pattern: a solid 7-module run on the first row, starting inside the quiet zone.
    assert.ok(qr.d.startsWith('M4 4h7v1h-7z'));
  });

  test('same payload, same drawing', () => {
    assert.equal(qrPath(PAYLOAD).d, qrPath(PAYLOAD).d);
    assert.notEqual(qrPath(PAYLOAD).d, qrPath(`${PAYLOAD}x`).d);
  });
});
