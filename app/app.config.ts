import type { ConfigContext, ExpoConfig } from 'expo/config';

import brand from './brand.json';

/**
 * L'identificativo non si può più cambiare dopo la prima pubblicazione sugli store: va confermato
 * quando marchio e domini del nome sono verificati.
 */
const APP_ID = 'it.softboom.nodifeed';

// In app.json scrive eas-cli: l'id del progetto Expo e l'account che lo possiede
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: brand.name,
  slug: 'nodifeed',
  // Va aumentata quando cambia il codice nativo: gli aggiornamenti via Expo arrivano solo a chi ha
  // installato la stessa versione
  version: '0.1.1',
  runtimeVersion: { policy: 'appVersion' },
  updates: { url: `https://u.expo.dev/${config.extra?.eas?.projectId}` },
  scheme: 'dlist',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/images/icon.png',
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    infoPlist: { CFBundleDevelopmentRegion: 'it' },
  },
  android: {
    package: APP_ID,
    // Il file di Firebase serve per le notifiche push e non va nel repository
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    adaptiveIcon: {
      backgroundColor: '#c6d1e4',
      foregroundImage: './assets/images/android-foreground.png',
      monochromeImage: './assets/images/android-monochrome.png',
    },
    // Lo storico delle decisioni non finisce nei backup di Google
    allowBackup: false,
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
  },
  web: { output: 'single', favicon: './assets/images/favicon.png' },
  plugins: [
    'expo-router',
    'expo-font',
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: false }],
    ['expo-notifications', { icon: './assets/images/notification.png', color: '#17171c', defaultChannel: 'decisions' }],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash.png',
        imageWidth: 120,
        backgroundColor: '#c6d1e4',
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
});
