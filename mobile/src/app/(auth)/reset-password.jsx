import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { passwordProblem } from '../../lib/validation';
import { tokenFromResetLink } from '../../lib/links';
import { CircleCheckIcon } from '../../components/icons';
import { AppText, Banner, Button, EmptyState, PasswordField, Screen, TextField } from '../../components/ui';

/**
 * Set a new password from the emailed link. Opened by the app link (smartlibrary://reset-password?token=...)
 * or by pasting the link from the email, so the web page is not needed.
 */
export default function ResetPassword() {
  const params = useLocalSearchParams();
  const [link, setLink] = useState(params.token ? String(params.token) : '');
  const [form, setForm] = useState({ password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const token = tokenFromResetLink(link);
    const next = {};
    if (!token) next.link = 'Paste the whole link from the email';
    const problem = passwordProblem(form.password);
    if (problem) next.password = problem;
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/reset-password', { token, ...form }, { skipAuthRedirect: true });
      setDone(data.data || {});
    } catch (err) {
      setErrors(getFieldErrors(err));
      setMessage(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const signInRoute =
      done.role === 'student' ? { pathname: '/student-login', params: done.library ? { library: String(done.library) } : {} } : done.role === 'admin' ? '/admin-login' : '/librarian-login';
    return (
      <Screen>
        <EmptyState
          icon={CircleCheckIcon}
          title="Password updated"
          message="Your password has been changed and you have been signed out of other devices."
          action={<Button onPress={() => router.replace(signInRoute)}>Go to sign in</Button>}
        />
      </Screen>
    );
  }

  return (
    <Screen keyboard>
      <AppText>Open the reset email, copy the link (or tap it on this phone) and choose a new password. The link works for 30 minutes.</AppText>
      {message ? <Banner tone="danger" message={message} /> : null}
      <View style={styles.form}>
        {!params.token ? <TextField label="Reset link from the email" value={link} onChangeText={setLink} error={errors.link || errors.token} autoCapitalize="none" autoCorrect={false} multiline placeholder="https://.../reset-password?token=..." /> : null}
        <PasswordField label="New password" value={form.password} onChangeText={(password) => setForm((f) => ({ ...f, password }))} error={errors.password} autoComplete="new-password" textContentType="newPassword" hint="At least 8 characters with a letter and a number" />
        <PasswordField label="Confirm new password" value={form.confirmPassword} onChangeText={(confirmPassword) => setForm((f) => ({ ...f, confirmPassword }))} error={errors.confirmPassword} autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={submit} />
        <Button onPress={submit} loading={busy} size="lg">
          Update password
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
});
