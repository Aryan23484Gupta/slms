# Deployment guide

SLMS is a Node.js API (Express + MongoDB) and a static React app. You can deploy it in two ways:

- **A. Single service (recommended):** the API also serves the built React app from the same domain. This needs the fewest settings and no CORS setup, and the strict Content-Security-Policy is switched on.
- **B. Split:** the API runs on one host (Render, Railway, a VPS) and the React app on a static host (Vercel, Netlify, Cloudflare Pages).

Either way you need **Node.js 20.12+**, **MongoDB 6+** (MongoDB Atlas works well) and **HTTPS**. Browsers only allow camera access for QR scanning on HTTPS (or `localhost`).

## 1. Prepare production settings

Copy `server/.env.example` to `server/.env` on the server (or set the same variables in your host's dashboard). The minimum is:

```ini
NODE_ENV=production
PORT=5000
MONGODB_URI=mongodb+srv://slms_app:<password>@cluster0.xxxxx.mongodb.net/slms?retryWrites=true&w=majority
JWT_SECRET=<64+ random characters>
QR_SECRET=<a different 64+ random characters>
CLIENT_URL=https://library.example.com        # used in email links
VERIFY_BASE_URL=https://library.example.com   # printed in ID card QR codes (defaults to CLIENT_URL)
PRIVATE_UPLOAD_DIR=/var/lib/slms/private-uploads   # UPI payment screenshots, persistent and private
APP_TIMEZONE=Asia/Kolkata
TRUST_PROXY=1                                  # behind Nginx / a load balancer
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=<a strong password>
SUPABASE_URL=https://<project-ref>.supabase.co     # profile photos + library logos (docs/SUPABASE_STORAGE.md)
SUPABASE_SERVICE_ROLE_KEY=<secret key, server only>
SUPABASE_BUCKET_NAME=slms-media
```

Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

In production the server refuses to start if `JWT_SECRET` is shorter than 32 characters, `QR_SECRET` or `MONGODB_URI` is missing, either secret still has its example value, or the two secrets are the same. The seed script also refuses to create the admin while `ADMIN_PASSWORD` is still the example value.

> Changing `QR_SECRET` later makes every printed student QR code invalid. Changing `JWT_SECRET` signs everyone out.

> `VERIFY_BASE_URL` must be the public address of the **web app** (where `/verify/<token>` is served), because it is printed inside every ID card QR code. Choose it before printing cards; if it changes, regenerate or reprint the cards. ID card tokens are random and stored in the database, so they do not depend on any secret.

New in this release: `VERIFY_BASE_URL`, `PRIVATE_UPLOAD_DIR` and `RATE_LIMIT_VERIFY_MAX` (card checks per minute per IP, default 30). No new secrets are required. Existing databases need no migration: new fields have defaults, and MongoDB builds the new indexes (unique UTR, card token) when the API starts.

Optional integrations (each stays off until it is configured):

| Feature | Settings |
|---|---|
| Email (password reset, reminders, receipts) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Use an SMTP relay such as Amazon SES, Brevo, Mailgun or Zoho. |
| SMS | `SMS_PROVIDER=twilio` with `TWILIO_*`, or `SMS_PROVIDER=webhook` with `SMS_WEBHOOK_URL` / `SMS_WEBHOOK_TOKEN` to call your own Indian SMS gateway (MSG91, Fast2SMS and similar need DLT-registered templates). |
| Online payments | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (see section 5). |
| Mobile push notifications | `PUSH_PROVIDER=expo`, plus `EXPO_ACCESS_TOKEN` if you turned on enhanced push security in Expo (see section 7). |

Leave `ENABLE_SCHEDULER=true` on **exactly one** running instance (see section 6).

## 2. Database

1. Create a MongoDB Atlas cluster (an M10+ for production; M0 is fine for trials) in the Mumbai region (`ap-south-1`), or install MongoDB 7 on your server with authentication enabled.
2. Create a database user with `readWrite` on the `slms` database only, and allow only your server's IP address.
3. The API seeds missing India location records on startup. Run the seed command when you need to create/sync the platform admin or refresh location data (safe to run again; it never deletes data):

   ```bash
   npm run seed          # states/UTs + districts, and the admin from ADMIN_EMAIL / ADMIN_PASSWORD
   ```

   Do **not** run `seed:demo` in production. It creates demo libraries and students.

Indexes are created automatically when the API starts.

**Backups:** turn on Atlas continuous backups, or schedule `mongodump --uri "$MONGODB_URI" --gzip --archive=/backups/slms-$(date +%F).gz` every day and copy the archive off the server. Back up `server/uploads` too.

### Render API service and location data

The location JSON is committed at `server/seeders/data/india-locations.json`. The seed script resolves it from its own module directory, independent of Render's working directory. The public API reads the seeded country, state and district records from MongoDB; deploying the JSON file alone does not populate the production database.

For a Render Web Service connected to this repository, use the repository root as **Root Directory** and configure:

| Setting | Value |
|---|---|
| Runtime | Node |
| Build Command | `npm install --prefix server && npm ci --prefix client && npm run build --prefix client` |
| Start Command | `npm --prefix server start` |
| Health Check Path | `/api/health` |

Set the production variables from section 1 in Render, including `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `QR_SECRET` and `CLIENT_URL`. For a website hosted on another domain, set `CORS_ORIGINS` to its exact origin, such as `https://slms.example.com` (no path or trailing slash). Keep the Render service's public URL available for frontend and mobile configuration.

**Keeping a free Render instance awake.** Render's free plan puts the service to sleep after 15 minutes without requests (the next request then waits about a minute). The API pings its own `/api/health` every 10 minutes when `RENDER_EXTERNAL_URL` is set (Render sets it automatically). Optional variables: `KEEP_ALIVE_URL` (ping another URL), `KEEP_ALIVE_MINUTES` (1-14, default 10), `KEEP_ALIVE=false` (turn off). A sleeping server cannot wake itself, for example after a redeploy or a crash, so also add a free external monitor (cron-job.org or UptimeRobot) that requests `https://<your-service>.onrender.com/api/health` every 10 minutes. One always-on free service uses about 744 of the 750 free instance hours a month.

At startup, the API checks whether India and its active states/districts are present, then seeds the committed JSON into MongoDB if location records are missing. For admin creation/sync or a location data refresh, run `npm --prefix server run seed` in Render Shell (or configure it as a pre-deploy command on a plan that supports it). The command also syncs the configured admin account when `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set.

Check the service at `https://<render-service>.onrender.com/api/health`, then test `https://<render-service>.onrender.com/api/locations/states?country=IN` and `https://<render-service>.onrender.com/api/locations/cities/<state-id>` using an `_id` from the states response. A successful states response contains `{ "success": true, "message": "OK", "data": [{ "_id": "<database-id>", "name": "Andhra Pradesh", "code": "AP", "type": "state", "aliases": [] }] }`. Cities use the same envelope with rows such as `{ "_id": "<database-id>", "name": "Anakapalli", "type": "district" }`. A malformed state ID returns 422; a valid-format ID absent from the database returns 404. If MongoDB is disconnected, the location endpoints return 503 with a retry message.

If a deployed API responds but has no states, run the seed and confirm the service uses the intended `MONGODB_URI`. If the API works but clients cannot reach it, check the client URL and CORS origin.

### Website and Android API URLs

- **Website built separately from the API:** set `VITE_API_URL=https://<render-service>.onrender.com/api` in the static host's build environment, then rebuild/redeploy the client. When the API also serves the web app on the same domain, leave `VITE_API_URL` unset; `/api` is the correct default.
- **Expo / Android release build:** set `EXPO_PUBLIC_API_URL=https://<render-service>.onrender.com/api` in `mobile/.env` or the EAS environment used for the build. For example, use the `preview` environment for a shareable APK and `production` for the store build. Build again after changing it; Expo compiles this value into the app. Release builds require HTTPS and reject localhost.
- **Local development:** the website uses Vite's `/api` proxy to `http://localhost:5000`; Expo Go on a same-Wi-Fi phone discovers the development computer automatically. An installed local APK needs the computer's LAN IP, as described in [mobile/README.md](../mobile/README.md).

The Android app and website call the same `/api/locations/states?country=IN` and `/api/locations/cities/:stateId` endpoints. Native Android requests do not need a CORS allow-list entry.

For a Vercel deployment, set **Root Directory** to `client`, **Build Command** to `npm run build`, and **Output Directory** to `dist`. Set `VITE_API_URL=https://slms-tjed.onrender.com/api` in the Vercel Production environment (and Preview if used), then redeploy because Vite embeds this value at build time. The `client/vercel.json` rewrite sends browser deep links to `index.html`. Set the Render `CORS_ORIGINS` value to the exact public Vercel origin(s), including the custom domain if used, with no trailing slash or path.

## 3. Option A: single service on a VPS (Ubuntu + Nginx + PM2)

```bash
# On the server
sudo apt install -y nginx
# Install Node.js 22 LTS (for example with nvm or NodeSource), then:
git clone <your-repo> /srv/slms && cd /srv/slms
npm run install:all
npm run build                          # builds client/dist
cp server/.env.example server/.env     # then edit it (section 1) and add SERVE_CLIENT=true
chmod 600 server/.env
npm run seed

sudo npm install -g pm2
pm2 start server/server.js --name slms --cwd /srv/slms/server
pm2 save && pm2 startup                # restart on reboot
```

Run a **single** PM2 process (fork mode) to start with. If you later run several processes or servers, read section 6 first.

Nginx (`/etc/nginx/sites-available/slms`):

```nginx
server {
    server_name library.example.com;
    client_max_body_size 15m;          # up to 6 photos of 2 MB per upload

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/slms /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d library.example.com      # HTTPS (needed for the camera)
```

Keep `TRUST_PROXY=1` so rate limits and audit logs see real client IPs.

**Updating:** `git pull && npm run install:all && npm run build && pm2 restart slms`.

## 4. Option B: split hosting

**API (Render, Railway or a VPS):**

- For this monorepo on Render, use the repository root as Root Directory. Build: `npm install --prefix server && npm ci --prefix client && npm run build --prefix client`. Start: `npm --prefix server start`. Health check: `/api/health`.
- Set the section 1 variables, plus `CORS_ORIGINS=https://library.example.com` (the exact frontend origin) and `CLIENT_URL=https://library.example.com`. Leave `SERVE_CLIENT=false`.
- **Profile photos and library logos go to Supabase Storage** when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set (see [SUPABASE_STORAGE.md](SUPABASE_STORAGE.md)), so they survive deploys. Library gallery photos and UPI screenshots are still saved under `UPLOAD_DIR` / `PRIVATE_UPLOAD_DIR`; container platforms wipe the filesystem on every deploy, so attach a persistent disk or volume (Render Disk, Railway Volume) for those if you use them. The API needs Node.js 22+.

**Frontend (Vercel, Netlify or Cloudflare Pages):**

- Root directory: `client`. Build: `npm run build`. Output: `dist`.
- Environment: `VITE_API_URL=https://api.example.com/api`, plus `VITE_APP_NAME`, `VITE_SUPPORT_EMAIL` and `VITE_SUPPORT_PHONE` if you want them.
- Add an SPA fallback so deep links work:
  - Netlify: a `client/public/_redirects` file containing `/*  /index.html  200`
  - Vercel: a `client/vercel.json` containing `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }`
  - Cloudflare Pages: serves `index.html` for unknown paths by default

In split mode the API does not send a Content-Security-Policy for the app pages. If you want one, add it in your static host's headers configuration, using the policy in `server/app.js` with the API origin added to `connect-src` and `img-src`.

## 5. Razorpay

1. In the Razorpay Dashboard, generate API keys (start in **Test mode**) and set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
2. Add a webhook: URL `https://<your-api-domain>/api/payments/gateway/webhook`, events **payment.captured** and **order.paid**, with a secret. Put that secret in `RAZORPAY_WEBHOOK_SECRET`.
3. Restart the API. Students now see **Pay online** on plan purchase and renewal.

Every online payment is checked on the server: the Checkout signature is verified, then the payment is fetched from Razorpay to confirm the order, amount and capture before the membership is activated. The webhook covers students who close the page after paying. Card details and UPI PINs never touch SLMS. Refunds for online payments are made in the Razorpay Dashboard and then recorded in SLMS.

Test the full flow with Razorpay's test cards and UPI IDs before you switch to live keys. Webhooks need a publicly reachable URL, so use a tunnel (for example `cloudflared` or `ngrok`) when testing locally.

## 5a. UPI payments verified by the librarian

No server keys are needed. Each library owner enters the library's own UPI ID under **Settings → Payments & UPI** (web or app). Students see a UPI link and QR for the exact amount and then submit the UTR; a librarian checks the bank statement and approves or rejects under **Payment verification**. A UTR alone never activates a membership.

- Keep `PRIVATE_UPLOAD_DIR` on a persistent disk and include it in backups. On Render, attach a persistent disk and point both `UPLOAD_DIR` and `PRIVATE_UPLOAD_DIR` at it; the default filesystem is wiped on each deploy.
- `PRIVATE_UPLOAD_DIR` must **not** be inside `UPLOAD_DIR` or any statically served folder. The API serves screenshots only to that library's librarians and the paying student.
- Plan changes, approvals, reactivation and removal use MongoDB transactions: use Atlas or a replica set (a standalone `mongod` will refuse them).

## 6. Running more than one instance

- **Scheduler:** membership expiry, reminders and auto check-out run inside the API process every `SCHEDULER_INTERVAL_MINUTES`. Set `ENABLE_SCHEDULER=true` on one instance and `false` on the others. The jobs are safe to repeat, but running them everywhere wastes work and can send duplicate reminders.
- **Rate limits** are kept in memory for each instance. Behind a load balancer, either use sticky sessions or accept slightly looser limits.
- **Uploads** (`UPLOAD_DIR` and `PRIVATE_UPLOAD_DIR`) must be on shared storage (an NFS or volume mount shared by all instances).

## 7. Mobile app (Android & iOS)

The app talks to the same API, so deploy the API first (HTTPS is required: release builds block plain HTTP).

1. In `mobile/.env` (or Expo's environment variables for cloud builds) set `EXPO_PUBLIC_API_URL=https://library.example.com/api`, `EXPO_PUBLIC_WEB_URL`, and your own `ANDROID_PACKAGE` / `IOS_BUNDLE_ID` (they cannot change after you publish).
2. `npx eas-cli init` once, then build: `npx eas-cli build -p android --profile production` (AAB for Google Play) and `-p ios --profile production` (needs an Apple Developer account). For a test APK you can share directly, use `--profile preview`.
3. Submit with `npx eas-cli submit`, or upload the files in the Play Console / App Store Connect yourself. Both stores need a privacy policy URL. The app collects name, email, mobile number, optional photo and attendance records, and uses the camera for QR scanning.
4. Optional push notifications: set `PUSH_PROVIDER=expo` on the API, set `EAS_PROJECT_ID`, add Firebase (`google-services.json` + FCM V1 key in `eas credentials`) for Android; EAS handles the APNs key for iOS.

Native apps send no `Origin` header, so `CORS_ORIGINS` needs no change for them. Details: [mobile/README.md](../mobile/README.md).

## 8. Go-live checklist

- [ ] `NODE_ENV=production`, unique random `JWT_SECRET` and `QR_SECRET`, real `MONGODB_URI`
- [ ] HTTPS working; camera scanning works on a phone over HTTPS
- [ ] `TRUST_PROXY` set when behind a proxy; `CORS_ORIGINS` / `CLIENT_URL` match the real domain
- [ ] Database user has least privilege; IP allow-list; automated backups (database **and** uploads)
- [ ] `npm run seed` run once; you can sign in at `/admin/login`; demo data **not** loaded
- [ ] SMTP configured and a password-reset email received (otherwise reset links cannot be delivered)
- [ ] Razorpay webhook configured and tested in Test mode before live keys
- [ ] Exactly one instance with `ENABLE_SCHEDULER=true`
- [ ] `VERIFY_BASE_URL` is the public web address; a printed ID card QR opens the librarian verify page (after sign-in) on a phone
- [ ] `PRIVATE_UPLOAD_DIR` is persistent, backed up, outside any public folder, and `server/private-uploads/` is git-ignored
- [ ] Each library owner has saved their UPI ID, and one real UPI payment has been submitted and approved end to end
- [ ] `server/.env` is not in git (`.gitignore` already excludes it) and is readable only by the app user
- [ ] Supabase bucket `slms-media` is public with no storage policies, `SUPABASE_*` set on the API only, and `/api/health` shows `"storage":"supabase"`
- [ ] Uptime monitor on `/api/health`
- [ ] Mobile: release build points to the HTTPS API, own package name / bundle ID, tested on a real phone (camera scan, offline QR, receipt sharing); push tested on a store or development build if enabled
