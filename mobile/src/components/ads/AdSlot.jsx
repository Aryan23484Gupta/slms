import { useEffect, useRef, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { assetUrl } from '../../api/client';
import { adLayout, loadAds, subscribeAds, telUrl, trackAd, unitFor } from '../../lib/ads';
import { colors, radius } from '../../theme';
import { formatDate } from '../../lib/format';
import { ExternalLinkIcon, MegaphoneIcon, PhoneIcon } from '../icons';
import { AppText } from '../ui';
import { googleAds } from './googleAds';

/** Server answer for one ad page (null until loaded). */
export function useAds(placement) {
  const [all, setAll] = useState(null);
  useEffect(() => {
    let alive = true;
    loadAds().then((a) => alive && setAll(a));
    const off = subscribeAds((a) => alive && setAll(a));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return all ? all[placement] || null : null;
}

/** A sponsor's card. Counts a view when shown and a tap when opened. */
export function LocalAdCard({ ad, placement, style }) {
  const viewed = useRef(null);
  useEffect(() => {
    if (ad?._id && viewed.current !== ad._id) {
      viewed.current = ad._id;
      trackAd(ad._id, 'view', placement);
    }
  }, [ad?._id, placement]);
  if (!ad) return null;
  const url = ad.link || (ad.phone ? telUrl(ad.phone) : null);
  const open = () => {
    if (!url) return;
    trackAd(ad._id, 'tap', placement);
    Linking.openURL(url).catch(() => {});
  };
  const Icon = ad.link ? ExternalLinkIcon : PhoneIcon;
  return (
    <Pressable
      onPress={url ? open : undefined}
      disabled={!url}
      accessibilityRole={url ? 'link' : undefined}
      accessibilityLabel={`Sponsored by ${ad.sponsor}. ${ad.title || ''}`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}
    >
      {ad.imageUrl ? <Image source={{ uri: assetUrl(ad.imageUrl) }} style={styles.banner} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <View style={styles.body}>
        <View style={styles.flex}>
          <AppText variant="tiny" color={colors.warning} weight="700" style={styles.tag}>
            SPONSORED · {ad.sponsor}
          </AppText>
          {ad.title ? <AppText variant="subheading">{ad.title}</AppText> : null}
          {ad.text ? <AppText variant="small">{ad.text}</AppText> : null}
        </View>
        {url ? (
          <View style={styles.cta}>
            <Icon color="#fff" size={14} />
            <AppText variant="tiny" color="#fff" weight="700">
              {ad.cta || (ad.link ? 'Open' : 'Call')}
            </AppText>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Google native ad in the main spot (looks like a card, marked "Ad"). Renders nothing until an ad loads. */
export function GoogleNativeAd({ unitId, style }) {
  const g = googleAds();
  const [ad, setAd] = useState(null);
  useEffect(() => {
    if (!g || !unitId) return undefined;
    let alive = true;
    let loaded = null;
    g.NativeAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: true })
      .then((a) => {
        loaded = a;
        if (alive) setAd(a);
        else a.destroy();
      })
      .catch(() => {});
    return () => {
      alive = false;
      loaded?.destroy?.();
    };
  }, [g, unitId]);
  if (!g || !ad) return null;
  const { NativeAdView, NativeAsset, NativeAssetType, NativeMediaView } = g;
  return (
    <NativeAdView nativeAd={ad} style={[styles.card, style]}>
      {ad.mediaContent ? <NativeMediaView style={styles.media} resizeMode="cover" /> : null}
      <View style={styles.body}>
        {ad.icon?.url ? (
          <NativeAsset assetType={NativeAssetType.ICON}>
            <Image source={{ uri: ad.icon.url }} style={styles.icon} />
          </NativeAsset>
        ) : null}
        <View style={styles.flex}>
          <View style={styles.adRow}>
            <View style={styles.adBadge}>
              <AppText variant="tiny" color="#fff" weight="700">
                Ad
              </AppText>
            </View>
            {ad.advertiser ? (
              <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                <AppText variant="tiny" numberOfLines={1}>
                  {ad.advertiser}
                </AppText>
              </NativeAsset>
            ) : null}
          </View>
          <NativeAsset assetType={NativeAssetType.HEADLINE}>
            <AppText variant="subheading" numberOfLines={2}>
              {ad.headline}
            </AppText>
          </NativeAsset>
          {ad.body ? (
            <NativeAsset assetType={NativeAssetType.BODY}>
              <AppText variant="small" numberOfLines={2}>
                {ad.body}
              </AppText>
            </NativeAsset>
          ) : null}
        </View>
        {ad.callToAction ? (
          <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
            <AppText variant="tiny" color="#fff" weight="700" style={styles.ctaText}>
              {ad.callToAction}
            </AppText>
          </NativeAsset>
        ) : null}
      </View>
    </NativeAdView>
  );
}

/** Google banner for the bottom of a page. */
export function GoogleBanner({ unitId, style }) {
  const g = googleAds();
  const [failed, setFailed] = useState(false);
  if (!g || !unitId || failed) return null;
  const { BannerAd, BannerAdSize } = g;
  return (
    <View style={[styles.bannerWrap, style]}>
      <BannerAd unitId={unitId} size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER} requestOptions={{ requestNonPersonalizedAdsOnly: true }} onAdFailedToLoad={() => setFailed(true)} />
    </View>
  );
}

/** Main ad spot of a page: the sponsor card, or a Google native ad when no sponsor ad runs. */
export function AdMain({ placement, style }) {
  const data = useAds(placement);
  const { main } = adLayout(data);
  if (main === 'local') return <LocalAdCard ad={data.local} placement={placement} style={style} />;
  if (main === 'google') return <GoogleNativeAd unitId={unitFor(data, 'native', Platform.OS)} style={style} />;
  return null;
}

/** Bottom ad spot of a page: the Google banner when a sponsor ad holds the main spot. */
export function AdBottom({ placement, style }) {
  const data = useAds(placement);
  const { bottom } = adLayout(data);
  if (bottom === 'google') return <GoogleBanner unitId={unitFor(data, 'banner', Platform.OS)} style={style} />;
  return null;
}

/** Main spot followed by the bottom banner, for pages that end right after the ad. */
export function AdSlot({ placement, style }) {
  return (
    <>
      <AdMain placement={placement} style={style} />
      <AdBottom placement={placement} />
    </>
  );
}

/** Librarian dashboard: the ads, plus "Remove ads ₹499/month" (free plan) or "Plan expired" (lapsed paid plan). */
export function LibrarianAdsStrip() {
  const data = useAds('librarian_dashboard');
  // The admin switched librarian ads off for this library: no ads and no "remove ads" offer.
  if (!data || data.reason === 'admin_off') return null;
  const { plan, removeAds } = data;
  const price = removeAds?.price ?? 499;
  const contact = removeAds?.contactPhone;
  const showBanner = !plan?.active && (data.show || plan?.expired);
  return (
    <>
      <AdMain placement="librarian_dashboard" />
      {showBanner ? (
        <Pressable
          onPress={contact ? () => Linking.openURL(telUrl(contact)).catch(() => {}) : undefined}
          disabled={!contact}
          accessibilityRole={contact ? 'button' : undefined}
          style={[styles.strip, plan?.expired && styles.stripWarn]}
        >
          <MegaphoneIcon color={colors.warning} size={18} />
          <View style={styles.flex}>
            <AppText variant="label">{plan?.expired ? `Ad-free plan expired${plan.paidUntil ? ` on ${formatDate(plan.paidUntil)}` : ''}` : `Remove ads for ₹${price}/month`}</AppText>
            <AppText variant="tiny">{plan?.expired ? 'Renew to remove ads from your dashboard.' : 'Your dashboard shows no ads.'}</AppText>
          </View>
          {contact ? (
            <View style={styles.cta}>
              <PhoneIcon color="#fff" size={14} />
              <AppText variant="tiny" color="#fff" weight="700">
                {plan?.expired ? 'Renew' : 'Contact'}
              </AppText>
            </View>
          ) : null}
        </Pressable>
      ) : null}
      <AdBottom placement="librarian_dashboard" />
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  pressed: { opacity: 0.85 },
  banner: { width: '100%', aspectRatio: 3, backgroundColor: colors.divider },
  media: { width: '100%', aspectRatio: 16 / 9 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  flex: { flex: 1, gap: 3 },
  tag: { letterSpacing: 0.4 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 7 },
  ctaText: { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 7, overflow: 'hidden' },
  icon: { width: 40, height: 40, borderRadius: radius.sm },
  adRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  adBadge: { backgroundColor: colors.warning, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  bannerWrap: { alignItems: 'center', marginHorizontal: -16 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  stripWarn: { borderColor: colors.warning },
});
