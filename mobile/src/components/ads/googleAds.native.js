import { NativeModules, TurboModuleRegistry } from 'react-native';

/*
 * Loads react-native-google-mobile-ads only when its native code is inside this APK. Older APKs, Expo Go
 * and an over-the-air update that reaches an APK built before AdMob was added all lack it; there the
 * app keeps working and only sponsor (local) ads show.
 */
let mod;
let initialized = false;

export function googleAds() {
  if (mod !== undefined) return mod;
  mod = null;
  try {
    const native = TurboModuleRegistry?.get?.('RNGoogleMobileAdsModule') || NativeModules?.RNGoogleMobileAdsModule;
    if (!native) return mod;
    // eslint-disable-next-line global-require
    mod = require('react-native-google-mobile-ads');
    if (!initialized) {
      initialized = true;
      mod
        .default()
        .initialize()
        .catch(() => {});
    }
  } catch {
    mod = null;
  }
  return mod;
}
