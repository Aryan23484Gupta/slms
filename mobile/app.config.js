
// Expo app configuration
const env = process.env;

const APP_NAME = env.APP_NAME || 'Smart Library';
const BRAND = '#2563EB';

const isProduction = env.APP_ENV === 'production';
const isLocalApk = env.EAS_BUILD_PROFILE === 'local-apk';

if (isProduction || isLocalApk) {
  const apiUrl = env.EXPO_PUBLIC_API_URL?.trim();
  if (!apiUrl) {
    throw new Error(isProduction
      ? 'Set EXPO_PUBLIC_API_URL to the deployed API URL before building a production app.'
      : 'Set EXPO_PUBLIC_API_URL to your computer LAN address before building a local APK.');
  }
  let parsedApiUrl;
  try {
    parsedApiUrl = new URL(apiUrl);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be a valid URL ending in /api.');
  }
  if (isProduction && (parsedApiUrl.protocol !== 'https:' || ['localhost', '127.0.0.1', '10.0.2.2'].includes(parsedApiUrl.hostname))) {
    throw new Error('Production apps need a reachable public HTTPS API URL; localhost and emulator addresses only work during development.');
  }
  if (isLocalApk && ['localhost', '127.0.0.1', '10.0.2.2'].includes(parsedApiUrl.hostname)) {
    throw new Error('The local APK must use your computer LAN IP, not localhost or an emulator address.');
  }
}

module.exports = () => ({
  name: APP_NAME,
  slug: env.EXPO_SLUG || 'smart-library',
  scheme: 'smartlibrary',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',

  // Over-the-air updates (EAS Update). JS-only changes ship without a new APK;
  // bump `version` whenever native code/plugins change so old APKs don't get incompatible bundles.
  runtimeVersion: { policy: 'appVersion' },
  updates: {
    url: 'https://u.expo.dev/' + (env.EAS_PROJECT_ID || '1358252b-f0b3-4f08-a7b6-04b4f513965a'),
    fallbackToCacheTimeout: 0,
  },

  ios: {
    supportsTablet: true,
    bundleIdentifier: env.IOS_BUNDLE_ID || 'com.example.smartlibrary',
    infoPlist:
      env.APP_ENV === 'production'
        ? {}
        : {
            NSAppTransportSecurity: {
              NSAllowsLocalNetworking: true,
            },
          },
  },

  android: {
    package: env.ANDROID_PACKAGE || 'com.example.smartlibrary',
    adaptiveIcon: {
      backgroundColor: BRAND,
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    usesCleartextTraffic: env.APP_ENV !== 'production',
    blockedPermissions: [
      'android.permission.WRITE_SETTINGS',
      'android.permission.RECORD_AUDIO',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      ...(env.APP_ENV === 'production'
        ? ['android.permission.SYSTEM_ALERT_WINDOW']
        : []),
    ],
    ...(env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: env.GOOGLE_SERVICES_JSON }
      : {}),
  },

  web: {
    favicon: './assets/favicon.png',
    bundler: 'metro',
    output: 'single',
  },

  plugins: [
    'expo-router',
    'expo-secure-store',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 160,
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission:
          'Allow $(PRODUCT_NAME) to use the camera to scan student entry QR codes and membership ID cards.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'Allow $(PRODUCT_NAME) to choose a profile photo, library logo or UPI payment screenshot.',
        cameraPermission:
          'Allow $(PRODUCT_NAME) to take a profile photo or a photo of a payment receipt.',
        microphonePermission: false,
      },
    ],
    ['expo-notifications', { color: BRAND }],
    // Google AdMob. The App ID is fixed inside the APK; until ADMOB_ANDROID_APP_ID / ADMOB_IOS_APP_ID are
    // set, Google's sample App ID is used (test ads only). Ad unit IDs come from the admin panel at runtime.
    [
      'react-native-google-mobile-ads',
      {
        androidAppId: env.ADMOB_ANDROID_APP_ID || 'ca-app-pub-3940256099942544~3347511713',
        iosAppId: env.ADMOB_IOS_APP_ID || 'ca-app-pub-3940256099942544~1458002511',
      },
    ],
    // Smaller APK: 64-bit ARM only (every Android phone from about 2019 on), R8 minify + resource shrinking.
    [
      'expo-build-properties',
      {
        android: {
          buildArchs: ['arm64-v8a'],
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          enablePngCrunchInReleaseBuilds: true,
        },
      },
    ],
  ],

  extra: {
    eas: {
      projectId:
        env.EAS_PROJECT_ID ||
        '1358252b-f0b3-4f08-a7b6-04b4f513965a',
    },
  },
});
