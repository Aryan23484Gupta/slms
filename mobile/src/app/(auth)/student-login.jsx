import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme';
import { SelectedLibrary, useSelectedLibraryId } from '../../components/SelectedLibrary';
import { AppText, Banner, Button, Loading, PasswordField, Screen, TextField } from '../../components/ui';
import PrivacyLink from '../../components/PrivacyLink';

export default function StudentLogin() {
  const params = useLocalSearchParams();
  const { libraryId, checked } = useSelectedLibraryId(params.library);
  const { signIn } = useAuth();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!checked) return <Loading />;
  if (!libraryId) return <Redirect href="/find-library" />;

  const submit = async () => {
    const next = {};
    if (!form.identifier.trim()) next.identifier = 'Enter your registered email or mobile number';
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/student/login', { libraryId, identifier: form.identifier.trim(), password: form.password }, { skipAuthRedirect: true });
      await signIn(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      setMessage(getErrorMessage(err, 'Could not log in. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <SelectedLibrary libraryId={libraryId} />
      <View style={styles.form}>
        {message ? <Banner tone="danger" message={message} /> : null}
        <TextField
          label="Email or mobile number"
          value={form.identifier}
          onChangeText={(identifier) => setForm({ ...form, identifier })}
          error={errors.identifier}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
        />
        <PasswordField
          label="Password"
          value={form.password}
          onChangeText={(password) => setForm({ ...form, password })}
          error={errors.password}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Pressable onPress={() => router.push({ pathname: '/forgot-password', params: { role: 'student', library: libraryId } })} accessibilityRole="link" hitSlop={8} style={styles.forgot}>
          <AppText variant="small" weight="600" color={colors.primary}>
            Forgot password?
          </AppText>
        </Pressable>
        <Button onPress={submit} loading={busy} size="lg">
          Login
        </Button>
      </View>
      <Pressable onPress={() => router.replace({ pathname: '/student-signup', params: { library: libraryId } })} accessibilityRole="link" style={styles.switch}>
        <AppText variant="small" align="center">
          New to this library?{' '}
          <AppText variant="small" weight="600" color={colors.primary}>
            Join now
          </AppText>
        </AppText>
      </Pressable>
      <PrivacyLink />
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  forgot: { alignSelf: 'flex-end' },
  switch: { paddingVertical: 8 },
});
