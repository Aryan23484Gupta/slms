import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import api from '../api/client';
import { cacheKey, cacheScope, isUnreachable, readCache, writeCache } from './offlineCache';
import { markOffline, markOnline } from './connectivity';
import { applySyncResults, newScanId, planOfflineScan } from './offlineScanLogic';

/**
 * QR scans made at the desk while the phone has no internet. They are saved on the phone (one file per
 * librarian account, kept across logout so nothing is lost) and sent to POST /attendance/sync when the
 * server can be reached again. The server records each at its original scan time and never twice.
 * Scans the server refuses (no membership, wrong library...) are kept as "problems" to show the desk.
 */
const isWeb = Platform.OS === 'web';
const WEB_PREFIX = 'slms_offline_scans:';
const BATCH = 50;
const ROSTER_URL = '/attendance/offline-roster';

let state = { owner: null, pending: [], problems: [], syncing: false, lastSync: null };
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
const set = (patch) => {
  state = { ...state, ...patch };
  emit();
};

function fileFor(owner) {
  const dir = new Directory(Paths.document, 'offline-scans');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, `${owner}.json`);
}

async function load(owner) {
  try {
    let raw = null;
    if (isWeb) raw = globalThis.localStorage?.getItem(WEB_PREFIX + owner) ?? null;
    else {
      const file = fileFor(owner);
      if (file.exists) raw = await file.text();
    }
    const saved = raw ? JSON.parse(raw) : null;
    return { pending: Array.isArray(saved?.pending) ? saved.pending : [], problems: Array.isArray(saved?.problems) ? saved.problems : [] };
  } catch {
    return { pending: [], problems: [] };
  }
}

function save() {
  if (!state.owner) return;
  const text = JSON.stringify({ pending: state.pending, problems: state.problems });
  try {
    if (isWeb) globalThis.localStorage?.setItem(WEB_PREFIX + state.owner, text);
    else {
      const file = fileFor(state.owner);
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      file.write(text);
    }
  } catch {
    /* best effort */
  }
}

/** Loads the signed-in librarian's saved scans (after login or an account switch). */
export async function ensureLoaded() {
  const owner = cacheScope();
  if (!owner) return false;
  if (state.owner === owner) return true;
  const saved = await load(owner);
  if (cacheScope() !== owner) return false;
  set({ owner, pending: saved.pending, problems: saved.problems, lastSync: null });
  return true;
}

// ------------------------------------------------------------------ roster

let roster = null;
let rosterOwner = null;

/** The saved student list (name, member no., inside now) used to name offline scans. */
export async function loadRoster({ refresh = false } = {}) {
  const key = cacheKey(ROSTER_URL);
  if (!key) return null;
  if (rosterOwner !== cacheScope()) {
    roster = null;
    rosterOwner = cacheScope();
  }
  if (!roster) roster = (await readCache(key))?.body?.data || null;
  if (refresh) {
    try {
      const { data } = await api.get(ROSTER_URL, { timeout: 20000 });
      writeCache(key, data);
      roster = data.data;
      markOnline();
    } catch (err) {
      if (isUnreachable(err)) markOffline();
    }
  }
  return roster;
}

// ------------------------------------------------------------------ queue

/**
 * Saves a scan made without internet. Returns { error } for codes that can't work here (another
 * library's QR, not a library code), { duplicate } for the same student again within a minute,
 * or { queued, action, student }.
 */
export async function queueScan({ qrData, mode }) {
  await ensureLoaded();
  if (!state.owner) return { error: 'NOT_SIGNED_IN' };
  const list = await loadRoster();
  const plan = planOfflineScan({ qrData, mode, roster: list, pending: state.pending });
  if (plan.error || plan.duplicate) return plan;
  const scannedAt = new Date().toISOString();
  const item = {
    id: newScanId(),
    qrData: String(qrData).trim(),
    action: mode,
    scannedAt,
    studentId: plan.student?._id ? String(plan.student._id) : undefined,
    name: plan.student?.name,
    expected: plan.action,
  };
  set({ pending: [...state.pending, item] });
  save();
  return { queued: true, action: plan.action, student: plan.student };
}

let running = null;

/** Sends waiting scans. Safe to call often; resolves with the number recorded (null when offline). */
export function syncNow() {
  if (running) return running;
  running = (async () => {
    await ensureLoaded();
    if (!state.pending.length || !state.owner) return 0;
    const owner = state.owner;
    set({ syncing: true });
    let recorded = 0;
    let failed = 0;
    try {
      while (state.pending.length && cacheScope() === owner) {
        const batch = state.pending.slice(0, BATCH);
        let results;
        try {
          const { data } = await api.post('/attendance/sync', { scans: batch.map(({ id, qrData, action, scannedAt }) => ({ id, qrData, action, scannedAt })) }, { timeout: 15000 });
          results = data.data.results;
          markOnline();
        } catch (err) {
          if (isUnreachable(err)) {
            markOffline();
            return recorded || null;
          }
          // Signed out, or a server that doesn't know offline sync yet (not redeployed): keep the scans.
          if ([401, 403, 404].includes(err?.response?.status)) return recorded;
          // The server rejected the batch itself: report it rather than retrying forever.
          results = batch.map((s) => ({ id: s.id, ok: false, message: err?.response?.data?.message || 'This scan could not be sent.' }));
        }
        const out = applySyncResults(batch, results);
        const sent = new Set(batch.map((s) => s.id));
        const kept = new Set(out.pending.map((s) => s.id));
        recorded += out.recorded;
        failed += out.problems.length;
        set({ pending: [...out.pending, ...state.pending.filter((s) => !sent.has(s.id))], problems: [...state.problems, ...out.problems].slice(-100) });
        save();
        if (kept.size === batch.length) break; // nothing moved (server busy): try again later
      }
      return recorded;
    } finally {
      if (recorded || failed) set({ lastSync: { at: new Date().toISOString(), recorded, failed } });
      set({ syncing: false });
      if (recorded) loadRoster({ refresh: true });
      running = null;
    }
  })();
  return running;
}

export function dismissProblems() {
  set({ problems: [], lastSync: null });
  save();
}

export const getOfflineScans = () => state;
export function subscribeOfflineScans(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const useOfflineScans = () => useSyncExternalStore(subscribeOfflineScans, getOfflineScans, getOfflineScans);
