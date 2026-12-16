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
