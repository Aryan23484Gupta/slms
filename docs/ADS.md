# Ads (local sponsors + Google AdMob)

Everything is controlled by the platform admin (web: **Admin > Ads**, **Admin > Library approvals > Open >
Ads & plan** and **Admin > Librarians > open one**; app: drawer **Ads**, library review and librarian screens).
All checks run on the server: the app and website only show what `/api/ads` returns.

## Rules
- **Ad source**: Off / Local only / Google only / Both. Global setting, then a per-page source, then a
  per-library override (library wins). Each page can also be switched off.
- **Order of checks** (services/ads.js `audienceAllowed` then `effectiveSource`):
  1. Admin switch off for that audience (`Library.adVisibility.students` / `.librarians` = false): no ads, ever.
  2. Librarians only: an active ad-free plan (`Library.adPlan = { tier: 'paid', paidUntil }` in the future)
     hides librarian ads. Students of that library still see ads (unless switch 1 is off).
  3. Ad source (page off / library override / page source / global).
  4. Sponsor ads must match the audience (`audience`: students / librarians / both) and the location
     (`targetScope`: all_india, or the library's registered state in `targetStates`, or its city/district in
     `targetDistricts`), plus the library list, pages and dates.
- When the plan's date passes, librarian ads come back by themselves (checked on every request) and the
  librarian sees "Ad-free plan expired". Apps and the website cache the answer for 1 minute.
- **Duplicates**: an active ad with the same sponsor + title + link is refused (409 `DUPLICATE_AD`,
  unique partial index `one_active_ad_per_content` on `dedupeKey`).
- **Placement**: a running sponsor (local) ad takes the main spot as a card; Google then moves to the bottom
  banner. With no sponsor ad, Google takes the main spot as a native ad.
- **Pages with ads**: student Home, Announcements (card between items), Library info, Membership history,
  Study hours / Attendance; librarian Dashboard (free plan only, with "Remove ads ₹499/month").
- **Never**: QR / ID card, payments / UPI / receipts, My seat, Locker, login, settings, popups, kiosk.
- The website shows sponsor ads only (AdMob is mobile-only).
- Views and taps count once per person, per ad, per day (`adevents`, kept 3 days).

## API
- `GET /api/ads?placement=student_home`, `GET /api/ads/all` (students/librarians, own library)
- `POST /api/ads/:id/view`, `POST /api/ads/:id/tap` (only for an ad that runs for the caller's library and audience)
- Admin: `GET|PUT /api/admin/ads/settings`, `GET|POST /api/admin/ads/local`, `PUT|DELETE /api/admin/ads/local/:id`,
  `PUT|DELETE /api/admin/ads/local/:id/image` (multipart `image`), `PATCH /api/admin/libraries/:id/ads`
  `{ adSource, tier, paidUntil (YYYY-MM-DD), note, studentAds (bool), librarianAds (bool) }`
- Sponsor ad body also takes `audience`, `targetScope`, `targetStates` (State ids), `targetDistricts` (City ids,
  each inside a chosen state); the server checks they exist.
- Admin librarians: `GET /api/admin/librarians?search=&status=active|inactive&page=`, `GET /api/admin/librarians/:id`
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
