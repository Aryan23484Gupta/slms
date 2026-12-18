import api from '../api/client';

/*
 * Ads for the signed-in student or librarian. The server decides everything (ad source, paid plan,
 * per-page switches, which sponsor ad runs); the app asks once for every page and keeps the answer for
 * a minute. Logging out or switching account clears it.
 */
// Short, so an admin switching ads on or off for a library shows up within a minute.
const TTL = 60 * 1000;
let cache = { at: 0, promise: null };
const listeners = new Set();

export function loadAds({ fresh = false } = {}) {
  if (fresh || !cache.promise || cache.at < Date.now() - TTL) {
    cache = {
      at: Date.now(),
      promise: api
        .get('/ads/all')
        .then((r) => r.data?.data || {})
        .catch(() => ({})),
    };
    cache.promise.then((all) => listeners.forEach((fn) => fn(all)));
  }
  return cache.promise;
}

export function clearAdsCache() {
  cache = { at: 0, promise: null };
}

export function subscribeAds(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** One view / tap per person per ad per day is counted by the server; repeats are harmless. */
export const trackAd = (id, type, placement) => api.post(`/ads/${id}/${type}`, { placement }).catch(() => {});

export { adLayout, adPlanState, telUrl, unitFor } from './adLayout';
