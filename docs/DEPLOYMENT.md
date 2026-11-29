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
APP_TIMEZONE=Asia/Kolkata
TRUST_PROXY=1                                  # behind Nginx / a load balancer
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=<a strong password>
```

Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

In production the server refuses to start if `JWT_SECRET` is shorter than 32 characters, `QR_SECRET` or `MONGODB_URI` is missing, either secret still has its example value, or the two secrets are the same. The seed script also refuses to create the admin while `ADMIN_PASSWORD` is still the example value.

> Changing `QR_SECRET` later makes every printed student QR code invalid. Changing `JWT_SECRET` signs everyone out.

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
3. Seed the reference data and the platform admin (safe to run again; it never deletes data):

   ```bash
   npm run seed          # states/UTs + districts, and the admin from ADMIN_EMAIL / ADMIN_PASSWORD
   ```

   Do **not** run `seed:demo` in production. It creates demo libraries and students.

Indexes are created automatically when the API starts.

**Backups:** turn on Atlas continuous backups, or schedule `mongodump --uri "$MONGODB_URI" --gzip --archive=/backups/slms-$(date +%F).gz` every day and copy the archive off the server. Back up `server/uploads` too.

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

- Root directory: `server`. Build: `npm ci`. Start: `node server.js`. Health check: `/api/health`.
- Set the section 1 variables, plus `CORS_ORIGINS=https://library.example.com` (the exact frontend origin) and `CLIENT_URL=https://library.example.com`. Leave `SERVE_CLIENT=false`.
- **Uploads need persistent storage.** Logos, library photos and profile photos are saved under `UPLOAD_DIR`. Container platforms wipe the filesystem on every deploy, so attach a persistent disk or volume (Render Disk, Railway Volume) and point `UPLOAD_DIR` at it, for example `/data/uploads`. Moving uploads to object storage (S3, Cloudflare R2) would need a small change in `server/middleware/upload.js`.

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

## 6. Running more than one instance

- **Scheduler:** membership expiry, reminders and auto check-out run inside the API process every `SCHEDULER_INTERVAL_MINUTES`. Set `ENABLE_SCHEDULER=true` on one instance and `false` on the others. The jobs are safe to repeat, but running them everywhere wastes work and can send duplicate reminders.
- **Rate limits** are kept in memory for each instance. Behind a load balancer, either use sticky sessions or accept slightly looser limits.
- **Uploads** must be on shared storage (an NFS or volume mount shared by all instances).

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
- [ ] `server/.env` is not in git (`.gitignore` already excludes it) and is readable only by the app user
- [ ] Uptime monitor on `/api/health`
- [ ] Mobile: release build points to the HTTPS API, own package name / bundle ID, tested on a real phone (camera scan, offline QR, receipt sharing); push tested on a store or development build if enabled
