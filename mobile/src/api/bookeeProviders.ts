import * as AppleAuthentication from 'expo-apple-authentication';
import { AuthRequest, makeRedirectUri, ResponseType } from 'expo-auth-session';
import { maybeCompleteAuthSession } from 'expo-web-browser';
import { Platform } from 'react-native';
import { bookeePublic, type BookeeTokens } from './bookee';

if (Platform.OS === 'web') maybeCompleteAuthSession();

export type Provider = 'google' | 'apple';
const googleClient = Platform.select({
  ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  default: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
});

const googleRedirect = Platform.select({
  ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_REDIRECT_URI,
  android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_REDIRECT_URI,
  default: process.env.EXPO_PUBLIC_GOOGLE_WEB_REDIRECT_URI,
});

export const googleAvailable = Boolean(googleClient && (Platform.OS === 'web' || googleRedirect));

type Exchange = (BookeeTokens & { status: 'SIGNED_IN' }) | {
  status: 'ONBOARDING_REQUIRED' | 'LINK_REQUIRED'; oauthTicket: string; verifiedEmail: string | null;
};

export async function signInWithProvider(provider: Provider, rememberMe: boolean) {
  if (provider === 'google' && !googleAvailable || provider === 'apple' && !await AppleAuthentication.isAvailableAsync()) {
    throw new Error('PROVIDER_UNAVAILABLE');
  }
  const { challengeId, nonce } = await bookeePublic<{ challengeId: string; nonce: string }>('/auth/oauth/challenge', 'POST', { provider });
  let idToken: string | null | undefined;
  let name = '';
  if (provider === 'apple') {
    try {
      const credential = await AppleAuthentication.signInAsync({
        nonce, requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
      });
      idToken = credential.identityToken;
      name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'ERR_REQUEST_CANCELED') return null;
      throw error;
    }
  } else {
    const endpoint = { authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth' };
    const request = new AuthRequest({
      clientId: googleClient!, redirectUri: googleRedirect ?? makeRedirectUri(), scopes: ['openid', 'email', 'profile'],
      responseType: ResponseType.IdToken, usePKCE: false, extraParams: { nonce },
    });
    const result = await request.promptAsync(endpoint);
    if (result.type === 'cancel' || result.type === 'dismiss') return null;
    if (result.type === 'success') idToken = result.params.id_token;
  }
  if (!idToken) throw new Error('PROVIDER_UNAVAILABLE');
  const exchange = await bookeePublic<Exchange>('/auth/oauth/exchange', 'POST', { provider, challengeId, idToken, rememberMe });
  return { exchange, name };
}
