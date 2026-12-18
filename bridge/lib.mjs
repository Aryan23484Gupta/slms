/** Pure helpers for the bridge (tested in tests/bridge.test.mjs). */

const pad = (n) => String(n).padStart(2, '0');

/**
 * node-zklib builds recordTime with the PC's local clock fields, which are the device's wall-clock
 * time. Send them back as "YYYY-MM-DD HH:MM:SS" (no timezone): SLMS reads it in the library's timezone.
 */
export function deviceLocalText(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Punches newer than the last uploaded one (state survives restarts), oldest first, in batches. */
export function pendingPunches(records, lastUploaded) {
  const out = [];
  for (const r of records || []) {
    const time = deviceLocalText(r.recordTime);
    const userId = String(r.deviceUserId ?? '').trim();
    if (!time || !/^\d{1,9}$/.test(userId)) continue;
    if (lastUploaded && time <= lastUploaded) continue;
    out.push({ userId, time, verifyType: 'fingerprint' });
  }
  out.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return out;
}

export function batches(list, size = 500) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
