import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Phone, Sparkles } from 'lucide-react';
import api, { assetUrl } from '../services/api.js';
import { formatDate } from '../utils/format.js';

/*
 * Ads on the website. Google AdMob only exists in the mobile app, so the web shows the platform's own
 * sponsor ("local") ads. The server decides everything (ad source, paid plan, page switches); the
 * answer for every page is fetched once and kept for a minute.
 */
// Short, so an admin switching a library's ads on or off shows up within a minute.
const TTL = 60 * 1000;
let cache = { at: 0, promise: null };

export function loadAds({ fresh = false } = {}) {
  if (fresh || !cache.promise || cache.at < Date.now() - TTL) {
    cache = {
      at: Date.now(),
      promise: api
        .get('/ads/all')
        .then((r) => r.data.data || {})
        .catch(() => ({})),
    };
  }
  return cache.promise;
}
export const clearAdsCache = () => {
  cache = { at: 0, promise: null };
};

export function useAds(placement) {
  const [ad, setAd] = useState(null);
  useEffect(() => {
    let alive = true;
    loadAds().then((all) => alive && setAd(all[placement] || null));
    return () => {
      alive = false;
    };
  }, [placement]);
  return ad;
}

const track = (id, type, placement) => api.post(`/ads/${id}/${type}`, { placement }).catch(() => {});
const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

/** A sponsor's card. Counts one view when shown and one tap per click (the server de-duplicates per day). */
export function LocalAdCard({ ad, placement, className = '' }) {
  const viewed = useRef(null);
  useEffect(() => {
    if (ad?._id && viewed.current !== ad._id) {
      viewed.current = ad._id;
      track(ad._id, 'view', placement);
    }
  }, [ad?._id, placement]);
  if (!ad) return null;
  const href = ad.link || (ad.phone ? telHref(ad.phone) : null);
  const onTap = () => track(ad._id, 'tap', placement);
  const Wrap = href ? 'a' : 'div';
  const wrapProps = href ? { href, target: ad.link ? '_blank' : undefined, rel: 'noopener noreferrer sponsored', onClick: onTap } : {};
  return (
    <aside className={`card overflow-hidden ${className}`} aria-label={`Sponsored: ${ad.sponsor}`}>
      <Wrap {...wrapProps} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {ad.imageUrl && <img src={assetUrl(ad.imageUrl)} alt={ad.title || ad.sponsor} className="max-h-48 w-full bg-slate-50 object-cover" loading="lazy" />}
        <div className="flex items-start gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold tracking-wide text-amber-700 uppercase">Sponsored · {ad.sponsor}</p>
            {ad.title && <p className="mt-0.5 font-semibold text-slate-900">{ad.title}</p>}
            {ad.text && <p className="mt-0.5 text-sm text-slate-600">{ad.text}</p>}
          </div>
          {href && (
            <span className="inline-flex shrink-0 items-center gap-1 self-center rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white">
              {ad.link ? <ExternalLink className="size-3.5" /> : <Phone className="size-3.5" />}
              {ad.cta || (ad.link ? 'Open' : 'Call')}
            </span>
          )}
        </div>
      </Wrap>
    </aside>
  );
}

/** Ad spot for a page. Renders nothing when the library is on a paid plan or ads are off. */
export default function AdSlot({ placement, className = 'mt-5' }) {
  const data = useAds(placement);
  if (!data?.show || !data.local) return null;
  return <LocalAdCard ad={data.local} placement={placement} className={className} />;
}

/** Librarian dashboard: plan banner ("Remove ads ₹499/mo" or "Plan expired") plus the ad spot. */
export function LibrarianAdsStrip({ className = 'mt-5' }) {
  const data = useAds('librarian_dashboard');
  // The admin turned librarian ads off for this library: no ads and no "remove ads" offer.
  if (!data || data.reason === 'admin_off') return null;
  const { plan, removeAds } = data;
  const price = removeAds?.price ?? 499;
  const contact = removeAds?.contactPhone;
  const banner = plan?.active ? null : (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${plan?.expired ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-700'}`}>
      <Sparkles className="size-4 shrink-0 text-amber-500" aria-hidden />
      <p className="min-w-0 flex-1">
        {plan?.expired ? (
          <>
            <span className="font-semibold">Ad-free plan expired{plan.paidUntil ? ` on ${formatDate(plan.paidUntil)}` : ''}.</span> Renew to remove ads from your dashboard.
          </>
        ) : (
          <>
            <span className="font-semibold">Remove ads for ₹{price}/month.</span> Your dashboard shows no ads.
          </>
        )}
      </p>
      {contact && (
        <a href={telHref(contact)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white">
          <Phone className="size-3.5" /> {plan?.expired ? 'Renew' : 'Contact'} {contact}
        </a>
      )}
    </div>
  );
  if (!data.show && !banner) return null;
  return (
    <div className={`space-y-3 ${className}`}>
      {data.show && data.local && <LocalAdCard ad={data.local} placement="librarian_dashboard" />}
      {data.show && banner}
      {!data.show && plan?.expired && banner}
    </div>
  );
}
