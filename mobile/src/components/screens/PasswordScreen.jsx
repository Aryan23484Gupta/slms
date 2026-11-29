import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { passwordProblem, runChecks } from '../../lib/validation';
import { AppText, Button, Card, PasswordField, Screen } from '../ui';

const RULES = {
  currentPassword: (v) => (v ? '' : 'Enter your current password'),
  newPassword: (v) => passwordProblem(v),
  confirmPassword: (v, all) => (v === all.newPassword ? '' : 'Passwords do not match'),
};

export function PasswordScreen() {
  const { replaceToken } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const { data } = await api.put('/auth/change-password', form);
      await replaceToken(data.data.token);
      toast.success('Password changed. Other devices have been signed out.');
      router.back();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <AppText variant="small">Changing your password signs you out on every other device.</AppText>
      <Card>
        <View style={styles.form}>
          <PasswordField label="Current password" value={form.currentPassword} onChangeText={set('currentPassword')} error={errors.currentPassword} autoComplete="current-password" textContentType="password" />
          <PasswordField label="New password" value={form.newPassword} onChangeText={set('newPassword')} error={errors.newPassword} autoComplete="new-password" textContentType="newPassword" hint="At least 8 characters with a letter and a number" />
          <PasswordField label="Confirm new password" value={form.confirmPassword} onChangeText={set('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" textContentType="newPassword" />
        </View>
      </Card>
      <Button onPress={submit} loading={busy} size="lg">
        Change password
      </Button>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
});
