import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { usePublicConfig } from '../../hooks/useFetch';
import { idNumberProblem, isEmail, isMobile, normalizeMobile, required, runChecks } from '../../lib/validation';
import { pushSupported } from '../../lib/push';
import { WEB_URL } from '../../config';
import { useConfirm } from '../../context/ConfirmContext';
import { colors } from '../../theme';
import { IdFields } from '../IdFields';
import { ImageUploadSheet } from '../ImageUploadSheet';
import { AppText, Avatar, Button, Card, Divider, PasswordField, Screen, TextField, Toggle } from '../ui';

const RULES = {
  name: required('Name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  studentId: (v, all) => idNumberProblem(all.idType, v),
};

export function ProfileScreen() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const config = usePublicConfig();
  const student = user?.role === 'student';
  const librarian = user?.role === 'librarian';
  const [form, setForm] = useState({ name: user?.name || '', email: user?.email || '', mobile: user?.mobile || '', college: user?.college || '', idType: user?.idType || '', studentId: user?.studentId || '' });
  const [prefs, setPrefs] = useState({ email: user?.notificationPrefs?.email !== false, sms: user?.notificationPrefs?.sms !== false, push: user?.notificationPrefs?.push !== false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const body = { name: form.name.trim(), email: form.email.trim(), mobile: normalizeMobile(form.mobile), notificationPrefs: prefs };
      if (student) Object.assign(body, { college: form.college.trim(), idType: form.idType, studentId: form.studentId.trim() });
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


  const showPush = Boolean(config?.integrations?.push) && pushSupported();

  return (
    <Screen keyboard>
      {/* Librarians represent their library: only the library logo is uploaded (Library settings). */}
      {!librarian ? (
        <>
          <Pressable onPress={() => setPhotoOpen(true)} accessibilityRole="button" accessibilityLabel={user?.avatar ? 'Change profile photo' : 'Add a profile photo'} style={styles.photo}>
            <Avatar uri={user?.avatar} name={user?.name} size={72} />
            <AppText variant="small" weight="600" color={colors.primary}>
              {user?.avatar ? 'Change photo' : 'Add photo'}
            </AppText>
          </Pressable>
          <ImageUploadSheet
            visible={photoOpen}
            onClose={() => setPhotoOpen(false)}
            title="Profile photo"
            uploadUrl="/auth/me/avatar"
            removeUrl="/auth/me/avatar"
            field="avatar"
            currentUri={user?.avatar}
            name={user?.name}
            onDone={(data) => updateUser({ avatar: data?.user?.avatar || null })}
          />
        </>
      ) : null}
      <Card>
        <View style={styles.form}>
          <TextField label="Name" value={form.name} onChangeText={set('name')} error={errors.name} autoComplete="name" />
          <TextField label="Email" value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <TextField label="Mobile number" value={form.mobile} onChangeText={set('mobile')} error={errors.mobile} keyboardType="phone-pad" maxLength={14} />
          {student ? (
            <>
              <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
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
      <DeleteAccountCard />
    </Screen>
  );
}

/** Delete my account (Google Play requirement). A library owner's request goes to the admin. */
function DeleteAccountCard() {
  const { user, signOut, updateUser } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user || user.role === 'admin') return null;
  const librarian = user.role === 'librarian';
  const requested = Boolean(user.deletionRequestedAt);
  const ready = Boolean(password) && typed.trim().toUpperCase() === 'DELETE';

  const submit = async () => {
    const ok = await confirm({
      title: 'Delete your account?',
      message: librarian ? 'If you own the library, this also closes the library. We will contact you first.' : 'This cannot be undone. Your profile is erased and your memberships end.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/me/delete', { password, confirm: 'DELETE' });
      toast.success(data.message);
      if (data.data?.status === 'requested') {
        updateUser({ deletionRequestedAt: new Date().toISOString() });
        setOpen(false);
      } else {
        await signOut();
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  const learnMore = WEB_URL ? (
    <AppText variant="small" weight="600" color={colors.primary} onPress={() => Linking.openURL(`${WEB_URL}/delete-account`)}>
      What is deleted and what is kept
    </AppText>
  ) : null;

  return (
    <Card title="Delete account">
      <View style={styles.form}>
        <AppText variant="small" color={colors.muted}>
          {librarian
            ? 'If you own the library, deleting your account also closes the library. We process the request within 30 days.'
            : 'Your name, email, mobile, photo and profile are erased, your memberships end and you are signed out. Receipts and attendance stay with the library without your name.'}
        </AppText>
        {learnMore}
        {requested ? (
          <AppText variant="small" weight="600" color={colors.dangerText}>
            Your deletion request has been sent. We will contact you before the library is closed.
          </AppText>
        ) : !open ? (
          <Button variant="danger-outline" onPress={() => setOpen(true)}>
            Delete my account
          </Button>
        ) : (
          <>
            <PasswordField label="Your password" value={password} onChangeText={setPassword} />
            <TextField label="Type DELETE to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
            <Button variant="danger" onPress={submit} loading={busy} disabled={!ready}>
              Delete permanently
            </Button>
            <Button variant="secondary" onPress={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
          </>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  photo: { alignItems: 'center', gap: 8, paddingVertical: 4 },
  form: { gap: 14 },
  divider: { marginVertical: 6 },
});
