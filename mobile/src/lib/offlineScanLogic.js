/**
 * Pure helpers for QR scans made while the phone has no internet (no React Native imports, so they
 * can be unit-tested with node). Storage and sending live in lib/offlineScans.js.
 */

/** Same id rules as the server: 8-64 letters, digits, "_" or "-". */
export function newScanId(now = Date.now(), random = Math.random) {
  return `${now.toString(36)}_${random().toString(36).slice(2, 10).padEnd(8, '0')}${random().toString(36).slice(2, 6)}`;
}

/**
 * What a scanned code is, without asking the server: a student's entry QR
 * ("SLMS1.<studentId>.<libraryId>.<version>.<signature>"), an ID card (".../verify/<token>" or the bare
 * token), or something else. The signature can only be checked by the server, when the scan is sent.
 */
export function readScanCode(text) {
  const value = String(text || '').trim();
  const parts = value.split('.');
  if (parts.length === 5 && parts[0] === 'SLMS1' && /^[a-f\d]{24}$/i.test(parts[1]) && /^[a-f\d]{24}$/i.test(parts[2])) {
    return { kind: 'student-qr', studentId: parts[1], libraryId: parts[2] };
  }
  if (/^[A-Za-z0-9_-]{32}$/.test(value) || /\/verify\/[A-Za-z0-9_-]{32}(?:[/?#]|$)/.test(value)) return { kind: 'id-card' };
  return { kind: 'unknown' };
}

/**
 * Decides what an offline scan will most likely do, so the desk sees "Check-in saved" or "Check-out saved".
 * `roster` is the saved student list ({ libraryId, students: [{ _id, name, inside }] }); `pending` are the
 * scans already waiting on this phone (they change who is inside). The server decides for real on sync.
 * Returns { error } for codes that can never work here, or { student, action, duplicate }.
 */
export function planOfflineScan({ qrData, mode = 'auto', roster, pending = [], now = Date.now(), cooldownMs = 60_000 }) {
  const code = readScanCode(qrData);
  if (code.kind === 'unknown') return { error: 'INVALID_QR' };
  if (code.kind === 'id-card') return { action: mode === 'auto' ? null : mode, student: null };
  if (roster?.libraryId && String(roster.libraryId) !== code.libraryId) return { error: 'WRONG_LIBRARY' };
  const student = roster?.students?.find((s) => String(s._id) === code.studentId) || null;
  if (roster?.students && !student) return { error: 'STUDENT_NOT_FOUND' };

  const mine = pending.filter((p) => p.studentId === code.studentId);
  let inside = Boolean(student?.inside);
  for (const p of mine) {
    if (p.expected === 'check-in') inside = true;
    else if (p.expected === 'check-out') inside = false;
  }
  const last = mine[mine.length - 1];
  if (mode === 'auto' && last && now - new Date(last.scannedAt).getTime() < cooldownMs) {
    return { duplicate: true, student, action: last.expected };
  }
  const action = mode === 'auto' ? (inside ? 'check-out' : 'check-in') : mode;
  return { student, action };
}

/**
 * Applies the server's answer to a sync: scans it recorded or refused leave the queue (refused ones are
 * kept as problems to show the librarian); scans it asked to retry stay.
 */
export function applySyncResults(pending, results) {
  const byId = new Map(results.map((r) => [r.id, r]));
  const keep = [];
  const problems = [];
  let recorded = 0;
  for (const scan of pending) {
    const r = byId.get(scan.id);
    if (!r || r.retry) {
      keep.push(scan);
      continue;
    }
    if (r.ok) recorded += 1;
    else problems.push({ id: scan.id, scannedAt: scan.scannedAt, name: r.student?.name || scan.name || null, code: r.code || null, message: r.message || "Couldn't record this scan" });
  }
  return { pending: keep, problems, recorded };
}
