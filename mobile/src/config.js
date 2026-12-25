import Constants from 'expo-constants';
import { Platform } from 'react-native';

const DEV_API_PORT = 5000;

/**
 * Where the API lives. Set EXPO_PUBLIC_API_URL for real builds (for example
 * https://library.example.com/api). In development, the app talks to the API on the same
 * computer that runs `npx expo start`, so a phone on the same Wi-Fi works without setup.
 */
function developmentApiUrl() {
  if (Platform.OS === 'web') return `http://localhost:${DEV_API_PORT}/api`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host) return `http://${host}:${DEV_API_PORT}/api`;
  return Platform.OS === 'android' ? `http://10.0.2.2:${DEV_API_PORT}/api` : `http://localhost:${DEV_API_PORT}/api`;
}

const trimSlash = (value) => String(value || '').replace(/\/+$/, '');

export const API_URL = trimSlash(process.env.EXPO_PUBLIC_API_URL || developmentApiUrl());
export const API_ORIGIN = /^https?:\/\//i.test(API_URL) ? API_URL.replace(/^(https?:\/\/[^/]+).*$/i, '$1') : '';

// The web dashboard (for setup tasks that stay on the web). Defaults to the API's own origin,
// which is right when the API also serves the web app (single-service deployment).
export const WEB_URL = trimSlash(process.env.EXPO_PUBLIC_WEB_URL || (API_URL.endsWith('/api') ? API_ORIGIN : ''));

// Public privacy policy page (Google Play requires it to be reachable from the app).
export const PRIVACY_URL = `${WEB_URL || 'https://slms-76626.vercel.app'}/privacy`;

export const APP_NAME = process.env.EXPO_PUBLIC_APP_NAME || Constants.expoConfig?.name || 'Smart Library';
export const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL || '';
export const SUPPORT_PHONE = process.env.EXPO_PUBLIC_SUPPORT_PHONE || '';
