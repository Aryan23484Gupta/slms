import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const MIME_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const FOLDERS = ['libraries', 'avatars'];
const PRIVATE_FOLDERS = ['payments'];

for (const folder of FOLDERS) fs.mkdirSync(path.join(config.uploadDir, folder), { recursive: true });
for (const folder of PRIVATE_FOLDERS) fs.mkdirSync(path.join(config.privateUploadDir, folder), { recursive: true });

const baseDirFor = (folder) => (PRIVATE_FOLDERS.includes(folder) ? config.privateUploadDir : config.uploadDir);

const storageFor = (folder) =>
  multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(baseDirFor(folder), folder)),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${MIME_EXT[file.mimetype]}`),
  });

const fileFilter = (req, file, cb) => {
  if (MIME_EXT[file.mimetype]) cb(null, true);
  else cb(ApiError.badRequest('Only JPG, PNG or WEBP images are allowed'));
};

/** Verifies the file's magic bytes match an allowed image type (the browser-supplied MIME type can be spoofed). */
function looksLikeImage(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return isJpeg || isPng || isWebp;
}

function verifyFiles(req, res, next) {
  const files = req.files || (req.file ? [req.file] : []);
  for (const file of files) {
    if (!looksLikeImage(file.path)) throw ApiError.badRequest('The uploaded file is not a valid image');
  }
  next();
}

/**
 * Multer middleware for image uploads. Files are stored on local disk under /uploads/<folder>.
 * For multi-instance production deployments, swap this for object storage (see DEPLOYMENT.md).
 */
export function uploadImages(folder, field, maxCount = 1) {
  const upload = multer({
    storage: storageFor(folder),
    fileFilter,
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: maxCount },
  });
  return [maxCount > 1 ? upload.array(field, maxCount) : upload.single(field), verifyFiles];
}

export const fileUrl = (folder, file) => `/uploads/${folder}/${file.filename}`;

/** Key of a privately stored file (e.g. "payments/123-abc.jpg"); resolve it with privateFilePath(). */
export const privateFileKey = (folder, file) => `${folder}/${file.filename}`;

/** Absolute path of a private file, or null when the key is malformed or escapes the private folder. */
export function privateFilePath(key) {
  if (!key || typeof key !== 'string' || !/^[a-z]+\/[\w.-]+$/.test(key)) return null;
  const target = path.resolve(config.privateUploadDir, key);
  if (!target.startsWith(config.privateUploadDir + path.sep) || !fs.existsSync(target)) return null;
  return target;
}

/** Absolute path of a public upload URL ("/uploads/avatars/x.jpg") on this server, or null. */
export function publicUploadPath(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const target = path.resolve(config.uploadDir, url.replace(/^\/uploads\//, ''));
  if (!target.startsWith(config.uploadDir + path.sep) || !fs.existsSync(target)) return null;
  return target;
}

export function deleteUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  const target = path.resolve(config.uploadDir, url.replace(/^\/uploads\//, ''));
  if (!target.startsWith(config.uploadDir + path.sep)) return; // never leave the uploads folder
  fs.promises.unlink(target).catch(() => {});
}

/** Called by the error handler so failed requests don't leave orphaned files behind. */
export function removeUploadedFiles(req) {
  const files = req.files || (req.file ? [req.file] : []);
  for (const file of files) fs.promises.unlink(file.path).catch(() => {});
}
