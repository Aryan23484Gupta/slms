/* Pure helpers for ad placement (no React Native imports, so they are unit-tested in Node). */

/**
 * Where each kind of ad goes, from the server's answer for one page:
 *   main   - 'local' (sponsor card) | 'google' (native ad) | null
 *   bottom - 'google' (banner) | null
 * A running sponsor ad takes the main spot and Google moves to the bottom banner.
 */
export function adLayout(data) {
  if (!data?.show) return { main: null, bottom: null };
  if (data.local) return { main: 'local', bottom: data.google ? 'google' : null };
  if (data.google) return { main: data.google.slot === 'banner' ? null : 'google', bottom: data.google.slot === 'banner' ? 'google' : null };
  return { main: null, bottom: null };
}

/** The ad unit for this platform, falling back to Google's test units sent by the server. */
export function unitFor(data, kind, os) {
  const units = data?.google?.units?.[kind];
  return units?.[os === 'ios' ? 'ios' : 'android'] || null;
}

export const telUrl = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

/**
 * A library's ad plan for admin lists: 'paid' (no ads until paidUntil), 'expired' (paid date passed, ads back)
 * or 'free' (shows ads). Same rule as the server's planStatus.
 */
export function adPlanState(lib, now = new Date()) {
  const plan = lib?.adPlan || {};
  const paidUntil = plan.paidUntil ? new Date(plan.paidUntil) : null;
  if (plan.tier !== 'paid') return { state: 'free', tone: 'gray', paidUntil: null };
  if (paidUntil && paidUntil > now) return { state: 'paid', tone: 'green', paidUntil };
  return { state: 'expired', tone: 'red', paidUntil };
}
