# SLMS security report

Date: 16 December 2026. Method: code review against the OWASP Top 10 (2021) and OWASP API Security Top 10 (2023), plus automated attacks against a running API on a throwaway test database (`server/tests/security.test.js`). No production system or production data was touched.

"Tested" below means an automated test sends the attack to the real Express app with a real MongoDB and checks the answer. "Reviewed" means checked by reading code only.

## 1. Results by area

### Authentication (OWASP A07, API2)

| Check | Result | How verified |
|---|---|---|
| Missing, forged (wrong secret), expired, `alg: none` and role-swapped tokens | 401 | Tested |
| Logout revokes the token used; "all devices" revokes every token | Fixed in this audit; 401 afterwards | Tested |
| Password change / reset signs out other sessions (`tokenVersion`) | Works | Tested (existing suite) |
| Login errors identical for unknown account and wrong password | Yes | Tested |
| Brute force on one account from many IPs | Fixed: account locked (429 `ACCOUNT_LOCKED`) after `RATE_LIMIT_ACCOUNT_LOGIN_MAX` failures in 15 min | Tested (limit 5 in test) |
| Per-IP login, signup, reset, upload, verify and general API limits | Present | Reviewed; per-IP needs `trust proxy` right (now automatic on Render) |
| Passwords hashed with bcrypt, never returned by the API | Yes | Tested |
| Password policy 8–72 chars, letters + digits | Yes | Reviewed |
| Reset tokens single use, 30 min, stored hashed | Yes | Reviewed |
| Forgot-password timing leak | Fixed (email not awaited) | Reviewed |

Remaining: tokens issued before this release have no `jti`, so logout cannot revoke them; they expire within 7 days of issue. "Log out from all devices" still revokes them.

### Authorization, RBAC and IDOR (A01, API1, API3, API5)

| Check | Result | How verified |
|---|---|---|
| Student calling librarian or admin APIs; librarian calling admin or student APIs | 403 | Tested |
| Librarian of library B reading or changing about 36 kinds of library A's records (students, memberships, payments, seats, shifts, lockers, expenses, attendance, announcements, plans, receipts, exports) | 403/404 every time, no data | Tested |
| Student reading or acting on another student's records | 403/404 | Tested |
| Mass assignment of `role`, `library`, `tokenVersion`, membership status, counters | Ignored | Tested |
| Owner-only settings (plans, payment settings, expenses, referral settings) | Enforced by `libraryOwnerOnly` | Tested (existing suite) |

### Injection (A03)

| Check | Result | How verified |
|---|---|---|
| NoSQL operators in JSON bodies (`{"email":{"$ne":null}}`) | 400 `INVALID_FIELD_NAME` (new global filter) and validators reject non-strings | Tested |
| `__proto__` / `constructor` keys | 400 | Tested |
| Operator syntax in query strings (`?search[$regex]=`) | Inert: Express 5's simple parser keeps it a literal key; 200 with no effect | Tested |
| Regex search input | Escaped before use | Reviewed |
| Invalid ObjectIds, missing / empty / null / oversized fields | 4xx, never 500 | Tested |
| Bodies over 200 KB | 413 | Tested |

### Uploads

| Check | Result | How verified |
|---|---|---|
| Non-image file renamed `.png` | Rejected (magic-byte check) | Tested |
| Oversized image (3 MB, limit 2 MB) | 400 | Tested |
| UPI screenshots and server files not reachable by URL (`/private-uploads/...`, `/uploads/../server.js`) | 404 (screenshots are served only through an authorised route) | Tested |
| Upload rate limits | Present on every upload route (four were added) | Reviewed |

### Security misconfiguration and headers (A05, API8)

| Check | Result | How verified |
|---|---|---|
| helmet headers on API (nosniff, frame deny, HSTS in production, CSP when serving the web app) | Yes | Tested |
| `Cache-Control: no-store` on API answers | Added | Tested |
| CORS only for configured origins | Yes | Tested |
| Error messages hide stack traces in production | Yes | Tested |
| Vercel web headers | Added in `client/vercel.json` (no CSP, see below) | Reviewed only; takes effect on the next Vercel deploy |
| Server refuses to start in production with weak or example secrets | Yes | Reviewed |
| Demo seeding in production | Now refused unless `ALLOW_DEMO_SEED=true` | Reviewed |

### Payments (A04, API6)

- Razorpay order amount is computed on the server; signature and webhook HMAC are verified. Reviewed.
- UPI UTR numbers are unique per library (database index). Reviewed.
- Concurrent double confirmation of one payment changes it exactly once. **Tested.**
- Payment confirmation and membership activation are now one transaction; a failure rolls back both. **Tested** (forced failure).

### Secrets and git history (A02, A05)

- `server/.env` on your computer holds real secrets (Atlas URI, `JWT_SECRET`, Supabase service key and others). It is git-ignored. Its values were never printed or copied during this audit.
- The public repository `github.com/Aryan23484Gupta/slms` (24 pushed commits) was scanned for MongoDB URIs, JWT secrets, Supabase, Razorpay, Twilio, SMTP and Expo tokens, and private keys. **No real secret was found.** The only key-shaped value is the test fake `sb_secret_test`.
- Local commits that were never pushed could not be scanned from the cloud copy. Run `git log -p | findstr /i "mongodb+srv service_role rzp_"` locally before the next push to be sure.
- No rotation is needed based on what was scanned. Rotate immediately if `server/.env` was ever shared, pasted or committed in a local commit.
- The web bundle (`client/dist`) was scanned after a production build: no secrets.

### Vulnerable components (A06)

`npm audit` after the fixes:

| Package | Result |
|---|---|
| server | 5 moderate (glob, archiver, rimraf, all under exceljs). No fix without a breaking exceljs change; the app only writes xlsx files, so these paths are not reachable from requests. The 2 high `unzipper` advisories were fixed with an override. |
| client | 0 |
| mobile | 7 moderate inside Expo tooling (css-select, svg). The only "fix" is an Expo downgrade, so they were left. They affect build tooling, not the APK at runtime. |

### Logging and monitoring (A09)

Audit log records logins, role-sensitive changes and card checks. Unhandled promise rejections are now logged. There is no external error monitoring (Sentry or similar); see the readiness report.

## 2. Open risks (need your decision)

1. **Web token in `localStorage`.** Any XSS on the web app could read it. Moving to an httpOnly, SameSite cookie needs API and client changes and CSRF protection.
2. **No Content-Security-Policy on Vercel.** A CSP is the main defence for item 1, but a wrong CSP breaks the app (Razorpay, Supabase images, fonts), and it could not be tested in a real browser from here. A suggested starting policy is in DEPLOYMENT_GUIDE.md, to be tried with `Content-Security-Policy-Report-Only` first.
3. **Student signup says when an email is already registered in that library.** Needed for usability; signup is rate limited.
4. **Local admin password is shorter than the new production rule** (12+ characters). Change `ADMIN_PASSWORD` before re-seeding production.

## 3. What was not tested

- Real phone, real Razorpay, real SMTP/SMS/push delivery, the live Render and Vercel deployments, and Atlas network rules. Nothing was run against production.
- Browser-level XSS testing of every page (React escapes output by default; no `dangerouslySetInnerHTML` was found in the review).
