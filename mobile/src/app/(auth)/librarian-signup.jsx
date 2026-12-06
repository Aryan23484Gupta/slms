import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { appendImage, getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { colors } from '../../theme';
import { isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../lib/validation';
import { LocationFields } from '../../components/LocationFields';
import { PhotoPicker } from '../../components/PhotoPicker';
import { AppText, Banner, Button, Card, PasswordField, Screen, TextField } from '../../components/ui';

const INITIAL = { name: '', email: '', mobile: '', password: '', confirmPassword: '', libraryName: '', libraryDescription: '', libraryAddress: '', stateId: '', cityId: '', pincode: '', libraryContact: '' };

const RULES = {
  name: required('Full name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  password: (v) => passwordProblem(v),
  confirmPassword: (v, all) => (v === all.password ? '' : 'Passwords do not match'),
  libraryName: required('Library name'),
  libraryAddress: required('Library address'),
  stateId: required('State'),
  cityId: required('City/District'),
  pincode: (v) => (/^[1-9]\d{5}$/.test(String(v).trim()) ? '' : 'Enter a valid 6-digit PIN code'),
  libraryContact: (v) => (/^\d{10,12}$/.test(String(v).replace(/\D/g, '')) ? '' : 'Enter a valid contact number'),
};

/** Register a new library and its owner account (same API as the web sign-up). */
export default function LibrarianSignup() {
  const { signIn } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState(INITIAL);
  const [logo, setLogo] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) {
      setMessage('Please fix the highlighted fields.');
      return;
    }
    const body = new FormData();
    Object.entries({ ...form, mobile: normalizeMobile(form.mobile), pincode: form.pincode.trim() }).forEach(([k, v]) => body.append(k, typeof v === 'string' ? v.trim() : v));
    appendImage(body, 'logo', logo);
    setBusy(true);
    try {
      const { data } = await api.post('/auth/librarian/signup', body, { skipAuthRedirect: true });
      toast.success(data.message);
      await signIn(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      setMessage(getErrorMessage(err, 'Could not register the library. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <AppText variant="small">Create your librarian account and library profile. Students can find your library after the platform team approves it.</AppText>
      {message ? <Banner tone="danger" message={message} /> : null}
      <Card title="Your details">
        <View style={styles.form}>
          <TextField label="Full name" required value={form.name} onChangeText={set('name')} error={errors.name} autoComplete="name" />
          <TextField label="Email" required value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
          <TextField label="Mobile number" required value={form.mobile} onChangeText={set('mobile')} error={errors.mobile} keyboardType="phone-pad" maxLength={14} hint="10-digit mobile number" />
          <PasswordField label="Password" required value={form.password} onChangeText={set('password')} error={errors.password} autoComplete="new-password" textContentType="newPassword" hint="At least 8 characters with a letter and a number" />
          <PasswordField label="Confirm password" required value={form.confirmPassword} onChangeText={set('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" textContentType="newPassword" />
        </View>
      </Card>
      <Card title="Library details">
        <View style={styles.form}>
          <TextField label="Library name" required value={form.libraryName} onChangeText={set('libraryName')} error={errors.libraryName} maxLength={120} />
          <TextField label="About the library" value={form.libraryDescription} onChangeText={set('libraryDescription')} error={errors.libraryDescription} multiline maxLength={2000} placeholder="Facilities, environment, who it's for..." />
          <TextField label="Address" required value={form.libraryAddress} onChangeText={set('libraryAddress')} error={errors.libraryAddress} multiline maxLength={300} placeholder="Building, street, area" />
          <LocationFields stateId={form.stateId} cityId={form.cityId} onChange={(v) => setForm((f) => ({ ...f, ...v }))} errors={errors} required />
          <TextField label="PIN code" required value={form.pincode} onChangeText={(v) => set('pincode')(v.replace(/\D/g, ''))} error={errors.pincode} keyboardType="number-pad" maxLength={6} />
          <TextField label="Library contact number" required value={form.libraryContact} onChangeText={set('libraryContact')} error={errors.libraryContact} keyboardType="phone-pad" maxLength={14} />
          <PhotoPicker asset={logo} onChange={setLogo} label="Library logo (optional)" />
        </View>
      </Card>
      <Button onPress={submit} loading={busy} size="lg">
        Register library
      </Button>
      <Pressable onPress={() => router.replace('/librarian-login')} accessibilityRole="link" style={styles.switch}>
        <AppText variant="small" align="center">
          Already registered?{' '}
          <AppText variant="small" weight="600" color={colors.primary}>
            Sign in
          </AppText>
        </AppText>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  switch: { paddingVertical: 8 },
});
