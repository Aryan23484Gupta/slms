# SLMS production readiness report

Date: 16 December 2026.

## Verdict

**Ready for a controlled launch with real libraries once the four "before go-live" items below are done.** The code is in good shape: every automated suite passes (server 157/157, mobile 26/26, web and Android bundles build), and the security and concurrency attacks in `server/tests/security.test.js` are all refused. What remains is mostly configuration and hosting decisions that need you, plus checks that only a real phone and the real services can do.

This is not a claim that the app is "secure" in general: it is what was tested, listed in SECURITY_REPORT.md and TEST_REPORT.md, and nothing more.

## Scorecard

| Area | Status | Notes |
|---|---|---|
| Authentication and sessions | Good | Token revocation on logout and per-account lockout added and tested |
| Authorization / tenant isolation | Good | IDOR sweep of about 36 routes across libraries and students passes |
| Input validation and injection | Good | Validators on every route plus a global operator-key filter; tested |
| Payments and money consistency | Good | Payment + activation is one transaction; double confirms and races tested; self-repair job |
| Database integrity | Good | Unique and partial indexes, majority writes; backups depend on Atlas tier |
| File storage durability | **Not ready** | Gallery images and UPI screenshots are on Render's disk, which is wiped on deploy |
| Web security headers | Partly | Headers added in `vercel.json`; no CSP yet; token in `localStorage` |
| Mobile release | Partly | Works as APK with OTA; **Play Store blocked** by `com.example` package id |
| Observability | Basic | Logs only; no uptime alert or error tracker |
| Hosting capacity | Depends on plan | Render free tier sleeps; Atlas M0 has no backups |
| Tests | Good | Automated suites pass; real-device and real-payment checks not done |
| Docs | Good | This set of reports plus the existing docs |

## Before go-live (blocking)

1. **Persistent storage for UPI screenshots and gallery images.** Add a Render persistent disk and set `UPLOAD_DIR` and `PRIVATE_UPLOAD_DIR` to it, or approve moving them to Supabase (a code change). Without this, payment proof screenshots disappear on every deploy.
2. **Backups.** Move Atlas to a tier with backups (M10+) or schedule `mongodump`, and test one restore.
3. **Deploy this version** of the API and web app (your approval needed) with the settings in DEPLOYMENT_GUIDE.md, including the health check `/api/health/ready` and `VITE_API_URL` on Vercel.
4. **Smoke test on the live system** with a test library: sign up, approve, add a student, UPI payment with UTR approval, Razorpay test payment, QR check-in from the phone, ID card verify, logout and log back in.

## Before Play Store (blocking for the store only)

5. Choose a real Android package id and build a new app (new identity; APK users reinstall once). Decision card posted in the thread.
6. Privacy policy page and Play data-safety form (the app handles names, phones, photos, payments).

## Recommended soon (not blocking)

7. Content-Security-Policy on Vercel, in report-only mode first (policy in DEPLOYMENT_GUIDE.md).
8. Move the web token from `localStorage` to an httpOnly cookie (needs approval; changes auth flow).
9. Paid Render instance so the API does not sleep.
10. Uptime alert on `/api/health/ready` and an error tracker.
11. Change the local `ADMIN_PASSWORD` to 12+ characters before seeding production.
12. Run `git log -p` locally for secrets in commits that were never pushed (the public history is clean).
13. Allow more than one librarian per library if libraries need staff accounts (product decision; today each library has one owner librarian).

## What was changed in this audit

See PROJECT_AUDIT_REPORT.md section 5 for the full file list. In short: 5 new code/config files, 24 modified server files, 5 modified client files, 7 new docs, 1 doc touched (`docs/API.md`), no mobile changes, no files deleted. All changes are uncommitted in your folder; nothing was committed, pushed, deployed or published.

## Known limits

- Tokens issued before this release cannot be revoked by logout (they expire within 7 days).
- Receipt numbers can have gaps after a failed (rolled-back) payment confirmation; they are never reused.
- Shift seat booking uses the Lock collection rather than transactions; it is tested for races and left unchanged.
- 5 moderate npm advisories in server (exceljs tooling) and 7 in mobile (Expo tooling) have no safe fix today and are not reachable from requests.
