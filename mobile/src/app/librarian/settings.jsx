import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch, usePublicConfig } from '../../hooks/useFetch';
import { colors } from '../../theme';
import { ImageUploadSheet } from '../../components/ImageUploadSheet';
import { LibraryLogo } from '../../components/LibraryCard';
import { AppText, Banner, Button, Card, ErrorState, Loading, Screen, Segmented, SelectField, TextField, Toggle } from '../../components/ui';

const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;
const POLICIES = [
  { value: 'prorated', label: 'Credit unused days' },
  { value: 'full_price', label: 'Full price' },
];

function useSave(onSaved) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const save = async (libraryId, body) => {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.put(`/libraries/${libraryId}`, body);
      toast.success(data.message);
      onSaved(data.data);
      return true;
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, errors };
}

function ProfileCard({ library, onSaved, readOnly }) {
  const { save, busy, errors } = useSave(onSaved);
  const [form, setForm] = useState({});
  const [logoOpen, setLogoOpen] = useState(false);
  const states = useFetch('/locations/states');
  const cities = useFetch(form.stateId ? `/locations/cities/${form.stateId}` : null);
  useEffect(() => {
    setForm({
      name: library.name || '',
      description: library.description || '',
      address: library.address || '',
      pincode: library.pincode || '',
      contactNumber: library.contactNumber || '',
      email: library.email || '',
      stateId: library.state?._id || library.state || '',
      cityId: library.city?._id || library.city || '',
    });
  }, [library]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const stateOptions = useMemo(() => (states.data || []).map((s) => ({ value: s._id, label: s.name, keywords: (s.aliases || []).join(' ') })), [states.data]);
  const cityOptions = useMemo(() => (cities.data || []).map((c) => ({ value: c._id, label: c.name })), [cities.data]);


  return (
    <Card title="Library profile" subtitle="Shown to students in the app, on your public page and on ID cards">
      <View style={styles.logoRow}>
        <LibraryLogo library={library} size={56} />
        {readOnly ? (
          <AppText variant="small" style={styles.flexText}>
            Only the library owner can change the logo.
          </AppText>
        ) : (
          <Button size="sm" variant="secondary" onPress={() => setLogoOpen(true)}>
            {library.logo ? 'Change logo' : 'Add logo'}
          </Button>
        )}
      </View>
      <ImageUploadSheet
        visible={logoOpen}
        onClose={() => setLogoOpen(false)}
        title="Library logo"
        subtitle="Shown to students, on your public page and on ID cards."
        uploadUrl="/libraries/mine/logo"
        removeUrl="/libraries/mine/logo"
        field="logo"
        shape="square"
        keepTransparency
        currentUri={library.logo}
        onDone={(data) => onSaved({ logo: data?.logo || null })}
      />
      <View style={styles.form}>
        <TextField label="Library name" required value={form.name} onChangeText={set('name')} error={errors.name} editable={!readOnly} maxLength={120} />
        <TextField label="About" value={form.description} onChangeText={set('description')} error={errors.description} editable={!readOnly} multiline maxLength={2000} />
        <TextField label="Address" required value={form.address} onChangeText={set('address')} error={errors.address} editable={!readOnly} multiline maxLength={300} />
        <SelectField label="State" value={form.stateId} options={stateOptions} onChange={(v) => setForm((f) => ({ ...f, stateId: v, cityId: '' }))} searchable disabled={readOnly} loading={states.loading && !states.data} error={errors.stateId} />
        <SelectField label="District / City" value={form.cityId} options={cityOptions} onChange={set('cityId')} searchable disabled={readOnly || !form.stateId} loading={cities.loading && !cities.data} error={errors.cityId} />
        <TextField label="PIN code" value={form.pincode} onChangeText={set('pincode')} keyboardType="number-pad" maxLength={6} error={errors.pincode} editable={!readOnly} />
        <TextField label="Contact number" value={form.contactNumber} onChangeText={set('contactNumber')} keyboardType="phone-pad" error={errors.contactNumber} editable={!readOnly} />
        <TextField label="Email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" error={errors.email} editable={!readOnly} />
        {!readOnly ? (
          <Button
            loading={busy}
            disabled={!form.cityId}
            onPress={() => save(library._id, { ...form, email: form.email.trim() || undefined, description: form.description.trim(), pincode: form.pincode.trim() || undefined })}
          >
            Save profile
          </Button>
        ) : null}
      </View>
    </Card>
  );
}

function PaymentsCard({ library, onSaved, razorpay, readOnly }) {
  const { save, busy, errors } = useSave(onSaved);
  const [form, setForm] = useState({});
  const [problem, setProblem] = useState('');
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
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    setProblem('');
    const upiId = String(form.upiId || '').trim();
    if (form.acceptUpi && !upiId) return setProblem('Enter the library UPI ID to accept UPI payments.');
    if (upiId && !UPI_ID.test(upiId)) return setProblem('Enter a valid UPI ID, for example mylibrary@okaxis.');
    if (!form.acceptCash && !form.acceptUpi && !(form.acceptOnline && razorpay)) return setProblem('Keep at least one payment method enabled.');
    return save(library._id, {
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
    <Card title="Payments & UPI" subtitle="What students can choose when they buy a plan. Prices come from your plans.">
      <View style={styles.form}>
        <Toggle label="Cash at the desk" description="Starts when you confirm the cash payment." value={form.acceptCash} onValueChange={set('acceptCash')} disabled={readOnly} />
        <Toggle label="UPI (manual verification)" description="Students pay your UPI ID and submit the UTR. You verify it before the plan starts." value={form.acceptUpi} onValueChange={set('acceptUpi')} disabled={readOnly} />
        <Toggle label="Online gateway (Razorpay)" description={razorpay ? 'Verified automatically by the gateway.' : 'Not configured on the server.'} value={form.acceptOnline && razorpay} onValueChange={set('acceptOnline')} disabled={readOnly || !razorpay} />
        <TextField label="Library UPI ID" value={form.upiId} onChangeText={set('upiId')} autoCapitalize="none" autoCorrect={false} placeholder="mylibrary@okaxis" error={errors['paymentSettings.upiId']} editable={!readOnly} maxLength={100} />
        <TextField label="Payee name" value={form.upiPayeeName} onChangeText={set('upiPayeeName')} hint={`Defaults to ${library.name}`} editable={!readOnly} maxLength={100} />
        <Toggle label="Require a payment screenshot" description="Screenshots are private to you and the student." value={form.requireUpiScreenshot} onValueChange={set('requireUpiScreenshot')} disabled={readOnly} />
        <TextField label="Instructions for students (optional)" value={form.upiInstructions} onChangeText={set('upiInstructions')} multiline maxLength={1000} editable={!readOnly} />
        <AppText variant="label">Plan change pricing</AppText>
        <Segmented options={POLICIES} value={form.planChangePolicy} onChange={readOnly ? () => {} : set('planChangePolicy')} />
        <AppText variant="tiny">Credit unused days: the unused part of the current plan is deducted from the new price. You can still edit the amount before confirming a change.</AppText>
        {problem || errors.paymentSettings ? (
          <AppText variant="small" color={colors.dangerText}>
            {problem || errors.paymentSettings}
          </AppText>
        ) : null}
        {!readOnly ? (
          <Button onPress={submit} loading={busy}>
            Save payment settings
          </Button>
        ) : null}
      </View>
    </Card>
  );
}

/** Owner-only library settings (the server enforces this too). */
export default function LibrarySettings() {
  const { updateLibrary } = useAuth();
  const config = usePublicConfig();
  const { data: library, loading, error, refresh, refreshing, setBody } = useFetch('/libraries/mine');
  if (loading && !library) return <Loading />;
  if (error && !library) return <ErrorState message={error} onRetry={refresh} />;
  const readOnly = library.isOwner === false;
  const onSaved = (lib) => {
    setBody((b) => ({ ...b, data: { ...b.data, ...lib } }));
    updateLibrary?.(lib);
  };
  return (
    <Screen keyboard onRefresh={refresh} refreshing={refreshing}>
      {readOnly ? <Banner tone="info" message="Only the library owner can change these settings." /> : null}
      <ProfileCard library={library} onSaved={onSaved} readOnly={readOnly} />
      <PaymentsCard library={library} onSaved={onSaved} razorpay={Boolean(config?.integrations?.razorpay)} readOnly={readOnly} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  flexText: { flex: 1 },
});
