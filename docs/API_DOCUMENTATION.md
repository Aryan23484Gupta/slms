# SLMS REST API documentation

This is the current API reference (December 2026 production audit). It supersedes `API.md`, which is kept for history. Changes made in the audit are listed in the last section.

Base URL: `/api` (development: `http://localhost:5000/api`). All request and response bodies are JSON unless noted.

For the complete 97-route inventory, including method, purpose, authentication and client usage, see [API_INVENTORY.md](API_INVENTORY.md).

## Conventions

- **Auth:** `Authorization: Bearer <JWT>` from a login/signup response. Tokens (HS256, 7 days by default) carry the user id, role, library, a `tokenVersion` and a unique id (`jti`). The server reloads the user on every request, so deactivation, password changes and "log out everywhere" take effect immediately, and a token that was logged out is refused (401) even before it expires.
- **Success:** `{ "success": true, "message": "...", "data": ... }`. Lists add `"pagination": { page, limit, total, totalPages }` (query `page`, `limit` ≤ 100).
- **Errors:** `{ "success": false, "message": "...", "code"?: "MACHINE_CODE", "errors"?: [{ "field", "message" }] }` with status 400 (bad request), 401 (not signed in / session invalid), 403 (role or rule violation), 404 (not found *or not in your library*), 409 (conflict / duplicate), 413, 422 (validation), 429 (rate limit), 500.
- **Exports:** endpoints marked *export* accept `?format=pdf` or `?format=xlsx` and return a file (`Content-Disposition: attachment`).
- **Dates:** `from`/`to` are `YYYY-MM-DD` calendar days in the library time zone.
- **Isolation:** librarian and student endpoints are always scoped to the library on the caller's account; IDs from other libraries return 404.

Roles: **Public**, **Admin**, **Librarian** (`L`), **Student** (`S`).

## Authentication — `/auth`

| Method | Path | Role | Body / notes |
|---|---|---|---|
| POST | `/auth/librarian/signup` | Public | **multipart/form-data**: `name, email, mobile, password, confirmPassword, libraryName, libraryDescription?, libraryAddress, stateId, cityId, pincode, libraryContact, logo? (image)`. Creates the library (status `pending`, unique `libraryId` + `code`) and the librarian. Returns `{ token, user, library }`. Rate limited. |
| POST | `/auth/librarian/login` | Public | `{ identifier (email or mobile), password }` → `{ token, user, library }`. Failed attempts are rate limited per IP, and per account: after `RATE_LIMIT_ACCOUNT_LOGIN_MAX` (default 10) failed tries in 15 minutes the account answers 429 `ACCOUNT_LOCKED` until the window ends. |
| POST | `/auth/student/signup` | Public | **multipart**: `libraryId, name, email, mobile, studentId?, college?, referralCode?, password, confirmPassword, photo?`. Library must be approved, active and accept online registration. Accounts are per library. `referralCode` (a friend's refer & earn code) is checked before the account is made: 400 `BAD_REFERRAL_CODE` if no student of this library has it; ignored while the library has refer & earn off. |
| POST | `/auth/student/login` | Public | `{ libraryId, identifier, password }` |
| POST | `/auth/admin/login` | Public | `{ identifier (email), password }` |
| POST | `/auth/logout` | Any | `{ allDevices?: boolean, pushToken?: string }` — the token used for the call is revoked at once (later calls with it get 401); `allDevices: true` revokes every token for the account (and unlinks all phones); `pushToken` unlinks this phone from push notifications |
| POST | `/auth/forgot-password` | Public | `{ role: librarian\|student\|admin, email, libraryId (students) }`. Always returns the same message (no account enumeration); emails a 30-minute single-use link. |
| POST | `/auth/reset-password` | Public | `{ token, password, confirmPassword }` — signs out all devices |
| GET | `/auth/me` | Any | `{ user, library }` |
| PUT | `/auth/me` | Any | `{ name?, email?, mobile?, college?, studentId?, notificationPrefs?: { email, sms, push } }` |
| PUT | `/auth/me/avatar` | Any | multipart `avatar` (JPG/JPEG/PNG/WEBP ≤ 2 MB). Own photo only; stored in Supabase Storage `profiles/students/` or `profiles/librarians/`, old photo deleted. Returns `{ user }` |
| DELETE | `/auth/me/avatar` | Any | Removes the signed-in user's photo (apps show initials). Returns `{ user }` |
| PUT | `/auth/change-password` | Any | `{ currentPassword, newPassword, confirmPassword }` → new `token` (other sessions revoked) |
| POST | `/auth/push-token` | Any | Mobile app: `{ token: "ExponentPushToken[...]", platform?: android\|ios }` links this phone to the account for push notifications (a phone belongs to one account at a time; up to 5 phones per account) → `{ pushEnabled }` |
| DELETE | `/auth/push-token` | Any | `{ token }` — unlink a phone |

Passwords: 8–72 characters with at least one letter and one number. Mobile numbers: Indian 10-digit (`+91`/`0` prefixes accepted).

## Locations — `/locations` (Public)

| Method | Path | Notes |
|---|---|---|
| GET | `/locations/countries` | `[{ _id, code, name, phoneCode }]` |
| GET | `/locations/states?country=IN` | All 36 states/UTs: `[{ _id, name, code, type, aliases }]` |
| GET | `/locations/cities/:stateId?search=` | Districts of the state: `[{ _id, name, type }]` |

Location endpoints return 422 for a malformed state ID, 404 when a valid-format state ID is not present, and 503 with `LOCATION_DATA_UNAVAILABLE` while MongoDB is disconnected. The JSON dataset is loaded by `npm run seed` into MongoDB; both clients use these same endpoints and database IDs.

## Libraries — `/libraries`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/libraries` | Public | Approved + active only. Query: `stateId, cityId, search (name / code / Library ID), pincode (prefix), minSeats, facilities (comma list, all required), planDuration (days), maxPrice, sort (name \| seats \| price \| newest; prefix - for descending — default: most free seats first), page, limit (default 12, max 48)`. Card fields include `seatSummary`, `planSummary`, `schedule`, `isOpenNow`. |
| GET | `/libraries/:idOrCode` | Public | Details + purchasable `plans` (with `benefits`) + `payments { cash, upi, online }` + `isOpenNow`. Owners/admin can preview unapproved libraries. |
| GET | `/libraries/:idOrCode/seats` | Public | `{ summary, seats: [{ number, floor, room, status }] }` — never personal data |
| GET | `/libraries/mine` | L | Full library including settings and status |
| PUT | `/libraries/:id` | L (**owner only**) | Any of `name, description, address, stateId, cityId, pincode, contactNumber, email, facilities[], rules[], is24x7, schedule[7 × {day, isOpen, open, close}], notifyStudents, settings{ defaultSeatType, autoAllocateSeat, requireSeatForEntry, requireActiveMembership, restrictToOpeningHours, allowStudentSignup, gracePeriodDays, maxSessionHours, expiryReminderDays, membershipPolicy, entryRules, notifyEmail, notifySms, planChangePolicy (prorated\|full_price) }, paymentSettings{ acceptCash, acceptUpi, acceptOnline, upiId (validated `name@bank`), upiPayeeName, requireUpiScreenshot, upiInstructions }`. The public library endpoints expose only which methods are enabled (`payments { cash, upi, online }`), never the UPI ID. A rejected library is resubmitted (back to `pending`) on save. |
| PUT | `/libraries/mine/logo` | L (owner) | multipart `logo` (JPG/JPEG/PNG/WEBP ≤ 2 MB), stored in Supabase Storage `libraries/logos/`, old logo deleted. Returns `{ logo }` |
| DELETE | `/libraries/mine/logo` | L (owner) | Removes the logo. Returns `{ logo: null }` |
| POST | `/libraries/mine/images` | L (owner) | multipart `images` (up to 6 per request, 8 total) |
| DELETE | `/libraries/mine/images` | L (owner) | `{ url }` |
| POST | `/libraries` | Admin | Same multipart fields as librarian signup; creates an **approved** library + librarian (onboarding) |

## Admin — `/admin` (Admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/stats` | Libraries by status, student and librarian counts |
| GET | `/admin/libraries?status=&search=&page=` | Review queue with owner details |
| GET | `/admin/libraries/:id` | Full details + counts |
| PATCH | `/admin/libraries/:id/status` | `{ status: approved\|rejected\|suspended, reason }` (reason required unless approving). Notifies the librarian; audited. |

## Students — `/students` (Librarian)

| Method | Path | Notes |
|---|---|---|
| GET | `/students` | Query: `search` (name/email/mobile/student ID/member no.), `status` (active\|inactive), `membership` (none\|pending\|upcoming\|active\|expired\|cancelled\|expiring\|inactive), `enrollment` (active (default)\|removed\|all), `sort` (name, memberNo, joined, expiry; prefix `-` for descending). Each row includes `presence` if inside. *export* |
| GET | `/students/search?q=` | Quick lookup (15 results) with `isPresent` |
| POST | `/students` | `{ name, email, mobile, studentId?, college?, notes?, password? }` — without `password` a temporary password is returned once. Optional plan in the same call: `planId, startDate, amount, paymentMethod (cash\|upi), paymentStatus (paid\|pending), paymentReference, seatId` |
| GET | `/students/:id` | Profile, memberships, presence, seats, pending dues, lifetime and 30-day stats |
| PUT | `/students/:id` | `{ name?, email?, mobile?, studentId?, college?, notes?, isActive? }` |
| PATCH | `/students/:id/status` | `{ isActive }` — deactivation signs the student out and checks them out |
| DELETE | `/students/:id` | Only when there is no attendance/membership/payment history (409 `HAS_HISTORY` otherwise) |
| GET | `/students/:id/qr` | `{ qr (PNG data URL), name, memberNo }` |
| POST | `/students/:id/qr/regenerate` | Revokes previously printed QR codes |
| POST | `/students/:id/reset-password` | Returns a temporary password once |
| PUT | `/students/:id/avatar` | multipart `avatar` (≤ 2 MB), students of the librarian's own library |
| DELETE | `/students/:id/avatar` | Removes the student's photo |
| POST | `/students/:id/remove` | `{ reason }` (3-300 chars, required). Sets `enrollment.status = removed`, cancels open memberships (`cancelType: removal`), declines pending requests, checks the student out and signs them out. **No record is deleted**; payments, attendance and history stay. Notifies the student; audited. Check-in afterwards → 403 `STUDENT_REMOVED`. |
| POST | `/students/:id/restore` | `{ reason? }` — re-enrols a removed student (memberships are not restarted; use reactivate/assign) |
| GET | `/students/:id/history` | Membership events (applied, activated, plan_changed, cancelled, reactivated, payment_*, student_removed/restored) with actor, reason and details |
| GET | `/students/:id/id-card` | Card data: name, photo, membership ID, library, plan, validity, status, QR (PNG data URL) |
| GET | `/students/:id/id-card/download?format=png\|pdf` | Server-rendered ID card file |
| POST | `/students/:id/id-card/regenerate` | New random card token; previously printed cards stop verifying |

## Attendance — `/attendance` (Librarian)

| Method | Path | Notes |
|---|---|---|
| POST | `/attendance/check-in` | `{ studentId, seatId? }`. Errors: `ACCOUNT_INACTIVE`, `MEMBERSHIP_INACTIVE`, `OUTSIDE_PLAN_HOURS`, `LIBRARY_CLOSED`, `ALREADY_CHECKED_IN` (409), `SEAT_UNAVAILABLE` (409), `NO_SEATS`. Response includes the seat and a membership warning near expiry. |
| POST | `/attendance/check-out` | `{ studentId }` → duration. `NOT_CHECKED_IN` if there is no open visit. |
| POST | `/attendance/scan-qr` | `{ qrData, action?: auto\|check-in\|check-out, seatId? }`. Verifies the HMAC signature, library, QR version and status. Errors: `INVALID_QR`, `WRONG_LIBRARY` (403), `QR_REVOKED`, `DUPLICATE_SCAN` (same code re-scanned within `SCAN_COOLDOWN_SECONDS`). **Also accepts the student ID card QR** (`…/verify/<token>` or the bare token): it checks in/out only while the membership is active today (no grace period); an expired, cancelled, not-yet-active or deactivated member's card is refused with 403 `CARD_INVALID` (`details.cardStatus`), removed students with `STUDENT_REMOVED`, replaced/unknown cards with 400 `CARD_INVALID`. A member already inside can still be checked out with an expired card. Response adds `source: "id-card"`. |
| GET | `/attendance/present` | Open visits with student and seat |
| GET | `/attendance` | Query: `date` or `from`/`to`, `student`, `status (in\|out)`, `search`. *export* |
| GET | `/attendance/student/:id` | `from`, `to`, pagination; adds `summary { daysPresent, openDays, attendancePercent, totalMinutes, avgMinutesPerDay, days[] }` |

## Seats — `/seats` (Librarian)

| Method | Path | Notes |
|---|---|---|
| GET | `/seats?floor=&room=&status=` | `{ seats (with occupant / reservation), floors, rooms, summary }` |
| POST | `/seats` | Single `{ number, floor?, room?, notes? }` or bulk `{ mode: "bulk", prefix?, start, count (≤ 300), floor?, room? }` (existing numbers skipped) |
| PUT | `/seats/:id` | `{ number?, floor?, room?, notes?, status?: available\|maintenance }` |
| DELETE | `/seats/:id` | Only free or maintenance seats |
| POST | `/seats/assign` | `{ seatId, studentId, mode: reserve\|occupy }` — `reserve` = fixed seat for the membership; `occupy` = seat (or move) a checked-in student |
| POST | `/seats/release` | `{ seatId, type?: all\|reservation\|occupancy }` |

## Memberships — `/memberships` (Librarian)

| Method | Path | Notes |
|---|---|---|
| GET | `/memberships/plans` | All plans with `activeMembers` |
| POST | `/memberships/plans` | **Library owner only.** `{ name, durationDays (1-1095), price, description?, benefits? (≤ 15 strings, ≤ 120 chars each), seatType (flexible\|fixed), accessRules?{ fullDay, startTime, endTime, notes }, validFrom?, validUntil?, status? }` |
| PUT | `/memberships/plans/:id` | **Library owner only.** Same fields (partial). Existing memberships keep their plan snapshot. |
| GET | `/memberships` | Query: `status` (active\|expiring\|expired\|upcoming\|pending\|suspended\|cancelled), `student`, `plan`, `shift`, `search` (name, membership ID, mobile). *export* |
| POST | `/memberships/assign` | `{ studentId, planId, startDate?, amount?, paymentMethod?, paymentStatus?, paymentReference?, seatId?, notes? }` (409 `HAS_ACTIVE` if already active) |
| POST | `/memberships/renew` | `{ studentId, planId?, amount?, payment... }` — starts the day after the current plan ends |
| GET | `/memberships/change-plan/preview?studentId=&planId=` | Quote without changing anything: `{ current { planName, price, netPaid, totalDays, remainingDays }, next { planId, planName, price, durationDays }, credit, payable, difference, policy (prorated\|full_price) }`. Prorated: credit = net paid × remaining days ÷ total days, payable = max(0, new price − credit). |
| POST | `/memberships/change-plan` | `{ studentId, planId, reason?, amount?, payment..., seatId? }` — upgrade/downgrade from today. The old record is closed with `cancelType: plan_change` (kept), the new one stores `change { fromPlanName, credit, payable, policy … }`; recorded in history; student notified. Runs in a transaction. |
| POST | `/memberships/:id/cancel` | `{ reason }` (**required**, 3-300 chars) — also declines pending requests; releases fixed seats; notifies the student; recorded in history and audit log |
| GET | `/memberships/:id/reactivation` | Options for an expired or librarian-cancelled membership: `resume` (remaining days from today, no charge) and/or `renew` (full plan period, plan price) |
| POST | `/memberships/:id/reactivate` | `{ mode: resume\|renew, reason?, amount?, paymentMethod?, paymentStatus?, paymentReference? }` — 409 if the student already has an active plan or is removed |

## Shifts — `/shifts` (Librarian)

A shift is a daily time window (`startTime`/`endTime` in `HH:mm`, library time zone; an end before the start means an overnight shift) with its own capacity and price **per month (30 days)**. A library with active shifts sells *shift × months*: the student or librarian picks a shift and a **membership duration** (a month option, stored as a `MembershipPlan` with `kind: 'duration'`, `months`, `discountPercent`, `durationDays = 30 × months`, `price 0`). Price = `round(shift price × months × (1 − discount/100))`; several shifts are added up. A duration needs a shift (400 `SHIFT_REQUIRED`). Classic custom plans still work for libraries without shifts and for existing memberships; `GET /me/membership` lists the duration options as `plans` in shift mode, and the public `GET /libraries/:id` returns `offerMode: 'shifts'`, `durations[]` and the active shifts as plan-like `plans[]` (`isShift: true`, monthly price). A seat can be booked by different students in shifts that do not overlap; bookings are `SeatReservation` documents per (membership, shift) and are made under a per-library lock, so two requests can never take the same seat or the last place. Libraries with no shifts keep the old whole-day behaviour; existing memberships without `shifts` are whole-day memberships.

| Method | Path | Notes |
|---|---|---|
| GET | `/shifts` | `{ shifts[] (with today's availability: enrolled, capacityLeft, seatsTotal, seatsBooked, seatsAvailable, isAvailable, members{active,upcoming,pending,suspended}, today{present,inside}), settings { allowMultipleShifts, enforceShiftTimings, shiftEntryGraceMinutes }, pendingRequests, durations[] { _id, months, discountPercent, name, durationDays, status } }` (defaults 1, 3, 6, 12 months are created on first use) |
| PUT | `/shifts/durations` | **Owner only.** `{ durations: [{ months (1-36), discountPercent? (0-90) }] }` (1-12 items). Upserts by months; options left out are deactivated, never deleted. Duration plans cannot be edited through `/memberships/plans/:id` (400 `DURATION_PLAN`). |
| POST | `/shifts` | **Library owner only.** `{ name (unique per library), startTime, endTime, capacity (1-10000), price, description?, seats?[] (empty = every seat), status?: active\|inactive, sortOrder? }`. 409 `DUPLICATE_SHIFT` |
| PUT | `/shifts/:id` | **Owner only.** Partial. Capacity below current bookings → 409 `CAPACITY_TOO_LOW`; new timing that overlaps another shift of a student holding this one → 409 `TIMING_CONFLICT`. Name/timing changes are copied to enrolled memberships and students are notified; price changes apply to new enrollments/renewals. |
| PATCH | `/shifts/:id/status` | **Owner only.** `{ status: active\|inactive }` — inactive shifts keep their students but cannot be chosen for new enrollments or moves. |
| DELETE | `/shifts/:id` | **Owner only.** 409 `SHIFT_IN_USE` (any membership ever used it) or `SHIFT_HAS_REQUESTS`; deactivate instead. |
| GET | `/shifts/:id/students` | Current memberships in the shift: student (with membership ID), seat, plan, dates, status, payment |
| GET | `/shifts/:id/seats` | Seat map for `from`/`to` (default next 30 days) or `?membershipId=` (that membership's remaining period, excluding its own bookings): `state` available\|booked\|reserved\|maintenance, `bookedByName` |
| GET | `/shifts/quote?planId=&shiftIds=a,b` | `{ total, parts[], durationDays, discountPercent }` |
| GET | `/shifts/stats` | Query `from`, `to`, `shift`, `status` (active\|upcoming\|pending\|suspended\|expired\|all). `{ totals { shifts, activeShifts, enrolledStudents, activeMemberships, capacity, occupiedSeats, availableSeats, todayAttendance, pendingRequests, revenue }, shifts[] (per shift: memberships by status, enrolledStudents, matching, utilization, todayPresent, revenue) }`. Revenue splits each payment across the membership's shifts by price share. |
| GET | `/shifts/requests` | Shift change requests. `status` pending (default)\|approved\|rejected\|cancelled\|all; pending ones include live `availability` of the requested shift. |
| POST | `/shifts/requests/:id/approve` | `{ seatId?, note? }` — moves the membership to the requested shift (old seat released, new seat booked until the membership ends). The request is claimed first, so a double click or two librarians cannot apply it twice (409 `REQUEST_HANDLED`); if the move fails (e.g. `SHIFT_FULL`, `SEAT_UNAVAILABLE`) it goes back to pending. |
| POST | `/shifts/requests/:id/reject` | `{ reason }` (required) — student notified |

Membership shift fields: `assign`, `renew`, `change-plan` and `POST /students` accept `shifts: [{ shiftId, seatId? }]` (renew/change-plan keep the current shifts when omitted; `change-plan/preview` takes `shiftIds`). Booking errors: `SHIFT_INACTIVE`, `SINGLE_SHIFT_ONLY` (library does not allow combined shifts), `SHIFTS_OVERLAP`, `SHIFT_FULL` (409), `SEAT_UNAVAILABLE` (409), `SEAT_NOT_IN_SHIFT`.

| Method | Path | Notes |
|---|---|---|
| PUT | `/memberships/:id/shifts` | `{ shifts: [{ shiftId, seatId? }], reason?, amount?, paymentMethod?, paymentStatus? }` — assign or change shift and/or seat from today; optional charge for the difference |
| POST | `/memberships/:id/extend` | `{ days (1-1095), reason?, amount?, payment... }` — same shifts and seats; 409 if a seat is taken in the extra days or the extension would overlap the next membership (`OVERLAPS_NEXT`) |
| POST | `/memberships/:id/suspend` | `{ reason }` (required) — status `suspended`: entry refused with 403 `MEMBERSHIP_SUSPENDED`, ID card verifies as suspended, bookings kept |
| POST | `/memberships/:id/resume` | `{ reason? }` |

Attendance: `POST /attendance/check-in` and `/attendance/scan-qr` accept `shiftId?`; without it the shift running now is used (with `shiftEntryGraceMinutes` early entry). Errors `NOT_IN_SHIFT`, `OUTSIDE_SHIFT_HOURS` (only when `enforceShiftTimings` is on). One attendance record per student, shift and day: re-entry reopens it (`visits`, accumulated `durationMinutes`), so there are no duplicate check-ins. `GET /attendance/shifts?date=&shift=&search=` returns `{ date, shifts[]: { shift, enrolled, present, inside, absent, rows[] } }` (*export*). `GET /attendance` also accepts `shift`.

Student: `GET /me/shifts?planId=` (active shifts with `planPrice` and availability for the period the next membership would cover), `GET /me/shifts/:id/seats?planId=` or `?purpose=change`, `GET /me/membership/quote?planId=&shiftIds=`, `GET /me/membership/upi?planId=&shiftIds=` (amount = shift price), `POST /me/membership/request` with `shifts` (JSON string when multipart) — required (`SHIFT_REQUIRED`) when the library has active shifts; the UTR amount must equal the shift price. Seats are held while the request is pending and re-booked for the final dates when the librarian verifies the payment. `GET /me/shift-requests`, `POST /me/shift-requests { toShiftId, fromShiftId? (when holding several), seatId?, reason }` (one pending request at a time, 409 `REQUEST_PENDING`), `DELETE /me/shift-requests/:id`.

## Payments — `/payments`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/payments` | L | Query: `status, method, student, from, to, search` (receipt/reference/student). Adds `summary { count, amount, refunded }`. *export* |
| POST | `/payments` | L | Other fees/dues: `{ studentId, amount, method (cash\|upi), status? (paid\|pending), purpose? (membership\|renewal\|other), description, reference?, dueDate?, notes? }` |
| GET | `/payments/:id` | L / S (own) | Payment with student and membership |
| PATCH | `/payments/:id/confirm` | L | `{ method?, reference? }` — confirms cash/UPI; activates a linked pending membership |
| POST | `/payments/:id/refund` | L | `{ amount?, reason, cancelMembership? }` (partial or full). Records a refund made outside the app; online payments are refunded in the Razorpay Dashboard first. |
| PATCH | `/payments/:id/cancel` | L | Pending only; declines the linked request |
| POST | `/payments/:id/remind` | L | Sends a payment reminder |
| GET | `/payments/receipt/:id` | L / S (own) | **PDF** receipt (paid / refunded payments) |
| GET | `/payments/verifications` | L | UPI payments needing review. Query: `status` (submitted (default)\|awaiting_utr\|approved\|rejected\|all), `search` (UTR, receipt, student name/membership ID), pagination. Adds `counts` per status. |
| GET | `/payments/:id/verification` | L | Full review: student (with membership ID), plan, expected vs submitted amount, UTR, screenshot flag, history of submissions/reviews |
| POST | `/payments/:id/approve` | L | `{ note? }` — only for `verification.status = submitted`. Marks the payment paid, issues the receipt, activates the linked membership (transaction), notifies the student, audited. **The only way a UPI/UTR payment becomes paid.** |
| POST | `/payments/:id/reject` | L | `{ reason }` (required, 3-300 chars). Payment stays pending, the UTR is released to history so the student can resubmit; student notified with the reason; audited |
| GET | `/payments/:id/screenshot` | L / S (own) | Streams the private screenshot (never served statically) |
| POST | `/payments/gateway/order` | S | `{ planId }` or `{ paymentId }` (retry) → Razorpay order for Checkout |
| POST | `/payments/gateway/verify` | S | `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` — verifies the signature and fetches the payment from Razorpay (amount, order, captured) before activating |
| POST | `/payments/gateway/webhook` | Razorpay | Raw body, `X-Razorpay-Signature` checked with `RAZORPAY_WEBHOOK_SECRET`; idempotent |

## Student self-service — `/me` (Student)

| Method | Path | Notes |
|---|---|---|
| GET | `/me/dashboard` | Membership (with days left), today, study time, seat, payments, notifications, announcements |
| GET | `/me/qr` | Entry QR code: `{ qr (PNG data URL), payload, name, memberNo, libraryName }`. `payload` is the signed text inside the code (no secrets); the mobile app draws it itself so it works offline. |
| GET | `/me/membership` | Current, upcoming, pending request, history, purchasable plans, `onlinePaymentsEnabled` |
| GET | `/me/membership/upi?planId=` | Shown in the request form before sending: the library's UPI ID, payee name, exact plan price, `upi://pay` link and QR (PNG data URL), instructions, whether a screenshot is required. 400 `UPI_NOT_CONFIGURED` if the library doesn't accept UPI. |
| POST | `/me/membership/request` | `{ planId, method: cash\|upi }`; for **UPI** (multipart or JSON) also `utr`, `amount` and optional `screenshot`. The UPI request is refused as a whole (nothing is created) when the UTR is missing or invalid (422), the amount differs from the plan price (422, *The amount must match the membership price*), a required screenshot is missing (422) or the UTR was already used (409 `DUPLICATE_UTR`). A valid UPI request is created with `verification.status = submitted`; it **stays pending** until the librarian approves it. Cash: pay at the desk, the librarian confirms. One pending request at a time (409 `REQUEST_PENDING`). 403 `STUDENT_REMOVED` for removed students. |
| GET | `/me/payments/:id/upi` | UPI details for a pending UPI payment: library UPI ID, payee name, exact amount, note, `upi://pay` link, QR (PNG data URL), instructions, whether a screenshot is required |
| POST | `/me/payments/:id/utr` | multipart `{ utr, amount, screenshot? }`. UTR is normalised (spaces/dashes removed, upper-case) and must be 12-22 letters/digits with ≥ 6 digits; the amount must equal the payment amount; duplicate UTRs → 409 `DUPLICATE_UTR`. Sets `submitted` and notifies librarians. **Never marks the payment paid.** Resubmission allowed after a rejection. |
| GET | `/me/history` | Own membership events |
| GET | `/me/id-card` | Own ID card data (as `/students/:id/id-card`) |
| GET | `/me/id-card/download?format=png\|pdf` | Own ID card file |
| DELETE | `/me/membership/request/:id` | Cancel an unpaid request |
| GET | `/me/attendance?from=&to=` | Visits + summary |
| GET | `/me/study-hours?period=day\|week\|month` | Series + totals, best day, streak |
| GET | `/me/streak` | My study streak: `{ today { date, minutes, goalMinutes, met, isInside }, streak { current, best, goalDays }, week { days: [{ date, minutes, status }], minutes, lastWeekMinutes }, badges: [{ key, label, description, target, progress, earned }], goalLimits, board { scope, shift, visible, rank, minutes, target } }`. A day counts when that day's goal is reached; weekly holidays never break a streak |
| PUT | `/me/study-goal` | `{ minutes }`: daily goal, 30-960 in steps of 30. Applies from today; earlier days keep their goal |
| GET | `/me/leaderboard?scope=shift\|library&shiftId=` | This month's Top 10 by hours in the student's own shift (default) or the whole library: `{ month, daysLeft, scope, shift, shifts, entries: [{ rank, name, avatar, minutes, streak, isMe }], participants, me }`. Leaves out hidden, removed and inactive students and visits closed by the maximum session length |
| PUT | `/me/leaderboard/visibility` | `{ visible }`: show or hide the student's own name on the leaderboard |
| GET | `/me/seat` | Current seat, reserved seat, seat type, library availability |
| GET | `/me/payments` | Payment history + pending summary |
| GET | `/me/referrals` | Refer & earn: `{ enabled, library, reward { type, value, text }, code, shareText, referredBy, canAddCode, stats { total, pending, earned, redeemed }, available { count, discount, bonusDays }, referrals: [{ status, reward, friend { name (first name only) }, createdAt, earnedAt, redeemedAt }] }`. The student's code is created the first time (6 letters/digits, unique in the library) |
| POST | `/me/referrals/apply` | `{ code }`: add a friend's code after signing up. Only before the student's first membership payment (400 `REFERRAL_TOO_LATE`), once (409 `ALREADY_REFERRED`), never your own code (400 `OWN_REFERRAL_CODE`) |

## Reports — `/reports` (Librarian)

| Method | Path | Notes |
|---|---|---|
| GET | `/reports/dashboard` | Stats (now also `activeStudents, expiredStudents, cancelledMemberships, pendingApplications, pendingVerifications, pendingVerificationAmount, awaitingUtr, approvedPayments, rejectedPayments, totalRevenue, removedStudents`), the 3 latest `recentPayments`, `recentStudents` and `recentActivity`, 14-day attendance, 6-month visits and revenue, seat occupancy, recent activity, upcoming expirations |
| GET | `/reports/attendance` | `view=summary` (with `period=day\|week\|month`), `view=students` (attendance %, hours; `sort`, `search`), `view=daily` (first entry, last exit, `lastExitNextDay`). *export* |
| GET | `/reports/revenue` | `from, to, period (day\|month), method` → series, totals (gross/refunds/net), by method, top items, pending dues, payments list. *export* |
| GET | `/reports/revenue/students` | Total revenue by student (all time, net of refunds): `{ total, students, items: [{ student, total, gross, refunds, payments, lastPaidAt }] }`, highest first. Behind the dashboard's Total revenue card |
| GET | `/reports/revenue/students/:id` | One student's payments (any status, newest first) with `summary { total, gross, refunds, received, payments }` |
| GET | `/reports/occupancy` | `from, to` (≤ 92 days) → current status, by area, daily peak & utilisation, hourly profile. *export* |
| GET | `/reports/memberships` | Students by membership status, new memberships by type, active by plan |
| GET | `/reports/students` | Totals and registrations per month |

## Expenses and profit — `/expenses` (Librarian)

Running costs of the library, logged by its librarians. `category` is one of `rent, electricity, salary, internet, maintenance, other`; `date` is the day the money went out (`YYYY-MM-DD`, library time zone; defaults to today). Profit for a month = net revenue (payments received that month after refunds, the same rule as the dashboard) - that month's expenses. Changes are written to the audit log (`expense.create/update/delete`).

| Method | Path | Notes |
|---|---|---|
| GET | `/expenses?month=YYYY-MM&category=` | One month's expenses (default: this month), newest first, `createdBy.name` populated; also `month` and `totals { amount, count }` |
| POST | `/expenses` | `{ category, amount (1 - 1,00,00,000), date?, note? (≤ 300) }` → 201 |
| PUT | `/expenses/:id` | Any of the same fields; `note: ''` clears the note. 404 for another library's expense |
| DELETE | `/expenses/:id` | Deletes it |
| GET | `/expenses/summary?month=YYYY-MM&months=6` | `{ month, label, isCurrentMonth, revenue, expenses, profit (negative = loss), margin (% of revenue, null without revenue), byCategory: [{ category, amount, count }], trend: [{ month, label, revenue, expenses, profit, payments, expenseCount }] }` for the `months` (1-12) months ending with `month` |

## Refer & earn — `/referrals` (Librarian)

A student shares their code; a friend who joins the same library with it (signup field, `/me/referrals/apply`, or the librarian's add-student form `referralCode`) becomes a **pending** referral. When the friend's first membership payment with an amount above 0 is received (cash confirmed, UPI approved, gateway verified or recorded as paid), the referrer **earns** the library's reward, copied at that moment: bonus days or a discount in rupees. Earned rewards are used up automatically on the referrer's next membership or renewal (student request or librarian assign/renew, not plan changes): the discount comes off the price (`/me/membership/quote` returns `price` after the discount plus `basePrice` and `referral`; `/me/membership/upi` and the UPI amount check use the reduced price) and bonus days are added to the period. The membership stores `referralReward { discount, bonusDays, baseAmount, count }`. If that membership is cancelled while pending or upcoming the rewards go back to *earned*. `/me/membership` returns `referralRewards { count, discount, bonusDays }` when any are waiting. Off by default per library.

| Method | Path | Notes |
|---|---|---|
| GET | `/referrals?status=&page=&limit=` | Library's referrals, newest first, with `referrer` and `friend` (name, memberNo, mobile), `reward { type, value, text }`; extra `counts { pending, earned, redeemed, cancelled }` and `settings` |
| GET | `/referrals/settings` | `{ enabled, rewardType: days\|discount, rewardValue }` |
| PUT | `/referrals/settings` | **Owner only.** `{ enabled?, rewardType?, rewardValue? }` (days ≤ 365; a value above 0 is required while enabled). Rewards already earned keep their value |
| POST | `/referrals/:id/cancel` | `{ reason? }`: withdraw a pending or earned (unused) referral; used rewards stay. Notifies the student |

## Notifications, announcements, audit, config

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/notifications?unread=true` | Any | Own notifications + `unread` count |
| GET | `/notifications/unread-count` | Any | |
| PATCH | `/notifications/:id/read` | Any | |
| PATCH | `/notifications/read-all` | Any | |
| DELETE | `/notifications` | Any | Clears the user's own notifications (`{ deleted }`); library announcements are not affected |
| GET | `/announcements` | L / S | Library announcements. For students each item has `isNew` and the response has `unread` |
| GET | `/announcements/unseen` | S | Today's announcements (library time zone, posted after the student joined) that this student has not seen in the app-open popup yet; newest first, max 10 |
| POST | `/announcements/seen` | S | `{ ids: [announcementId] }` (1-50) → records them as seen so the popup never shows them again; ids from other libraries are ignored |
| GET | `/announcements/unread-count` | S | `{ unread }`: announcements posted after the student joined that they have not opened yet (badge on the header megaphone) |
| POST | `/announcements/seen-all` | S | Marks every announcement of the library as seen (student opened the announcement list) |
| POST | `/announcements` | L | `{ title, message, type (general\|schedule_change\|holiday\|urgent), sendEmail?, sendSms? }` → notifies all active students |
| DELETE | `/announcements/:id` | L | |
| GET | `/audit-logs` | L (own library) / Admin | Security-relevant actions |
| GET | `/config` | Public | Facilities list, time zone, which integrations are enabled (`email`, `sms`, `razorpay`, `push`), Razorpay key id (never secrets) |
| GET | `/health` | Public | Liveness: always 200 while the process runs; reports the database state |
| GET | `/health/ready` | Public | Readiness: 200 `{ status: 'ready' }` when MongoDB is connected, 503 otherwise. Use this as the load balancer / Render health check |
| GET | `/verify/:token` | **Librarian only** (rate-limited, `RATE_LIMIT_VERIFY_MAX`/min/IP) | ID card QR check for **students of the librarian's own library**. No token → 401; students (including the card's owner) → 403; a card from another library answers like an unknown card → 404 `CARD_NOT_FOUND`. Returns valid/not valid, status (active, expired, cancelled, inactive), student name, membership ID, library, plan and validity. Audited. |

## Mobile app notes

- The Android/iOS app uses exactly these endpoints with a `Bearer` token; native apps send no `Origin` header, so they need no CORS entry.
- When `PUSH_PROVIDER=expo`, every notification created by the API (the same ones listed by `GET /notifications`) is also sent to the recipient's registered phones through the Expo push service, with `data: { notificationId, link, type }`. The app opens the matching screen when it is tapped.

## Changes in the December 2026 audit

| Change | Effect on clients |
|---|---|
| Logout revokes the token (`jti`, stored in `revokedTokens` until the token would expire) | A client must discard its token after logout; reusing it gets 401. Tokens issued before this release have no `jti` and stay valid until they expire (max 7 days). |
| Per-account login lockout | 429 with `code: "ACCOUNT_LOCKED"` after repeated wrong passwords for one account, from any IP. A successful login does not count. |
| Request field names starting with `$`, or named `__proto__`, `constructor`, `prototype`, or nested deeper than 20 levels | 400 `INVALID_FIELD_NAME` (JSON, form and multipart bodies, and query strings). |
| Second membership request while one is waiting for payment | 409 `REQUEST_PENDING` (enforced by a unique database index, also under concurrent requests). |
| Impossible calendar dates such as `2026-02-30` in `from`, `to`, `date` | 422 validation error instead of silently using the default range. |
| Upload endpoints (`/me/membership/request`, `/me/payments/:id/utr`, `/libraries/mine/images`, admin `POST /libraries`) | Now share the upload rate limiter. |
| Every `/api` response | `Cache-Control: no-store`. |
| `GET /health/ready` | New readiness endpoint (above). |
| Forgot password | Response no longer waits for the email to be sent, so its timing does not reveal whether the account exists. |

New error codes: `ACCOUNT_LOCKED` (429), `INVALID_FIELD_NAME` (400), `REQUEST_PENDING` (409).

## Added 18 Dec 2026

- **Fingerprint attendance** (`/api/biometric/*`, `/iclock/*`): see [FINGERPRINT.md](FINGERPRINT.md).
- **Ads targeting and per-library switches**: see [ADS.md](ADS.md). `PATCH /api/admin/libraries/:id/ads` takes
  `studentAds` / `librarianAds` (booleans); sponsor ads take `audience`, `targetScope`, `targetStates`,
  `targetDistricts`; a duplicate active ad returns 409 `DUPLICATE_AD`.
- **Admin librarians**: `GET /api/admin/librarians?search=&status=active|inactive&page=&limit=` and
  `GET /api/admin/librarians/:id` (account, library, student / active member / staff counts).
- **Student removal**: `POST /api/students/:id/remove` now also logs the student out everywhere, revokes the
  QR code / ID card and fingerprint ID, clears push tokens, deletes the student's pending shift-change
  requests, notifications, ad events and unpaid cancelled memberships. Payments, receipts and attendance stay.
  Response adds `purged`, `deletedMemberships`, `deletedRequests`, `deletedNotifications`. The removed
  account gets 403 `STUDENT_REMOVED` at login; the same email / mobile can sign up again as a new student.
  `POST /api/students/:id/restore` returns 409 `REREGISTERED` if the student already re-registered.
- **Attendance rows** add `checkOutMethod` (`qr|manual|fingerprint|system`), `autoCheckoutReason`
  (`shift_end|plan_hours_end|max_session`), `autoCheckoutAt`, `device`; `method` can be `fingerprint`.
- **Recent activity** (`auditLogs`) entries expire after `RECENT_ACTIVITY_TTL_DAYS` (7) via the TTL index
  `recent_activity_ttl`; the dashboard shows only the last 7 days.
