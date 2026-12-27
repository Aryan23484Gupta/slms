import { useState } from 'react';
import { useFetch } from '../../hooks/useFetch';
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import api, { appendImage, getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { colors } from '../../theme';
import { idNumberProblem, isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../lib/validation';
import { SelectedLibrary, useSelectedLibraryId } from '../../components/SelectedLibrary';
import { IdFields } from '../../components/IdFields';
import { PhotoPicker } from '../../components/PhotoPicker';
import { AppText, Banner, Button, Loading, PasswordField, Screen, TextField } from '../../components/ui';

const RULES = {
  name: required('Full name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  studentId: (v, all) => idNumberProblem(all.idType, v),
  password: (v) => passwordProblem(v),
  confirmPassword: (v, all) => (v === all.password ? '' : 'Passwords do not match'),
};

export default function StudentSignup() {
  const params = useLocalSearchParams();
  const { libraryId, checked } = useSelectedLibraryId(params.library);
  const { signIn } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', mobile: '', idType: '', studentId: '', college: '', referralCode: String(params.ref || '').toUpperCase(), password: '', confirmPassword: '' });
  // Refer & earn: ask for a friend's code only when this library runs it.
  const { data: library } = useFetch(libraryId ? `/libraries/${libraryId}` : null);
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!checked) return <Loading />;
  if (!libraryId) return <Redirect href="/find-library" />;

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) {
      setMessage('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    const body = new FormData();
    body.append('libraryId', libraryId);
    Object.entries({ ...form, mobile: normalizeMobile(form.mobile) }).forEach(([k, v]) => {
      if (String(v).trim()) body.append(k, String(v).trim());
    });
    appendImage(body, 'photo', photo);
    try {
      const { data } = await api.post('/auth/student/signup', body, { skipAuthRedirect: true });
      toast.success('Welcome! Choose a plan to start studying.');
      await signIn(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      setMessage(getErrorMessage(err, 'Could not create your account. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <SelectedLibrary libraryId={libraryId} />
      {message ? <Banner tone="danger" message={message} /> : null}
      <View style={styles.form}>
        <PhotoPicker asset={photo} onChange={setPhoto} />
        <TextField label="Full name" required value={form.name} onChangeText={set('name')} error={errors.name} autoComplete="name" textContentType="name" />
        <TextField label="Email" required value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" />
        <TextField label="Mobile number" required value={form.mobile} onChangeText={set('mobile')} error={errors.mobile} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={14} hint="10-digit Indian mobile number" />
        <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
        <TextField label="College / University" value={form.college} onChangeText={set('college')} error={errors.college} />
        {library?.referral?.enabled ? (
          <TextField
            label="Friend's referral code (optional)"
            value={form.referralCode}
            onChangeText={(v) => set('referralCode')(v.toUpperCase())}
            error={errors.referralCode}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={20}
            hint="Joined because of a friend? Enter their code so they get a reward."
          />
        ) : null}
        <PasswordField label="Password" required value={form.password} onChangeText={set('password')} error={errors.password} autoComplete="new-password" textContentType="newPassword" hint="At least 8 characters with a letter and a number" />
        <PasswordField label="Confirm password" required value={form.confirmPassword} onChangeText={set('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" textContentType="newPassword" />
        <Button onPress={submit} loading={busy} size="lg">
          Create account
        </Button>
        <AppText variant="tiny" align="center">
          Your account belongs to this library only. You can join other libraries separately.
        </AppText>
      </View>
      <Pressable onPress={() => router.replace({ pathname: '/student-login', params: { library: libraryId } })} accessibilityRole="link" style={styles.switch}>
        <AppText variant="small" align="center">
          Already a member?{' '}
          <AppText variant="small" weight="600" color={colors.primary}>
            Login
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
