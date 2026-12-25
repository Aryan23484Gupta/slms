import { useEffect, useMemo, useState } from 'react';
import { Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import api, { assetUrl, getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, ImageInput, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle } from '../../components/ui/index.js';
import { formatDate } from '../../utils/format.js';

export const AD_SOURCE_OPTIONS = [
  { value: 'off', label: 'Off - no ads' },
  { value: 'local', label: 'Local only (your sponsors)' },
  { value: 'google', label: 'Google only (AdMob, app only)' },
  { value: 'both', label: 'Both - local first, Google at the bottom' },
];
export const PAGE_LABELS = {
  student_home: 'Student: Home',
  student_announcements: 'Student: Announcements',
  student_library: 'Student: Library info',
  student_history: 'Student: Membership history',
  student_study_hours: 'Student: Study hours / Attendance history',
  librarian_dashboard: 'Librarian: Dashboard (free plan only)',
};
const STATUS_TONE = { running: 'green', scheduled: 'blue', ended: 'slate', paused: 'amber' };
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dayOf = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10) : '');

function SettingsTab() {
  const toast = useToast();
  const { data, loading, setBody } = useFetch('/admin/ads/settings');
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setForm(structuredClone(data));
  }, [data]);
  if (loading || !form) return <div className="h-64 animate-pulse rounded-xl bg-slate-100" />;

  const setUnit = (key, os, value) => setForm((f) => ({ ...f, admob: { ...f.admob, [key]: { ...f.admob[key], [os]: value } } }));
  const setAdType = (key, on) => setForm((f) => ({ ...f, admob: { ...f.admob, [key]: on } }));
  const setPage = (p, patch) => setForm((f) => ({ ...f, pages: { ...f.pages, [p]: { ...f.pages[p], ...patch } } }));
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const { data: res } = await api.put('/admin/ads/settings', {
        source: form.source,
        pages: form.pages,
        admob: form.admob,
        removeAdsPrice: Number(form.removeAdsPrice) || 0,
        contactPhone: form.contactPhone,
      });
      setBody((b) => ({ ...b, data: res.data }));
      toast.success(res.message);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const unitField = (key, os, label) => (
    <Input label={label} value={form.admob[key][os]} onChange={(e) => setUnit(key, os, e.target.value)} placeholder={key === 'appId' ? 'ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX' : `Empty = Google test unit (${(data.testUnits?.[key === 'bannerUnit' ? 'banner' : 'native'] || {})[os] || ''})`} error={errors[`admob.${key}.${os}`]} />
  );

  return (
    <div className="space-y-5">
      <Card title="Ad source" description="Applies to every library unless a library or page has its own setting. A library's active ad-free plan hides librarian ads; students still see ads unless you switch them off for that library.">
        <Select label="Show ads from" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} options={AD_SOURCE_OPTIONS} />
        <p className="mt-2 text-xs text-slate-500">When a local sponsor ad is running it takes the main spot and Google shows as a banner at the bottom. With no local ad, Google fills the main spot too. The website only shows local ads.</p>
      </Card>
      <Card title="Pages" description="Turn ads on or off per page, or give a page its own source. Changes apply in the app without an update.">
        <ul className="divide-y divide-slate-100">
          {data.placements.map((p) => (
            <li key={p} className="flex flex-wrap items-center gap-4 py-3">
              <Toggle className="min-w-64 flex-1" label={PAGE_LABELS[p] || p} checked={form.pages[p].enabled} onChange={(v) => setPage(p, { enabled: v })} />
              <Select
                className="w-64"
                aria-label={`Ad source for ${PAGE_LABELS[p]}`}
                value={form.pages[p].source}
                disabled={!form.pages[p].enabled}
                onChange={(e) => setPage(p, { source: e.target.value })}
                options={[{ value: 'inherit', label: 'Same as above' }, ...AD_SOURCE_OPTIONS]}
              />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Never shown: QR / ID card, payments, UPI and receipts, My seat, Locker, login, settings and popups.</p>
      </Card>
      <Card title="Google AdMob IDs" description="Leave unit IDs empty to keep Google's test ads. Paste your real IDs after AdMob approves your app.">
        <div className="mb-4 grid gap-4 md:grid-cols-2">
          <Toggle label="Banner ads" description="The strip at the bottom of a page." checked={form.admob.bannerEnabled !== false} onChange={(v) => setAdType('bannerEnabled', v)} />
          <Toggle label="Native ads" description="The card in the main place, when no sponsor ad is running." checked={form.admob.nativeEnabled !== false} onChange={(v) => setAdType('nativeEnabled', v)} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {unitField('bannerUnit', 'android', 'Banner unit ID (Android)')}
          {unitField('nativeUnit', 'android', 'Native unit ID (Android)')}
          {unitField('bannerUnit', 'ios', 'Banner unit ID (iOS)')}
          {unitField('nativeUnit', 'ios', 'Native unit ID (iOS)')}
          {unitField('appId', 'android', 'AdMob App ID (Android, for your records)')}
          {unitField('appId', 'ios', 'AdMob App ID (iOS, for your records)')}
        </div>
        <p className="mt-2 text-xs text-slate-500">The App ID is built into the app (ADMOB_ANDROID_APP_ID when building the APK). Unit IDs here change without an app update.</p>
      </Card>
      <Card title="Ad-free plan" description="Shown to librarians on the free plan as “Remove ads ₹price/month”.">
        <div className="grid gap-4 md:grid-cols-2">
          <Input label="Price per month (₹)" type="number" min="0" value={form.removeAdsPrice} onChange={(e) => setForm({ ...form, removeAdsPrice: e.target.value })} />
          <Input label="Your contact number (shown to librarians)" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} placeholder="98XXXXXXXX" />
        </div>
      </Card>
      <div className="flex justify-end">
        <Button loading={busy} onClick={save}>
          Save ad settings
        </Button>
      </div>
    </div>
  );
}

const EMPTY_AD = { sponsor: '', title: '', text: '', link: '', phone: '', cta: '', startDate: '', endDate: '', allLibraries: true, libraries: [], placements: [], isActive: true, audience: 'both', targetScope: 'all_india', targetStates: [], targetDistricts: [] };
export const AUDIENCE_OPTIONS = [
  { value: 'both', label: 'Students and librarians' },
  { value: 'students', label: 'Students only' },
  { value: 'librarians', label: 'Librarians only' },
];
export const AUDIENCE_LABELS = { both: 'Students + librarians', students: 'Students', librarians: 'Librarians' };
const SCOPE_OPTIONS = [
  { value: 'all_india', label: 'All India' },
  { value: 'states', label: 'Selected states' },
  { value: 'districts', label: 'Selected districts' },
];
const ids = (list) => (list || []).map((x) => x?._id || x);

/** Where an ad runs, in words: "All India", "Bihar, Uttar Pradesh" or "Buxar, Patna (Bihar)". */
export function adWhereLabel(ad) {
  if (!ad?.targetScope || ad.targetScope === 'all_india') return 'All India';
  const names = (list) => (list || []).map((x) => x?.name).filter(Boolean);
  if (ad.targetScope === 'states') return names(ad.targetStates).join(', ') || 'Selected states';
  const d = names(ad.targetDistricts);
  const st = names(ad.targetStates);
  return `${d.slice(0, 4).join(', ')}${d.length > 4 ? ` +${d.length - 4}` : ''}${st.length ? ` (${st.join(', ')})` : ''}` || 'Selected districts';
}

let statesCache = null;
const districtCache = new Map();
const loadStates = () => (statesCache ||= api.get('/locations/states', { params: { country: 'IN' } }).then((r) => r.data.data || []).catch((e) => { statesCache = null; throw e; }));
const loadDistricts = (stateId) => {
  if (!districtCache.has(stateId)) districtCache.set(stateId, api.get(`/locations/cities/${stateId}`).then((r) => r.data.data || []).catch((e) => { districtCache.delete(stateId); throw e; }));
  return districtCache.get(stateId);
};

/** All India / states / districts. Districts are picked inside the chosen states, so they always match. */
function TargetPicker({ scope, states, districts, onChange, errors }) {
  const [allStates, setAllStates] = useState([]);
  const [districtsByState, setDistrictsByState] = useState({});
  const [filter, setFilter] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (scope === 'all_india') return;
    loadStates().then(setAllStates).catch(() => setFailed(true));
  }, [scope]);
  useEffect(() => {
    if (scope !== 'districts') return;
    let alive = true;
    Promise.all(states.map((id) => loadDistricts(id).then((list) => [id, list])))
      .then((pairs) => alive && setDistrictsByState(Object.fromEntries(pairs)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope, states]);
  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const toggleState = (id) => {
    const next = toggle(states, id);
    // Unticking a state drops its districts.
    const keep = scope === 'districts' ? districts.filter((d) => !(districtsByState[id] || []).some((c) => c._id === d)) : districts;
    onChange({ targetStates: next, targetDistricts: states.includes(id) ? keep : districts });
  };
  const q = filter.trim().toLowerCase();
  const shownStates = allStates.filter((s) => !q || s.name.toLowerCase().includes(q) || states.includes(s._id));
  const stateName = (id) => allStates.find((s) => s._id === id)?.name || '';
  return (
    <div className="space-y-2">
      <Select label="Where to show" value={scope} onChange={(e) => onChange({ targetScope: e.target.value, ...(e.target.value === 'all_india' ? { targetStates: [], targetDistricts: [] } : {}) })} options={SCOPE_OPTIONS} error={errors.targetScope} />
      {scope !== 'all_india' && (
        <>
          {failed && <p className="text-xs text-danger">Could not load states or districts. Close and open this form again.</p>}
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search states" aria-label="Search states" />
          <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-3">
            <div className="grid gap-1 sm:grid-cols-2">
              {shownStates.map((s) => (
                <Checkbox key={s._id} label={s.name} checked={states.includes(s._id)} onChange={() => toggleState(s._id)} />
              ))}
            </div>
            {!allStates.length && !failed && <p className="text-sm text-slate-500">Loading states...</p>}
          </div>
          {errors.targetStates && <p className="text-xs text-danger">{errors.targetStates}</p>}
        </>
      )}
      {scope === 'districts' && (
        <div className="max-h-56 space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
          {!states.length && <p className="text-sm text-slate-500">Tick a state above to choose its districts.</p>}
          {states.map((sid) => (
            <div key={sid}>
              <p className="mb-1 text-xs font-semibold text-slate-600">{stateName(sid)}</p>
              <div className="grid gap-1 sm:grid-cols-2">
                {(districtsByState[sid] || []).map((c) => (
                  <Checkbox key={c._id} label={c.name} checked={districts.includes(c._id)} onChange={() => onChange({ targetDistricts: toggle(districts, c._id) })} />
                ))}
                {!districtsByState[sid] && <p className="text-sm text-slate-500">Loading districts...</p>}
              </div>
            </div>
          ))}
        </div>
      )}
      {errors.targetDistricts && <p className="text-xs text-danger">{errors.targetDistricts}</p>}
      <p className="text-xs text-slate-500">Matched to each library&apos;s registered state and city/district. Students see ads for their library&apos;s location.</p>
    </div>
  );
}

function AdDialog({ ad, onClose, onSaved }) {
  const toast = useToast();
  const open = Boolean(ad);
  const [form, setForm] = useState(EMPTY_AD);
  const [image, setImage] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const libs = useFetch(open ? '/admin/libraries' : null, { status: 'approved', limit: 100 });
  useEffect(() => {
    if (!ad) return;
    setImage(null);
    setErrors({});
    setForm(
      ad._id
        ? { ...EMPTY_AD, ...ad, startDate: dayOf(ad.startDate), endDate: dayOf(ad.endDate), libraries: ids(ad.libraries), placements: ad.placements || [], audience: ad.audience || 'both', targetScope: ad.targetScope || 'all_india', targetStates: ids(ad.targetStates), targetDistricts: ids(ad.targetDistricts) }
        : { ...EMPTY_AD, startDate: today(), endDate: plusDays(30) },
    );
  }, [ad]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const toggleIn = (k, v) => setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const payload = { ...form };
      if (payload.targetScope !== 'districts') payload.targetDistricts = [];
      if (payload.targetScope === 'all_india') payload.targetStates = [];
      for (const k of ['_id', 'views', 'taps', 'ctr', 'status', 'imageUrl', 'imagePath', 'createdAt', 'updatedAt', 'createdBy']) delete payload[k];
      const res = ad._id ? await api.put(`/admin/ads/local/${ad._id}`, payload) : await api.post('/admin/ads/local', payload);
      const saved = res.data.data;
      if (image) {
        const fd = new FormData();
        fd.append('image', image, image.name || 'banner.jpg');
        await api.put(`/admin/ads/local/${saved._id}/image`, fd);
      }
      toast.success(res.data.message);
      onSaved();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ad?._id ? 'Edit sponsor ad' : 'New sponsor ad'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Input label="Sponsor name" required value={form.sponsor} onChange={set('sponsor')} error={errors.sponsor} placeholder="Sharma Book Depot" />
        <Input label="Headline" value={form.title} onChange={set('title')} error={errors.title} placeholder="Exam books 20% off" />
        <Textarea className="md:col-span-2" label="Text" rows={2} value={form.text} onChange={set('text')} error={errors.text} placeholder="Near the bus stand. Show your library ID." />
        <Input label="Link (optional)" value={form.link} onChange={set('link')} error={errors.link} placeholder="https://..." />
        <Input label="Phone (optional)" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="98XXXXXXXX" />
        <Input label="Button text" value={form.cta} onChange={set('cta')} error={errors.cta} placeholder="Call now / Visit" />
        <div className="md:col-span-2">
          <ImageInput label="Banner image (wide, e.g. 1200 x 400)" value={image} onChange={setImage} existingUrl={ad?.imageUrl ? assetUrl(ad.imageUrl) : null} />
        </div>
        <Input label="Start date" type="date" required value={form.startDate} onChange={set('startDate')} error={errors.startDate} />
        <Input label="End date" type="date" required value={form.endDate} onChange={set('endDate')} error={errors.endDate} />
        <div className="md:col-span-2">
          <Toggle label="Running" description="Pause to stop showing it without deleting." checked={form.isActive} onChange={set('isActive')} />
        </div>
        <Select label="Show to" value={form.audience} onChange={set('audience')} options={AUDIENCE_OPTIONS} error={errors.audience} hint="Librarians with an active ad-free plan never see ads." />
        <div className="md:col-span-2">
          <TargetPicker scope={form.targetScope} states={form.targetStates} districts={form.targetDistricts} errors={errors} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
        </div>
        <div className="md:col-span-2">
          <Toggle label="Show in all libraries" checked={form.allLibraries} onChange={set('allLibraries')} />
          {!form.allLibraries && (
            <div className="mt-2 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {(libs.data || []).map((l) => (
                <Checkbox key={l._id} label={`${l.name} (${l.city?.name || l.libraryId})`} checked={form.libraries.includes(l._id)} onChange={() => toggleIn('libraries', l._id)} />
              ))}
              {!libs.data?.length && <p className="text-sm text-slate-500">No approved libraries.</p>}
            </div>
          )}
          {errors.libraries && <p className="mt-1 text-xs text-danger">{errors.libraries}</p>}
        </div>
        <div className="md:col-span-2">
          <span className="label">Pages (none ticked = all ad pages)</span>
          <div className="grid gap-1 sm:grid-cols-2">
            {Object.entries(PAGE_LABELS).map(([p, label]) => (
              <Checkbox key={p} label={label} checked={form.placements.includes(p)} onChange={() => toggleIn('placements', p)} />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function LocalAdsTab() {
  const toast = useToast();
  const { data, loading, refetch } = useFetch('/admin/ads/local', { limit: 100 });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const totals = useMemo(() => (data || []).reduce((t, a) => ({ views: t.views + (a.views || 0), taps: t.taps + (a.taps || 0) }), { views: 0, taps: 0 }), [data]);
  const remove = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.delete(`/admin/ads/local/${deleting._id}`);
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };
  return (
    <Card
      flush
      title="Sponsor ads"
      description={`Views and taps count once per person per day. Total: ${totals.views} views, ${totals.taps} taps.`}
      actions={
        <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
          New ad
        </Button>
      }
    >
      <DataTable
        columns={[
          {
            key: 'sponsor',
            header: 'Ad',
            render: (a) => (
              <div className="flex items-center gap-3">
                {a.imageUrl ? <img src={assetUrl(a.imageUrl)} alt="" className="h-10 w-16 rounded object-cover" /> : <div className="flex h-10 w-16 items-center justify-center rounded bg-slate-100"><Megaphone className="size-4 text-slate-400" /></div>}
                <div>
                  <p className="font-medium text-slate-900">{a.sponsor}</p>
                  <p className="text-xs text-slate-500">{a.title || a.text || a.link || a.phone}</p>
                </div>
              </div>
            ),
          },
          { key: 'dates', header: 'Dates', render: (a) => `${formatDate(a.startDate)} - ${formatDate(a.endDate)}` },
          { key: 'target', header: 'Libraries', render: (a) => (a.allLibraries ? 'All' : (a.libraries || []).map((l) => l.name).join(', ') || '-') },
          { key: 'audience', header: 'Show to', render: (a) => AUDIENCE_LABELS[a.audience || 'both'] },
          { key: 'where', header: 'Where', render: (a) => <span className="text-xs">{adWhereLabel(a)}</span> },
          { key: 'status', header: 'Status', render: (a) => <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge> },
          { key: 'views', header: 'Views', render: (a) => a.views || 0 },
          { key: 'taps', header: 'Taps', render: (a) => `${a.taps || 0} (${a.ctr || 0}%)` },
          {
            key: 'actions',
            header: '',
            render: (a) => (
              <div className="flex gap-1">
                <Button size="xs" variant="secondary" icon={Pencil} onClick={() => setEditing(a)} aria-label="Edit" />
                <Button size="xs" variant="danger-outline" icon={Trash2} onClick={() => setDeleting(a)} aria-label="Delete" />
              </div>
            ),
          },
        ]}
        rows={data || []}
        loading={loading}
        minWidth={1100}
        empty={<EmptyState icon={Megaphone} title="No sponsor ads yet" description="Add a local shop's banner to earn from day one." />}
      />
      <AdDialog ad={editing} onClose={() => setEditing(null)} onSaved={refetch} />
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} loading={busy} tone="danger" title="Delete this ad?" message="Its view and tap counts are deleted too." confirmLabel="Delete" onConfirm={remove} />
    </Card>
  );
}

export default function AdminAds() {
  const [tab, setTab] = useState('settings');
  return (
    <>
      <PageHeader title="Ads" description="Google and local sponsor ads, per page and per library. Set library plans and the Student / Librarian ads switches from Library approvals." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'settings', label: 'Settings' },
          { key: 'local', label: 'Sponsor ads' },
        ]}
      />
      {tab === 'settings' ? <SettingsTab /> : <LocalAdsTab />}
    </>
  );
}
