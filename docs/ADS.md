# Ads (local sponsors + Google AdMob)

Free libraries show ads; a library on a paid plan sees none. Everything is controlled by the platform admin
(web: **Admin > Ads** and **Admin > Library approvals > Open > Ads & plan**).

## Rules
- **Ad source**: Off / Local only / Google only / Both. Global setting, then a per-page source, then a
  per-library override (library wins). Each page can also be switched off.
- **Paid plan**: `Library.adPlan = { tier: 'paid', paidUntil }`. No ads while `paidUntil` is in the future.
  When the date passes, ads come back on the next app open and the librarian sees "Ad-free plan expired".
- **Placement**: a running sponsor (local) ad takes the main spot as a card; Google then moves to the bottom
  banner. With no sponsor ad, Google takes the main spot as a native ad.
- **Pages with ads**: student Home, Announcements (card between items), Library info, Membership history,
  Study hours / Attendance; librarian Dashboard (free plan only, with "Remove ads ₹499/month").
- **Never**: QR / ID card, payments / UPI / receipts, My seat, Locker, login, settings, popups, kiosk.
- The website shows sponsor ads only (AdMob is mobile-only).
- Views and taps count once per person, per ad, per day (`adevents`, kept 3 days).

## API
- `GET /api/ads?placement=student_home`, `GET /api/ads/all` (students/librarians, own library)
- `POST /api/ads/:id/view`, `POST /api/ads/:id/tap`
- Admin: `GET|PUT /api/admin/ads/settings`, `GET|POST /api/admin/ads/local`, `PUT|DELETE /api/admin/ads/local/:id`,
  `PUT|DELETE /api/admin/ads/local/:id/image` (multipart `image`), `PATCH /api/admin/libraries/:id/ads`
  `{ adSource, tier, paidUntil (YYYY-MM-DD), note }`
- Placements: `student_home, student_announcements, student_library, student_history, student_study_hours, librarian_dashboard`

## Google AdMob (mobile)
- Library: `react-native-google-mobile-ads` (native code: **needs a new APK**; an over-the-air update alone
  only brings sponsor ads, Google ads stay hidden on older APKs instead of crashing).
- App ID is built into the APK: set `ADMOB_ANDROID_APP_ID` (and `ADMOB_IOS_APP_ID`) for the EAS build.
  Unset = Google's sample App ID (test ads only).
- Ad unit IDs live in the admin panel and change without an update. Empty = Google's test units.
- Real earnings need the AdMob account approved and the app linked (for unlisted apps, AdMob may serve
  limited ads). Bump `version` in `app.config.js` when building the APK with AdMob, so older APKs do not
  receive bundles that expect the new native module.
