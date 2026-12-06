import { Stack } from 'expo-router';
import { headerTheme } from '../../theme';

export default function AdminStack() {
  return (
    <Stack screenOptions={headerTheme}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
      <Stack.Screen name="library/[id]" options={{ title: 'Library review' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="profile" options={{ title: 'Profile' }} />
      <Stack.Screen name="password" options={{ title: 'Change password' }} />
    </Stack>
  );
}
