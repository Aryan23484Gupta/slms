import { Stack } from 'expo-router';
import { headerTheme } from '../../theme';
import { NavDrawerProvider } from '../../components/NavDrawer';
import { OfflineScanSync } from '../../components/OfflineScanSync';

export default function LibrarianStack() {
  return (
    <NavDrawerProvider role="librarian">
      {/* Sends QR scans saved while offline once the internet is back. */}
      <OfflineScanSync />
      <Stack screenOptions={headerTheme}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
        <Stack.Screen name="student/[id]" options={{ title: 'Student' }} />
        <Stack.Screen name="payments" options={{ title: 'Payments' }} />
        <Stack.Screen name="revenue/index" options={{ title: 'Total revenue' }} />
        <Stack.Screen name="revenue/[id]" options={{ title: 'Student payments' }} />
        <Stack.Screen name="expenses" options={{ title: 'Expenses & profit' }} />
        <Stack.Screen name="add-student" options={{ title: 'Add student' }} />
        <Stack.Screen name="verification" options={{ title: 'Payment verification' }} />
        <Stack.Screen name="requests" options={{ title: 'Membership requests' }} />
        <Stack.Screen name="settings" options={{ title: 'Library settings' }} />
        <Stack.Screen name="seats" options={{ title: 'Seats' }} />
        <Stack.Screen name="shifts" options={{ title: 'Shift management' }} />
        <Stack.Screen name="lockers" options={{ title: 'Lockers' }} />
        <Stack.Screen name="memberships" options={{ title: 'Memberships' }} />
        <Stack.Screen name="reports" options={{ title: 'Reports' }} />
        <Stack.Screen name="announcements" options={{ title: 'Announcements' }} />
        <Stack.Screen name="referrals" options={{ title: 'Refer & earn' }} />
        <Stack.Screen name="hours" options={{ title: 'Hours & holidays' }} />
        <Stack.Screen name="rules" options={{ title: 'Seating & entry' }} />
        <Stack.Screen name="facilities" options={{ title: 'Facilities & rules' }} />
        <Stack.Screen name="activity" options={{ title: 'Activity log' }} />
        <Stack.Screen name="id-card/[id]" options={{ title: 'ID card' }} />
        <Stack.Screen name="verify/index" options={{ title: 'Verify ID card' }} />
        <Stack.Screen name="verify/[token]" options={{ title: 'Card verification' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
        <Stack.Screen name="password" options={{ title: 'Change password' }} />
      </Stack>
    </NavDrawerProvider>
  );
}
