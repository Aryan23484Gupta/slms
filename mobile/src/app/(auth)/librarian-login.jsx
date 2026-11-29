import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme';
import { WEB_URL } from '../../config';
import { ScanLineIcon } from '../../components/icons';
import { AppText, Banner, Button, PasswordField, Screen, TextField } from '../../components/ui';

export default function LibrarianLogin() {
  const { signIn } = useAuth();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const next = {};
    if (!form.identifier.trim()) next.identifier = 'Enter your email or mobile number';
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/librarian/login', { identifier: form.identifier.trim(), password: form.password }, { skipAuthRedirect: true });
      await signIn(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      setMessage(getErrorMessage(err, 'Could not sign in. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <View style={styles.intro}>
        <View style={styles.icon}>
          <ScanLineIcon color={colors.primary} size={22} />
        </View>
        <AppText variant="small" style={styles.flex}>
          Sign in with the account you used to register your library.
        </AppText>
      </View>
      {message ? <Banner tone="danger" message={message} /> : null}
      <View style={styles.form}>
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
        <Pressable onPress={() => router.push({ pathname: '/forgot-password', params: { role: 'librarian' } })} accessibilityRole="link" hitSlop={8} style={styles.forgot}>
          <AppText variant="small" weight="600" color={colors.primary}>
            Forgot password?
          </AppText>
        </Pressable>
        <Button onPress={submit} loading={busy} size="lg">
          Sign in
        </Button>
      </View>
      {WEB_URL ? (
        <Pressable onPress={() => Linking.openURL(`${WEB_URL}/librarian/signup`)} accessibilityRole="link" style={styles.register}>
          <AppText variant="small" align="center">
            New library?{' '}
            <AppText variant="small" weight="600" color={colors.primary}>
              Register it on the web
            </AppText>
          </AppText>
        </Pressable>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 14 },
  forgot: { alignSelf: 'flex-end' },
  register: { paddingVertical: 8 },
});
