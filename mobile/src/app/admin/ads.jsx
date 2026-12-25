import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import api, { assetUrl, getErrorMessage, uploadImage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { adPlanState, clearAdsCache } from '../../lib/ads';
import { formatDate } from '../../lib/format';
import { colors } from '../../theme';
import { PlusIcon } from '../../components/icons';
import { AdTargetPicker, adWhereLabel } from '../../components/AdTargetPicker';
import { AppText, Badge, Button, Card, Dialog, EmptyState, ErrorState, Loading, Page, Screen, Segmented, SelectField, Sheet, TextField, Toggle } from '../../components/ui';

/*
 * Platform admin: ads switch (Off / Local / Google / Both), per-page switches, AdMob IDs,
 * "Remove ads" price, and the sponsor (local) ads list. Same API as the web page /admin/ads.
 */

export const AD_SOURCE_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'local', label: 'Local' },
  { value: 'google', label: 'Google' },
  { value: 'both', label: 'Both' },
];
const AUDIENCE_TEXT = { both: 'Students + librarians', students: 'Students', librarians: 'Librarians' };
const PAGE_SOURCE_OPTIONS = [{ value: 'inherit', label: 'Same as main switch' }, ...AD_SOURCE_OPTIONS];
const PAGE_LABELS = {
  student_home: 'Student: Home',
  student_announcements: 'Student: Announcements',
  student_library: 'Student: Library info',
  student_history: 'Student: Membership history',
  student_study_hours: 'Student: Study hours',
  librarian_dashboard: 'Librarian: Dashboard (free plan only)',
};
/** "LIB123 · Ad-free till 15 Jan 2027" - librarians of a paid library see no ads even when picked here; its students still do. */
const libraryLine = (l) => {
  const { state, paidUntil } = adPlanState(l);
  const plan = state === 'paid' ? `Ad-free till ${formatDate(paidUntil)} (librarians see no ads)` : state === 'expired' ? 'Ad plan expired' : 'Free plan';
  return [l.code || l.libraryId, plan].filter(Boolean).join(' · ');
};
const STATUS_TONE = { running: 'green', scheduled: 'blue', ended: 'gray', paused: 'amber' };
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const dayOf = (v) => (v ? new Date(new Date(v).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : '');

export default function AdminAds() {
  const [tab, setTab] = useState('settings');
  return (
    <Page>
      <View style={styles.tabs}>
        <Segmented
          options={[
            { value: 'settings', label: 'Settings' },
            { value: 'sponsors', label: 'Sponsor ads' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      {tab === 'settings' ? <AdSettings /> : <SponsorAds />}
    </Page>
  );
}

function AdSettings() {
  const toast = useToast();
  const { data, loading, error, refresh, refreshing } = useFetch('/admin/ads/settings', null, { cache: false });
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setForm(JSON.parse(JSON.stringify(data)));
  }, [data]);

  if (loading && !form) return <Loading />;
  if (error && !form) return <ErrorState message={error} onRetry={refresh} />;
  if (!form) return null;

  const setPage = (p, patch) => setForm((f) => ({ ...f, pages: { ...f.pages, [p]: { ...f.pages[p], ...patch } } }));
  const setUnit = (key, value) => setForm((f) => ({ ...f, admob: { ...f.admob, [key]: { ...f.admob[key], android: value } } }));
  const setAdType = (key, on) => setForm((f) => ({ ...f, admob: { ...f.admob, [key]: on } }));

  const save = async () => {
    setSaving(true);
    try {
      const { data: res } = await api.put('/admin/ads/settings', {
        source: form.source,
        pages: form.pages,
        admob: form.admob,
        removeAdsPrice: Number(form.removeAdsPrice) || 0,
        contactPhone: form.contactPhone,
      });
      setForm(JSON.parse(JSON.stringify(res.data)));
      clearAdsCache();
      toast.success(res.message || 'Ad settings saved');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card title="Ads switch" subtitle="Which ads students and free-plan librarians see.">
        <Segmented options={AD_SOURCE_OPTIONS} value={form.source} onChange={(v) => setForm((f) => ({ ...f, source: v }))} />
        <AppText variant="tiny" color={colors.muted} style={styles.note}>
          Google and Both: a Google banner shows at the bottom. In Both, a running sponsor ad takes the main spot; with no sponsor ad running, Google fills the main spot too.
        </AppText>
      </Card>

      <Card title="Pages">
        {(form.placements || Object.keys(PAGE_LABELS)).map((p) => (
          <View key={p} style={styles.pageRow}>
            <Toggle label={PAGE_LABELS[p] || p} value={form.pages[p]?.enabled !== false} onValueChange={(v) => setPage(p, { enabled: v })} />
            {form.pages[p]?.enabled !== false ? (
              <SelectField label="Ad source for this page" value={form.pages[p]?.source || 'inherit'} options={PAGE_SOURCE_OPTIONS} onChange={(v) => setPage(p, { source: v })} />
            ) : null}
          </View>
        ))}
      </Card>

      <Card title="Google AdMob (Android)" subtitle="Leave empty to use Google's test ads.">
        <Toggle label="Banner ads" description="The strip at the bottom of a page." value={form.admob.bannerEnabled !== false} onValueChange={(v) => setAdType('bannerEnabled', v)} />
        <TextField label="Banner unit ID" value={form.admob.bannerUnit.android} onChangeText={(v) => setUnit('bannerUnit', v)} placeholder={form.testUnits?.banner?.android || 'ca-app-pub-…/…'} autoCapitalize="none" autoCorrect={false} />
        <Toggle label="Native ads" description="The card in the main place, when no sponsor ad is running." value={form.admob.nativeEnabled !== false} onValueChange={(v) => setAdType('nativeEnabled', v)} />
        <TextField label="Native unit ID" value={form.admob.nativeUnit.android} onChangeText={(v) => setUnit('nativeUnit', v)} placeholder={form.testUnits?.native?.android || 'ca-app-pub-…/…'} autoCapitalize="none" autoCorrect={false} />
        <TextField label="App ID (for reference)" value={form.admob.appId.android} onChangeText={(v) => setUnit('appId', v)} placeholder="ca-app-pub-…~…" autoCapitalize="none" autoCorrect={false} hint="The app ID is built into the APK; changing it needs a new APK." />
      </Card>

      <Card title="Remove ads plan">
        <TextField label="Price per month (₹)" value={String(form.removeAdsPrice ?? '')} onChangeText={(v) => setForm((f) => ({ ...f, removeAdsPrice: v.replace(/[^\d.]/g, '') }))} keyboardType="numeric" />
        <TextField label="Contact phone shown to librarians" value={form.contactPhone || ''} onChangeText={(v) => setForm((f) => ({ ...f, contactPhone: v }))} keyboardType="phone-pad" />
      </Card>

      <Button loading={saving} onPress={save} full>
        Save ad settings
      </Button>
    </Screen>
  );
}

function SponsorAds() {
  const { data, loading, error, refresh, refreshing, refetch } = useFetch('/admin/ads/local', { limit: 100 }, { cache: false });
  const [editing, setEditing] = useState(null);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const ads = data || [];

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Button icon={PlusIcon} onPress={() => setEditing({})} full>
        New sponsor ad
      </Button>
      {ads.length === 0 ? <EmptyState title="No sponsor ads yet" message="Add a local business ad. It shows to students and/or librarians of the libraries and places you pick." /> : null}
      {ads.map((ad) => (
        <Card key={ad._id} onPress={() => setEditing(ad)} accessibilityLabel={`Edit ${ad.sponsor}`}>
          <View style={styles.adHead}>
            {ad.imageUrl ? <Image source={{ uri: assetUrl(ad.imageUrl) }} style={styles.thumb} /> : null}
            <View style={styles.flex}>
              <AppText weight="600">{ad.sponsor}</AppText>
              {ad.title ? <AppText variant="small">{ad.title}</AppText> : null}
              <AppText variant="tiny" color={colors.muted}>
                {formatDate(ad.startDate)} – {formatDate(ad.endDate)} · {ad.allLibraries ? 'All libraries' : `${ad.libraries?.length || 0} libraries`}
              </AppText>
              <AppText variant="tiny" color={colors.muted}>
                {AUDIENCE_TEXT[ad.audience || 'both']} · {adWhereLabel(ad)}
              </AppText>
              <AppText variant="tiny" color={colors.muted}>
                {ad.views || 0} views · {ad.taps || 0} taps · {ad.ctr || 0}% tap rate
              </AppText>
            </View>
            <Badge tone={STATUS_TONE[ad.status] || 'gray'}>{ad.status}</Badge>
          </View>
        </Card>
      ))}
      <AdEditor
        ad={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          clearAdsCache();
          refetch();
        }}
      />
    </Screen>
  );
}

function AdEditor({ ad, onClose, onSaved }) {
  const toast = useToast();
  const isNew = ad && !ad._id;
  const [f, setF] = useState(null);
  const [banner, setBanner] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const libs = useFetch(ad ? '/admin/libraries' : null, { status: 'approved', limit: 100 }, { cache: false });

  useEffect(() => {
    if (!ad) return;
    setBanner(null);
    setF({
      sponsor: ad.sponsor || '',
      title: ad.title || '',
      text: ad.text || '',
      link: ad.link || '',
      phone: ad.phone || '',
      cta: ad.cta || '',
      startDate: ad.startDate ? dayOf(ad.startDate) : today(),
      endDate: ad.endDate ? dayOf(ad.endDate) : plusDays(30),
      allLibraries: ad.allLibraries !== false,
      libraries: (ad.libraries || []).map((l) => l._id || l),
      placements: ad.placements?.length ? ad.placements : [],
      isActive: ad.isActive !== false,
      audience: ad.audience || 'both',
      targetScope: ad.targetScope || 'all_india',
      targetStates: (ad.targetStates || []).map((x) => x._id || x),
      targetDistricts: (ad.targetDistricts || []).map((x) => x._id || x),
    });
  }, [ad]);

  if (!ad || !f) return null;
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const toggleIn = (k, id) => setF((s) => ({ ...s, [k]: s[k].includes(id) ? s[k].filter((x) => x !== id) : [...s[k], id] }));

  const pickBanner = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [16, 9], quality: 0.8 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) return toast.error('Choose an image smaller than 5 MB.');
    setBanner(asset);
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        ...f,
        placements: f.placements,
        libraries: f.allLibraries ? [] : f.libraries,
        targetStates: f.targetScope === 'all_india' ? [] : f.targetStates,
        targetDistricts: f.targetScope === 'districts' ? f.targetDistricts : [],
      };
      const { data: res } = isNew ? await api.post('/admin/ads/local', body) : await api.put(`/admin/ads/local/${ad._id}`, body);
      if (banner) await uploadImage(`/admin/ads/local/${res.data._id}/image`, 'image', banner);
      toast.success(res.message || 'Ad saved');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const removeBanner = async () => {
    try {
      await api.delete(`/admin/ads/local/${ad._id}/image`);
      toast.success('Banner removed');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await api.delete(`/admin/ads/local/${ad._id}`);
      toast.success('Ad deleted');
      setConfirmDelete(false);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const libraryList = libs.data || [];
  const preview = banner?.uri || (ad.imageUrl ? assetUrl(ad.imageUrl) : null);

  return (
    <Sheet
      visible
      onClose={onClose}
      title={isNew ? 'New sponsor ad' : 'Edit sponsor ad'}
      footer={
        <Button loading={saving} onPress={save} full>
          {isNew ? 'Create ad' : 'Save changes'}
        </Button>
      }
    >
      <View style={styles.form}>
        <TextField label="Sponsor name" required value={f.sponsor} onChangeText={set('sponsor')} maxLength={80} />
        <TextField label="Title" value={f.title} onChangeText={set('title')} maxLength={100} />
        <TextField label="Text" value={f.text} onChangeText={set('text')} multiline maxLength={300} />
        <View style={styles.bannerRow}>
          {preview ? <Image source={{ uri: preview }} style={styles.banner} resizeMode="cover" /> : null}
          <View style={styles.row}>
            <Button variant="secondary" size="sm" onPress={pickBanner}>
              {preview ? 'Change banner' : 'Add banner image'}
            </Button>
            {!banner && ad.imageUrl ? (
              <Button variant="danger-outline" size="sm" onPress={removeBanner}>
                Remove banner
              </Button>
            ) : null}
          </View>
        </View>
        <TextField label="Link (https://…)" value={f.link} onChangeText={set('link')} autoCapitalize="none" keyboardType="url" />
        <TextField label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        <TextField label="Button text" value={f.cta} onChangeText={set('cta')} placeholder="Call now / Visit" maxLength={30} />
        <View style={styles.row}>
          <TextField label="Start (YYYY-MM-DD)" value={f.startDate} onChangeText={set('startDate')} style={styles.flex} />
          <TextField label="End (YYYY-MM-DD)" value={f.endDate} onChangeText={set('endDate')} style={styles.flex} />
        </View>
        <Toggle label="Running" description="Turn off to pause this ad." value={f.isActive} onValueChange={set('isActive')} />
        <AdTargetPicker value={f} onChange={(patch) => setF((s) => ({ ...s, ...patch }))} />
        <Toggle label="All libraries" description="Off: show only in the libraries ticked below." value={f.allLibraries} onValueChange={set('allLibraries')} />
        {!f.allLibraries ? (
          <View style={styles.pickList}>
            {libs.loading && !libs.data ? <Loading /> : null}
            {libraryList.map((l) => (
              <Toggle key={l._id} label={l.name} description={libraryLine(l)} value={f.libraries.includes(l._id)} onValueChange={() => toggleIn('libraries', l._id)} />
            ))}
          </View>
        ) : null}
        <AppText weight="600">Pages (none ticked = all pages)</AppText>
        {Object.keys(PAGE_LABELS).map((p) => (
          <Toggle key={p} label={PAGE_LABELS[p]} value={f.placements.includes(p)} onValueChange={() => toggleIn('placements', p)} />
        ))}
        {!isNew ? (
          <Button variant="danger-outline" onPress={() => setConfirmDelete(true)}>
            Delete ad
          </Button>
        ) : null}
      </View>
      <Dialog
        visible={confirmDelete}
        title="Delete this ad?"
        message={`${ad.sponsor || 'This ad'} and its view counts will be removed.`}
        confirmLabel="Delete"
        tone="danger"
        loading={saving}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: 16, paddingTop: 12 },
  note: { marginTop: 10 },
  pageRow: { gap: 8, marginBottom: 12 },
  adHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 64, height: 36, borderRadius: 6, backgroundColor: colors.border },
  flex: { flex: 1, gap: 2 },
  form: { gap: 12 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  bannerRow: { gap: 8 },
  banner: { width: '100%', aspectRatio: 16 / 9, borderRadius: 10, backgroundColor: colors.border },
  pickList: { gap: 4 },
});
