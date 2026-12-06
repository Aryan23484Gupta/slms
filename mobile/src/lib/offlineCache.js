import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

/**
 * Last-known API responses saved on the phone, so screens open instantly and still show the
 * student's or librarian's data when there is no internet or the server is asleep.
 *
 * - One JSON file per (signed-in user, GET url + params) in the app's document folder
 *   (localStorage on the web build). Only GET responses are saved; changes always need the server.
 * - Scoped to the signed-in user and wiped on sign-out, so another account never sees it.
 * - At most MAX_ENTRIES files; the oldest are removed first.
 */
const isWeb = Platform.OS === 'web';
const MAX_ENTRIES = 250;
const WEB_PREFIX = 'slms_cache:';

let scope = null; // signed-in user id
const memory = new Map(); // key -> { savedAt, body }, so re-opened screens skip the disk read

export const setCacheScope = (userId) => {
  if (scope !== (userId || null)) memory.clear();
  scope = userId ? String(userId) : null;
};
export const cacheScope = () => scope;

function hash(text) {
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 33) + c) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/** Cache key for a GET request, or null when nobody is signed in. */
export function cacheKey(url, params) {
  if (!scope || !url) return null;
  const query = params && Object.keys(params).length ? JSON.stringify(Object.keys(params).sort().map((k) => [k, params[k]])) : '';
  return `${scope}|${url}|${query}`;
}

let dir = null;
function folder() {
  if (isWeb) return null;
  if (!dir) dir = new Directory(Paths.document, 'offline-cache');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
const fileFor = (key) => new File(folder(), `${hash(key)}.json`);

export async function readCache(key) {
  if (!key) return null;
  if (memory.has(key)) return memory.get(key);
  try {
    let raw = null;
    if (isWeb) raw = globalThis.localStorage?.getItem(WEB_PREFIX + hash(key)) ?? null;
    else {
      const file = fileFor(key);
      if (file.exists) raw = await file.text();
    }
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (entry?.key !== key) return null; // hash collision or another user's file
    const value = { savedAt: entry.savedAt, body: entry.body };
    memory.set(key, value);
    return value;
  } catch {
    return null;
  }
}

let writes = 0;
export async function writeCache(key, body) {
  if (!key || body == null) return;
  const savedAt = new Date().toISOString();
  memory.set(key, { savedAt, body });
  try {
    const text = JSON.stringify({ key, savedAt, body });
    if (isWeb) {
      globalThis.localStorage?.setItem(WEB_PREFIX + hash(key), text);
      return;
    }
    const file = fileFor(key);
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    file.write(text);
    writes += 1;
    if (writes % 25 === 0) prune();
  } catch {
    /* the cache is best effort */
  }
}

function prune() {
  try {
    const files = folder()
      .list()
      .filter((f) => f instanceof File);
    if (files.length <= MAX_ENTRIES) return;
    files
      .sort((a, b) => (a.modificationTime || 0) - (b.modificationTime || 0))
      .slice(0, files.length - MAX_ENTRIES)
      .forEach((f) => f.delete());
  } catch {
    /* ignore */
  }
}

/** Removes every saved response (sign-out, account switch). */
export async function clearCache() {
  memory.clear();
  try {
    if (isWeb) {
      const ls = globalThis.localStorage;
      if (!ls) return;
      Object.keys(ls)
        .filter((k) => k.startsWith(WEB_PREFIX))
        .forEach((k) => ls.removeItem(k));
      return;
    }
    const d = new Directory(Paths.document, 'offline-cache');
    if (d.exists) d.delete();
    dir = null;
  } catch {
    /* ignore */
  }
}

/**
 * True when a request failed because the server could not be reached (no internet, timeout,
 * or the free server still waking up), as opposed to a real answer such as 404 or 422.
 */
export function isUnreachable(err) {
  const status = err?.response?.status;
  if (!err?.response) return true;
  return status === 502 || status === 503 || status === 504;
}
