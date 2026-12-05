# Testing report

Last updated: 5 Dec 2026

## Summary

| Check | How | Result |
|---|---|---|
| Unit + HTTP tests | `server/tests/unit.test.js` (`node:test`) | Pass (part of the 78 above) |
| End-to-end API workflows | `server/tests/api.test.js` (26) + `server/tests/workflows.test.js` (UPI/UTR, verification, plan change, cancel/reactivate, removal, ID cards, dashboard) against MongoDB 8.0 (replica set) | **Run 5 Dec 2026: the whole server suite, 78 / 78 pass** (includes scanning the ID card QR for check-in/out and refusing expired cards) |
| Browser E2E, real API + real database (web) | Headless Chrome (Playwright) against the production build served by the API, demo seed data | **Pass.** UPI settings → student UPI enrolment → short UTR and wrong amount refused → submit → reject with reason → duplicate UTR refused → resubmit → approve → ID card PDF → public verify page. Dashboard stats, search by membership ID, change plan with price difference and confirm, cancel with reason, reactivate, remove (check-in blocked, payments kept, verify shows not active) and restore. No horizontal overflow at 390 px. ID card QR pasted into **Entry & Exit**: active member checked in (seat assigned) and out; expired member refused with *ID card not valid*; librarian verify page for the same expired card shows *Membership expired*. One-step UPI request: the form shows the library UPI ID and QR, a wrong amount is refused in the form and by the server (no request created), the correct amount creates a pending request with the UTR *submitted*. Card verification: signed-out → sign-in page and 401, student (own card) → own home and 403, other library's librarian → *could not be verified*, own librarian → result. |
| Security probes (real API) | Scripted `curl` against the running API | **Pass.** Another library's librarian gets 404/403 on students, remove, ID card, approve, screenshot and settings; no token → 401; private screenshots not served statically; unknown card token → 404; public library API hides the UPI ID; `/verify` rate limit returns 429. |
| Static analysis | ESLint (recommended rules, React, `rules-of-hooks`, `exhaustive-deps`) on the web app, server and mobile app | 0 errors, 0 warnings |
| Production build (web) | `vite build` | Succeeds; every page is a separate lazily loaded chunk |
| UI smoke test (web) | Headless Chrome (Playwright) across 50 routes × 2 viewports (1366×900 and 390×844) against a mock API | 100 page loads; 0 console errors, 0 page errors, 0 horizontal overflow on mobile |
| Mobile app unit tests | `mobile/tests/*.test.js`: 22 tests (now including UTR rules, payment status, card-token scan parsing and notification links for the new screens) | **22 / 22 pass** |
| Mobile app builds | `expo export` for Android and iOS; `expo prebuild` for both platforms in a scratch copy | Both JavaScript bundles compile (about 1,530 modules each); both native projects generate. A production Android build asks only for camera, internet, vibration and (Android 12 and older) reading photos |
| Mobile UI smoke test | The app's web build at phone size (390×844) in headless Chrome against the mock API: 28 screens + 10 flows (sign-in, route guards, library search, plan request sheet, study-hours chart, manual and typed check-in, renew sheet, payment confirmation) | 38 / 38 pass; 0 console errors, 0 page errors, 0 horizontal overflow; screenshots reviewed by eye |
| Offline QR code | The QR the app draws on the phone, rendered in Chrome, read by a QR decoder (jsQR) and checked with the server's signature check | Decodes to the exact payload; the server accepts it |
| Razorpay, SMTP email, SMS, push | Need real credentials | **Not tested.** Only the signature checks and the push message format have been unit-tested. |
| Mobile app on real phones | Needs a phone or emulator (not available in the build workspace) | **Not tested yet:** the new UPI/UTR, verification, ID card share and card-scan screens; camera scanning, secure storage, receipt download/share, brightness, haptics and Razorpay inside the app. See the [mobile checklist](#mobile-app-checklist-real-phone). |

> **Note:** The UI smoke tests (web and mobile) used a mock API that returns realistic sample data. It shows that every page renders, guards redirect correctly and layouts hold up on mobile. It does **not** show that the UI and the real API work together. That needs the end-to-end suite and the manual checklist below, run against MongoDB.

## The 22 required workflows

| # | Workflow | Automated coverage | Status |
|---|---|---|---|
| 1 | Librarian signup | E2E `1-2`: multipart signup, city must belong to state (422), unique `LIB-XXXXXXXX` + join code, duplicate email (409), library starts as `pending` | Not run |
| 2 | Librarian login | E2E `1-2`: login by email (case-insensitive) and by mobile (`+91 98765 00011`), password hash never returned | Not run |
| 3 | Librarian approval | E2E `3`: pending library hidden from search and details (404); owner can preview it; students cannot join; reject requires a reason (422); approve lists it; lookup by join code. E2E `suspension`: suspended library is hidden and changes are blocked (`LIBRARY_NOT_OPERATIONAL`) | Not run |
| 4 | Student state selection | E2E `4-7`: 36 states/UTs. UI smoke: Find Library, cascading selectors | Not run / smoke ✔ |
| 5 | Student city selection | E2E `4-7`: 33 Telangana districts, filtered by state | Not run / smoke ✔ |
| 6 | Library filtering | E2E `4-7`: state, city, name search, PIN prefix, server-side pagination. Unit: filter validation | Not run / unit ✔ |
| 7 | Library selection | E2E `3`, `8-10`: select by id or code; signup and login need a selected library (unit: `student login requires a library`). UI smoke: login without a library redirects to selection | Not run / unit ✔ |
| 8 | Student signup | E2E `8-10`: member numbers, duplicate within a library (409), the same person can register separately at another library | Not run |
| 9 | Student login | E2E `8-10`: login by mobile, library-scoped, students get the public library view only | Not run |
| 10 | Invalid password handling | E2E `8-10` (401), admin wrong password (401), deactivated student (403). Unit: password rules, generic messages | Not run / unit ✔ |
| 11 | Student check-in | E2E `11, 13, 15`: entry requires an active membership (`MEMBERSHIP_INACTIVE`), dashboard counters update. E2E QR: signed QR auto check-in/check-out | Not run |
| 12 | Student check-out | E2E `12, 14`: seat released; second check-out gives `NOT_CHECKED_IN` | Not run |
| 13 | Duplicate check-in prevention | E2E `11, 13, 15`: `ALREADY_CHECKED_IN` (409). A partial unique index also blocks a second open visit at database level | Not run |
| 14 | Study-hour calculation | E2E `12, 14`: 95-minute visit recorded as 95 minutes. E2E overnight: 22:30 to 02:15 is counted on the check-in day (3.8 h). Unit: overnight durations, IST day boundaries | Not run / unit ✔ |
| 15 | Seat allocation | E2E `11, 13, 15`: automatic seat on entry. E2E fixed seating: the reserved seat is kept across visits | Not run |
| 16 | Duplicate seat allocation prevention | E2E `16`: occupied seat refused (`SEAT_UNAVAILABLE`), failed check-in rolled back, moving onto an occupied seat refused. Unique partial indexes on `currentOccupant` / `reservedFor` | Not run |
| 17 | Membership creation | E2E `17-19`: assign with UPI payment, receipt numbering, cannot assign twice (409), student sees the plan, student downloads a PDF receipt | Not run |
| 18 | Membership renewal | E2E `18`: renewal queued as `upcoming`, starting 1 ms after the current plan ends. Unit: window arithmetic. E2E: upgrade (change plan) | Not run / unit ✔ |
| 19 | Payment recording | E2E `19`: pending dues, librarian confirmation, partial refund, over-refund refused. E2E: a student's cash request is activated when the librarian confirms payment | Not run |
| 20 | Library-level data isolation | E2E `20`: another library's librarian gets 404 for students, seats, receipts and check-ins, and 403 for editing the library; a student cannot open another library's payment. QR from another library is refused (`WRONG_LIBRARY`) | Not run |
| 21 | Role-based access | E2E `21`: student → librarian API (403), librarian → admin API (403), librarian → student API (403), anonymous (401). Unit: invalid or forged tokens (401) | Not run / unit ✔ |
| 22 | Mobile responsiveness | Web UI smoke at 390×844: all 50 routes, no horizontal overflow, no errors; screenshots reviewed by eye. There is also a native Android/iOS app (see below) | Smoke ✔ |

The E2E suite also covers: QR tampering and revocation, mobile device registration for push notifications and the offline QR payload, scheduled tasks (expiry, reminders, auto-closing forgotten check-outs), deactivation signing a student out, forgot/reset password (single-use token, no account enumeration), notifications, reports, PDF/Excel exports, and deletion guards.

## What the unit/HTTP tests cover (all passing)

- **Dates:** library time zone (IST) day keys, day start/end, month/leap-year arithmetic, Monday weeks, overnight durations, range clamping
- **Memberships:** inclusive 30-day windows, renewals starting right after the previous plan, effective status
- **QR codes:** payload round trip with no secrets (no password/JWT), tampering detected
- **Opening hours:** normal days, weekly holiday, 24×7, hours past midnight; attendance % counts only open days
- **Razorpay signatures:** Checkout signature and webhook raw-body signature
- **Documents:** PDF report, Excel report, PDF receipt generation
- **Phone numbers:** Indian mobile normalisation
- **HTTP layer (no database):** health endpoint and Helmet headers, CORS allow-list, protected routes need a valid token, token claims and secret, field-level validation errors, student login requires a library, password rules, filter validation, 404 and malformed JSON, unsigned webhook rejected

## Mobile app

What was checked in the build workspace (no phone or emulator was available):

- **Unit tests (15):** India-time calendar days (sessions past midnight), rupee and time formatting, form checks that mirror the server, notification links opening the right screen, the scanner's 5-second duplicate guard, and the QR drawing (quiet zone, finder patterns, determinism).
- **Compile checks:** Android and iOS bundles build with `expo export`; `expo prebuild` generates both native projects from `app.config.js` and its plugins. In a production build the Android manifest keeps only camera, internet, vibration (haptics) and photo reading on Android 12 and older; microphone, system settings, shared-storage writing and screen overlay are explicitly removed. iOS asks only for the camera and photo library.
- **Screens and flows:** the app's web build was driven at phone size against the mock API. All 28 screens rendered without errors; sign-in landed on the student home; signed-out users and students were kept out of librarian screens; choosing a state listed libraries; the plan sheet, renewal sheet and payment confirmation sheet opened; typed and manual check-ins showed the result card; the study-hours chart rendered and switched to its list view.
- **Offline QR code:** the code the phone draws decodes to the exact signed payload, and the server's verification accepts it.
- **Server additions:** push device registration (`POST/DELETE /api/auth/push-token`), push delivery through the Expo push service (opt-in with `PUSH_PROVIDER=expo`), and `payload` on `GET /api/me/qr` have unit and HTTP tests, plus an end-to-end test that waits for MongoDB.

`npm audit` reports a moderate advisory in `minimatch` inside `@expo/fingerprint`, a build-time tool that is not part of the app. npm's suggested fix would downgrade Expo to SDK 52, so it was left as is.

### Mobile app checklist (real phone)

With the API running (`npm run seed:demo`) and `npx expo start` in `mobile/`:

1. Student: find *Demo Study Library* by state and district, sign in as `demo.student1@example.com` / `Demo@1234`.
2. Open **My QR**: the screen brightens. Turn on airplane mode, close and reopen the app: the code still shows.
3. Librarian (second phone, or sign out): sign in as `demo.librarian@example.com`, open **Scan**, allow the camera, and scan the student's code: check-in, then scan again after a minute: check-out. Scan again at once: *Already scanned*.
4. Try the torch, *Find student without QR*, and a Bluetooth barcode scanner typing into the code box.
5. Student: request a plan (cash). Librarian: **More → Payments → Confirm payment**. Student: the membership turns active; open the receipt from **Payments** and share it.
6. Librarian: open a student, **Renew membership**, **Show entry QR code**, **Issue a new QR code** (the student's old code is then rejected).
7. Change a password and confirm other sessions are signed out.
8. With a development build, `EAS_PROJECT_ID` and `PUSH_PROVIDER=expo`: allow notifications, confirm a payment for the student and check the push arrives and opens **Payments**.
9. With Razorpay test keys: pay for a plan inside the app with a test UPI ID, and check the membership activates.

## Issues found and fixed during testing

### Parity release (Dec 2026)

- **Existing bug:** on the librarian's student profile, opening the cancel / deactivate / reset-password / delete dialogs blanked the page (`MODE_COPY[undefined]` in `BillingDialogs.jsx`) → fixed.
- Library settings showed UPI as off when no UPI ID was saved yet, so saving a UPI ID still left UPI disabled → UPI now defaults to on (web and mobile).
- Student's pending-payment dialog crashed after resubmitting a UTR → guarded (web and mobile).
- Reactivate dialog crashed after success, and Reactivate was offered for records closed by a plan change → fixed and hidden.
- Library plan endpoints were open to every librarian of the library → now owner-only, like the other library settings.
- Public library details advertised online payment even without Razorpay keys → now only when Razorpay is configured.

### Earlier

- Payment summaries filtered by student returned zero (aggregation needed an ObjectId) → fixed.
- Find Library could not clear the state filter (it fell back to the saved location) → saved location is now restored only once.
- The dashboard setup checklist showed stale data → the server now returns setup progress with the dashboard.
- The student dashboard dropped membership fields (spread of a Mongoose subdocument) → fixed.
- Clearing a profile field caused a schema error → empty identity fields are ignored.
- Validation errors said "Invalid value" → every rule now has a clear message.
- UI: legend swatches collapsing, seat labels overflowing, cramped seat grid on phones, QR card placement on mobile, truncated stat-card hints → fixed and re-checked in the smoke test.
- Attendance log: a name search overrode the student filter → both filters now apply together.
- Mobile: tab labels were clipped at the bottom of the tab bar, status badges in detail rows were left-aligned, and chart axis text used a serif font in the web build → fixed and re-checked.

## Running the tests

```bash
cd server
npm run test:unit                     # no database needed
npm --prefix ../mobile test           # mobile app unit tests (Node 22.13+)
MONGODB_URI_TEST="mongodb://127.0.0.1:27017/slms_test?replicaSet=rs0" npm test   # unit + E2E (transactions need a replica set)
```

### Running the end-to-end suite

The E2E suite starts the real Express app on a random port and calls it over HTTP. It **drops the database it connects to**, so it refuses to run unless the database name contains `test`. When MongoDB is not reachable it reports `# SKIP` rather than failing. Plan changes, approvals, reactivation and removal use transactions, so use a replica set (Atlas, or local `mongod --replSet rs0` followed by `rs.initiate()`).

Any MongoDB 6+ works: local `mongod`, Docker (`docker run -d -p 27017:27017 mongo:7`), or a MongoDB Atlas cluster (use a separate `slms_test` database).

## Manual acceptance checklist (real MongoDB)

Run `npm run seed:demo`, then `npm run dev`, and work through these in a browser:

1. Register a library at `/librarian/signup` → it shows *Pending approval*.
2. Sign in as the admin at `/admin/login`, approve it → it appears in Find Library.
3. As a student, choose state → district → library, sign up, sign in.
4. As the librarian, create plans, add seats (bulk), assign a plan with a cash payment and download the receipt.
5. At **Entry & Exit**, scan the student's QR code (camera on HTTPS or `localhost`, a USB scanner, or paste the code) → check-in with a seat, then check-out.
6. Scan the same code again within a minute → duplicate-scan warning.
7. As the student, request a plan (cash or UPI) → the librarian confirms it under **Payments** → the membership becomes active.
8. Export each report as PDF and Excel.
9. Repeat a few pages on a phone (or browser device mode).
10. With Razorpay **test** keys configured: buy a plan online as a student and confirm the membership activates. Then close the browser tab right after paying for a second plan and confirm the webhook (`payment.captured`) still activates it. Razorpay must be able to reach the webhook URL, so use a public deployment or a tunnel.
11. With SMTP configured: trigger *Forgot password* and confirm the email arrives.
12. As the owner, open **Settings → Payments & UPI**, enter the library's UPI ID and save. As a student, choose a plan and pay by UPI from a phone with the shown link/QR, then enter the real 12-digit UTR. As the librarian, check the amount in your bank app and approve under **Payment verification**. Try a rejection with a reason too.
13. Download the student's ID card (PDF and PNG), scan its QR with a phone camera and confirm the verify page shows only name, membership ID, library, plan and validity.
14. Change a student's plan mid-term and check the credit and amount payable; cancel with a reason; reactivate; remove and restore a student.

### Mobile checklist additions (real phone)

1. Student: **Membership → choose plan → UPI**: tap *Open UPI app* (a UPI app should open with the library's ID and the exact amount), enter the UTR, attach a screenshot from the gallery and with the camera.
2. Student: **More → ID card**: share PNG and PDF.
3. Librarian: **More → Payment verification**: approve and reject; open the screenshot.
4. Librarian: **More → Verify an ID card**: scan a printed card QR (a student's app has no verify option).
5. Librarian: open a student → change plan, cancel, reactivate, remove, restore, ID card share.
