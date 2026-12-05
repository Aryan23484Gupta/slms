# Smart Library Management System (SLMS)

A multi-library platform (web + Android/iOS app) for **self-study libraries in India** (the kind students visit to study, not book lending).
Students find a library by state and district, join it, and use a signed QR code to check in and out.
Librarians manage students, seats, memberships, fees, attendance and reports. A platform admin approves libraries before they become visible.

- **Frontend:** React 19 + Vite, Tailwind CSS 4, React Router 7, Axios, Recharts, Lucide icons, html5-qrcode
- **Backend:** Node.js (>= 20.12) + Express 5, MongoDB + Mongoose 9, JWT, bcrypt, express-validator, Helmet, CORS, rate limiting
- **Mobile app:** React Native + Expo SDK 58, Expo Router, expo-camera (QR scanning), expo-secure-store, react-native-svg ([mobile/README.md](mobile/README.md))
- **Documents & integrations:** qrcode, jsPDF (PDF receipts/reports), ExcelJS (Excel exports), Nodemailer (email), Twilio/webhook SMS, Razorpay (online payments), Expo push notifications

> Status: feature-complete for the specification. See [docs/TESTING.md](docs/TESTING.md) for exactly what has and has not been verified.

---

## Features

| Area | What you get |
|---|---|
| Discovery | Country → State/UT (all 36) → City/District (795 districts) cascading searchable selectors; server-side filtering by name, PIN code, available seats, facilities and plan type; pagination; open-now badge; join-code lookup |
| Authentication | Separate librarian / student / admin logins; librarian signup creates the library with a unique **Library ID** (`LIB-XXXXXXXX`) and **join code**; admin approval; email-or-mobile login; forgot/reset password; JWT with server-side revocation (password change, deactivation) |
| Students | Online self-registration per library or manual registration by the librarian (temporary password shown once); search by name, mobile, email, student ID or member no. / membership ID; filters (membership status, cancelled, inactive, removed); profile with membership, attendance, study hours, payments, QR card and **membership history timeline**; activate/deactivate; **remove from the library with a reason** (account, payments and history kept; entry blocked) and restore |
| Entry & exit | Camera QR scanning (auto / check-in / check-out modes) plus USB-scanner input; manual check-in/out; duplicate check-in prevention (database-enforced); membership, plan-hours and opening-hours checks; live "currently inside" list; automatic check-out of forgotten sessions; overnight sessions handled |
| Seats | Floors, rooms, numbered seats (bulk create); visual layout; available / occupied / reserved / maintenance; fixed (reserved) and flexible seating; manual assignment and automatic allocation; atomic updates so two students can never share a seat |
| Memberships | Custom plans (duration, price, access hours, seat type, sale window, status); plan **benefits**; assign, renew (queued after the current plan), **change plan with a prorated price-difference preview and confirm step**, cancel (**reason required**, student notified), **reactivate** (resume remaining days or renew); student requests (pay at desk) activated on payment confirmation; automatic activation/expiry; plan snapshots keep history intact |
| Payments | **UPI to the library's own UPI ID** (set by the owner in Settings): UPI link and QR for the exact amount, student submits the UTR (validated, duplicates refused, optional private screenshot), librarian **approves or rejects with a reason** in *Payment verification*; a UTR never activates a plan by itself. Cash and UPI tracking, pending dues and reminders, librarian confirmation, partial/full refunds, PDF receipts with sequential receipt numbers; Razorpay Checkout with server-side signature + payment verification and webhook (enabled only when keys are configured) |
| Reports | Daily/weekly/monthly attendance, student-wise attendance %, first entry / last exit, study hours, revenue (by day/month, method, plan), seat occupancy (peak, utilisation, busy hours, by area), memberships and registrations - all with date filters and **PDF / Excel** export |
| ID cards | Student ID card with photo, membership ID, plan and validity; download as **PDF or PNG** (web and app); its QR is scanned by the library's librarian for check-in/out, and only that library's librarians can verify the card (students and other libraries cannot) |
| Notifications | In-app notification centre for UTR submission/approval/rejection, plan changes, cancellation, removal, registration, activation, renewal, expiry, payment confirmation/reminders, announcements and schedule changes; optional email (SMTP) and SMS (Twilio or HTTP webhook) |
| Mobile app | One Android/iOS app with the same features as the website for students (offline entry QR code, plan enrolment with UPI + UTR, payment status, ID card share, history, attendance and study-hours charts, receipts) and librarians (camera QR scanner, who's inside, students with filters, change plan / cancel / reactivate / remove / restore, payment verification, plans and benefits, payment & UPI settings, ID cards, card verification scanner); optional push notifications |
| Security | bcrypt, signed JWT, role-based authorisation, library-level data isolation on every query, Helmet, CORS allow-list, auth rate limiting, HMAC-signed QR codes (no secrets inside), upload type + magic-byte checks, audit log |

## Project structure

```
slms/
├── client/                 React app (Vite)
│   └── src/
│       ├── assets/  components/ (ui kit, charts, scanner, seat layout, dialogs)
│       ├── context/ (auth, toasts)   hooks/ (useFetch, config)   services/ (api, razorpay)
│       ├── layouts/ (public, auth, dashboard)   routes/ (routes, guards)   utils/
│       └── pages/ auth/  library/  librarian/  student/  admin/  shared/
├── server/                 Express API
│   ├── config/ controllers/ middleware/ models/ routes/ services/ utils/ validators/
│   ├── seeders/            locations (India), admin, optional demo data
│   ├── tests/              unit + end-to-end API tests (node:test)
│   ├── app.js  server.js
├── mobile/                 Android/iOS app (Expo + React Native) - see mobile/README.md
│   └── src/ app/ (screens)  components/  context/  hooks/  lib/  api/
├── docs/                   API reference, endpoint inventory, tests, deployment guide
└── scripts/dev.mjs         runs API + web together
```

MongoDB collections: `users, libraries, countries, states, cities, membershipPlans, studentMemberships, seats, attendance, payments, notifications, announcements, auditLogs, counters`.

## Installation

### Prerequisites
- **Node.js 20.12 or newer** (22 LTS recommended)
- **MongoDB 6.0+** running locally, or a MongoDB Atlas connection string

### 1. Install dependencies
```bash
npm run install:all          # installs server/ and client/
```

### 2. Configure the API
```bash
cp server/.env.example server/.env
```
Edit `server/.env` and set at least `MONGODB_URI`, `JWT_SECRET`, `QR_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

The client needs no configuration in development (Vite proxies `/api` to `http://localhost:5000`). See `client/.env.example` for production options.

### 3. Seed the database
```bash
npm run seed                 # India: 36 states/UTs + 795 districts, and the platform admin
npm run seed:demo            # optional: adds clearly-labelled demo libraries, students and 75 days of history
```
Demo logins (password `Demo@1234`): librarian `demo.librarian@example.com`; students `demo.student1@example.com` … `demo.student24@example.com` at *Demo Study Library* (Hyderabad, Telangana). The admin uses `ADMIN_EMAIL` / `ADMIN_PASSWORD` at `/admin/login`.

### 4. Run
```bash
npm run dev                  # API on http://localhost:5000, web app on http://localhost:5173
```
Or separately: `npm --prefix server run dev` and `npm --prefix client run dev`.

### 5. Mobile app (optional)
```bash
npm run install:mobile       # needs Node.js 22.13+
npm run mobile               # starts Expo; open it with the Expo Go app on a phone on the same Wi-Fi
```
See [mobile/README.md](mobile/README.md) for configuration, push notifications and building APK/AAB/IPA files with EAS.

What changed in the Dec 2026 web + Android parity release: [docs/PARITY_RELEASE.md](docs/PARITY_RELEASE.md). API references: [endpoint inventory](docs/API_INVENTORY.md), [API conventions](docs/API.md), and [deployment setup](docs/DEPLOYMENT.md).

## Typical flows
1. **Librarian** registers at `/librarian/signup` → library is *pending*. They can already add seats, plans and settings.
2. **Admin** logs in at `/admin/login` → *Library approvals* → reviews and approves (or rejects/suspends with a reason).
3. **Student** opens *Find a library* → picks state, district and library → *Join library* → chooses a plan and **Cash** or **UPI** (or online if Razorpay is configured). For UPI the form shows the library's UPI ID and QR, and the student enters the UTR and amount before sending; a wrong amount can't be sent.
4. For UPI the student pays the library's UPI ID and enters the UTR → the **librarian** checks the bank statement and approves in *Payment verification* (or confirms a cash payment / assigns a plan directly) → membership becomes active.
4a. The student downloads the **ID card**; the librarian scans it at the desk to check the student in or out, or to verify the membership.
5. At the entrance the librarian keeps **Entry & Exit** open; the student shows the QR code from their dashboard → check-in (seat auto-allocated) → scan again to check out.

## Configuration notes
- **UPI:** no server keys. Each library owner sets the UPI ID under *Settings → Payments & UPI*. Screenshots are stored in `PRIVATE_UPLOAD_DIR` (persistent, not public, git-ignored).
- **ID card QR codes** link to `VERIFY_BASE_URL` (defaults to `CLIENT_URL`); set it to the public web address before printing cards.
- **Transactions:** plan changes, approvals, reactivation and removal need a MongoDB replica set (Atlas is one).
- **Camera scanning needs HTTPS** (or `localhost`). A USB/Bluetooth barcode scanner works anywhere through the text box.
- **Email:** set `SMTP_*`. Without SMTP, messages (including password-reset links) are printed to the API console in development.
- **SMS:** `SMS_PROVIDER=twilio` (with Twilio credentials) or `SMS_PROVIDER=webhook` (POSTs `{to, message}` to your relay, e.g. for MSG91/Fast2SMS).
- **Razorpay:** set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`; point the webhook (`payment.captured`, `order.paid`) to `POST /api/payments/gateway/webhook`. Online payment buttons stay hidden until keys are set.
- **Time zone:** days, reports and opening hours use each library's time zone (default `Asia/Kolkata`). A session that crosses midnight is counted in full on its check-in day (shown as "+1 day" in reports).
- **Mobile push:** `PUSH_PROVIDER=expo` sends every in-app notification to the user's phone too (needs a development/store build; see [mobile/README.md](mobile/README.md)).
- **Scheduler:** activation/expiry of memberships, expiry and payment reminders, and auto check-out run every 15 minutes in-process. With several API instances, set `ENABLE_SCHEDULER=true` on exactly one.

## Scripts
| Command | Description |
|---|---|
| `npm run dev` | API + web in watch mode |
| `npm run seed` / `npm run seed:demo` | Seed locations + admin (and demo data) |
| `npm test` | Server tests (unit tests always; API workflow tests when `MONGODB_URI_TEST` is reachable) |
| `npm run build` | Production build of the web app (`client/dist`) |
| `npm start` | Start the API (set `SERVE_CLIENT=true` to also serve `client/dist`) |
| `npm run install:mobile` / `npm run mobile` | Install / start the Expo mobile app |
| `npm run test:mobile` | Mobile app unit tests |

## Documentation
- [API reference](docs/API.md)
- [Testing report](docs/TESTING.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [Mobile app](mobile/README.md)

## Data attribution
State/UT and district data comes from the `india-regions` dataset (version 2026-11-23, source themapsdaily.com), licensed **CC-BY-4.0**; claimed-only territories are excluded. It reflects recent changes such as Kerala's renaming to *Keralam* (August 2026; "Kerala" still works as a search alias).
