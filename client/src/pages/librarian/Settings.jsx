import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, ImagePlus, Plus, Trash2 } from 'lucide-react';
import api, { assetUrl, getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch, usePublicConfig } from '../../hooks/useFetch.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import LocationSelector from '../../components/LocationSelector.jsx';
import { Alert, Badge, Button, Card, Checkbox, DataTable, EmptyState, Input, PageHeader, PageLoader, Pagination, Select, Tabs, Textarea, Toggle } from '../../components/ui/index.js';
import { DeleteAccountCard, PasswordForm, ProfileForm } from '../shared/Account.jsx';
import ImageUploadDialog from '../../components/ImageUploadDialog.jsx';
import { DEFAULT_FACILITIES } from '../../utils/constants.js';
import { WEEKDAYS, formatDateTime } from '../../utils/format.js';

const TABS = [
  { key: 'profile', label: 'Library profile' },
  { key: 'hours', label: 'Hours & holidays' },
  { key: 'seating', label: 'Seating & entry' },
  { key: 'policies', label: 'Memberships & notifications' },
  { key: 'payments', label: 'Payments & UPI' },
  { key: 'facilities', label: 'Facilities & rules' },
  { key: 'account', label: 'My account' },
  { key: 'activity', label: 'Activity log' },
];

function useLibrarySave(library, onSaved) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const save = async (body) => {
    setSaving(true);
    setErrors({});
    try {
      const { data } = await api.put(`/libraries/${library._id}`, body);
      toast.success(data.message);
      onSaved(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return { save, saving, errors };
}

function ProfileTab({ library, onSaved }) {
  const toast = useToast();
  const { save, saving, errors } = useLibrarySave(library, onSaved);
  const [form, setForm] = useState({});
  const [uploading, setUploading] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const { updateLibrary } = useAuth();
  const canEditLogo = library.isOwner !== false;
  useEffect(() => {
    setForm({
      name: library.name,
      description: library.description || '',
      address: library.address,
      stateId: library.state?._id || library.state,
      cityId: library.city?._id || library.city,
      pincode: library.pincode,
      contactNumber: library.contactNumber,
      email: library.email || '',
    });
  }, [library]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const upload = async (endpoint, field, files, method = 'post') => {
    if (!files?.length) return;
    const body = new FormData();
    [...files].forEach((f) => body.append(field, f));
    setUploading(true);
    try {
      const { data } = await api[method](endpoint, body);
      toast.success(data.message);
      onSaved({ ...library, ...data.data });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async (url) => {
    try {
      const { data } = await api.delete('/libraries/mine/images', { data: { url } });
      toast.success(data.message);
      onSaved({ ...library, ...data.data });
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Library profile" className="lg:col-span-2" description={library.status === 'rejected' ? 'Saving changes resubmits your library for approval.' : undefined}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(form);
          }}
          className="space-y-4"
        >
          <Input label="Library name" value={form.name || ''} onChange={set('name')} error={errors.name} required maxLength={120} />
          <Textarea label="Description" value={form.description || ''} onChange={set('description')} error={errors.description} rows={4} maxLength={2000} />
          <Input label="Address" value={form.address || ''} onChange={set('address')} error={errors.address} required maxLength={300} />
          {form.stateId !== undefined && <LocationSelector stateId={form.stateId} cityId={form.cityId} onChange={(v) => setForm((f) => ({ ...f, ...v }))} errors={errors} required showCountry={false} className="grid gap-4 sm:grid-cols-2" />}
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="PIN code" value={form.pincode || ''} onChange={set('pincode')} error={errors.pincode} maxLength={6} required />
            <Input label="Contact number" value={form.contactNumber || ''} onChange={set('contactNumber')} error={errors.contactNumber} required />
            <Input label="Public email" type="email" value={form.email || ''} onChange={set('email')} error={errors.email} />
          </div>
          <Button type="submit" loading={saving}>
            Save profile
          </Button>
        </form>
      </Card>
      <div className="space-y-5">
        <Card title="Logo">
          <div className="flex items-center gap-4">
            <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {library.logo ? <img src={assetUrl(library.logo)} alt="Library logo" className="size-full object-cover" /> : <ImagePlus className="size-6 text-slate-300" />}
            </div>
            {canEditLogo ? (
              <Button variant="secondary" size="sm" onClick={() => setLogoOpen(true)}>
                {library.logo ? 'Replace logo' : 'Upload logo'}
              </Button>
            ) : (
              <p className="text-sm text-slate-500">Only the library owner can change the logo.</p>
            )}
          </div>
          <ImageUploadDialog
            open={logoOpen}
            onClose={() => setLogoOpen(false)}
            title="Library logo"
            description="Shown on your public page, to students and on ID cards. JPG, PNG or WEBP, max 2 MB."
            uploadUrl="/libraries/mine/logo"
            removeUrl="/libraries/mine/logo"
            field="logo"
            shape="square"
            keepTransparency
            currentUrl={library.logo}
            onDone={(data) => {
              const logo = data?.logo || null;
              onSaved({ ...library, logo });
              updateLibrary({ logo });
            }}
          />
        </Card>
        <Card title="Photos" description={`${library.images?.length || 0} of 8 · shown on your public page`}>
          <div className="grid grid-cols-3 gap-2">
            {(library.images || []).map((src) => (
              <div key={src} className="group relative overflow-hidden rounded-lg">
                <img src={assetUrl(src)} alt="" className="aspect-square w-full object-cover" />
                <button type="button" onClick={() => removeImage(src)} className="absolute top-1 right-1 rounded bg-white/90 p-1 text-danger opacity-0 shadow group-hover:opacity-100 focus:opacity-100" aria-label="Remove photo">
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            {(library.images?.length || 0) < 8 && (
              <label className="flex aspect-square cursor-pointer items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400 hover:border-primary hover:text-primary">
                <Plus className="size-5" />
                <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(e) => upload('/libraries/mine/images', 'images', e.target.files)} />
              </label>
            )}
          </div>
        </Card>
        <Card title="Identifiers">
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Library ID</dt>
              <dd className="font-medium">{library.libraryId}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Join code</dt>
              <dd className="font-medium">{library.code}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Status</dt>
              <dd>
                <Badge tone={library.status === 'approved' ? 'green' : library.status === 'pending' ? 'amber' : 'red'}>{library.status}</Badge>
              </dd>
            </div>
          </dl>
          <Link to={`/libraries/${library._id}`} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            View public page <ExternalLink className="size-3.5" />
          </Link>
        </Card>
      </div>
    </div>
  );
}

function HoursTab({ library, onSaved }) {
  const { save, saving } = useLibrarySave(library, onSaved);
  const [is24x7, setIs24x7] = useState(library.is24x7);
  const [schedule, setSchedule] = useState(library.schedule || []);
  const [notify, setNotify] = useState(true);
  const update = (day, patch) => setSchedule((list) => list.map((d) => (d.day === day ? { ...d, ...patch } : d)));
  const applyToAll = () => {
    const monday = schedule.find((d) => d.day === 1);
    if (monday) setSchedule((list) => list.map((d) => ({ ...d, open: monday.open, close: monday.close })));
  };
  return (
    <Card title="Opening hours & weekly holidays" description="Turn a day off to mark it as a weekly holiday. Closing before opening time means the library is open past midnight.">
      <div className="space-y-4">
        <Toggle label="Open 24 hours, 7 days" checked={is24x7} onChange={setIs24x7} />
        {!is24x7 && (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {[1, 2, 3, 4, 5, 6, 0].map((day) => {
              const d = schedule.find((x) => x.day === day) || { day, isOpen: true, open: '06:00', close: '22:00' };
              return (
                <div key={day} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="w-28 text-sm font-medium text-slate-800">{WEEKDAYS[day]}</span>
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input type="checkbox" className="size-4 accent-primary" checked={d.isOpen} onChange={(e) => update(day, { isOpen: e.target.checked })} /> Open
                  </label>
                  {d.isOpen ? (
                    <div className="flex items-center gap-2">
                      <input type="time" value={d.open} onChange={(e) => update(day, { open: e.target.value })} className="control h-9 w-32 py-1" aria-label={`${WEEKDAYS[day]} opening time`} />
                      <span className="text-slate-400">to</span>
                      <input type="time" value={d.close} onChange={(e) => update(day, { close: e.target.value })} className="control h-9 w-32 py-1" aria-label={`${WEEKDAYS[day]} closing time`} />
                    </div>
                  ) : (
                    <Badge tone="red">Weekly holiday</Badge>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {!is24x7 && (
          <Button variant="link" size="sm" onClick={applyToAll}>
            Copy Monday&apos;s hours to every day
          </Button>
        )}
        <Checkbox label="Notify students about this change" description="Sends an in-app announcement if the timings changed." checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        <Button loading={saving} onClick={() => save({ is24x7, schedule, notifyStudents: notify })}>
          Save hours
        </Button>
      </div>
    </Card>
  );
}

function SettingsForm({ library, onSaved, fields, title, description }) {
  const { save, saving, errors } = useLibrarySave(library, onSaved);
  const [values, setValues] = useState({});
  useEffect(() => setValues({ ...library.settings }), [library]);
  const set = (k, v) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <Card title={title} description={description}>
      <div className="space-y-5">
        {fields.map((f) => {
          if (f.type === 'toggle') return <Toggle key={f.key} label={f.label} description={f.help} checked={Boolean(values[f.key])} disabled={f.disabled} onChange={(v) => set(f.key, v)} />;
          if (f.type === 'number')
            return <Input key={f.key} label={f.label} hint={f.help} type="number" min={f.min} max={f.max} value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value === '' ? '' : Number(e.target.value))} error={errors[`settings.${f.key}`]} className="max-w-xs" />;
          if (f.type === 'select') return <Select key={f.key} label={f.label} hint={f.help} value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} options={f.options} className="max-w-xs" />;
          return <Textarea key={f.key} label={f.label} hint={f.help} value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} rows={4} maxLength={3000} />;
        })}
        <Button loading={saving} onClick={() => save({ settings: Object.fromEntries(fields.map((f) => [f.key, values[f.key]]).filter(([, v]) => v !== '' && v !== undefined)) })}>
          Save settings
        </Button>
      </div>
    </Card>
  );
}

const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

function PaymentsTab({ library, onSaved, razorpay, readOnly }) {
  const { save, saving, errors } = useLibrarySave(library, onSaved);
  const [form, setForm] = useState({});
  const [localError, setLocalError] = useState('');
  useEffect(() => {
    const ps = library.paymentSettings || {};
    setForm({
      acceptCash: ps.acceptCash !== false,
      acceptUpi: ps.acceptUpi !== false, // on by default; saving then asks for the UPI ID
      acceptOnline: ps.acceptOnline !== false,
      upiId: ps.upiId || '',
      upiPayeeName: ps.upiPayeeName || '',
      requireUpiScreenshot: Boolean(ps.requireUpiScreenshot),
      upiInstructions: ps.upiInstructions || '',
      planChangePolicy: library.settings?.planChangePolicy || 'prorated',
    });
  }, [library]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    setLocalError('');
    const upiId = form.upiId.trim();
    if (form.acceptUpi && !upiId) return setLocalError('Enter the library UPI ID to accept UPI payments.');
    if (upiId && !UPI_ID_PATTERN.test(upiId)) return setLocalError('Enter a valid UPI ID, for example mylibrary@okaxis.');
    if (!form.acceptCash && !form.acceptUpi && !(form.acceptOnline && razorpay)) return setLocalError('Keep at least one payment method enabled.');
    save({
      paymentSettings: {
        acceptCash: form.acceptCash,
        acceptUpi: form.acceptUpi,
        acceptOnline: form.acceptOnline,
        upiId,
        upiPayeeName: form.upiPayeeName.trim(),
        requireUpiScreenshot: form.requireUpiScreenshot,
        upiInstructions: form.upiInstructions.trim(),
      },
      settings: { planChangePolicy: form.planChangePolicy },
    });
  };

  return (
    <div className="space-y-5">
      {readOnly && <Alert tone="info">Only the library owner can change payment settings.</Alert>}
      <Card title="Payment methods" description="What students can choose when they buy a plan online. Prices come from your membership plans.">
        <fieldset disabled={readOnly} className="space-y-5">
          <Toggle label="Cash at the library desk" description="The request stays pending until you confirm the cash payment." checked={Boolean(form.acceptCash)} onChange={(v) => set('acceptCash', v)} />
          <Toggle label="UPI (manual verification)" description="Students pay to your UPI ID and submit the UTR. You verify it under Payment verification before the plan starts." checked={Boolean(form.acceptUpi)} onChange={(v) => set('acceptUpi', v)} />
          <Toggle
            label="Online payment gateway (Razorpay)"
            description={razorpay ? 'Payments are verified automatically by the gateway.' : 'Not available: the gateway is not configured on the server.'}
            checked={Boolean(form.acceptOnline) && razorpay}
            disabled={!razorpay}
            onChange={(v) => set('acceptOnline', v)}
          />
        </fieldset>
      </Card>
      <Card title="UPI details" description="Shown to students as a QR code and a pay link with the exact plan amount.">
        <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
          <Input label="Library UPI ID" value={form.upiId || ''} onChange={(e) => set('upiId', e.target.value)} error={errors['paymentSettings.upiId']} placeholder="mylibrary@okaxis" maxLength={100} required={form.acceptUpi} />
          <Input label="Payee name" value={form.upiPayeeName || ''} onChange={(e) => set('upiPayeeName', e.target.value)} error={errors['paymentSettings.upiPayeeName']} hint={`Defaults to ${library.name}`} maxLength={100} />
          <div className="sm:col-span-2">
            <Toggle label="Require a payment screenshot with the UTR" description="Students must attach a screenshot of the successful payment. Screenshots are private to you and the student." checked={Boolean(form.requireUpiScreenshot)} onChange={(v) => set('requireUpiScreenshot', v)} />
          </div>
          <Textarea label="Instructions for students (optional)" value={form.upiInstructions || ''} onChange={(e) => set('upiInstructions', e.target.value)} rows={3} maxLength={1000} className="sm:col-span-2" error={errors['paymentSettings.upiInstructions']} />
        </fieldset>
      </Card>
      <Card title="Plan changes" description="How the amount is suggested when you move a student to another plan mid-term.">
        <fieldset disabled={readOnly}>
          <Select
            label="Plan change pricing"
            value={form.planChangePolicy || 'prorated'}
            onChange={(e) => set('planChangePolicy', e.target.value)}
            className="max-w-md"
            options={[
              { value: 'prorated', label: 'Credit unused days of the current plan (prorated)' },
              { value: 'full_price', label: 'Charge the full price of the new plan' },
            ]}
            hint="You can still edit the amount before confirming a change."
          />
        </fieldset>
      </Card>
      {(localError || errors.paymentSettings) && <Alert tone="error">{localError || errors.paymentSettings}</Alert>}
      {!readOnly && (
        <Button loading={saving} onClick={submit}>
          Save payment settings
        </Button>
      )}
    </div>
  );
}

function FacilitiesTab({ library, onSaved, facilityOptions }) {
  const { save, saving } = useLibrarySave(library, onSaved);
  const [selected, setSelected] = useState(library.facilities || []);
  const [custom, setCustom] = useState('');
  const [rules, setRules] = useState((library.rules || []).join('\n'));
  const all = [...new Set([...facilityOptions, ...selected])];
  const toggle = (f) => setSelected((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Facilities" description="Students can filter libraries by these.">
        <div className="grid gap-2 sm:grid-cols-2">
          {all.map((f) => (
            <Checkbox key={f} label={f} checked={selected.includes(f)} onChange={() => toggle(f)} />
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Add another facility" aria-label="Custom facility" maxLength={40} className="flex-1" />
          <Button
            variant="secondary"
            icon={Plus}
            onClick={() => {
              const v = custom.trim();
              if (v && !selected.includes(v)) setSelected((s) => [...s, v]);
              setCustom('');
            }}
          >
            Add
          </Button>
        </div>
      </Card>
      <Card title="Library rules" description="One rule per line. Shown on your public page.">
        <Textarea value={rules} onChange={(e) => setRules(e.target.value)} rows={10} aria-label="Library rules" placeholder={'Keep phones on silent\nNo food in the study hall'} />
      </Card>
      <div className="lg:col-span-2">
        <Button loading={saving} onClick={() => save({ facilities: selected, rules: rules.split('\n').map((r) => r.trim()).filter(Boolean).slice(0, 30) })}>
          Save facilities & rules
        </Button>
      </div>
    </div>
  );
}

function ActivityTab() {
  const [page, setPage] = useState(1);
  const { data, pagination, loading } = useFetch('/audit-logs', { page, limit: 25 });
  return (
    <Card flush title="Activity log" description="Security-relevant actions in your library (logins, changes, payments, approvals).">
      <DataTable
        columns={[
          { key: 'createdAt', header: 'When', render: (a) => formatDateTime(a.createdAt) },
          { key: 'actor', header: 'Who', render: (a) => (a.actor ? `${a.actor.name} (${a.actor.role})` : 'System') },
          { key: 'action', header: 'Action', render: (a) => <code className="text-xs">{a.action}</code> },
          { key: 'ip', header: 'IP', render: (a) => <span className="text-xs text-slate-500">{a.ip || '-'}</span> },
        ]}
        rows={data || []}
        loading={loading}
        minWidth={640}
        empty={<EmptyState title="No activity yet" />}
      />
      <Pagination pagination={pagination} onPageChange={setPage} />
    </Card>
  );
}

export default function LibrarySettings() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'profile';
  const { updateLibrary } = useAuth();
  const config = usePublicConfig();
  const { data: library, setBody, loading } = useFetch('/libraries/mine');
  const onSaved = (lib) => {
    setBody((b) => ({ ...b, data: { ...b.data, ...lib } }));
    updateLibrary(lib);
  };
  if (loading && !library) return <PageLoader />;
  if (!library) return null;

  return (
    <>
      <PageHeader title="Settings" description="Library profile, hours, seating, policies and your account." />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={TABS} />
      {library.isOwner === false && !['account', 'activity'].includes(tab) && (
        <Alert tone="info" className="mb-5">
          Library settings can only be changed by the library owner. Your changes will be refused.
        </Alert>
      )}
      {tab === 'profile' && <ProfileTab library={library} onSaved={onSaved} />}
      {tab === 'hours' && <HoursTab library={library} onSaved={onSaved} />}
      {tab === 'seating' && (
        <SettingsForm
          library={library}
          onSaved={onSaved}
          title="Seating & entry rules"
          description="How seats are allocated and who may enter."
          fields={[
            { key: 'defaultSeatType', type: 'select', label: 'Default seat type for new plans', options: [{ value: 'flexible', label: 'Flexible (any free seat)' }, { value: 'fixed', label: 'Fixed (reserved seat)' }] },
            { key: 'autoAllocateSeat', type: 'toggle', label: 'Automatically allocate a free seat at check-in', help: 'Flexible members get the first free seat; fixed members always get their reserved seat.' },
            { key: 'requireSeatForEntry', type: 'toggle', label: 'Block entry when no seat is free', help: 'If off, students can still check in without a seat when the hall is full.' },
            { key: 'requireActiveMembership', type: 'toggle', label: 'Require an active membership to enter', help: 'Recommended. Entry is refused when the membership has expired.' },
            { key: 'restrictToOpeningHours', type: 'toggle', label: 'Only allow check-in during opening hours' },
            { key: 'gracePeriodDays', type: 'number', label: 'Grace period after expiry (days)', min: 0, max: 30, help: 'Students can still enter for this many days after their plan ends.' },
            { key: 'maxSessionHours', type: 'number', label: 'Automatic check-out after (hours)', min: 1, max: 24, help: 'Closes visits when a student forgets to check out.' },
            { key: 'entryRules', type: 'text', label: 'Entry rules shown to students' },
          ]}
        />
      )}
      {tab === 'policies' && (
        <div className="space-y-5">
          {config && (!config.integrations.email || !config.integrations.sms) && (
            <Alert tone="info" title="Email / SMS delivery">
              {[!config.integrations.email && 'Email is not configured on the server yet', !config.integrations.sms && 'SMS is not configured on the server yet'].filter(Boolean).join('. ')}. In-app notifications always work.
            </Alert>
          )}
          <SettingsForm
            library={library}
            onSaved={onSaved}
            title="Membership policies & notifications"
            fields={[
              { key: 'allowStudentSignup', type: 'toggle', label: 'Allow students to register online', help: 'If off, only you can register students.' },
              { key: 'expiryReminderDays', type: 'number', label: 'Send expiry reminder (days before)', min: 0, max: 30 },
              { key: 'notifyEmail', type: 'toggle', label: 'Send notifications by email', disabled: !config?.integrations?.email },
              { key: 'notifySms', type: 'toggle', label: 'Send reminders by SMS', disabled: !config?.integrations?.sms },
              { key: 'membershipPolicy', type: 'text', label: 'Membership & refund policy', help: 'Shown on your public page and to students when they choose a plan.' },
            ]}
          />
        </div>
      )}
      {tab === 'payments' && <PaymentsTab library={library} onSaved={onSaved} razorpay={Boolean(config?.integrations?.razorpay)} readOnly={library.isOwner === false} />}
      {tab === 'facilities' && <FacilitiesTab library={library} onSaved={onSaved} facilityOptions={config?.facilities || DEFAULT_FACILITIES} />}
      {tab === 'account' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <ProfileForm />
          <PasswordForm />
          <DeleteAccountCard />
        </div>
      )}
      {tab === 'activity' && <ActivityTab />}
    </>
  );
}
