import type { ConfigContext, ExpoConfig } from 'expo/config';

import brand from './brand.json';

/**
 * Dopo la prima pubblicazione sugli store gli identificativi non si possono più cambiare. Quello di Android
 * non contiene il nome dell'app, così resta giusto anche se il nome cambia.
 */
const IOS_ID = 'it.softboom.nodifeed';
const ANDROID_ID = 'com.softboom.decisioni';

// In app.json scrive eas-cli: l'id del progetto Expo e l'account che lo possiede
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: brand.name,
  slug: 'nodifeed',
  // Va aumentata quando cambia il codice nativo: gli aggiornamenti via Expo arrivano solo a chi ha
  // installato la stessa versione
  version: '1.0.0',
  runtimeVersion: { policy: 'appVersion' },
  updates: { url: `https://u.expo.dev/${config.extra?.eas?.projectId}` },
  scheme: 'dlist',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/images/icon.png',
  ios: {
    bundleIdentifier: IOS_ID,
    // Le tre versioni che iOS sceglie in base all'aspetto della Home. Si rigenerano con `npm run icons`
    icon: {
      light: './assets/images/icon.png',
      dark: './assets/images/icon-dark.png',
      tinted: './assets/images/icon-tinted.png',
    },
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    infoPlist: { CFBundleDevelopmentRegion: 'it' },
  },
  android: {
    package: ANDROID_ID,
    // Il file di Firebase serve per le notifiche push e non va nel repository
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    adaptiveIcon: {
      backgroundColor: '#6d90c6',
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
    ['expo-notifications', { icon: './assets/images/notification.png', color: '#6d90c6', defaultChannel: 'decisions' }],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash.png',
        imageWidth: 120,
        backgroundColor: '#6d90c6',
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
});
