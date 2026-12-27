import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// The sign-in token lives in the device keychain/keystore (SecureStore). The web build,
// used only for trying the app in a browser, falls back to localStorage.
const isWeb = Platform.OS === 'web';

async function get(key) {
  try {
    if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function set(key, value) {
  try {
    if (isWeb) globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    /* storage is best effort */
  }
}

async function remove(key) {
  try {
    if (isWeb) globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    /* ignore */
  }
}

export const storage = {
  get,
  set,
  remove,
  async getJSON(key) {
    const raw = await get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  setJSON: (key, value) => set(key, JSON.stringify(value)),
};

export const KEYS = {
  token: 'slms_token',
  profile: 'slms_profile',
  lastLocation: 'slms_last_location',
  lastLibrary: 'slms_last_library',
  qrPayload: 'slms_qr_payload',
  pushToken: 'slms_push_token',
  downloadFolder: 'slms_download_folder',
};
