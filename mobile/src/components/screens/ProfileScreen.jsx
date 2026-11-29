import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import api, { appendImage, getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { usePublicConfig } from '../../hooks/useFetch';
import { isEmail, isMobile, normalizeMobile, required, runChecks } from '../../lib/validation';
import { pushSupported } from '../../lib/push';
import { colors } from '../../theme';
import { pickPhoto } from '../PhotoPicker';
import { AppText, Avatar, Button, Card, Divider, Screen, TextField, Toggle } from '../ui';

const RULES = {
  name: required('Name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
};

export function ProfileScreen() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const config = usePublicConfig();
  const student = user?.role === 'student';
  const [form, setForm] = useState({ name: user?.name || '', email: user?.email || '', mobile: user?.mobile || '', college: user?.college || '', studentId: user?.studentId || '' });
  const [prefs, setPrefs] = useState({ email: user?.notificationPrefs?.email !== false, sms: user?.notificationPrefs?.sms !== false, push: user?.notificationPrefs?.push !== false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const body = { name: form.name.trim(), email: form.email.trim(), mobile: normalizeMobile(form.mobile), notificationPrefs: prefs };
      if (student) Object.assign(body, { college: form.college.trim(), studentId: form.studentId.trim() });
      const { data } = await api.put('/auth/me', body);
      updateUser(data.data.user);
      toast.success('Profile updated');
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const changePhoto = async () => {
    const asset = await pickPhoto(toast);
    if (!asset) return;
    setUploading(true);
    try {
      const body = new FormData();
      appendImage(body, 'avatar', asset);
      const { data } = await api.put('/auth/me/avatar', body);
      updateUser({ avatar: data.data?.user?.avatar ?? data.data?.avatar });
      toast.success('Photo updated');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const showPush = Boolean(config?.integrations?.push) && pushSupported();

  return (
    <Screen keyboard>
      <Pressable onPress={changePhoto} disabled={uploading} accessibilityRole="button" accessibilityLabel="Change profile photo" style={styles.photo}>
        <Avatar uri={user?.avatar} name={user?.name} size={72} />
        <AppText variant="small" weight="600" color={colors.primary}>
          {uploading ? 'Uploading…' : 'Change photo'}
        </AppText>
      </Pressable>
      <Card>
        <View style={styles.form}>
          <TextField label="Name" value={form.name} onChangeText={set('name')} error={errors.name} autoComplete="name" />
          <TextField label="Email" value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <TextField label="Mobile number" value={form.mobile} onChangeText={set('mobile')} error={errors.mobile} keyboardType="phone-pad" maxLength={14} />
          {student ? (
            <>
              <TextField label="Student ID / Roll number" value={form.studentId} onChangeText={set('studentId')} error={errors.studentId} />
              <TextField label="College / University" value={form.college} onChangeText={set('college')} error={errors.college} />
            </>
          ) : null}
        </View>
      </Card>
      <Card title="Notifications" subtitle="In-app notifications are always on.">
        <Toggle label="Email" description={config?.integrations?.email === false ? 'Email is not set up for this library service yet.' : 'Reminders and receipts by email'} value={prefs.email} onValueChange={(email) => setPrefs({ ...prefs, email })} />
        <Divider style={styles.divider} />
        <Toggle label="SMS" description="Important alerts by text message, when the library uses SMS" value={prefs.sms} onValueChange={(sms) => setPrefs({ ...prefs, sms })} />
        {showPush ? (
          <>
            <Divider style={styles.divider} />
            <Toggle label="Push notifications" description="Alerts on this phone" value={prefs.push} onValueChange={(push) => setPrefs({ ...prefs, push })} />
          </>
        ) : null}
      </Card>
      <Button onPress={save} loading={busy} size="lg">
        Save changes
      </Button>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { alignItems: 'center', gap: 8, paddingVertical: 4 },
  form: { gap: 14 },
  divider: { marginVertical: 6 },
});
