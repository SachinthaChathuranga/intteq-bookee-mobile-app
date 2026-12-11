import type { ConfigContext, ExpoConfig } from 'expo/config';
// Explicit .ts extension: Expo's config loader runs in Node and can't resolve extensionless TS imports.
import { APP_NAME, APP_SLUG } from './src/config/app.ts';

const googleIosScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_REDIRECT_URI?.split(":")[0];
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: APP_SLUG,
  userInterfaceStyle: 'automatic',
  scheme: googleIosScheme ? [APP_SLUG, googleIosScheme] : APP_SLUG,
  ios: { ...config.ios, usesAppleSignIn: true },
  plugins: [...(config.plugins ?? []), 'expo-web-browser', 'expo-apple-authentication', 'expo-notifications'],
});
