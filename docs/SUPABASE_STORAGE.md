# Profile photos and library logos in Supabase Storage

SLMS keeps **MongoDB for all data** and the **existing JWT login**. Supabase is used only to store
image files: student photos, librarian photos and library logos. The website and the Android app
never talk to Supabase; they upload to the Express API, which checks the user, validates the image,
and saves it to Supabase with a server-only key.

```
Browser / Android app ──(JWT, multipart)──> Express API ──(service role key)──> Supabase Storage (bucket slms-media)
                                                 │
                                                 └── MongoDB: User.avatar + avatarPath, Library.logo + logoPath
```

## What is stored where

| Image | Bucket folder | MongoDB fields (existing names kept) |
|---|---|---|
| Student profile photo | `profiles/students/` | `users.avatar` (public URL), `users.avatarPath` (storage path) |
| Librarian (and admin) photo | `profiles/librarians/` | `users.avatar`, `users.avatarPath` |
| Library logo | `libraries/logos/` | `libraries.logo` (public URL), `libraries.logoPath` |

`avatar` and `logo` already existed, so every screen, report, ID card and API response that showed
them keeps working. The new `*Path` fields hold the object path used to delete the old file when an
image is replaced or removed (`avatarPath` is never sent to clients). Records created before this
change keep their old `/uploads/...` URLs and still display; the next upload moves them to Supabase.

Every upload is decoded and re-encoded on the server as WebP (max 640 px): this strips EXIF data such
as the GPS location of phone photos, fixes rotation, keeps files small and refuses anything that is not
a real JPEG/PNG/WebP. File names are 128 random bits (`profiles/students/3f9c...e1.webp`), so they cannot
be guessed or enumerated.

When no image exists the apps show the person's initials (the existing default avatar).

## Supabase dashboard setup

1. Create a project at <https://supabase.com/dashboard> (any region; Mumbai `ap-south-1` is closest for India).
2. **Storage → New bucket**
   - Name: `slms-media`
   - **Public bucket: ON** (see "Privacy" below)
   - Additional configuration → **Restrict file upload size: 2 MB**
   - **Allowed MIME types:** `image/jpeg, image/png, image/webp`
   - Create. You do **not** need to create the folders; they appear with the first upload.
3. **Policies: add none.** The API uses the service role key, which bypasses Row Level Security. With no
   policies on `storage.objects`, the public anon key cannot upload, overwrite, list or delete anything;
   it can only read a file whose exact URL it already has (that is what "public bucket" means).
   If you previously added "allow all" policies for this bucket, delete them.
4. **Project Settings → API Keys**: copy the **Project URL** and a **secret key** (`sb_secret_...`), or the
   legacy **service_role** key from the "Legacy API keys" tab. Never use the `anon`/`publishable` key here;
   the server refuses to start with it.

Equivalent SQL (Dashboard → SQL Editor), if you prefer:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('slms-media', 'slms-media', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Check there are no client-side policies on this bucket's objects (expect 0 rows that mention slms-media):
select policyname, cmd, qual from pg_policies where schemaname = 'storage' and tablename = 'objects';
```

### Privacy: why a public bucket

Profile photos and logos are already shown to other people (librarians see student photos, students and
the public see library logos, the photo is printed on the ID card) and were previously served publicly from
`/uploads`. Each URL contains a 128-bit random name, listing is impossible without a policy, and the images
carry no metadata. A private bucket with signed URLs would need a fresh signed URL in every API response
that includes a photo (dashboards, attendance, payments, reports...) and would break browser/app caching
when URLs expire, for little gain. Payment screenshots are **not** moved to Supabase; they stay in the
private, authorised-only folder exactly as before.

If you later need private photos, set the bucket to private and change `storeImage()`/`readImage()` in
`server/services/storage.js` to return `createSignedUrl()` links; no client change is needed beyond that.

## Environment variables

### Render (API)

| Variable | Value | Notes |
|---|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_...` or legacy `service_role` JWT | **Secret.** Server only |
| `SUPABASE_BUCKET_NAME` | `slms-media` | Optional, this is the default |
| `RATE_LIMIT_UPLOAD_MAX` | `30` | Optional: photo/logo uploads + removals per IP per 15 minutes |
| `STORAGE_DRIVER` | (leave empty) | Optional override: `supabase` or `local` |

When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are both set the API uses Supabase; otherwise it
falls back to local disk (`UPLOAD_DIR`), which is fine for development and tests. `GET /api/health`
reports `"storage": "supabase"` or `"local"`, and the startup log says whether the bucket was found.

The API now needs **Node.js 22 or newer** (required by `@supabase/supabase-js`); `server/package.json`
declares `"engines": { "node": ">=22" }`, which Render honours.

### Vercel (website) and the Android app

**No new variables.** Do not add any Supabase variable to Vercel, `client/.env*`, `mobile/.env*` or
`eas.json`. Anything prefixed `VITE_` or `EXPO_PUBLIC_` is bundled into public JavaScript.

## API

All endpoints use the existing auth header (`Authorization: Bearer <JWT>`) and the existing response
shape `{ success, message, data }`; errors are `{ success: false, message, code?, errors? }`.
Uploads are `multipart/form-data` with one image field: **JPG, JPEG, PNG or WEBP, at most 2 MB**.
The existing routes were reused instead of adding duplicates under `/api/upload/...`:

| Requested in the brief | SLMS route |
|---|---|
| `POST /api/upload/profile-picture` | `PUT /api/auth/me/avatar` (already existed) |
| `DELETE /api/upload/profile-picture` | `DELETE /api/auth/me/avatar` (new) |
| `POST /api/upload/library-logo` | `PUT /api/libraries/mine/logo` (already existed) |
| `DELETE /api/upload/library-logo` | `DELETE /api/libraries/mine/logo` (new) |

| Method | Path | Who | Body | Success `data` |
|---|---|---|---|---|
| PUT | `/api/auth/me/avatar` | Any signed-in user, own photo only | field `avatar` | `{ user }` (with new `avatar` URL) — message "Profile photo updated" |
| DELETE | `/api/auth/me/avatar` | Any signed-in user, own photo only | – | `{ user }` (no `avatar`) — "Profile photo removed" |
| PUT | `/api/libraries/mine/logo` | Librarian who **owns** the library | field `logo` | `{ logo }` — "Logo updated" |
| DELETE | `/api/libraries/mine/logo` | Library owner | – | `{ logo: null }` — "Logo removed" |
| PUT | `/api/students/:id/avatar` | Librarian, students of their own library | field `avatar` | student object — "Photo updated" |
| DELETE | `/api/students/:id/avatar` | Librarian, students of their own library | – | student object — "Photo removed" |
| POST | `/api/auth/student/signup` | Public | optional field `photo` | unchanged |
| POST | `/api/auth/librarian/signup`, `/api/libraries` (admin) | Public / admin | optional field `logo` | unchanged |

Errors: `400` wrong type, not a real image, larger than 2 MB, or no file; `401` not signed in;
`403` wrong role, or `OWNER_ONLY` for a non-owner librarian; `404` student of another library;
`429` too many uploads; `502` with `code: "STORAGE_UNAVAILABLE"` when Supabase cannot be reached.

Replacement order: the new image is uploaded first, then MongoDB is updated, then the old image is
deleted. If the upload or the database save fails, the old image and record stay as they were and the
new file is removed, so a failed upload never damages a profile. Only paths matching
`<folder>/<32 hex>.webp` in the three folders above can ever be deleted, and they always come from the
database, never from the request (no path traversal, no deleting other users' files).

Example:

```bash
curl -X PUT https://<api>/api/auth/me/avatar -H "Authorization: Bearer $TOKEN" -F "avatar=@photo.jpg"
curl -X DELETE https://<api>/api/libraries/mine/logo -H "Authorization: Bearer $TOKEN"
```

## Testing

Automated (server): `cd server && MONGODB_URI_TEST='mongodb://127.0.0.1:27017/slms_test' npm test`.
`tests/storage.test.js` runs the real Supabase SDK against an in-process fake of the Storage API and covers
signup with photo/logo, replace (old file deleted), remove, wrong types, spoofed files, files over 2 MB,
pixel bombs, Supabase outage (502, old photo kept), permissions (401/403/404, owner-only logo), the ID card
still drawing the stored photo, and old `/uploads` records.

Manual, website (after deploy or locally with Supabase variables in `server/.env`):

1. Student: Dashboard → tap the avatar next to "Welcome" (or My Profile → Change photo) → choose a photo →
   preview → Upload. Watch the progress bar, then the new photo in the header. Check the bucket in
   Supabase: one file in `profiles/students/`. Upload again: still one file (old one deleted). Remove → initials.
2. Try a `.gif`, a renamed `.txt`, and a very large photo (it is resized automatically; it should still work).
3. Librarian: Settings → My account → Change photo (`profiles/librarians/`). Settings → Library profile →
   Replace logo (`libraries/logos/`); the logo shows on the public library page and on a freshly downloaded ID card.
4. A second, non-owner librarian sees "Only the library owner can change the logo".
5. Throttle the network in DevTools (Slow 3G) and upload: progress is shown; go Offline mid-upload: an
   error appears and the old photo is unchanged.

Manual, Android app (needs a new build because `expo-image-manipulator` was added):

1. Student: Home → tap the avatar → Take a photo (allow camera) → preview → Upload; then Choose from gallery.
2. More → Profile → Change photo / Remove. Librarian: More → Library profile → Change logo; Students → a student → tap the photo.
3. Deny the camera permission once: a message explains how to allow it; gallery still works.
4. Turn on airplane mode and upload: "Can't reach the server..." appears, the old photo stays. Turn it off and retry.
5. Check the new photo shows on the web dashboard too (same URL).

## Deployment

1. Supabase: create the bucket as above and copy the URL + secret key.
2. Render (API service) → Environment: add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET_NAME=slms-media`.
   Save; Render redeploys. In the logs look for `[storage] Supabase Storage ready (bucket "slms-media")`
   and check `GET /api/health` shows `"storage":"supabase"`.
3. Vercel: just redeploy the website from the new commit (no variable changes).
4. Android: `cd mobile && npm install` then build a new APK/AAB (`eas build -p android --profile preview` or
   your usual profile). An over-the-air JS update is not enough because a native module was added.
5. Existing photos/logos saved on Render's disk before this change may already be gone (Render's disk is
   reset on each deploy); those users see initials until they upload again.
