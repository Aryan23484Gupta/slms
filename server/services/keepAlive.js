import { config } from '../config/env.js';

/**
 * Keeps a free Render instance awake. Render puts a free web service to sleep after 15 minutes
 * without incoming requests; a request through the public URL every few minutes counts as traffic.
 * It cannot wake a server that is already asleep, so an outside pinger (e.g. cron-job.org hitting
 * /api/health) is still the reliable backup.
 *
 * Enabled when KEEP_ALIVE_URL or RENDER_EXTERNAL_URL (set by Render) is present. KEEP_ALIVE=false
 * turns it off; KEEP_ALIVE_MINUTES sets the interval (default 10, min 1, max 14).
 */
let timer = null;

export function keepAliveUrl(env = process.env) {
  if (/^(0|false|off|no)$/i.test(env.KEEP_ALIVE || '')) return null;
  const explicit = (env.KEEP_ALIVE_URL || '').trim();
  if (explicit) return explicit;
  const base = (env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  return base ? `${base}/api/health` : null;
}

export function keepAliveMinutes(env = process.env) {
  const n = Number(env.KEEP_ALIVE_MINUTES);
  return Number.isFinite(n) && n > 0 ? Math.min(14, Math.max(1, n)) : 10;
}

export async function pingOnce(url, fetchImpl = fetch) {
  const started = Date.now();
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'slms-keep-alive', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20_000) });
    return { ok: res.ok, status: res.status, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, error: err.message, ms: Date.now() - started };
  }
}

export function startKeepAlive() {
  if (config.isTest || timer) return null;
  const url = keepAliveUrl();
  if (!url) return null;
  const minutes = keepAliveMinutes();
  timer = setInterval(async () => {
    const result = await pingOnce(url);
    if (!result.ok) console.warn(`[keep-alive] ping failed (${result.status || result.error})`);
  }, minutes * 60_000);
  timer.unref();
  console.log(`[keep-alive] pinging ${url} every ${minutes} min`);
  return url;
}

export function stopKeepAlive() {
  if (timer) clearInterval(timer);
  timer = null;
}
