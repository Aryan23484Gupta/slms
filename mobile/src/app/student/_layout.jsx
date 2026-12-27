import { Stack } from 'expo-router';
import { headerTheme } from '../../theme';
import { NavDrawerProvider } from '../../components/NavDrawer';

export default function StudentStack() {
  return (
    <NavDrawerProvider role="student">
      <Stack screenOptions={headerTheme}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
        <Stack.Screen name="streak" options={{ title: 'My study streak' }} />
        <Stack.Screen name="leaderboard" options={{ title: 'Top 10' }} />
        <Stack.Screen name="payments" options={{ title: 'Payments' }} />
        <Stack.Screen name="document" options={{ title: 'Document' }} />
        <Stack.Screen name="id-card" options={{ title: 'ID card' }} />
        <Stack.Screen name="history" options={{ title: 'Membership history' }} />
        <Stack.Screen name="seat" options={{ title: 'My seat' }} />
        <Stack.Screen name="locker" options={{ title: 'Locker' }} />
        <Stack.Screen name="referrals" options={{ title: 'Refer & earn' }} />
        <Stack.Screen name="library" options={{ title: 'My library' }} />
        <Stack.Screen name="announcements" options={{ title: 'Announcements' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
        <Stack.Screen name="password" options={{ title: 'Change password' }} />
      </Stack>
    </NavDrawerProvider>
  );
}
