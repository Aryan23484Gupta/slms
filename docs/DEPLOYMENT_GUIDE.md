# SLMS deployment guide (Render + Vercel + Atlas + EAS)

Date: 16 December 2026. This guide is for the setup you use today: API on Render, web app on Vercel, database on MongoDB Atlas, Android app through EAS. The longer generic guide (single server, Nginx, PM2, Razorpay webhooks, SMTP, SMS, push) is [DEPLOYMENT.md](DEPLOYMENT.md); where the two differ, this one is newer.

**Nothing in this guide was run against your live services.** Every step that deploys or publishes is for you to do (or to approve).

## 0. What this release needs from you

| Item | Needed for | Action |
|---|---|---|
| Node 22 on Render | `server/package.json` requires `node >=22` | Render → Environment → `NODE_VERSION=22` (or keep `engines`, which Render reads) |
| `RATE_LIMIT_ACCOUNT_LOGIN_MAX` | Optional; default 10 | Leave unset unless you want a different lock threshold |
| `MONGODB_MAX_POOL_SIZE` | Optional; default 20 | Leave unset on the free/starter plan |
| Render health check path | Restart a broken instance | Set to `/api/health/ready` |
| `VITE_API_URL` on Vercel | Web app must call the Render API | `https://slms-tjed.onrender.com/api` (your local `client/.env` has it commented out) |
| `ADMIN_PASSWORD` | Seeding admin in production now needs 12+ chars with letters and digits | Change it before you run the seed in production |
| Persistent storage for gallery images and UPI screenshots | Render's disk is wiped on every deploy | Add a Render persistent disk and point `UPLOAD_DIR` / `PRIVATE_UPLOAD_DIR` at it, or keep these on Supabase later (code change) |

No database migration is needed. On first start the API creates the new indexes (`revokedTokens` TTL, `one_pending_membership_per_student`). If the second one fails because a student already has two pending requests, the server logs it and keeps running; see DATABASE_AUDIT.md section 5.

## 1. Before you deploy

```bash
# on your computer, in the repo
cd server && npm ci && npm test        # needs MONGODB_URI_TEST pointing at a LOCAL/throwaway database
cd ../client && npm ci && npm run build
cd ../mobile && npm ci && npm test
```

Never point `MONGODB_URI_TEST` at Atlas production: the test suite drops its database.

Commit `server/package-lock.json` and `client/package-lock.json` (they are no longer git-ignored) so Render and Vercel install exactly the tested versions.

## 2. Database (Atlas)

1. Cluster: M10+ for production (M0 has no automated backups). Region Mumbai (`ap-south-1`) is closest to Indian users and to Render Singapore.
2. Database user with `readWrite` on the app database only.
3. Network access: Render's outbound IPs (paid plans list them), otherwise `0.0.0.0/0` with a long random password.
4. Connection string goes only into Render's environment as `MONGODB_URI`. Atlas is a replica set, so transactions are on automatically. At startup the API logs `MongoDB connected: ... (transactions enabled)`; if it says `unavailable`, you are not on a replica set.
5. Turn on backups and do one test restore into a separate cluster.

## 3. API (Render)

Service settings:

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/api/health/ready` |
| Instances | 1 (or set `ENABLE_SCHEDULER=true` on exactly one instance) |

Environment (full list with comments in `server/.env.example`):

```ini
NODE_ENV=production
MONGODB_URI=<from Atlas>
JWT_SECRET=<64+ random chars>
QR_SECRET=<different 64+ random chars>
CLIENT_URL=https://slms-76626.vercel.app
CORS_ORIGINS=https://slms-76626.vercel.app
VERIFY_BASE_URL=https://slms-76626.vercel.app
APP_TIMEZONE=Asia/Kolkata
SUPABASE_URL=...
SUPABASE_SERVICE_ROLE_KEY=...
SUPABASE_BUCKET_NAME=slms-media
ENABLE_SCHEDULER=true
# TRUST_PROXY is now set to 1 automatically on Render (RENDER=true). Set it only if you add another proxy in front.
```

Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Changing `JWT_SECRET` signs everyone out; changing `QR_SECRET` invalidates printed QR codes.

Free plan note: the service sleeps after 15 minutes idle and the first request then takes up to a minute. `services/keepAlive.js` pings `RENDER_EXTERNAL_URL` every 10 minutes to reduce this, but Render's free hours still apply. A paid instance is recommended for real libraries.

After deploy, check:

```bash
curl -s https://slms-tjed.onrender.com/api/health        # 200, liveness
curl -s https://slms-tjed.onrender.com/api/health/ready  # 200 {"status":"ready"} when Atlas is reachable
curl -sI https://slms-tjed.onrender.com/api/config | grep -i -E "cache-control|x-content-type|strict-transport"
```

Admin account: run `npm run seed` once from Render's shell (it creates or updates only the admin). `npm run seed:demo` is refused in production unless `ALLOW_DEMO_SEED=true`; do not set that on the live database.

## 4. Web app (Vercel)

| Setting | Value |
|---|---|
| Root directory | `client` |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output | `dist` |
| Env | `VITE_API_URL=https://slms-tjed.onrender.com/api`, `VITE_APP_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE` |

`client/vercel.json` now adds security headers and long caching for `/assets/*`. The build prints a warning if `VITE_API_URL` is missing or not HTTPS.

Content-Security-Policy (optional, test first). Add as `Content-Security-Policy-Report-Only` in `vercel.json`, use the app for a day (login, payments with Razorpay, photo upload, ID card, QR scan), check the browser console, then switch to enforcing:

```
default-src 'self'; script-src 'self' https://checkout.razorpay.com; connect-src 'self' https://slms-tjed.onrender.com https://*.supabase.co https://lumberjack.razorpay.com; img-src 'self' data: blob: https://*.supabase.co https://slms-tjed.onrender.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-src https://api.razorpay.com https://checkout.razorpay.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

This policy was not tested in a browser during the audit.

## 5. Android app (EAS)

- The audit changed **no mobile code**, so no OTA update or new APK is needed for it. The server changes are backward compatible with the installed app (after logout the app already throws its token away).
- JS-only changes: `npx eas-cli update --channel preview --environment preview --platform android --message "..."` from `mobile/` (only with your go-ahead).
- Native changes need a version bump and `npx eas-cli build -p android --profile preview`.
- **Play Store:** `ANDROID_PACKAGE=com.example.smartlibrary` in `eas.json` will be rejected by Google Play. Pick a real id (for example `in.yourbrand.smartlibrary`) before the first store build. This is a new app identity: existing APK users must install the new app once, and OTA updates for the old id stop.
- Production profile builds an `app-bundle` on channel `production`; nothing has been published to it.

## 6. Rollback

- Render: "Rollback" to the previous deploy. The new collections and index are harmless to the old code (it ignores them).
- Vercel: promote the previous deployment.
- Tokens issued by the new version carry a `jti`; the old version ignores it, so rolling back does not sign anyone out (but logout revocation stops until you roll forward).

## 7. After go-live

- Watch Render logs for `unhandledRejection` and 5xx.
- Add uptime monitoring on `/api/health/ready` (UptimeRobot, Better Stack).
- Add error tracking (Sentry or similar) when convenient.
- Check the logs for `[scheduler]` lines with `paidPendingActivated` above 0; that means a paid payment had to be repaired and is worth a look.
