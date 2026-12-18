import { Stack } from 'expo-router';
import { headerTheme } from '../../theme';
import { NavDrawerProvider } from '../../components/NavDrawer';

export default function AdminStack() {
  return (
    <NavDrawerProvider role="admin">
      <Stack screenOptions={headerTheme}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
        <Stack.Screen name="library/[id]" options={{ title: 'Library review' }} />
        <Stack.Screen name="ads" options={{ title: 'Ads' }} />
        <Stack.Screen name="librarians/index" options={{ title: 'Librarians' }} />
        <Stack.Screen name="librarians/[id]" options={{ title: 'Librarian' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
        <Stack.Screen name="password" options={{ title: 'Change password' }} />
      </Stack>
    </NavDrawerProvider>
  );
}
