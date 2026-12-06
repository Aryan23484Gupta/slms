import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { isEmail } from '../../lib/validation';
import { MailIcon } from '../../components/icons';
import { AppText, Banner, Button, EmptyState, Screen, TextField } from '../../components/ui';

export default function ForgotPassword() {
  const { role = 'student', library } = useLocalSearchParams();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!isEmail(email)) {
      setError('Enter the email address you registered with');
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { role, email: email.trim(), ...(role === 'student' ? { libraryId: library } : {}) }, { skipAuthRedirect: true });
      setSent(data.message);
    } catch (err) {
      setError(getFieldErrors(err).email || '');
      setMessage(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen>
        <EmptyState
          icon={MailIcon}
          title="Check your email"
          message={`${sent} Tap the link in the email on this phone, or copy it and choose "I have the link".`}
          action={
            <View style={styles.form}>
              <Button onPress={() => router.replace('/reset-password')}>I have the link</Button>
              <Button variant="secondary" onPress={() => router.back()}>
                Back to sign in
              </Button>
            </View>
          }
        />
      </Screen>
    );
  }

  return (
    <Screen keyboard>
      <AppText>Enter the email address on your {role === 'librarian' ? 'librarian' : role === 'admin' ? 'admin' : 'student'} account. We'll send you a link to set a new password.</AppText>
      {role === 'student' && !library ? <Banner tone="warning" message="Choose your library first, then open Forgot password from its sign-in screen." /> : null}
      {message ? <Banner tone="danger" message={message} /> : null}
      <View style={styles.form}>
        <TextField label="Email" value={email} onChangeText={setEmail} error={error} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" returnKeyType="send" onSubmitEditing={submit} />
        <Button onPress={submit} loading={busy} size="lg" disabled={role === 'student' && !library}>
          Send reset link
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
});
