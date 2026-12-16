# SLMS project audit report

Date: 16 December 2026. Scope: the whole repository in `C:\Users\satya\Music\slms` (server, web client, Expo mobile app, docs) plus the public GitHub history of `Aryan23484Gupta/slms`.

Companion reports in this folder:

- [SECURITY_REPORT.md](SECURITY_REPORT.md)
- [DATABASE_AUDIT.md](DATABASE_AUDIT.md)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [TEST_REPORT.md](TEST_REPORT.md)
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)
- [PRODUCTION_READINESS_REPORT.md](PRODUCTION_READINESS_REPORT.md)

## 1. What the system is

Smart Library Management System for self-study libraries in India.

| Part | Stack | Hosting (current) |
|---|---|---|
| API (`server/`) | Node 22, Express 5 (ESM), Mongoose 9, express-validator, helmet, express-rate-limit, multer, bcrypt, JWT, pdf/xlsx exports | Render (`slms-tjed.onrender.com`) |
| Database | MongoDB Atlas (`mongodb+srv`, a replica set) | Atlas |
| Web (`client/`) | React 19 + Vite, served as a static SPA | Vercel (`slms-76626.vercel.app`) |
| Mobile (`mobile/`) | Expo SDK 58, expo-router, EAS Build + EAS Update (channels `preview`, `production`, runtime policy `appVersion`) | APK via EAS |
| Media | Supabase Storage (`slms-media`) for photos and logos; local disk for gallery images and UPI screenshots | Supabase / Render disk |

Roles: admin, librarian (one owner per library), student (one account per library). Main features: libraries and approval, students, seats and shifts, memberships with plans, payments (cash, UPI with UTR approval, Razorpay), attendance by QR, ID cards with verification, lockers, expenses and profit, refer & earn, announcements, notifications (email, SMS, Expo push), reports and exports.

## 2. Method

1. Staged every source file from the device folder and kept a pristine copy to diff against.
2. Read the server end to end (routes, middleware, controllers, services, models, validators, config), then the web and mobile API layers, auth storage and build config.
3. Cloned the public GitHub repository and scanned all 24 pushed commits for secrets.
4. Ran the existing test suites before any change (server 139/139) to get a baseline.
5. Fixed problems in small steps and re-ran the suites after each step.
6. Wrote new security and concurrency tests that attack the running API (`server/tests/security.test.js`).

## 3. Findings summary

Severity is for this application as deployed (Render + Atlas + Vercel + APK).

| # | Area | Finding | Severity | Status |
|---|---|---|---|---|
| 1 | Auth | Logout did not invalidate the JWT; a stolen token stayed valid for 7 days after the user logged out | High | **Fixed**: per-token `jti` and a `revokedTokens` collection with TTL |
| 2 | Auth | Login rate limit was per IP only; one account could be brute-forced from many IPs | Medium | **Fixed**: per-account limiter, 429 `ACCOUNT_LOCKED` |
| 3 | Auth | Forgot-password waited for SMTP, so response time revealed whether an account exists | Low | **Fixed**: email sent in the background |
| 4 | Input | No global rejection of `$`-prefixed keys or prototype keys in bodies | Medium (defence in depth; validators already cast most fields) | **Fixed**: `middleware/sanitize.js` on all bodies, queries and multipart |
| 5 | Payments / DB | "Mark payment paid" and "activate pending membership" were two separate writes; a crash between them left a paid payment with a pending membership | High (money taken, service not given) | **Fixed**: one MongoDB transaction, plus a scheduler job that repairs any old cases |
| 6 | DB | Two simultaneous membership requests could both create a pending membership | Medium | **Fixed**: partial unique index `one_pending_membership_per_student`, 409 `REQUEST_PENDING` |
| 7 | Validation | Impossible dates (`2026-99-99`) were silently replaced by the default range | Low | **Fixed**: real-date check, 422 |
| 8 | Uploads | Some upload routes had no upload rate limit | Low | **Fixed**: `uploadLimiter` added |
| 9 | Ops | `/health` was the only health check and did not say if the database was usable | Low | **Fixed**: `/health/ready` returns 503 while MongoDB is down |
| 10 | Ops | Behind Render's proxy, `trust proxy` was off unless set, so every user shared one IP for rate limiting | Medium | **Fixed**: defaults to `1` when Render's `RENDER` variable is set |
| 11 | Config | `server/.env.example` had been deleted from git (commit 6f5759e); `client/.env.example` missing | Low | **Fixed**: complete templates restored with placeholders only |
| 12 | Build | `server/` and `client/` `package.json` depended on the repo root (`"smart-library-management-system": "file:.."`), so `npm ci` installed the whole repo inside itself | Medium (broken/slow installs) | **Fixed**: dependency removed from both |
| 13 | Build | `package-lock.json` was git-ignored in server and client, so deploys were not reproducible | Medium | **Fixed**: lock files no longer ignored |
| 14 | Dependencies | `exceljs` → `unzipper` 0.10 had 2 high advisories (Zip Slip on extract) | Low in practice (the app only writes xlsx) | **Fixed**: override `unzipper ^0.12.5` |
| 15 | Seeding | Demo seed could run against production; admin password policy not enforced | Medium | **Fixed**: `--demo` refused in production unless `ALLOW_DEMO_SEED=true`; admin password ≥ 12 chars with letters and digits in production; password change signs the admin out everywhere |
| 16 | Web | No security headers on the Vercel-hosted SPA | Low | **Fixed**: `vercel.json` headers (nosniff, frame DENY, HSTS, Referrer-Policy, Permissions-Policy); a CSP is **not** added (untested in a browser) |
| 17 | Web | Build silently used `localhost` when `VITE_API_URL` was unset | Low | **Fixed**: build warns when it is unset or not HTTPS |
| 18 | Web | JWT kept in `localStorage` (readable by any XSS) | Medium | **Open**: moving to an httpOnly cookie changes the auth flow; needs your approval |
| 19 | Mobile | Android package `com.example.smartlibrary` | Blocker for Play Store | **Open**: changing it creates a new app identity; needs your decision |
| 20 | Storage | Gallery images and UPI screenshots on local disk; Render's disk is wiped on every deploy | High for data durability | **Open**: needs a Render persistent disk or moving these to Supabase |
| 21 | Ops | Render free tier sleeps; Atlas M0 has no automated backups | Medium | **Open**: plan/tier decision |
| 22 | Process | Server error handling | — | `unhandledRejection` is now logged instead of being silent |

Already strong before the audit (verified by reading and by the new attack tests): request validation on every route, role checks, library scoping of every query (cross-library IDs return 404), magic-byte checks on uploads, private UPI screenshots, compare-and-set updates for money and seat changes, unique indexes (UTR, receipt numbers, card tokens), Razorpay signature checks, bcrypt hashing, helmet, CORS allow-list, body size limit.

## 4. Code quality and cleanup

- No orphan modules were found in server, client or mobile (every file is imported).
- No unused dependencies were found. Expo runtime peers that look unused are required by Expo and were kept.
- No `console.log` or `debugger` statements in client or mobile source.
- The only dependency removed is the self-reference `file:..` in server and client.
- No files were deleted.

## 5. Record of changed files

All changes are in the working tree only. Nothing was committed, pushed, deployed or published.

New files:

- `server/middleware/sanitize.js`: rejects operator and prototype keys
- `server/models/RevokedToken.js`: revoked token ids with TTL
- `server/tests/security.test.js`: 18 security and concurrency tests
- `server/.env.example`, `client/.env.example`: configuration templates (placeholders only)
- `docs/PROJECT_AUDIT_REPORT.md`, `docs/SECURITY_REPORT.md`, `docs/API_DOCUMENTATION.md`, `docs/DATABASE_AUDIT.md`, `docs/TEST_REPORT.md`, `docs/DEPLOYMENT_GUIDE.md`, `docs/PRODUCTION_READINESS_REPORT.md`

Modified files (server):

- `app.js`: sanitize middleware, `Cache-Control: no-store` on `/api`
- `server.js`: logs unhandled promise rejections
- `config/env.js`: `MONGODB_MAX_POOL_SIZE`, `RATE_LIMIT_ACCOUNT_LOGIN_MAX`, trust proxy on Render
- `config/db.js`: pool size, majority writes, transaction detection, `withTransaction`, guard index
- `middleware/auth.js`: checks revoked tokens
- `middleware/rateLimiters.js`: per-account login limiter
- `middleware/validate.js`: operator-key check for multipart bodies
- `middleware/errorHandler.js`: 409 `REQUEST_PENDING`
- `models/index.js`: exports `RevokedToken`
- `controllers/authController.js`: logout revokes token; forgot-password does not wait for email
- `routes/authRoutes.js`, `routes/meRoutes.js`, `routes/libraryRoutes.js`, `routes/index.js`: limiters, `/health/ready`
- `services/payments.js`, `services/memberships.js`, `services/scheduler.js`: transaction and self-repair job
- `utils/security.js`: `jti` in tokens
- `validators/common.js`: real-date check
- `seeders/seed.js`: production guards
- `tests/api.test.js`: re-login after logout (logout now revokes the token)
- `package.json`, `package-lock.json`, `.gitignore`

Modified files (client): `package.json`, `package-lock.json`, `.gitignore`, `vercel.json`, `vite.config.js`.

Modified docs: `docs/API.md` (one line at the top pointing to `API_DOCUMENTATION.md`).

Mobile: no files changed. Your uncommitted keyboard fix and shift-wise free seats changes are untouched.

Line endings of every edited file match the original (CRLF files stayed CRLF).
