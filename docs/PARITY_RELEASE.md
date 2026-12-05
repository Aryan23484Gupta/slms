# Web + Android parity release (December 2026)

This release extends the existing SLMS (React web app, Expo Android/iOS app, Express + MongoDB API). It adds UPI payments verified by the librarian, membership lifecycle tools, ID cards and verification. Both apps now have the same student and librarian features. Nothing was rebuilt from scratch. Authentication, the database and the existing flows are unchanged, apart from the bug fixes listed in section 13.

Endpoint details are in [API.md](API.md) and [API_INVENTORY.md](API_INVENTORY.md), test evidence is in [TESTING.md](TESTING.md), and hosting steps are in [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. Existing features (kept)

- **Discovery:** browse libraries by state, city or district, search, filters, and library details with plans.
- **Accounts:**
  - Librarian signup with admin approval.
  - Student self-signup with a photo.
  - Email or mobile login, password reset, and JWT sessions that can be revoked.
- **Entry and exit:** signed QR check-in and check-out, seats, attendance and study hours.
- **Memberships:** plans, assign, renew, change, cancel, and student requests paid at the desk.
- **Payments:**
  - Cash and UPI records, receipts, refunds and reminders.
  - Razorpay when keys are configured.
- **Other:** reports and exports, notifications by in-app, email, SMS and push, announcements, the audit log and the admin console.
- **Mobile app:** the student app, plus the librarian scanner, students, payments and dashboard.

## 2. New features

**Students (web and app)**

- **Plans:**
  - Plans show their **benefits**.
  - Students enrol using only the payment methods the library accepts.
- **Membership request (Cash or UPI):**
  - The request form offers **Cash** or **UPI**. For UPI it shows the library's UPI ID and a QR code for the exact price, and the student enters the **UTR and the amount paid in the same form** before sending.
  - If the amount doesn't match the plan price, or the UTR is missing, invalid or already used, the request can't be sent (checked in the app and again on the server).
  - The request stays pending until the librarian approves it.
- **UPI payment:**
  - The student pays to the **library's own UPI ID**, using a UPI link or QR code for the exact amount.
  - The student then submits the **UTR**, with an optional screenshot. A UTR is never treated as proof of payment on its own.
- **Payment status:**
  - Statuses are awaiting payment, pending verification, rejected (with the reason) and approved.
  - The student can resubmit after a rejection.
- **ID card:**
  - Shows the photo, membership ID, library, plan, validity and a QR code.
  - Downloads as **PDF and PNG**. On Android it is shared through the share sheet.
- **History:** a membership history timeline.

**Librarians (web and app)**

- **Payment verification:**
  - A queue with counts, search, the expected and submitted amounts, the UTR and the screenshot.
  - **Approve** the payment, or **reject it with a reason**. The reject button stays disabled until a reason is entered.
- **Students:**
  - Search by name, phone, email or membership ID.
  - Filters: active, expiring, expired, cancelled, inactive, pending, no plan and removed.
- **Remove student:**
  - Needs a reason and a confirm step.
  - The account, payments and attendance are kept.
  - Entry is blocked with `STUDENT_REMOVED`, and the student is notified.
  - The removal is written to the audit log and history. The student can be **restored**.
- **Cancel membership:** a reason is required, the student is notified, and who cancelled it and when are recorded.
- **Change plan:**
  - A preview shows the old and new plan, the remaining days, the prorated credit and the **amount payable**.
  - The change needs a confirm step, and the history is kept.
  - The policy is set per library: prorated or full price.
- **Reactivate:** an expired or cancelled membership can be reactivated by **resuming** the remaining days or **renewing** the full period.
- **Dashboard:**
  - Stats come from live records: active, expired, cancelled, pending applications, pending verifications and the amount pending, awaiting UTR, approved, rejected, total revenue and removed students.
  - It also shows recent payments.
- **Owner only:**
  - **Payments and UPI settings:** cash, UPI and online toggles, the UPI ID (validated), payee name, whether a screenshot is required, and instructions.
  - **Plans and benefits.**
- **ID cards:** view, download and regenerate a student's ID card. Regenerating stops old printed cards from verifying.
- **ID card at the desk:** scanning the ID card QR on **Entry & Exit** (web) or **Scan** (app) checks the student in or out with the normal attendance rules. The card is refused as invalid when the membership is expired, cancelled or not active, when the student is removed, or when the card was replaced. A student already inside can still be checked out. Only librarians of the student's own library can verify the card; students (even the card's owner) and signed-out visitors cannot.
- **History:** a membership history timeline on each student profile.

## 3. Website changes (client/)

- **New pages:**
  - `pages/librarian/PaymentVerification.jsx`
  - `pages/student/IdCard.jsx`
  - `pages/verify/VerifyCard.jsx` (librarians only, at `/librarian/verify`; the QR link `/verify/:token` sends a signed-in librarian there and everyone else to sign-in or their own home)
- **New components:** `UpiPayment.jsx`, `IdCardPanel.jsx`, `MembershipTimeline.jsx`.
- **Updated pages:**
  - Student profile:
    - Change plan with a quote and confirm step.
    - Cancel with a reason, reactivate, remove and restore.
    - History, ID card and entry QR tabs.
  - Students list: new filters and a membership ID column.
  - Memberships: plan benefits, and declining a request needs a reason.
  - Payments: UTR, status and a link to verification.
  - Dashboard: the verification alert and new stats.
  - Settings: a new **Payments & UPI** tab.
  - Library details: benefits and accepted payment methods.
  - Student dashboard, membership and payments pages.
- **Shared UI:**
  - `ConfirmDialog` can require a reason of a minimum length.
  - New status badges.
  - New routes and nav items in `routes/AppRoutes.jsx`.
- **Configuration:** `client/.env.example` added.

## 4. Android changes (mobile/)

- **New student screens:** `student/id-card`, `student/history`.
- **New librarian screens:** `librarian/verification`, `librarian/requests`, `librarian/plans`, `librarian/settings`, `librarian/id-card/[id]`.
- **New librarian screens:** `librarian/verify/index` (camera scanner) and `librarian/verify/[token]`. Students and signed-out users have no card verification.
- **Rewritten:** student `membership` (enrol sheet, UPI pay panel, UTR form with a screenshot from the camera or gallery up to 2 MB, and status banners).
- **Updated:**
  - Student profile, with every lifecycle action and the timeline.
  - Students list filters, dashboard, More menus, payments, library info and plan cards.
- **New components:** `UpiPayment`, `IdCardView`, `MembershipTimeline`, `ReasonSheet`, `VerifyResult`, `ChangePlanSheet`, `ReactivateSheet`.
- **Library code:**
  - `lib/format.js`: UTR checks, payment status, event text, card-token parsing.
  - `lib/files.js`: authenticated download and share of PNG and PDF files.
  - `lib/links.js`: notification deep links for the new screens.
- **Other:**
  - `app.config.js` permission texts for the camera and photos.
  - `mobile/.env.example` added.
  - Tests: `tests/payments.test.js` and an updated `tests/links.test.js`.

## 5. Backend changes (server/)

- **New services:**
  - `upiPayments.js`: UPI details, UTR submission, approve and reject.
  - `membershipEvents.js`: the history timeline.
  - `idCard.js`: PNG and PDF rendering with bundled Inter fonts, and the card token.
  - `controllers/verifyController.js`.
- **Memberships** (`services/memberships.js`): plan-change quote and transaction, cancel with a reason, reactivation in resume or renew mode, and recording events.
- **Students** (`controllers/studentController.js`): remove, restore, history and ID card. Check-in refuses removed students (`services/attendance.js`).
- **Payments** (`controllers/paymentController.js`): the verification list and detail, approve, reject, and the private screenshot.
- **Student self-service** (`controllers/meController.js`): UPI details, UTR submission, history and ID card. Only methods the library has enabled are accepted.
- **Libraries:**
  - `paymentSettings` and `planChangePolicy`.
  - Library settings, logo, images and plans are **owner-only** (`requireLibraryOwner`).
  - Public library data exposes only which payment methods are accepted, never the UPI ID.
  - Online payment is advertised only when Razorpay is configured.
- **Middleware:**
  - A rate limiter for `/verify`.
  - Private uploads in `upload.js`.
  - Error mapping for duplicate UTRs.
- **Tests:** `tests/workflows.test.js` adds 12 end-to-end workflow tests.
- **Dependencies:** `@napi-rs/canvas` (ID card PNG) and the dev dependency `jsqr` (tests decode the card QR).

## 6. Schema changes (no migration needed; new fields have defaults)

| Model | Added |
|---|---|
| `Library` | `settings.planChangePolicy` (prorated / full_price); `paymentSettings { acceptCash, acceptUpi, acceptOnline, upiId, upiPayeeName, requireUpiScreenshot, upiInstructions }` |
| `MembershipPlan` | `benefits [string]` |
| `Payment` | `utr` (unique when present), `verification { status, submittedAmount, screenshot, submittedAt, reviewedAt, reviewedBy, rejectionReason, attempts, history[] }`; index on `library + verification.status` |
| `StudentMembership` | `cancelledBy`, `cancelType`, `reactivatedAt`, `reactivatedBy`, `change { fromMembership, fromPlanName, fromPrice, fromDurationDays, remainingDays, credit, payable, policy }` |
| `User` | `cardToken` (hidden, unique when present), `enrollment { status: active\|removed, removedAt, removedBy, removalReason, restoredAt, restoredBy }` |
| New collection `membershipEvents` | library, student, membership, payment, type, actor, actorRole, actorName, reason, details, createdAt |
| `Notification` types | payment_submitted / approved / rejected / verification, membership_application / changed / cancelled, student_removed |

## 7. Endpoints

There are 21 new endpoints, and the API now has 118 in total. The full list is in [API_INVENTORY.md](API_INVENTORY.md#membership-lifecycle-upi-verification-and-id-cards).

- **Students:** `POST /students/:id/remove`, `POST /students/:id/restore`, `GET /students/:id/history`, `GET /students/:id/id-card`, `GET /students/:id/id-card/download`, `POST /students/:id/id-card/regenerate`.
- **Memberships:** `GET /memberships/change-plan/preview`, `GET /memberships/:id/reactivation`, `POST /memberships/:id/reactivate`.
- **Payments:** `GET /payments/verifications`, `GET /payments/:id/verification`, `POST /payments/:id/approve`, `POST /payments/:id/reject`, `GET /payments/:id/screenshot`.
- **Student self-service:** `GET /me/membership/upi`, `GET /me/payments/:id/upi`, `POST /me/payments/:id/utr`, `GET /me/history`, `GET /me/id-card`, `GET /me/id-card/download`.
- **Librarians only:** `GET /verify/:token` (own library's students only).
- **Changed endpoints:**
  - Cancel needs a reason.
  - Change plan accepts a `reason`.
  - Plans accept `benefits`, and creating or editing plans is owner-only.
  - The students list accepts `membership=inactive` and an `enrollment` filter.
  - The dashboard returns the new stats and `recentPayments`.
  - A plan request by UPI creates a payment that is waiting for a UTR.

## 8. New environment variables

| Where | Variable | Purpose |
|---|---|---|
| server | `VERIFY_BASE_URL` | Public **web** address printed in ID card QR codes (defaults to `CLIENT_URL`) |
| server | `PRIVATE_UPLOAD_DIR` | Folder for payment screenshots, which are never served statically (default `private-uploads`) |
| server | `RATE_LIMIT_VERIFY_MAX` | Card checks per minute per IP (default 30) |

There are no new secrets. `server/.env.example`, `client/.env.example` and `mobile/.env.example` now list every variable, with placeholders only.

## 9. Test results (5 Dec 2026)

- **Server:** 78 of 78 tests pass (including the ID-card desk-scan test) (unit, HTTP and E2E) against a real MongoDB 8.0 replica set. This includes the 12 new workflow tests and the original 26-test E2E suite, which was run for the first time.
- **Mobile:** 22 of 22 unit tests pass. The Android JavaScript bundle compiles with `expo export`.
- **Web:** the production build succeeds.
- **Browser E2E:** headless Chrome against the real API, a real database and demo data. These flows passed:
  - UPI settings.
  - UPI enrolment, including the UPI link with the exact amount.
  - A short UTR and a wrong amount are refused.
  - Submit, then reject with a reason.
  - A duplicate UTR is refused.
  - Resubmit, then approve, which activates the membership.
  - ID card PDF download.
  - The verify page shows "Valid membership" and no contact details.
  - Dashboard stats.
  - Search by membership ID.
  - Plan change: Monthly to Quarterly gave a credit of ₹1,200 and ₹3,000 payable, with a confirm step and the history recorded.
  - Cancel with a reason, then reactivate.
  - Remove: check-in was blocked, all 12 payments were kept and the verify page showed "not active". Restore worked.
  - No horizontal overflow at 390 px.

## 10. Security checks

All of these passed against the running API.

- A librarian from another library gets **404** for that library's students, remove, ID card, approve and screenshot, and **403** for its library settings.
- A request with no token gets **401**.
- A student cannot open another student's payment.
- Screenshots are **not** served from `/uploads` (404). They come only from the authorised endpoint.
- An unknown card token gets 404. Card tokens are 32 random characters.
- The verify response contains no email, mobile, address or payment data (checked in the tests and in the browser).
- The UPI ID is never in public library responses.
- The `/verify` rate limit returns **429** after the limit.
- A UTR alone never marks a payment paid. Only a librarian's approval does, or a Razorpay payment the server has verified.
- No payment, membership or student record is ever deleted by remove, cancel, reject or change.
- Validation is done on the server for every new input.
- Multi-step changes run in MongoDB transactions.

## 11. Deployment instructions

**Status:** these changes have **not been deployed**. The live Render and Vercel apps still run the previous version. See [DEPLOYMENT.md](DEPLOYMENT.md), section 5a and the go-live checklist. Steps for the current setup:

1. **Merge the env files.** Merge the new `server/.env.example` and `client/.env.example` into your own copies; don't overwrite them blindly. Make sure your `.gitignore` excludes `server/.env` and `server/private-uploads/`.
2. **Render (API):**
   - Set `VERIFY_BASE_URL` to the public web address (your Vercel URL).
   - Attach a **persistent disk** and point `UPLOAD_DIR` and `PRIVATE_UPLOAD_DIR` at it. Without a disk, uploads are lost on every deploy.
   - Run `npm install` so `@napi-rs/canvas` is installed. It ships prebuilt Linux binaries.
3. **Database:** MongoDB Atlas is already a replica set, so transactions work. No migration is needed; indexes are built when the API starts.
4. **Vercel (web):** redeploy `client/` as usual.
5. **Each library owner:** in **Settings → Payments & UPI**, enter the library's UPI ID and the payment methods to accept, and check the plans and benefits.
6. **Check on a phone:**
   - Make one real UPI payment and approve it.
   - Scan a printed ID card QR code.

## 12. APK / AAB build

From `mobile/` (see [mobile/README.md](../mobile/README.md)):

```bash
npx eas-cli login
npx eas-cli build -p android --profile preview      # installable APK
npx eas-cli build -p android --profile production   # AAB for Google Play
```

- `eas.json` already points both profiles at the Render API. Before publishing to the Play Store, change `ANDROID_PACKAGE` (it is still `com.example.smartlibrary`).
- No new native modules were added (`expo-image-picker`, `expo-camera`, `expo-sharing` and `expo-file-system` were already in the project), so a new build is enough.
- The README mentions a `local-apk` profile that is **not** in `eas.json`. Use `preview` instead, or add that profile.

## 13. Known limitations

- **Not tested on a real Android phone or emulator.** Camera scanning, the UPI app hand-off, screenshot upload and sharing files were checked only in the web build and in code. See the TESTING.md mobile checklist.
- **Untested integrations:** Razorpay, SMTP, SMS and push have not been tested with real credentials.
- **Not deployed:** no deployment was done or verified.
- **UPI is manual:** the librarian must check the bank statement. The app cannot confirm that a UTR is real. That would need a bank or payment-gateway API.
- **Plan-change credit:** credit is worked out from the current record only. It does not carry across a chain of several changes. When the credit is larger than the new price, the payable amount is ₹0 and any refund must be recorded separately.
- **Web-only features:** seats, reports and exports, announcements, general library settings and admin stay on the web, and the app links to them.
- **Owner-only actions:** plans and payment settings can only be edited by the library owner. The server refuses edits from other librarians of the same library.
- **Bugs fixed along the way:**
  - An existing crash on the web student profile when opening the cancel, deactivate, reset or delete dialogs.
  - UPI showing as off in Settings when no UPI ID was saved yet.
  - Two dialog crashes found during the E2E run.
