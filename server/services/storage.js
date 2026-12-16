/**
 * Image storage for profile photos and library logos.
 *
 * Production uses Supabase Storage (bucket SUPABASE_BUCKET_NAME, default "slms-media") through the
 * server-only service role key. Development and tests fall back to the local uploads folder so the
 * app keeps working without a Supabase project. MongoDB stays the database: documents only keep the
 * image URL (avatar / logo) and its storage path (avatarPath / logoPath).
 *
 * Every image is decoded and re-encoded as WebP on the server: this strips EXIF data (GPS location of
 * phone photos), applies the EXIF rotation, shrinks large photos and rejects anything that is not a
 * real JPEG/PNG/WebP image.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { deleteUpload, publicUploadPath } from '../middleware/upload.js';

/** Folder of each kind of image inside the bucket. */
export const MEDIA_FOLDERS = Object.freeze({
  studentAvatar: 'profiles/students',
  librarianAvatar: 'profiles/librarians',
  libraryLogo: 'libraries/logos',
  adBanner: 'ads/banners',
});

/** Sponsor banners are shown full width, so they keep more pixels than avatars and logos. */
const MAX_SIDE_FOR = { adBanner: 1200 };

/** Admins share the staff folder with librarians. */
export const avatarKindFor = (role) => (role === 'student' ? 'studentAvatar' : 'librarianAvatar');

const OUTPUT = { ext: 'webp', mime: 'image/webp', quality: 82 };
const MAX_OUTPUT_SIDE = 640; // px: plenty for avatars, logos and the ID card photo
const MAX_INPUT_SIDE = 8000; // px: refuses "decompression bombs" before decoding
const MAX_INPUT_PIXELS = 40_000_000;

// Only paths this service creates can ever be deleted: <folder>/<32 hex chars>.webp
const OWN_PATH = new RegExp(`^(${Object.values(MEDIA_FOLDERS).join('|')})/[a-f0-9]{32}\\.${OUTPUT.ext}$`);
export const isManagedPath = (value) => typeof value === 'string' && OWN_PATH.test(value);

let supabase = null;
function client() {
  if (!supabase) {
    supabase = createClient(config.storage.supabaseUrl, config.storage.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return supabase;
}

export const storageDriver = () => config.storage.driver;
const usingSupabase = () => config.storage.driver === 'supabase';
const publicPrefix = () => `${config.storage.supabaseUrl}/storage/v1/object/public/${config.storage.bucket}/`;

/** Width and height read from the file header (PNG, JPEG, WebP) without decoding the image. */
export function imageDimensions(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    return null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
        i += marker === 0xff ? 1 : 2;
        continue;
      }
      const length = buf.readUInt16BE(i + 2);
      // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + length;
    }
  }
  return null;
}

/** Decodes, rotates, shrinks and re-encodes an uploaded image. Throws 400 for anything that isn't a usable image. */
export async function normalizeImage(buffer, maxSide = MAX_OUTPUT_SIDE) {
  const dims = imageDimensions(buffer);
  if (!dims || !dims.width || !dims.height) throw ApiError.badRequest('The uploaded file is not a valid image');
  if (dims.width > MAX_INPUT_SIDE || dims.height > MAX_INPUT_SIDE || dims.width * dims.height > MAX_INPUT_PIXELS) {
    throw ApiError.badRequest(`Image is too large. Use a picture under ${MAX_INPUT_SIDE} x ${MAX_INPUT_SIDE} pixels.`);
  }
  let image;
  try {
    image = await loadImage(buffer);
  } catch {
    throw ApiError.badRequest('The uploaded file is not a valid image');
  }
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  return canvas.encode(OUTPUT.ext, OUTPUT.quality);
}

/**
 * Stores an uploaded image (multer memory file) and returns { url, path }.
 * The file name is 128 random bits, so URLs cannot be guessed or enumerated.
 */
export async function storeImage(kind, file) {
  const folder = MEDIA_FOLDERS[kind];
  if (!folder) throw new Error(`Unknown image kind: ${kind}`);
  if (!file?.buffer?.length) throw ApiError.badRequest('Choose an image to upload');
  const data = await normalizeImage(file.buffer, MAX_SIDE_FOR[kind] || MAX_OUTPUT_SIDE);
  const objectPath = `${folder}/${crypto.randomBytes(16).toString('hex')}.${OUTPUT.ext}`;

  if (usingSupabase()) {
    const { error } = await client()
      .storage.from(config.storage.bucket)
      .upload(objectPath, data, { contentType: OUTPUT.mime, cacheControl: '31536000', upsert: false });
    if (error) {
      console.error('[storage] upload failed:', error.message);
      throw new ApiError(502, 'Could not save the image right now. Please try again.', { code: 'STORAGE_UNAVAILABLE' });
    }
    return { url: publicPrefix() + objectPath, path: objectPath };
  }

  const target = path.join(config.uploadDir, objectPath);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, data);
  return { url: `/uploads/${objectPath}`, path: objectPath };
}

/** Storage path of a Supabase public URL from this bucket, or null. */
export function pathFromUrl(url) {
  if (!url || typeof url !== 'string' || !config.storage.supabaseUrl) return null;
  if (!url.startsWith(publicPrefix())) return null;
  const objectPath = decodeURIComponent(url.slice(publicPrefix().length).split('?')[0]);
  return isManagedPath(objectPath) ? objectPath : null;
}

/**
 * Deletes a stored image. Never throws: a failed cleanup must not fail the request that replaced it.
 * Accepts { url, path }. Only paths created by storeImage() are deleted (no traversal, no other objects).
 * Old records that only have a "/uploads/..." URL are removed from local disk as before.
 */
export async function deleteImage({ url, path: objectPath } = {}) {
  try {
    const key = isManagedPath(objectPath) ? objectPath : pathFromUrl(url);
    const isLocal = typeof url === 'string' && url.startsWith('/uploads/');
    if (isLocal) {
      deleteUpload(url);
      return;
    }
    if (!key || !usingSupabase()) return;
    const { error } = await client().storage.from(config.storage.bucket).remove([key]);
    if (error) console.warn('[storage] could not delete', key, error.message);
  } catch (err) {
    console.warn('[storage] could not delete image:', err.message);
  }
}

/** Raw bytes of a stored image (used to draw ID cards), or null. */
export async function readImage(url) {
  if (!url) return null;
  try {
    const local = publicUploadPath(url);
    if (local) return await fs.promises.readFile(local);
    const key = pathFromUrl(url);
    if (key && usingSupabase()) {
      const { data, error } = await client().storage.from(config.storage.bucket).download(key);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    }
  } catch {
    /* fall through */
  }
  return null;
}

/* ----- Request helpers: stored images are rolled back if the request fails ----- */

/** Stores req.file and remembers it so the error handler can delete it if the request fails later. */
export async function storeRequestImage(req, kind) {
  if (!req.file) return null;
  const stored = await storeImage(kind, req.file);
  (req.pendingImages ||= []).push(stored);
  return stored;
}

/** Call once the database points at the new image(s): they are no longer rolled back. */
export function keepRequestImages(req) {
  req.pendingImages = [];
}

/** Used by the error handler. */
export function discardRequestImages(req) {
  const pending = req.pendingImages || [];
  req.pendingImages = [];
  for (const image of pending) deleteImage(image);
}

/** Health summary for logs / the health endpoint (never includes secrets). */
export const storageInfo = () => ({ driver: config.storage.driver, bucket: usingSupabase() ? config.storage.bucket : undefined });

/** Startup check (logs only, never blocks the server): is the bucket there and public? */
export async function checkStorage() {
  if (!usingSupabase()) {
    console.log('[storage] Using local disk for profile photos and logos (Supabase not configured).');
    return;
  }
  try {
    const { data, error } = await client().storage.getBucket(config.storage.bucket);
    if (error || !data) {
      console.error(`[storage] Supabase bucket "${config.storage.bucket}" was not found: ${error?.message || 'missing'}. Create it in the Supabase dashboard.`);
      return;
    }
    if (!data.public) console.warn(`[storage] Bucket "${config.storage.bucket}" is private: image URLs will not load. Mark it public (see docs/SUPABASE_STORAGE.md).`);
    else console.log(`[storage] Supabase Storage ready (bucket "${config.storage.bucket}").`);
  } catch (err) {
    console.error('[storage] Could not reach Supabase Storage:', err.message);
  }
}
