# SLMS API inventory

This inventory was checked against the Express route declarations in `server/routes/`, plus the webhook mounted in `server/app.js`. It documents the 118 registered HTTP endpoints currently in this repository. Paths below are relative to `/api`; for example, `GET /locations/states` means `GET https://<api-host>/api/locations/states`.

## Access and client labels

- **Public**: no bearer token required.
- **Optional bearer**: anonymous requests are allowed; a valid token can grant extra visibility.
- **Bearer: any**: any active signed-in account.
- **Bearer: student**, **librarian**, or **admin**: the role named by the route.
- **Bearer: librarian/student** or **librarian/admin**: either listed role.
- **W**: React website; **A**: Android app; **Ops**: deployment/monitoring; **Provider**: payment gateway callback.
- Multipart image upload endpoints accept `multipart/form-data`; other request bodies are JSON unless identified otherwise.

## Health and public configuration

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/health` | API and MongoDB connection status | Public | Ops |
| GET | `/config` | Public feature flags/integration availability | Public | W, A |

## Authentication and account profile

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| POST | `/auth/librarian/signup` | Create a library and librarian account; optional logo | Public | W |
| POST | `/auth/librarian/login` | Librarian sign-in | Public | W, A |
| POST | `/auth/student/signup` | Join an approved library; optional profile photo | Public | W, A |
| POST | `/auth/student/login` | Student sign-in | Public | W, A |
| POST | `/auth/admin/login` | Platform admin sign-in | Public | W |
| POST | `/auth/forgot-password` | Request a password reset link | Public | W, A |
| POST | `/auth/reset-password` | Set a password using a reset token | Public | W, A |
| POST | `/auth/logout` | Sign out; can revoke all sessions or unlink a push token | Bearer: any | W, A |
| GET | `/auth/me` | Read the signed-in account and library | Bearer: any | W, A |
| PUT | `/auth/me` | Update account profile fields | Bearer: any | W, A |
| PUT | `/auth/me/avatar` | Upload or replace the signed-in user's photo (Supabase Storage) | Bearer: any | W, A |
| DELETE | `/auth/me/avatar` | Remove the signed-in user's photo | Bearer: any | W, A |
| PUT | `/auth/change-password` | Change the signed-in user's password | Bearer: any | W, A |
| POST | `/auth/push-token` | Register a device push token | Bearer: any | A |
| DELETE | `/auth/push-token` | Remove a device push token | Bearer: any | A |

## Locations and library discovery/management

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/locations/countries` | List active countries | Public | Not currently called by W/A |
| GET | `/locations/states?country=IN` | List active states/UTs for a country | Public | W, A |
| GET | `/locations/cities/:stateId` | List districts/cities for a state; optional `search` | Public | W, A |
| GET | `/libraries` | Discover and filter approved libraries; supports location, text, PIN, features, price, sort and pagination filters | Public | W, A |
| GET | `/libraries/mine` | Read the current librarian's library | Bearer: librarian | W |
| PUT | `/libraries/mine/logo` | Upload or replace the library logo (Supabase Storage) | Bearer: librarian (library owner) | W, A |
| DELETE | `/libraries/mine/logo` | Remove the library logo | Bearer: librarian (library owner) | W, A |
| POST | `/libraries/mine/images` | Add library images | Bearer: librarian (library owner) | W, A |
| DELETE | `/libraries/mine/images` | Remove a library image by URL | Bearer: librarian (library owner) | W, A |
| POST | `/libraries` | Admin creates a library and librarian account | Bearer: admin | W |
| GET | `/libraries/:id` | Read a library by database ID or public library code; optional auth permits owner/admin preview | Optional bearer | W, A |
| GET | `/libraries/:id/seats` | Read public seat availability for a library | Optional bearer | W |
| PUT | `/libraries/:id` | Update the library's settings, including payment settings (UPI ID) and plan-change policy | Bearer: librarian (library owner) | W, A |

## Platform admin

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/admin/stats` | Platform-wide admin dashboard statistics | Bearer: admin | W |
| GET | `/admin/libraries` | List libraries for review; supports pagination | Bearer: admin | W |
| GET | `/admin/libraries/:id` | Read a library for admin review | Bearer: admin | W |
| PATCH | `/admin/libraries/:id/status` | Approve, reject or suspend a library | Bearer: admin | W |

## Librarian student management

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/students` | List/filter/search students in the librarian's library | Bearer: librarian | W, A |
| GET | `/students/search` | Search students for quick selection | Bearer: librarian | W, A |
| POST | `/students` | Create a student account in the librarian's library | Bearer: librarian | W |
| GET | `/students/:id` | Read a student profile | Bearer: librarian | W, A |
| PUT | `/students/:id` | Update a student profile | Bearer: librarian | W |
| PATCH | `/students/:id/status` | Activate or deactivate a student | Bearer: librarian | W |
| DELETE | `/students/:id` | Delete a student where history rules permit | Bearer: librarian | W |
| GET | `/students/:id/qr` | Read a student's signed QR code | Bearer: librarian | W, A |
| POST | `/students/:id/qr/regenerate` | Regenerate a student's QR code | Bearer: librarian | W, A |
| POST | `/students/:id/reset-password` | Reset a student's password | Bearer: librarian | W, A |
| PUT | `/students/:id/avatar` | Upload or replace a student's photo | Bearer: librarian | W, A |
| DELETE | `/students/:id/avatar` | Remove a student's photo | Bearer: librarian | W, A |

## Student self-service

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/me/dashboard` | Student dashboard data | Bearer: student | W, A |
| GET | `/me/qr` | Read the signed-in student's QR code | Bearer: student | W, A |
| GET | `/me/membership` | Read current and pending membership details | Bearer: student | W, A |
| GET | `/me/membership/upi` | Library UPI ID, amount and QR for a plan (shown in the request form) | Bearer: student | W, A |
| POST | `/me/membership/request` | Request a membership plan (Cash, or UPI with UTR + amount in the same request) | Bearer: student | W, A |
| DELETE | `/me/membership/request/:id` | Cancel a pending membership request | Bearer: student | W, A |
| GET | `/me/attendance` | Read own attendance history; supports date filters | Bearer: student | W, A |
| GET | `/me/study-hours` | Read own study-hour totals; supports date filters | Bearer: student | W, A |
| GET | `/me/streak` | Read own study streak, daily goal, week and badges | Bearer: student | W, A |
| PUT | `/me/study-goal` | Set own daily study goal | Bearer: student | W, A |
| GET | `/me/leaderboard` | Read the library's monthly Top 10 by shift or whole library | Bearer: student | W, A |
| PUT | `/me/leaderboard/visibility` | Show or hide own name on the Top 10 | Bearer: student | W, A |
| GET | `/me/seat` | Read own current/reserved seat | Bearer: student | W, A |
| GET | `/me/payments` | Read own payment history; supports pagination | Bearer: student | W, A |

## Attendance and QR scanning

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| POST | `/attendance/check-in` | Manually check a student in; optional seat assignment | Bearer: librarian | W, A |
| POST | `/attendance/check-out` | Manually check a student out | Bearer: librarian | W, A |
| POST | `/attendance/scan-qr` | Process a signed student QR scan | Bearer: librarian | W, A |
| GET | `/attendance/present` | List students currently checked in | Bearer: librarian | W, A |
| GET | `/attendance` | List attendance records; supports filters and pagination | Bearer: librarian | W |
| GET | `/attendance/student/:id` | Read a student's attendance history | Bearer: librarian | W |

## Seats

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/seats` | List/manage seats in the librarian's library | Bearer: librarian | W |
| POST | `/seats` | Create seats, including bulk creation | Bearer: librarian | W |
| POST | `/seats/assign` | Assign or reserve a seat for a student | Bearer: librarian | W |
| POST | `/seats/release` | Release one or more seat assignments | Bearer: librarian | W |
| PUT | `/seats/:id` | Update seat details/status | Bearer: librarian | W |
| DELETE | `/seats/:id` | Delete an eligible seat | Bearer: librarian | W |

## Memberships and plans

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/memberships/plans` | List plans for the librarian's library | Bearer: librarian | W |
| POST | `/memberships/plans` | Create a membership plan | Bearer: librarian (library owner) | W, A |
| PUT | `/memberships/plans/:id` | Update plan details or status | Bearer: librarian (library owner) | W, A |
| GET | `/memberships` | List/filter memberships | Bearer: librarian | W |
| POST | `/memberships/assign` | Assign a plan to a student | Bearer: librarian | W, A |
| POST | `/memberships/renew` | Renew a student's plan | Bearer: librarian | W, A |
| POST | `/memberships/change-plan` | Change a student's plan | Bearer: librarian | W |
| POST | `/memberships/:id/cancel` | Cancel a membership with a reason | Bearer: librarian | W |

## Payments and gateway

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| POST | `/payments/gateway/order` | Create a Razorpay order for a student | Bearer: student | W, A |
| POST | `/payments/gateway/verify` | Verify a Razorpay payment for a student | Bearer: student | W, A |
| GET | `/payments/receipt/:id` | Download a payment receipt | Bearer: librarian/student | W, A |
| GET | `/payments` | List/filter library payments | Bearer: librarian | W, A |
| POST | `/payments` | Record an in-person payment | Bearer: librarian | W |
| GET | `/payments/:id` | Read a payment allowed for the caller | Bearer: librarian/student | Not currently called by W/A |
| PATCH | `/payments/:id/confirm` | Confirm a pending payment | Bearer: librarian | W, A |
| POST | `/payments/:id/refund` | Record a refund | Bearer: librarian | W |
| PATCH | `/payments/:id/cancel` | Cancel a pending payment | Bearer: librarian | W |
| POST | `/payments/:id/remind` | Send a payment reminder | Bearer: librarian | W, A |
| POST | `/payments/gateway/webhook` | Receive Razorpay payment events; raw body is used for signature verification | Provider signature | Provider |

## Reports

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/reports/dashboard` | Librarian dashboard summary | Bearer: librarian | W, A |
| GET | `/reports/attendance` | Attendance report; supports date filters | Bearer: librarian | W |
| GET | `/reports/revenue` | Revenue report; supports date filters | Bearer: librarian | W |
| GET | `/reports/occupancy` | Seat occupancy report; supports date filters | Bearer: librarian | W |
| GET | `/reports/memberships` | Membership report; supports date filters | Bearer: librarian | W |
| GET | `/reports/students` | Student report/export | Bearer: librarian | W |

## Notifications, announcements and audit log

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| GET | `/notifications` | List the signed-in user's notifications; supports pagination | Bearer: any | W, A |
| GET | `/notifications/unread-count` | Read the signed-in user's unread count | Bearer: any | W, A |
| PATCH | `/notifications/read-all` | Mark all notifications read | Bearer: any | W, A |
| PATCH | `/notifications/:id/read` | Mark one notification read | Bearer: any | W, A |
| GET | `/announcements` | List library announcements | Bearer: librarian/student | W |
| POST | `/announcements` | Create a library announcement | Bearer: librarian | W |
| DELETE | `/announcements/:id` | Delete a library announcement | Bearer: librarian | W |
| GET | `/audit-logs` | Read library/platform audit records; supports pagination | Bearer: librarian/admin | W |

## Membership lifecycle, UPI verification and ID cards

Added for web/Android parity. Details in [API.md](API.md).

| Method | API endpoint | Purpose | Authentication | Used by |
|---|---|---|---|---|
| POST | `/students/:id/remove` | Remove a student from the library (reason required; history kept) | Bearer: librarian | W, A |
| POST | `/students/:id/restore` | Restore a removed student | Bearer: librarian | W, A |
| GET | `/students/:id/history` | Membership event timeline | Bearer: librarian | W, A |
| GET | `/students/:id/id-card` | ID card data with QR | Bearer: librarian | W, A |
| GET | `/students/:id/id-card/download` | ID card PNG or PDF | Bearer: librarian | W, A |
| POST | `/students/:id/id-card/regenerate` | Replace the card token (old cards stop verifying) | Bearer: librarian | W, A |
| GET | `/memberships/change-plan/preview` | Price-difference quote for a plan change | Bearer: librarian | W, A |
| GET | `/memberships/:id/reactivation` | Reactivation options (resume / renew) | Bearer: librarian | W, A |
| POST | `/memberships/:id/reactivate` | Reactivate an expired or cancelled membership | Bearer: librarian | W, A |
| GET | `/payments/verifications` | UPI payments awaiting or after review | Bearer: librarian | W, A |
| GET | `/payments/:id/verification` | One UPI payment with UTR, amounts and history | Bearer: librarian | W, A |
| POST | `/payments/:id/approve` | Approve a submitted UTR (activates the membership) | Bearer: librarian | W, A |
| POST | `/payments/:id/reject` | Reject a submitted UTR with a reason | Bearer: librarian | W, A |
| GET | `/payments/:id/screenshot` | Private payment screenshot | Bearer: librarian/student (own) | W, A |
| GET | `/me/payments/:id/upi` | Library UPI details, UPI link and QR for a pending payment | Bearer: student | W, A |
| POST | `/me/payments/:id/utr` | Submit UTR (and optional screenshot) | Bearer: student | W, A |
| GET | `/me/history` | Own membership timeline | Bearer: student | W, A |
| GET | `/me/id-card` | Own ID card data | Bearer: student | W, A |
| GET | `/me/id-card/download` | Own ID card PNG or PDF | Bearer: student | W, A |
| GET | `/verify/:token` | ID card verification for the librarian's own students (rate-limited) | Bearer: librarian | W, A |

## APIs not present

- There is no book model, book route, or book-management API in this project. The app is a study-library management system; adding book APIs would be a separate feature.
- There is no separate JSON-serving location API. `/locations/*` reads MongoDB IDs created from the committed JSON by the seed process, so its IDs remain compatible with library and signup records.

## Errors and response format

Successful API responses use `{ "success": true, "message": "OK", "data": ... }`. Errors use `{ "success": false, "message": "...", "code"?: "...", "errors"?: [...] }`. Validation errors normally return 422; missing resources return 404; unavailable MongoDB on the location endpoints returns 503. See [API.md](API.md) for request/response details and [DEPLOYMENT.md](DEPLOYMENT.md) for Render, Vercel and Expo environment setup.
