import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, homeFor, useAuth } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { ConfirmProvider } from '../context/ConfirmContext';
import { PushManager } from '../components/PushManager';
import { headerTheme, isDark } from '../theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => {});
  }, [loading]);

  // Keep the splash screen up while the saved session is restored.
  if (loading) return null;

  const role = user?.role;
  const signedOut = !user;
  return (
    <>
      <Stack screenOptions={{ ...headerTheme, headerShown: false }}>
        <Stack.Protected guard={signedOut} redirectTo={homeFor(role)}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)/find-library" options={{ headerShown: true, title: 'Find your library' }} />
          <Stack.Screen name="(auth)/library/[id]" options={{ headerShown: true, title: 'Library' }} />
          <Stack.Screen name="(auth)/student-login" options={{ headerShown: true, title: 'Student sign in' }} />
          <Stack.Screen name="(auth)/student-signup" options={{ headerShown: true, title: 'Join library' }} />
          <Stack.Screen name="(auth)/librarian-login" options={{ headerShown: true, title: 'Librarian sign in' }} />
          <Stack.Screen name="(auth)/librarian-signup" options={{ headerShown: true, title: 'Register your library' }} />
          <Stack.Screen name="(auth)/admin-login" options={{ headerShown: true, title: 'Admin sign in' }} />
          <Stack.Screen name="(auth)/forgot-password" options={{ headerShown: true, title: 'Reset password' }} />
          <Stack.Screen name="(auth)/reset-password" options={{ headerShown: true, title: 'New password' }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'student'} redirectTo="/">
          <Stack.Screen name="student" />
        </Stack.Protected>
        <Stack.Protected guard={role === 'librarian'} redirectTo="/">
          <Stack.Screen name="librarian" />
        </Stack.Protected>
        <Stack.Protected guard={role === 'admin'} redirectTo="/">
          <Stack.Screen name="admin" />
        </Stack.Protected>
      </Stack>
      <PushManager />
    </>
  );
}

export default function RootLayout() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AuthProvider>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <RootNavigator />
        </AuthProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
