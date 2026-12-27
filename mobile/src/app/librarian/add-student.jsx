import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { colors } from '../../theme';
import { dayInputToKey, formatDayInput, joiningDateProblem, keyToDayInput } from '../../lib/dayInput';
import { todayKey } from '../../lib/format';
import { idNumberProblem, isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../lib/validation';
import { IdFields } from '../../components/IdFields';
import { AppText, Banner, Button, Card, PasswordField, Screen, TextField } from '../../components/ui';

const blank = () => ({ name: '', mobile: '', email: '', joiningDate: keyToDayInput(todayKey()), idType: '', studentId: '', college: '', password: '', referralCode: '' });

const RULES = {
  name: required('Full name'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  joiningDate: (v) => joiningDateProblem(v, todayKey()),
  studentId: (v, all) => idNumberProblem(all.idType, v),
  password: (v) => (v ? passwordProblem(v) : ''),
};

/**
 * Register a student at the desk. A temporary password is generated when none is typed; the
 * membership (shift, seat and months) is assigned afterwards from the student's page.
 */
export default function AddStudent() {
  const toast = useToast();
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const next = runChecks(RULES, form);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        mobile: normalizeMobile(form.mobile),
        email: form.email.trim().toLowerCase(),
        joiningDate: dayInputToKey(form.joiningDate),
        ...(form.idType ? { idType: form.idType } : {}),
        ...(form.studentId.trim() ? { studentId: form.studentId.trim() } : {}),
        ...(form.college.trim() ? { college: form.college.trim() } : {}),
        ...(form.password ? { password: form.password } : {}),
        ...(form.referralCode.trim() ? { referralCode: form.referralCode.trim() } : {}),
      };
      const { data } = await api.post('/students', body);
      toast.success(data.message || 'Student registered');
      setResult(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const s = result.student;
    return (
      <Screen>
        <Card title="Student registered">
          <AppText variant="body">
            {s.name} is member no. {s.memberNo}.
          </AppText>
          {result.tempPassword ? (
            <View style={styles.password}>
              <AppText variant="small" color={colors.warningText}>
                Temporary password (shown once)
              </AppText>
              <AppText variant="heading" selectable>
                {result.tempPassword}
              </AppText>
              <AppText variant="tiny">Share it privately. The student signs in with their email or mobile and can change it in their profile.</AppText>
              <Button size="sm" variant="secondary" onPress={() => Share.share({ message: `Your library login: ${s.email || s.mobile}\nTemporary password: ${result.tempPassword}` })}>
                Share login details
              </Button>
            </View>
          ) : null}
        </Card>
        <Banner tone="info" message="Next, assign a membership: pick the shift, seat and number of months on the student's page." />
        <Button size="lg" onPress={() => router.replace(`/librarian/student/${s._id}`)}>
          Open student & assign membership
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setResult(null);
            setForm(blank());
            setErrors({});
          }}
        >
          Add another student
        </Button>
      </Screen>
    );
  }

  return (
    <Screen keyboard>
      <Card>
        <View style={styles.form}>
          <TextField label="Full name" required value={form.name} onChangeText={set('name')} error={errors.name} autoCapitalize="words" />
          <TextField label="Mobile number" required value={form.mobile} onChangeText={set('mobile')} error={errors.mobile} keyboardType="phone-pad" maxLength={14} />
          <TextField label="Email" required value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <TextField label="Joining date" value={form.joiningDate} onChangeText={(v) => set('joiningDate')(formatDayInput(v))} error={errors.joiningDate} keyboardType="number-pad" placeholder="DD/MM/YYYY" maxLength={10} hint="Change it if the student joined earlier" />
          <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
          <TextField label="College / university (optional)" value={form.college} onChangeText={set('college')} error={errors.college} maxLength={150} />
          <PasswordField label="Password (optional)" value={form.password} onChangeText={set('password')} error={errors.password} hint="Leave empty to generate a temporary password" autoComplete="new-password" />
          <TextField label="Referral code (optional)" value={form.referralCode} onChangeText={(v) => set('referralCode')(v.toUpperCase())} error={errors.referralCode} autoCapitalize="characters" autoCorrect={false} maxLength={20} hint="Code of the student who brought them, if Refer & earn is on" />
        </View>
      </Card>
      <Button size="lg" onPress={submit} loading={busy}>
        Register student
      </Button>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  password: { gap: 6, marginTop: 12, padding: 12, borderRadius: 10, backgroundColor: colors.warningSoft },
});
