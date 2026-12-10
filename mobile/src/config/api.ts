import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

// Kept separate from app.ts: app.config.ts imports app.ts in Node, where react-native can't load.
function getMetroHost(): string | null {
  try {
    const sourceCode =
      TurboModuleRegistry.get<{ getConstants(): { scriptURL?: string } }>('SourceCode') ??
      NativeModules.SourceCode;
    const scriptURL: string | undefined =
      sourceCode?.getConstants?.()?.scriptURL ?? sourceCode?.scriptURL;
    if (scriptURL) {
      const match = scriptURL.match(/^https?:\/\/([^/:]+)(?::\d+)?\//);
      if (match?.[1]) return match[1];
    }
  } catch {
    // ignore
  }
  return null;
}

function resolveApiUrl(): string {
  // In dev, derive the host IP from the active Metro bundler so both physical devices
  // and simulators reach the machine's current LAN IP even if .env has a stale IP.
  if (__DEV__) {
    const metroHost = getMetroHost();
    if (metroHost) {
      const host =
        Platform.OS === 'android' && (metroHost === 'localhost' || metroHost === '127.0.0.1')
          ? '10.0.2.2'
          : metroHost;
      return `http://${host}:4000`;
    }
  }
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }
  const fallbackHost = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
  return `http://${fallbackHost}:4000`;
}

// Not a secret. Automatically uses the Metro bundler's LAN IP in dev, or EXPO_PUBLIC_API_URL.
export const API_URL = resolveApiUrl();
const nestHost = (__DEV__ && getMetroHost()) || (Platform.OS === 'android' ? '10.0.2.2' : 'localhost');
const emulatorHost = Platform.OS === 'android' && ['localhost', '127.0.0.1'].includes(nestHost) ? '10.0.2.2' : nestHost;
export const BOOKEE_API_URL = (process.env.EXPO_PUBLIC_BOOKEE_API_URL || (__DEV__ ? `http://${emulatorHost}:3000/api/v1` : '')).replace(/\/$/, '');
