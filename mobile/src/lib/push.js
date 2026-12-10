// Push notifications (membership reminders, payment confirmations, announcements).
// Needs a development or store build: Expo Go cannot receive remote notifications on Android,
// so the module is only loaded when push can actually work.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { isRunningInExpoGo } from 'expo';
import api from '../api/client';
import { KEYS, storage } from './storage';

let notificationsModule = null;

const projectId = () => Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId || null;

export function pushSupported() {
  return Platform.OS !== 'web' && Device.isDevice && !isRunningInExpoGo() && Boolean(projectId());
}

async function loadNotifications() {
  if (notificationsModule) return notificationsModule;
  const N = await import('expo-notifications');
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync('default', { name: 'Library updates', importance: N.AndroidImportance.DEFAULT });
  }
  notificationsModule = N;
  return N;
}

/** Asks for permission and links this device to the signed-in account. Returns the token or null. */
export async function registerForPush() {
  if (!pushSupported()) return null;
  const N = await loadNotifications();
  let { status } = await N.getPermissionsAsync();
  if (status !== 'granted') ({ status } = await N.requestPermissionsAsync());
  if (status !== 'granted') return null;
  const { data: token } = await N.getExpoPushTokenAsync({ projectId: projectId() });
  await api.post('/auth/push-token', { token, platform: Platform.OS });
  await storage.set(KEYS.pushToken, token);
  return token;
}

/** Calls `onOpen(data)` when a notification is tapped, including the one that opened the app. */
export async function listenForNotificationTaps(onOpen) {
  if (!pushSupported()) return () => {};
  const N = await loadNotifications();
  const last = await N.getLastNotificationResponseAsync();
  if (last) {
    onOpen(last.notification.request.content.data || {});
    await N.clearLastNotificationResponseAsync();
  }
  const subscription = N.addNotificationResponseReceivedListener((response) => onOpen(response.notification.request.content.data || {}));
  return () => subscription.remove();
}

/** Calls `onReceive()` whenever a notification arrives while the app is open. */
export async function listenForNotifications(onReceive) {
  if (!pushSupported()) return () => {};
  const N = await loadNotifications();
  const subscription = N.addNotificationReceivedListener(() => onReceive());
  return () => subscription.remove();
}
