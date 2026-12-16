# SLMS database audit (ACID and consistency)

Date: 16 December 2026. Database: MongoDB, Mongoose 9. Production uses MongoDB Atlas (`mongodb+srv`), which is always a replica set, so multi-document transactions are available there. Tests ran on MongoDB 8.0 both as a one-node replica set and as a standalone server.

## 1. How consistency was handled before the audit

The code was already careful:

- **Atomic single-document updates** with conditions (compare-and-set), for example "change a payment to paid only if it is still pending", "free a seat only if this membership holds it". A race loses cleanly instead of double-applying.
- **Unique indexes** stop duplicates the application cannot see: UTR per library, receipt numbers, ID card tokens, seat numbers, one active seat reservation per seat and time, attendance per student per day, referral codes, emails/mobiles per library.
- **A Lock collection** (`withLock` / `withBookingLock` in `services/shifts.js`) serialises shift seat booking per library, with lock expiry so a crash cannot leave a lock forever.
- **Counters** (`findOneAndUpdate` with `$inc`, upsert) for receipt and member numbers.

Collections and indexes: 17 models, about 79 declared indexes, 40 of them unique (counted from `server/models/*.js`). All are built at startup by `Model.init()`.

## 2. Problems found

| # | Problem | Impact | Fix |
|---|---|---|---|
| D1 | Confirming a payment (`markPaymentPaid`) and activating the pending membership it pays for were two separate writes in `confirmPaymentAndActivate`. If the process crashed, was redeployed or lost the database between them, the student had paid but the membership stayed pending. | Money taken, no service. Needed manual repair. | Both writes now run in **one transaction** (`withTransaction` in `config/db.js`). A new scheduler job `activatePaidPendingMemberships` also repairs any such record from the last 30 days (covers old data and databases without transactions). |
| D2 | Two membership requests sent at the same moment by one student could both pass the "already has a pending request" check. | Two pending memberships, two payments due. | Partial unique index `one_pending_membership_per_student` on `studentMemberships` (`{student: 1}` where `status: 'pending'`). The loser gets 409 `REQUEST_PENDING`. |
| D3 | Writes used the driver default write concern. | A write acknowledged by the primary could be lost on failover. | Connection now uses `w: 'majority'` and `retryWrites: true`. |
| D4 | No pool size setting. | Default pool may be too small or too big for the Render plan. | `MONGODB_MAX_POOL_SIZE` (default 20). |
| D5 | Logged-out tokens had nowhere to be stored. | (Security, see SECURITY_REPORT.md) | New `revokedTokens` collection; a TTL index deletes each entry when the token would have expired anyway, so it does not grow. |

## 3. Where transactions are used, and why only there

Transactions add latency and need a replica set, so they are used only where two documents must change together for the business to stay correct:

| Operation | Documents | Transaction? |
|---|---|---|
| Confirm payment + activate the membership it pays for | Payment, StudentMembership | **Yes** (new) |
| Seat, shift re-booking, notifications, history events after activation | Seat, SeatReservation, Notification, events | No. Done after the commit. They are idempotent or self-correcting (seat sync and the maintenance job re-run them). A failure here does not lose money or the membership. |
| Referral credit on first paid payment | Referral | No. Done after commit, guarded by a unique index on the referred student, so one friend can only ever earn one reward. |
| Receipt number | Counter | No. Taken outside the transaction on purpose so a counter row is never locked by a long transaction. A rolled-back payment can leave a **gap** in receipt numbers; numbers are never reused. |
| Shift seat booking | SeatReservation, Lock | No. Already serialised by the Lock collection plus a unique index. Moving it into transactions would be a larger change with its own risks; left as is. |

`withTransaction(fn)` checks once at startup whether the server supports transactions (`hello` reports a replica set name or `mongos`). If not (a standalone local MongoDB), it runs `fn` without a session so development still works; the guard index and the repair job still protect the data.

## 4. Verified by tests

All on a throwaway test database. Nothing ran against production.

| Test | Result |
|---|---|
| 6 identical membership requests at once → exactly 1 pending membership | Pass |
| 5 concurrent confirmations of one payment → it changes once, has a receipt number, the membership is active and activated once | Pass |
| Forced failure of the activation inside the transaction → payment stays pending (rolled back) | Pass on the replica set; skipped automatically on standalone (no transactions) |
| A paid payment with a pending membership is activated by the maintenance job | Pass |
| Two students booking the same seat at the same instant → one wins | Pass |
| Full server suite on replica set and on standalone | 157/157 both |

## 5. Production database checklist

1. **Backups.** Atlas M0 (free) has no automated backups. Use M10 or higher with continuous backup, or schedule `mongodump` to off-site storage. Test a restore at least once.
2. **Indexes.** The app builds indexes at startup. On a large existing collection, build the new partial index first in a quiet hour. If a student already has two pending memberships, creating the index fails and the server logs it (it does not crash); cancel the extra request and restart. Find them with:
   `db.studentMemberships.aggregate([{ $match: { status: 'pending' } }, { $group: { _id: '$student', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }])`
3. **Database user** with `readWrite` on the app database only; Atlas network access limited to the API host (Render publishes its outbound IPs on paid plans; on the free plan you may need `0.0.0.0/0` plus a strong password).
4. **Connection string** must not be committed; it lives only in the host's environment settings.
5. **Time zone.** All "day" fields are `YYYY-MM-DD` keys in the library time zone (`APP_TIMEZONE`, default Asia/Kolkata), so a server in another zone does not shift days.

No migration script is needed. New fields have defaults; new indexes are created automatically. The audit changed no production data.
