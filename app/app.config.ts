import type { ExpoConfig } from 'expo/config';

import brand from './brand.json';

/**
 * L'identificativo non si può più cambiare dopo la prima pubblicazione sugli store: va confermato
 * quando marchio e domini del nome sono verificati.
 */
const APP_ID = 'it.softboom.nodifeed';

const projectId = process.env.EAS_PROJECT_ID;

const config: ExpoConfig = {
  name: brand.name,
  slug: 'd-list',
  version: '0.1.0',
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
      backgroundColor: '#b8f5d0',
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
    ['expo-notifications', { icon: './assets/images/notification.png', color: '#0c0d0c', defaultChannel: 'decisions' }],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash.png',
        imageWidth: 120,
        backgroundColor: '#ffffff',
        dark: { image: './assets/images/splash-dark.png', backgroundColor: '#0c0d0c' },
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: projectId ? { eas: { projectId } } : {},
};

export default config;
