import type { ConfigContext, ExpoConfig } from 'expo/config';
// Explicit .ts extension: Expo's config loader runs in Node and can't resolve extensionless TS imports.
import { APP_NAME, APP_SLUG } from './src/config/app.ts';

const rawGoogleScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_REDIRECT_URI?.split(':')[0]?.trim();
const googleIosScheme = rawGoogleScheme && /^[a-z][a-z0-9+.-]*$/i.test(rawGoogleScheme) && !/^https?$/i.test(rawGoogleScheme)
  ? rawGoogleScheme
  : undefined;
const iosBundleId = process.env.EXPO_PUBLIC_IOS_BUNDLE_ID?.trim();
const androidPackage = process.env.EXPO_PUBLIC_ANDROID_PACKAGE?.trim();
const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: APP_SLUG,
  userInterfaceStyle: 'automatic',
  scheme: googleIosScheme ? [APP_SLUG, googleIosScheme] : APP_SLUG,
  ios: {
    ...config.ios,
    ...(iosBundleId ? { bundleIdentifier: iosBundleId } : {}),
    usesAppleSignIn: true,
  },
  android: {
    ...config.android,
    ...(androidPackage ? { package: androidPackage } : {}),
  },
  extra: {
    ...config.extra,
    ...(easProjectId ? { eas: { ...(config.extra?.eas ?? {}), projectId: easProjectId } } : {}),
  },
  plugins: [...(config.plugins ?? []), 'expo-web-browser', 'expo-apple-authentication', 'expo-notifications'],
});
