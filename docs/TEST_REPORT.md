# SLMS test report

Date: 16 December 2026. All numbers below come from runs in the audit sandbox (Linux, Node 22, MongoDB 8.0 installed from conda-forge). No test touched production or production data; every database used was a throwaway local one that the suite drops before it starts.

## 1. Summary

| Suite | Before audit | After audit |
|---|---|---|
| Server (`server/`, `npm test`), MongoDB one-node replica set | 139 / 139 pass | **157 / 157 pass** (139 existing + 18 new) |
| Server, standalone MongoDB (no transactions) | not run | **157 / 157 pass** (the rollback test detects no transactions and checks the fallback path) |
| Mobile unit tests (`mobile/`, `npm test`) | 26 / 26 | **26 / 26** (no mobile code changed) |
| Web production build (`client/`, `vite build` with `VITE_API_URL=https://slms-tjed.onrender.com/api`) | builds | **builds**; 1.8 MB `dist`, largest chunks: Charts 445 KB, index 406 KB, esm 368 KB |
| Secret scan of the built web bundle | — | **no secrets found** |
| Android JS bundle (`npx expo export --platform android`, production env) | — | **exit 0**, Hermes bundle 3.8 MB |

Nothing failed at the end. During the work, three existing tests failed because of intended behaviour changes, and were fixed as described in section 4.

## 2. Server tests by file

| File | Tests | What it covers |
|---|---|---|
| `unit.test.js` | 43 | Pure helpers: library time-zone days, date ranges, plan periods and renewals, membership status, signed QR payloads and tamper detection, opening hours |
| `api.test.js` | 26 | End-to-end API flows: signup and login, library approval, locations, seats and plans, role checks, memberships and payments, check-in/out, study hours |
| `shifts.test.js` | 20 | Shifts, booking a seat per shift (no double booking, concurrent requests), capacity, UTR payment activation, shift changes, shift-wise attendance |
| `storage.test.js` | 16 | Photo and logo storage through the Supabase API (mocked): image checks, re-encoding, safe deletes, outage handling, permissions |
| `workflows.test.js` | 16 | UPI settings and UTR approve/reject, plan change with proration, cancel, reactivate, student search, ID cards, remove student, dashboard numbers |
| `security.test.js` | 18 | **New.** Attacks and races, listed below |
| `lockers.test.js` | 8 | Lockers |
| `expenses.test.js` | 5 | Expenses and profit, owner-only editing |
| `referrals.test.js` | 5 | Refer & earn |
| **Total** | **157** | |

Command used:

```bash
cd server
MONGODB_URI_TEST='mongodb://127.0.0.1:27017/slms_test?replicaSet=rs0' npm test
```

## 3. New security and concurrency tests (`server/tests/security.test.js`)

1. Requests without a token, or with a forged, expired, `alg: none` or role-swapped token → 401
2. Logout revokes that token; logout from all devices revokes every token
3. Login errors do not reveal whether an account exists
4. Brute force: an account is locked after repeated failed logins, from any IP
5. Passwords are stored as bcrypt hashes and never returned
6. Students cannot call librarian or admin APIs; librarians cannot call admin or student APIs
7. IDOR: a librarian of another library gets 403/404 for every record of library 1 (about 36 routes)
8. IDOR: a student cannot read or act on another student's records
9. Mass assignment: role, library, membership and counters cannot be set by the client
10. NoSQL operator injection and prototype-pollution keys are refused
11. Invalid ids, missing, empty, null and oversized fields get 4xx (never 500)
12. File uploads: only real images, size-limited, never served from the private folder
13. Security headers, no caching of API data, CORS and safe error messages
14. Duplicate concurrent membership requests create exactly one pending membership
15. Double payment confirmation: concurrent confirms process the payment once
16. Transaction rollback: when activation fails inside the transaction, the payment stays pending
17. Self-healing: a paid payment whose membership is still pending is activated by the scheduler
18. Two students can never get the same seat, even at the same instant

Two of these failed on the first run and exposed real bugs, which were then fixed:

- Test 14: 4 of 6 concurrent requests created a pending membership. Fixed with the partial unique index (DATABASE_AUDIT.md, D2). After the fix, exactly 1.
- Test 11: the impossible date `2026-99-99` returned 200 (silently replaced by the default range). Fixed with a real-date check; now 422.

## 4. Existing tests changed

| Test | Why it changed |
|---|---|
| `api.test.js`, logout with push token | It reused the token after logout. Logout now revokes the token, so the test now asserts the old token gets 401 and logs in again. This is the intended new behaviour. |
| (none removed) | No test was deleted, skipped or weakened. |

A first version of `/health` returned 503 without a database and broke a test that expects liveness to be 200; the design was changed instead of the test (`/health` stays 200, new `/health/ready` gives 503).

## 5. Dependency audit (`npm audit`)

| Package | Before | After |
|---|---|---|
| server | 7 (2 high, 5 moderate) | 5 moderate, no fix without breaking exceljs; not reachable from requests |
| client | 0 | 0 |
| mobile | 7 moderate (Expo tooling) | 7 moderate, fix would downgrade Expo; not changed |

Server tests were re-run after the `unzipper` override: 157 / 157.

## 6. Not tested (needs you or a real environment)

- The app on a real Android phone after these changes (the server changes are backward compatible; no mobile code changed).
- Browser end-to-end run of the web app in this audit (the build was checked, pages were not clicked through).
- Real Razorpay payments, SMTP email, SMS and Expo push delivery.
- The deployed Render API, Vercel site and Atlas cluster.
- Load testing at production scale.

See PRODUCTION_READINESS_REPORT.md for how to run these before go-live.
