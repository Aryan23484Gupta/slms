# Shift-wise management

Shift-wise seats, memberships, attendance, change requests, payments and analytics for the web app, the Android app and the API. Endpoint reference: [API.md → Shifts](API.md#shifts--shifts-librarian).

## How it works

- **Shift**: a daily time window in the library's time zone (overnight shifts allowed), with a capacity, a price per month and optionally a subset of seats.
- **Pricing (no separate plans)**: Shift Management is where everything is priced. The owner sets each shift's monthly price and the **membership durations** students can choose (default 1, 3, 6 and 12 months, each with an optional discount %). Enrolling = shift + "how many months" dropdown; price = `round(price × months × (1 − discount/100))`, combined shifts added up. The old *Membership plans* screens are gone from the web and app; existing plan-based memberships keep working, and libraries that have not created a shift yet keep selling their existing plans.
- **Booking**: every membership holds one `SeatReservation` per shift (seat optional). A seat can be used by different students in shifts that do not overlap. Capacity and seats are checked for the whole membership period, and every booking runs under a per-library lock (`locks` collection), so concurrent applications can never double-book a seat or exceed capacity.
- **Enrollment**: when a library has active shifts, students must choose a shift (or several non-overlapping ones if *Allow combined shifts* is on) and may choose a seat. Inactive or full shifts cannot be chosen. The seat is held while the request is pending and confirmed when the librarian approves the payment (cash confirm or UPI/UTR verification); nothing activates before that.
- **Payment**: the UPI amount, QR and UTR check use the shift price. Online (Razorpay) checkout is hidden for shift enrollments; cash and UPI with mandatory UTR remain.
- **Memberships**: librarians can assign/change shift and seat, extend, suspend/resume, renew (keeps the shift unless another is chosen), change plan (keeps the shift) and cancel (releases the seats). Every action is recorded in the membership history and audit log.
- **Shift change requests**: student picks the new shift, optional seat and a reason; librarian approves (seat re-checked, old seat released) or rejects with a reason. One pending request per student; approvals cannot be applied twice.
- **Attendance**: one record per student, shift and day. Re-entry reopens the same record (adds a visit and the time spent), so there are no duplicate check-ins. QR scans resolve the shift running now; with *Enforce shift timings* on, entry outside the shift (plus the grace minutes) is refused.
- **ID card**: shows shift name, timing, seat and expiry; suspended memberships verify as suspended.
- **Backward compatibility**: memberships without shifts are whole-day memberships and behave exactly as before; libraries without shifts see no change. Old fixed-seat reservations are treated as reserved for every shift.

## Migration

None required. New fields have defaults (`shifts: []`, new library settings default to off / on / 15 minutes) and Mongoose creates the new collections and indexes on start (`shifts`, `seatreservations`, `shiftchangerequests`, `locks`, plus new indexes on `attendances` and `studentmemberships`). If `autoIndex` is disabled in production, run `syncIndexes()` once for these models.

## Run

```powershell
cd server; npm install; npm run dev      # API on :5000 (uses server/.env)
cd client; npm install; npm run dev      # web on :5173
cd mobile; npm install; npx expo start --android
```

Tests (use a local or separate database, never the production one):

```powershell
cd server; npm test                      # 98 tests, 20 of them for shifts (local MongoDB, *_test databases)
cd mobile; npm test
```

## Try the workflow

1. Librarian → **Shift Management** → create Morning (06:00-12:00) and Evening (16:00-22:00) with capacity and monthly price; under **Membership durations** pick the month options and discounts; optionally turn on *Allow combined shifts*.
2. Student → **My Membership** → **Choose shift & months** → pick the months, shift and seat → pay by UPI and submit the UTR (or cash).
3. Librarian → **Payment verification** → approve → the membership becomes active with the shift and seat.
4. Student → dashboard shows shift, timing, seat, price and expiry; **ID card** shows the shift.
5. Scan the student's QR at **Entry & Exit** during the shift (outside it, entry is refused when timings are enforced). See **Shift Management → Attendance**.
6. Student → **Request shift change**; librarian → **Shift Management → Change requests** → approve or reject.
7. Librarian → **Memberships → Manage**: change shift/seat, extend, suspend/resume, cancel. **Analytics** shows students, seats, attendance and revenue per shift.

Edge cases covered by `server/tests/shifts.test.js`: same seat in two shifts, double booking in one shift, overlapping combined shifts, full and inactive shifts, concurrent applications for one seat, double approval of a change request, missing or invalid UTR and wrong amount (duplicate UTRs are covered by the existing payment tests), suspended entry, outside-shift entry, re-entry without duplicates, expiry freeing seats, legacy whole-day memberships, other libraries' shifts and student access to librarian endpoints.
