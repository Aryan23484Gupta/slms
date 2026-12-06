# SLMS mobile app (Android & iOS)

One app for **students** and **librarians**, built with **React Native + Expo (SDK 58)** and **Expo Router**. It uses the same SLMS API as the web app, so accounts, libraries and data are shared.

| Students | Librarians |
|---|---|
| Find a library by state → district (or by name, PIN code or join code), see seats, hours, facilities and plans | **Scan QR codes** with the phone camera: auto, check-in-only or check-out-only modes, big colour + icon result, haptic feedback, torch, duplicate-scan guard, keeps the screen on |
| Join (self sign-up with photo) or sign in, forgot password | Check students in/out without a QR (search by name, member no. or mobile) or with a USB/Bluetooth scanner |
| **Entry QR code** drawn on the phone: works **offline**, full brightness while shown | Who's inside now, with live durations and one-tap check-out |
| Dashboard: membership, days left, study time, dues, today's status, announcements | Dashboard: inside now, free seats, members, dues, today's and this month's collections, 14-day visitors chart, memberships ending this week, recent activity |
| Attendance history (7/30/90 days) and study-hours chart (daily/weekly/monthly) | Students: search, filters (active, expiring, pending, expired, no plan), profile with call/WhatsApp/email, attendance stats, membership history |
| Membership: plans with benefits; request a plan with **Cash** or **UPI**. For UPI the form shows the library's UPI ID and QR (or opens a UPI app with the exact amount), and the student enters the UTR and amount (+ optional screenshot from camera or gallery) before sending; a wrong amount can't be sent. Status: *pending verification / rejected (with reason) / approved*, resubmit after rejection; Razorpay when enabled | Assign, renew, **change plan** (price-difference preview + confirm), **cancel with a reason**, **reactivate**, **remove / restore** a student; show or reissue a student's QR code; reset a student's password |
| **ID card** (photo, membership ID, plan, validity, QR) shared as PNG or PDF; membership **history** | **Payment verification**: approve or reject UTRs with a reason, view screenshots; membership **requests**; **plans & benefits** and **payment & UPI settings** (owner only); student ID cards |
| ID card checked by the librarian at the desk (students cannot verify cards) | **Verify an ID card** of your own library's students; students list with membership / removed filters; dashboard with pending verifications and recent payments |
| Payments with PDF receipts (share/save), seat, library info, notifications | Confirm pending cash/UPI payments, send reminders, share receipts, share the library's join code |
| Profile with photo, notification preferences, change password | Same profile, notifications and password screens |

The app now works on its own, without the web dashboard. Librarians can also **register a new library**, manage **seats** (layout, add, assign, release, maintenance), see **memberships** with filters, send **announcements**, open **reports** (attendance, study hours, revenue, seat occupancy, memberships) with **PDF / Excel export**, and edit **hours & holidays**, **seating & entry rules**, **membership & notification policies**, **facilities & rules** and the **activity log**. Fixed-seat plans can reserve a chosen seat when assigned. **Platform admins** sign in from the welcome screen ("Platform admin sign in") to approve, reject, suspend or reactivate libraries. **Password reset** finishes in the app: tap the emailed link on the phone (`smartlibrary://reset-password?token=...`) or paste it under *Reset password → I have the link*.

## Run it on your phone (development)

You need **Node.js 22.13+** (or 24.3+; Expo SDK 58 requires it), the SLMS API running on your computer (see the main README), and the **Expo Go** app on your phone.

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code shown in the terminal with Expo Go (Android) or the Camera app (iPhone). Keep the phone and computer on the **same Wi-Fi**. The app talks to the API at `http://<your computer's IP>:5000/api` automatically. If it can't connect, allow port 5000 in your computer's firewall, or set `EXPO_PUBLIC_API_URL` in `mobile/.env`.

- Android emulator / iOS simulator: press `a` / `i` in the Expo terminal.
- In a web browser: `npx expo start --web`. Add `http://localhost:8081` to `CORS_ORIGINS` in `server/.env` first. The browser version is for quick checks only: no secure storage or online payments.
- Demo logins after `npm run seed:demo`: librarian `demo.librarian@example.com`; students `demo.student1@example.com` (choose *Demo Study Library*, Hyderabad). Password `Demo@1234`.

Expo Go is enough for everything except **push notifications** (Expo Go can't receive them on Android since SDK 53). Use a development build for those (below).

## Configuration

Copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_API_URL` | API base URL, for example `https://library.example.com/api`. Empty in development. **Release builds must use HTTPS** (plain HTTP is blocked when `APP_ENV=production`). |
| `EXPO_PUBLIC_WEB_URL` | Web dashboard address (defaults to the API's origin) |
| `EXPO_PUBLIC_APP_NAME`, `EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_SUPPORT_PHONE` | Branding and support details |
| `APP_NAME`, `ANDROID_PACKAGE`, `IOS_BUNDLE_ID` | Store name and app identifiers. Change `com.example.smartlibrary` to your own before publishing. |
| `EAS_PROJECT_ID` | From `npx eas-cli init`; needed for push notifications |
| `GOOGLE_SERVICES_JSON` | Path to Firebase `google-services.json` (Android push) |
| `APP_ENV` | `development` or `production` |

`EXPO_PUBLIC_*` values are compiled into the app. Never put secrets in them.

## Build installable apps (EAS)

Builds run on Expo's cloud, so no Android Studio or Xcode is needed. Use your own Expo account.

```bash
npx eas-cli login
npx eas-cli init                                       # creates the project; put the ID in EAS_PROJECT_ID
npx eas-cli build -p android --profile preview         # APK to install directly on phones
npx eas-cli build -p android --profile production      # AAB for Google Play
npx eas-cli build -p ios --profile production          # needs an Apple Developer account
npx eas-cli submit -p android                          # or -p ios, to upload to the stores
```

### Local-network APK for testing

An installed APK needs an explicit API address. `localhost` points to the phone itself, and `10.0.2.2` only works in the Android emulator. To test against the API running on your computer:

1. Find the computer's Wi-Fi IPv4 address with `ipconfig` on Windows (for example, `192.168.1.12`). Keep the phone and computer on the same Wi-Fi.
2. In the Expo project, set the development EAS variable to `http://<computer-ip>:5000/api`:

   ```bash
   npx eas-cli env:set --name EXPO_PUBLIC_API_URL --value http://192.168.1.12:5000/api --environment development --visibility plaintext
   ```

   Replace `192.168.1.12` with the computer's actual IPv4 address. Allow Node.js or port 5000 through the computer's firewall, and keep the API running.
3. Build the installable testing APK:

   ```bash
   npx eas-cli build --platform android --profile local-apk
   ```

The `local-apk` profile permits HTTP for a same-Wi-Fi test server. For an APK that should work over the internet, deploy the API at a public HTTPS address, set `EXPO_PUBLIC_API_URL` in the EAS `preview` environment, then build with `--profile preview`. Production builds require a configured HTTPS API address.

A **development build** (`--profile development`) works like Expo Go but includes everything this app uses, including push notifications.

## Push notifications (optional)

Everything that appears in the in-app notification list (membership activated or expiring, payment confirmed or due, announcements, schedule changes) can also arrive as a push notification.

1. On the server, set `PUSH_PROVIDER=expo` (and `EXPO_ACCESS_TOKEN` only if you turned on enhanced push security in Expo).
2. Run `npx eas-cli init` and set `EAS_PROJECT_ID`.
3. Android: create a Firebase project, download `google-services.json`, set `GOOGLE_SERVICES_JSON`, and upload the FCM V1 service-account key with `npx eas-cli credentials`. iOS: EAS creates the APNs key when you build.
4. Install a development or store build. The app asks for permission after sign-in and registers the device (`POST /api/auth/push-token`). Signing out unregisters it.

Users can switch push off in **Profile**. When Expo reports that a device no longer accepts notifications (for example, the app was uninstalled), the server forgets that device.

## Online payments

When Razorpay is configured on the server, students can pay for a plan in the app. Razorpay Checkout opens inside the app (a WebView), UPI apps open through the phone's app links, and the server verifies the payment before the plan starts (the webhook covers closed screens). Card and UPI details never reach the app or the SLMS server. This flow has **not been tested with a real Razorpay account yet** (see `docs/TESTING.md`). Razorpay's native SDK (`react-native-razorpay`) can replace the WebView later if you prefer.

## Project layout

```
mobile/
├── app.config.js        app name, ids, icons, permissions, plugins (reads .env)
├── eas.json             EAS build profiles (development, preview APK, production)
├── assets/              icon, adaptive icon, splash
├── src/
│   ├── app/             screens (Expo Router)
│   │   ├── index.jsx                    welcome: student or librarian
│   │   ├── (auth)/                      find library, library details, sign in/up, register library, admin sign in, forgot/reset password
│   │   ├── student/(tabs)/              Home, My QR, Attendance, Membership, More
│   │   ├── student/                     payments, id-card, history, seat, library, notifications, profile, password
│   │   ├── librarian/(tabs)/            Home, Scan, Inside, Students, More
│   │   ├── librarian/                   student/[id], id-card/[id], verify (ID card check), verification, requests, plans, settings, seats, memberships, reports, announcements, hours, rules, facilities, activity, payments, notifications, profile, password
│   │   └── admin/                       library approvals (tabs), library/[id] review, notifications, profile, password
│   ├── components/      UI kit, charts, QR drawing, scanner result, sheets (UPI/UTR, change plan, reactivate, reason), ID card, timeline, Razorpay checkout
│   ├── context/         auth (secure token storage, offline profile), toasts, confirm dialogs
│   ├── hooks/           data fetching, paging, unread count, online payment
│   ├── lib/             formatting, validation, storage, push, receipts, notification links, QR
│   ├── api/client.js    Axios client (Bearer token, error helpers)
│   └── config.js, theme.js
└── tests/               unit tests for the shared logic (node:test)
```

## Security notes

- The sign-in token is kept in the iOS Keychain / Android Keystore (`expo-secure-store`). It is never shown or logged, and signing out deletes it.
- Roles are enforced by the API. The app only hides screens: students can't reach librarian screens, and the API would refuse them anyway.
- The QR code contains only the signed student identifier (no password or token). If a phone is lost, the librarian can **Issue a new QR code**; the old one stops working at once.
- Camera access is used only on the Scan tab; the app does not ask for microphone or system-settings permissions.

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Expo dev server |
| `npm test` | Unit tests for formatting, validation, notification links, scan guard and QR drawing |
| `npm run export:android` / `export:ios` / `export:web` | Production JavaScript bundles (a quick compile check) |
| `npm run doctor` | Expo's dependency and config checks (needs internet) |
