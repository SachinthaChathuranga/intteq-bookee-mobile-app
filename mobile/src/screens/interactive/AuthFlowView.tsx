import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as AppleAuthentication from 'expo-apple-authentication';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type Ref } from 'react';
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { appConfig } from '../../config/app';
import { BOOKEE_API_URL } from '../../config/api';
import { googleAvailable, signInWithProvider } from '../../api/bookeeProviders';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import { authFailure, cancelBookeeVerification, completeBookeePasswordReset, enterBookee, linkBookeeProvider,
  requestBookeePasswordReset, resendBookeeSignupOtp, signInWithBookee, startBookeeSignup,
  useBookeeAuthFlow, verifyBookeeSignup } from '../../store/bookeeAuth';
import { SUPPORTED_LANGUAGES, useT, type TranslationKey } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useMockAppStore, type AppRole, type SignupAccountRole } from '../../store/mockAppStore';
import { DEMO_ACCOUNT_PASSWORD, DEMO_PASSWORD_MAX_LENGTH, DEMO_PASSWORD_MIN_LENGTH } from '../../store/demoAuthStorage';
import { demoProviderIdentities, type DemoProvider, type DemoProviderIdentity } from '../../store/demoIdentityProviders';
import { useSettingsStore } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { AppImage, AUTH_HERO_IMAGE, BottomSheet, Button, Card, IconButton, Input, LocationMapPicker, SegmentedControl, TextButton, radius, spacing, useToast } from '../../ui';
import { fetchCurrentGpsLocation, type GeoLocation } from '../../utils/location';
import { normalizeSlMobile } from '../../utils/phone';
import { DEMO_PROFILE_CODE, normalizeProfileContact } from '../../utils/profileContact';
import { AuthBrandMark, SplashScreen } from '../SplashScreen';
import { SalonLocationFields, useSalonLocations } from './SalonLocationFields';

type AuthPage = 'signIn' | 'roles' | 'details' | 'link' | 'reset';
type IconName = keyof typeof Ionicons.glyphMap;
const allowDemoMode = __DEV__ || process.env.EXPO_PUBLIC_ENABLE_DEMO === 'true';

const SIGNUP_ROLES = [
  { role: 'CUSTOMER', icon: 'person-outline', title: 'ui.auth.customerRole', description: 'ui.auth.customerRoleDescription' },
  { role: 'OWNER', icon: 'storefront-outline', title: 'ui.auth.roleOwnerTitle', description: 'ui.auth.ownerRoleDescription' },
] as const;

const DEMO_ROLES: { role: AppRole; label: TranslationKey; icon: IconName }[] = [
  { role: 'customer', label: 'ui.role.customer', icon: 'person-outline' },
  { role: 'owner', label: 'ui.role.owner', icon: 'storefront-outline' },
  { role: 'barber', label: 'ui.role.barber', icon: 'cut-outline' },
  { role: 'receptionist', label: 'ui.role.receptionist', icon: 'desktop-outline' },
  { role: 'manager', label: 'ui.role.manager', icon: 'briefcase-outline' },
  { role: 'superAdmin', label: 'ui.role.superAdmin', icon: 'shield-checkmark-outline' },
];

const DEMO_PROVIDER_BUTTONS = [
  { id: 'google', icon: 'logo-google', label: 'ui.auth.google' },
  { id: 'apple', icon: 'logo-apple', label: 'ui.auth.apple' },
] as const;

function DemoProviderButtons({ onChoose, disabled, fill = false, providers }: {
  onChoose: (provider: DemoProvider) => void;
  disabled: boolean;
  fill?: boolean;
  providers: readonly DemoProvider[];
}) {
  const t = useT();
  const visible = DEMO_PROVIDER_BUTTONS.filter(({ id }) => providers.includes(id));
  if (!visible.length) return null;
  return (
    <View style={styles.providerButtons}>
      {visible.map(({ id, icon, label }) => (
        <Button key={id} label={t(label)} leftIcon={icon} variant="secondary" size="sm"
          fullWidth={false} disabled={disabled} onPress={() => onChoose(id)}
          style={fill && styles.signInProvider} />
      ))}
    </View>
  );
}

function PasswordField({ label, value, onChange, creating = false, helperText, onSubmit, inputRef }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  creating?: boolean;
  helperText?: string;
  onSubmit?: () => void;
  inputRef?: Ref<ComponentRef<typeof Input>>;
}) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  return (
    <Input ref={inputRef} label={label} value={value} onChangeText={onChange} helperText={helperText}
      autoComplete={creating ? 'new-password' : 'current-password'}
      textContentType={creating ? 'newPassword' : 'password'}
      autoCapitalize="none" autoCorrect={false} spellCheck={false}
      secureTextEntry={!visible} maxLength={DEMO_PASSWORD_MAX_LENGTH}
      returnKeyType={onSubmit ? 'go' : 'next'} onSubmitEditing={onSubmit}
      leftIcon="lock-closed-outline"
      rightIcon={<IconButton icon={visible ? 'eye-off-outline' : 'eye-outline'} size="sm" variant="ghost"
        accessibilityLabel={t(visible ? 'ui.auth.hidePassword' : 'ui.auth.showPassword')} onPress={() => setVisible(!visible)} />}
    />
  );
}

export function AuthFlowView() {
  const t = useT();
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const language = useSettingsStore((state) => state.language) ?? 'en';
  const setLanguage = useSettingsStore((state) => state.setLanguage);
  const demo = useInteractiveMode((state) => state.demo);
  const authStage = useInteractiveStore((state) => state.authStage);
  const finishSplash = useInteractiveStore((state) => state.finishSplash);
  const demoPending = useMockAppStore((state) => state.pendingAuthDraft);
  const livePending = useBookeeAuthFlow((state) => state.signup);
  const pending = demo ? demoPending : livePending;
  const demoProvider = useMockAppStore((state) => state.pendingDemoProvider);
  const liveProvider = useBookeeAuthFlow((state) => state.provider);
  const pendingProvider = demo ? demoProvider : liveProvider;
  const signInWithPassword = useMockAppStore((state) => state.signInWithPassword);
  const continueWithProvider = useMockAppStore((state) => state.continueWithDemoProvider);
  const linkProvider = useMockAppStore((state) => state.linkDemoProvider);
  const clearProvider = useMockAppStore((state) => state.clearDemoProvider);
  const startSignUp = useMockAppStore((state) => state.startSignUp);
  const verify = useMockAppStore((state) => state.verifyOtpAndEnter);
  const cancelVerification = useMockAppStore((state) => state.cancelSignupVerification);
  const quickDemoLogin = useMockAppStore((state) => state.quickDemoLogin);

  const [page, setPage] = useState<AuthPage>('signIn');
  const [role, setRole] = useState<SignupAccountRole>('CUSTOMER');
  const [identifier, setIdentifier] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [contact, setContact] = useState<'phone' | 'email'>('phone');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const signupPhone = normalizeSlMobile(phone);
  const [claimSalon, setClaimSalon] = useState(false);
  const demoProvisionedOwner = useMockAppStore((state) => role === 'OWNER' && !!signupPhone &&
    state.registeredUsers.some((user) => !user.isRegistered && user.accountRole === 'OWNER' &&
      normalizeSlMobile(user.phone) === signupPhone && state.branches.some((branch) => branch.ownerId === user.id)));
  const provisionedOwner = demo ? demoProvisionedOwner : claimSalon;
  const [location, setLocation] = useState<GeoLocation | null>(null);
  const [salonName, setSalonName] = useState('');
  const salon = useSalonLocations();
  const [otp, setOtp] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [providerChoice, setProviderChoice] = useState<DemoProvider | null>(null);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [appleAvailable, setAppleAvailable] = useState(false);
  const resetFlow = useBookeeAuthFlow((state) => state.reset);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const passwordInput = useRef<ComponentRef<typeof Input>>(null);
  const [error, setError] = useState<TranslationKey | undefined>();

  useEffect(() => {
    let active = true;
    void AppleAuthentication.isAvailableAsync().then((ok) => { if (active) setAppleAvailable(ok); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const availableProviders: DemoProvider[] = demo
    ? ['google', 'apple']
    : [...(googleAvailable ? ['google' as const] : []), ...(appleAvailable ? ['apple' as const] : [])];

  const verifying = authStage === 'otp';
  const currentPage = verifying ? `otp-${pending?.identifier ?? ''}` : page;
  const signupChoice = SIGNUP_ROLES.find((option) => option.role === role)!;
  const signIn = page === 'signIn' && !verifying;
  const providerButton = DEMO_PROVIDER_BUTTONS.find(({ id }) => id === providerChoice);
  const providerContact = pendingProvider?.identity.email;
  const showPhone = role === 'OWNER' || (!providerContact && contact === 'phone');
  const showEmail = !providerContact && (role === 'OWNER' || contact === 'email');

  useEffect(() => {
    if (authStage !== 'splash') return;
    const timer = setTimeout(finishSplash, 700);
    return () => clearTimeout(timer);
  }, [authStage, finishSplash]);

  const goBack = useCallback(() => {
    if (submitting.current) return;
    setError(undefined);
    if (verifying) {
      if (demo) cancelVerification();
      else cancelBookeeVerification();
      setOtp('');
    } else if (page === 'details') {
      setPage('roles');
    } else if (page === 'reset' && resetFlow) {
      useBookeeAuthFlow.setState({ reset: null });
      setResetCode('');
      setResetPassword('');
      setResetConfirm('');
    } else {
      clearProvider();
      useBookeeAuthFlow.setState({ provider: null, reset: null });
      setLinkPassword('');
      setResetCode('');
      setResetPassword('');
      setResetConfirm('');
      setSignupPassword('');
      setConfirmation('');
      if (pendingProvider) setName((value) => value === pendingProvider.identity.name ? '' : value);
      setPage('signIn');
    }
  }, [cancelVerification, clearProvider, demo, page, pendingProvider, resetFlow, verifying]);

  useEffect(() => {
    if (!verifying && page === 'signIn') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => listener.remove();
  }, [goBack, page, verifying]);

  if (authStage === 'splash') return <SplashScreen />;

  const openSignup = () => {
    clearProvider();
    useBookeeAuthFlow.setState({ provider: null });
    const suggestedPhone = normalizeSlMobile(identifier);
    const suggestedEmail = normalizeProfileContact('email', identifier);
    if (suggestedPhone) {
      setContact('phone');
      setPhone(suggestedPhone);
    } else if (suggestedEmail) {
      setContact('email');
      setEmail(suggestedEmail);
    }
    setError(undefined);
    setPage('roles');
  };
  const submit = async (action: () => ReturnType<typeof signInWithPassword>) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const result = await action();
      setError(result.ok ? undefined : result.errorKey);
      if (result.ok) setOtp('');
    } catch {
      setError('ui.auth.sessionUnavailable');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const submitSignIn = () => {
    Keyboard.dismiss();
    return submit(() => (demo ? signInWithPassword : signInWithBookee)({ identifier, password: signInPassword, rememberMe }));
  };
  const submitSignup = () => submit(() => (demo ? startSignUp : startBookeeSignup)({
    name, phone: showPhone ? phone : '', email: showEmail ? email : '', password: signupPassword, confirmPassword: confirmation, accountRole: role,
    location: location ?? undefined, salonName: provisionedOwner ? undefined : salonName, salonLocations: provisionedOwner ? [] : salon.locations,
  }));
  const submitOtp = () => submit(() => (demo ? verify : verifyBookeeSignup)(otp));
  const submitResendOtp = () => submit(async () => {
    const result = await resendBookeeSignupOtp();
    if (result.ok) showToast({ title: t('ui.auth.codeResent'), tone: 'info' });
    return result;
  });
  const submitRequestReset = () => submit(async () => {
    Keyboard.dismiss();
    const result = await requestBookeePasswordReset(resetIdentifier);
    if (result.ok && resetFlow) showToast({ title: t('ui.auth.codeResent'), tone: 'info' });
    return result;
  });
  const submitCompleteReset = () => submit(async () => {
    Keyboard.dismiss();
    const result = await completeBookeePasswordReset(resetCode, resetPassword, resetConfirm);
    if (result.ok) {
      setIdentifier(resetFlow?.destination ?? resetIdentifier.trim());
      setSignInPassword('');
      setResetCode('');
      setResetPassword('');
      setResetConfirm('');
      setPage('signIn');
      showToast({ title: t('ui.auth.passwordResetSuccess'), tone: 'success' });
    }
    return result;
  });
  const submitLink = () => submit(() => (demo ? linkProvider : linkBookeeProvider)(linkPassword));
  const openProvider = (provider: DemoProvider) => {
    Keyboard.dismiss();
    if (demo) {
      setProviderChoice(provider);
      return;
    }
    void submit(async () => {
      try {
        const result = await signInWithProvider(provider, rememberMe);
        if (!result) return { ok: true };
        const { exchange, name: suggestedName } = result;
        if (exchange.status === 'SIGNED_IN') return enterBookee(exchange);
        const link = exchange.status === 'LINK_REQUIRED';
        useBookeeAuthFlow.setState({ provider: {
          provider, identity: { name: suggestedName, email: exchange.verifiedEmail ?? '' },
          ticket: exchange.oauthTicket, rememberMe, linkUserId: link ? exchange.verifiedEmail ?? undefined : undefined,
        } });
        if (!link) setName(suggestedName);
        setPage(link ? 'link' : 'roles');
        return { ok: true };
      } catch {
        return authFailure('ui.auth.sessionUnavailable');
      }
    });
  };
  const selectProviderIdentity = (provider: DemoProvider, identity: DemoProviderIdentity) => {
    setProviderChoice(null);
    void submit(async () => {
      const result = await continueWithProvider(provider, identity.id, rememberMe);
      const selection = useMockAppStore.getState().pendingDemoProvider;
      if (result.ok && selection) {
        if (!selection.linkUserId) setName(selection.identity.name);
        setLinkPassword('');
        setPage(selection.linkUserId ? 'link' : 'roles');
      }
      return result;
    });
  };
  const locate = async () => {
    setLocating(true);
    const result = await fetchCurrentGpsLocation();
    setLocating(false);
    if (result.ok && result.location) {
      setLocation(result.location);
      setError(undefined);
    } else {
      showToast({ title: t(result.permissionDenied ? 'ui.location.permissionDenied' : 'ui.location.gpsUnavailable'), tone: 'warning' });
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.screen, { backgroundColor: colors.background }]}>
      {signIn && <>
        <StatusBar style="light" />
        <View pointerEvents="none" style={[styles.statusBarBackground, { backgroundColor: colors.ink, height: insets.top }]} />
      </>}
      <ScrollView key={currentPage} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false} contentContainerStyle={[
          styles.scroll, signIn ? styles.signInScroll : {
            paddingTop: insets.top + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
          },
        ]}>
        <View style={[styles.page, signIn && styles.signInPage]}>
          {!signIn && <View style={styles.topbar}>
            <View style={styles.brand}>
              <IconButton icon="arrow-back" variant="surface" accessibilityLabel={t('common.back')} onPress={goBack} />
              <AppText variant="heading3">{appConfig.name}</AppText>
            </View>
            <SegmentedControl
              options={SUPPORTED_LANGUAGES.map((key) => ({ key, label: t(`language.${key}`) }))}
              value={language}
              onChange={setLanguage}
              style={styles.languages}
            />
          </View>}

          {signIn && (
            <>
              <AppImage source={AUTH_HERO_IMAGE} scrim="top" style={[styles.masthead, {
                backgroundColor: colors.ink,
                paddingTop: insets.top + spacing.sm,
                minHeight: insets.top + Math.min(164, width * 0.41),
              }]}>
                <View style={styles.mastheadRow}>
                  <View style={styles.brand}>
                    <AuthBrandMark />
                    <AppText variant="heading2" style={{ color: colors.onInk }}>{appConfig.name}</AppText>
                  </View>
                  <Pressable accessibilityRole="button"
                    accessibilityLabel={t('ui.auth.changeLanguage', { language: t(`language.${language}`) })}
                    onPress={() => { Keyboard.dismiss(); setLanguageOpen(true); }}
                    style={({ pressed }) => [styles.languageButton, {
                      backgroundColor: pressed ? colors.inkRaised : colors.ink,
                      borderColor: colors.highlightBorder,
                    }]}>
                    <Ionicons name="language-outline" size={16} color={colors.onInk} accessible={false} />
                    <AppText variant="label" style={{ color: colors.onInk }}>{t(`language.${language}`)}</AppText>
                    <Ionicons name="chevron-down" size={12} color={colors.onInkMuted} accessible={false} />
                  </Pressable>
                </View>
              </AppImage>
              <View style={[styles.signInPanel, {
                backgroundColor: colors.surface,
                paddingBottom: Math.max(insets.bottom, spacing.lg),
              }]}>
                <AppText variant="display" accessibilityRole="header" style={styles.signInTitle}>{t('ui.auth.signInHeadline')}</AppText>
                <View style={styles.signInFields}>
                  <Input label={t('ui.auth.identifierLabel')} value={identifier}
                    onChangeText={(value) => { setIdentifier(value); setError(undefined); }}
                    autoComplete="username" textContentType="username"
                    autoCapitalize="none" autoCorrect={false} spellCheck={false} returnKeyType="next" submitBehavior="submit"
                    onSubmitEditing={() => passwordInput.current?.focus()}
                    leftIcon={identifier.includes('@') ? 'mail-outline' : 'person-outline'}
                    error={error === 'ui.auth.errEnterIdentifier' ? t(error) : undefined} />
                  <PasswordField inputRef={passwordInput} label={t('ui.auth.passwordLabel')} value={signInPassword}
                    onChange={(value) => { setSignInPassword(value); setError(undefined); }} onSubmit={submitSignIn} />
                  <View style={styles.rememberActionsRow}>
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: rememberMe, disabled: busy }}
                      disabled={busy} onPress={() => setRememberMe(!rememberMe)} style={styles.rememberRow}>
                      <View style={[styles.checkbox, {
                        backgroundColor: rememberMe ? colors.primary : colors.surface,
                        borderColor: rememberMe ? colors.primary : colors.textMuted,
                      }]}>
                        {rememberMe && <Ionicons name="checkmark" size={15} color={colors.onPrimary} accessible={false} />}
                      </View>
                      <AppText variant="bodySmall" tone="secondary" style={styles.wrapText}>{t('ui.auth.rememberMe')}</AppText>
                    </Pressable>
                    {!demo && !!BOOKEE_API_URL && (
                      <TextButton label={t('ui.auth.forgotPassword')} size="sm" disabled={busy}
                        onPress={() => {
                          Keyboard.dismiss();
                          setError(undefined);
                          useBookeeAuthFlow.setState({ reset: null });
                          setResetIdentifier(identifier);
                          setResetCode('');
                          setResetPassword('');
                          setResetConfirm('');
                          setPage('reset');
                        }} />
                    )}
                  </View>
                  {error && error !== 'ui.auth.errEnterIdentifier' && (
                    <View style={[styles.signInError, { backgroundColor: colors.dangerLight }]}>
                      <Ionicons name="alert-circle-outline" size={17} color={colors.danger} accessible={false} />
                      <AppText variant="error" accessibilityLiveRegion="polite" style={styles.wrapText}>{t(error)}</AppText>
                    </View>
                  )}
                  <Button label={t('ui.auth.signInTab')} size="lg" rightIcon="arrow-forward" loading={busy} onPress={submitSignIn} />
                </View>
                {availableProviders.length > 0 && <>
                  <View style={styles.divider} accessible={false}>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                    <AppText variant="caption" tone="secondary">{t('ui.auth.signInOr')}</AppText>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                  </View>
                  <DemoProviderButtons fill disabled={busy} providers={availableProviders} onChoose={openProvider} />
                </>}
                {!!BOOKEE_API_URL && <TextButton label={t('ui.role.superAdmin')} size="sm" disabled={busy}
                  onPress={() => navigation.navigate('AccountDeletionReview')} />}
                <View style={styles.signInFooter}>
                  <View style={styles.signupEntry}>
                    <AppText variant="bodySmall" tone="secondary">{t('ui.auth.newHere')}</AppText>
                    <TextButton label={t('ui.auth.signUpTab')} size="sm" disabled={busy} onPress={openSignup} />
                  </View>
                  {allowDemoMode && <Pressable accessibilityRole="button" disabled={busy}
                    onPress={() => { Keyboard.dismiss(); setDemoOpen(true); }}
                    style={({ pressed }) => [styles.demoLink, { opacity: pressed || busy ? 0.55 : 1 }]}>
                    <Ionicons name="flask-outline" size={15} color={colors.textMuted} accessible={false} />
                    <AppText variant="bodySmall" tone="secondary" style={styles.demoLabel}>{t('ui.auth.previewDemo')}</AppText>
                  </Pressable>}
                </View>
              </View>
            </>
          )}

          {currentPage === 'roles' && (
            <>
              <View style={styles.heading}>
                <AppText variant="display">{t('ui.auth.chooseAccount')}</AppText>
                <AppText variant="body" tone="secondary">{t('ui.auth.chooseAccountHelp')}</AppText>
                {pendingProvider && <AppText variant="bodySmall" tone="secondary">{pendingProvider.identity.email}</AppText>}
              </View>
              {SIGNUP_ROLES.map((option) => (
                <Pressable key={option.role} accessibilityRole="button" disabled={busy}
                  onPress={() => { setRole(option.role); setPage('details'); }}
                  style={({ pressed }) => [styles.roleCard, {
                    backgroundColor: pressed ? colors.primaryLight : colors.elevatedSurface,
                    borderColor: pressed ? colors.primaryBorder : colors.border,
                  }]}>
                  <View style={[styles.roleIcon, { backgroundColor: colors.primaryLight }]}>
                    <Ionicons name={option.icon} size={24} color={colors.primary} />
                  </View>
                  <View style={styles.roleCopy}>
                    <AppText variant="heading3">{t(option.title)}</AppText>
                    <AppText variant="bodySmall" tone="secondary">{t(option.description)}</AppText>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color={colors.primary} accessible={false} />
                </Pressable>
              ))}
              {!pendingProvider && <DemoProviderButtons disabled={busy} providers={availableProviders} onChoose={openProvider} />}
              {error && <AppText variant="error" accessibilityLiveRegion="polite">{t(error)}</AppText>}
            </>
          )}

          {currentPage === 'reset' && (
            <>
              <View style={styles.heading}>
                <AppText variant="display">{t('ui.auth.resetPasswordTitle')}</AppText>
                <AppText variant="body" tone="secondary">
                  {resetFlow ? t('ui.auth.verifyContact', { target: resetFlow.destination }) : t('ui.auth.resetPasswordHelp')}
                </AppText>
              </View>
              <Card padding="lg" style={styles.form}>
                {!resetFlow ? <>
                  <Input label={t('ui.auth.identifierLabel')} value={resetIdentifier}
                    onChangeText={(value) => { setResetIdentifier(value); setError(undefined); }}
                    autoComplete="username" autoCapitalize="none" autoCorrect={false} spellCheck={false}
                    leftIcon={resetIdentifier.includes('@') ? 'mail-outline' : 'person-outline'}
                    error={error ? t(error) : undefined} />
                  <Button label={t('ui.auth.sendResetCode')} rightIcon="arrow-forward" loading={busy}
                    disabled={!resetIdentifier.trim()} onPress={submitRequestReset} />
                </> : <>
                  <Input label={t('ui.auth.codeLabel')} value={resetCode}
                    onChangeText={(value) => { setResetCode(value.replace(/\D/g, '')); setError(undefined); }}
                    keyboardType="number-pad" textContentType="oneTimeCode" maxLength={DEMO_PROFILE_CODE.length}
                    style={styles.codeInput} />
                  <PasswordField label={t('ui.auth.newPasswordLabel')} creating value={resetPassword}
                    onChange={(value) => { setResetPassword(value); setError(undefined); }}
                    helperText={t('ui.auth.passwordHint', { min: DEMO_PASSWORD_MIN_LENGTH, max: DEMO_PASSWORD_MAX_LENGTH })} />
                  <PasswordField label={t('ui.auth.confirmPassword')} creating value={resetConfirm}
                    onChange={(value) => { setResetConfirm(value); setError(undefined); }} onSubmit={submitCompleteReset} />
                  {error && <AppText variant="error" accessibilityLiveRegion="polite">{t(error)}</AppText>}
                  <Button label={t('ui.auth.resetPasswordBtn')} rightIcon="checkmark" loading={busy}
                    disabled={resetCode.length !== DEMO_PROFILE_CODE.length || !resetPassword || !resetConfirm}
                    onPress={submitCompleteReset} />
                  <TextButton label={t('otp.resend')} size="sm" disabled={busy} onPress={submitRequestReset} />
                </>}
              </Card>
            </>
          )}

          {currentPage === 'link' && pendingProvider && (
            <>
              <View style={styles.heading}>
                <AppText variant="display">{t('ui.auth.linkProviderAccount')}</AppText>
                <AppText variant="body" tone="secondary">
                  {t('ui.auth.linkDemoHelp', { email: pendingProvider.identity.email })}
                </AppText>
              </View>
              <Card padding="lg" style={styles.form}>
                <PasswordField label={t('ui.auth.passwordLabel')} value={linkPassword}
                  onChange={(value) => { setLinkPassword(value); setError(undefined); }} onSubmit={submitLink} />
                {error && <AppText variant="error" accessibilityLiveRegion="polite">{t(error)}</AppText>}
                <Button label={t('ui.auth.linkAndSignIn')} rightIcon="arrow-forward" loading={busy} onPress={submitLink} />
              </Card>
            </>
          )}

          {currentPage === 'details' && (
            <>
              <View style={styles.heading}>
                <View style={[styles.roleTag, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name={signupChoice.icon} size={16} color={colors.primary} />
                  <AppText variant="label" tone="primary">{t(signupChoice.title)}</AppText>
                </View>
                <AppText variant="display">{t('ui.auth.accountDetails')}</AppText>
                <AppText variant="body" tone="secondary">{t('ui.auth.detailsHelp')}</AppText>
              </View>
              <Card padding="lg" style={styles.form}>
                <Input label={t('ui.auth.fullNameLabel')} value={name} onChangeText={setName} autoComplete="name"
                  leftIcon="person-outline" placeholder={t('ui.auth.fullNamePlaceholder')} />
                {role === 'CUSTOMER' && !providerContact && <SegmentedControl
                  options={[{ key: 'phone', label: t('ui.auth.phoneLabel') }, { key: 'email', label: t('ui.auth.emailLabel') }]}
                  value={contact} onChange={(value) => { setContact(value); setError(undefined); }} />}
                {showPhone && <Input label={t('ui.auth.phoneLabel')} value={phone} onChangeText={setPhone} autoComplete="tel"
                  keyboardType="phone-pad" leftIcon="call-outline" placeholder={t('ui.auth.phonePlaceholder')} />}
                {showEmail && <Input label={t(role === 'OWNER' ? 'ui.auth.emailOptional' : 'ui.auth.emailLabel')}
                  value={email} onChangeText={setEmail} autoComplete="email"
                  autoCapitalize="none" autoCorrect={false} keyboardType="email-address" leftIcon="mail-outline" />}
                {pendingProvider && <View style={styles.heading}>
                  <AppText variant="label">{t('ui.auth.providerAccountEmail')}</AppText>
                  <AppText variant="bodySmall" tone="secondary">{pendingProvider.identity.email}</AppText>
                </View>}
                {!demo && role === 'OWNER' && <TextButton
                  label={t(claimSalon ? 'ui.salon.createSalon' : 'ui.auth.claimSalon')} onPress={() => setClaimSalon((value) => !value)} />}
                {role === 'OWNER' && (provisionedOwner ? (
                  <AppText variant="bodySmall" tone="secondary">{t('ui.auth.provisionedOwner')}</AppText>
                ) : (
                  <>
                    <Input label={t('ui.auth.salonNameLabel')} value={salonName} onChangeText={setSalonName} leftIcon="storefront-outline" />
                    <SalonLocationFields model={salon} />
                  </>
                ))}
                {role === 'CUSTOMER' && (
                  <View style={styles.heading}>
                    <AppText variant="bodyBold">{t('ui.location.yourLocationLabel')}</AppText>
                    <AppText variant="bodySmall" tone="secondary">{location?.label ?? t('ui.location.nearbySalonsHint')}</AppText>
                    <Button label={t('ui.location.pickOnMapBtn')} variant="secondary" leftIcon="map-outline" onPress={() => setMapOpen(true)} />
                    <TextButton label={t('ui.location.useCurrentGps')} leftIcon="locate-outline" loading={locating} onPress={locate} />
                  </View>
                )}
                <PasswordField label={t('ui.auth.passwordLabel')} creating value={signupPassword} onChange={setSignupPassword}
                  helperText={t('ui.auth.passwordHint', { min: DEMO_PASSWORD_MIN_LENGTH, max: DEMO_PASSWORD_MAX_LENGTH })} />
                <PasswordField label={t('ui.auth.confirmPassword')} creating value={confirmation} onChange={setConfirmation} />
                {error && <AppText variant="error" accessibilityLiveRegion="polite">{t(error)}</AppText>}
                <Button label={t(pendingProvider && role === 'CUSTOMER' ? 'ui.auth.createAccount' : 'ui.auth.continueToVerification')}
                  rightIcon="arrow-forward" loading={busy} onPress={submitSignup} />
              </Card>
            </>
          )}

          {verifying && (
            <>
              <View style={styles.heading}>
                <View style={[styles.roleIcon, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="shield-checkmark-outline" size={24} color={colors.primary} />
                </View>
                <AppText variant="display">{t('ui.auth.otpTitle')}</AppText>
                <AppText variant="body" tone="secondary">{t('ui.auth.verifyContact', { target: pending?.identifier ?? '' })}</AppText>
              </View>
              <Card padding="lg" style={styles.form}>
                <Input label={t('ui.auth.codeLabel')} value={otp}
                  onChangeText={(value) => { setOtp(value.replace(/\D/g, '')); setError(undefined); }}
                  keyboardType="number-pad" textContentType="oneTimeCode" maxLength={DEMO_PROFILE_CODE.length}
                  style={styles.codeInput} error={error ? t(error) : undefined} />
                <Button label={t('ui.auth.verifyCode')} disabled={otp.length !== DEMO_PROFILE_CODE.length} loading={busy} rightIcon="checkmark" onPress={submitOtp} />
                {!demo && <TextButton label={t('otp.resend')} size="sm" disabled={busy} onPress={submitResendOtp} />}
                {demo && <TextButton label={t('ui.auth.useDemoCode', { code: DEMO_PROFILE_CODE })} size="sm" onPress={() => { setOtp(DEMO_PROFILE_CODE); setError(undefined); }} />}
              </Card>
            </>
          )}
        </View>
      </ScrollView>
      {mapOpen && <LocationMapPicker visible initialLocation={location}
        title={t('ui.location.yourLocationLabel')} subtitle={t('ui.location.nearbySalonsHint')}
        onClose={() => setMapOpen(false)} onConfirm={(selectedLocation) => {
          setLocation(selectedLocation);
          setMapOpen(false);
          setError(undefined);
        }} />}

      <BottomSheet visible={languageOpen} onClose={() => setLanguageOpen(false)} title={t('language.title')}>
        {SUPPORTED_LANGUAGES.map((key) => <Button key={key} label={t(`language.${key}`)}
          rightIcon={key === language ? 'checkmark' : undefined} variant={key === language ? 'subtle' : 'secondary'}
          onPress={() => { setLanguage(key); setLanguageOpen(false); }} />)}
      </BottomSheet>
      {allowDemoMode && <BottomSheet visible={demoOpen} onClose={() => setDemoOpen(false)} title={t('ui.auth.previewDemo')}>
        <AppText variant="caption">{t('ui.auth.demoPassword', { password: DEMO_ACCOUNT_PASSWORD })}</AppText>
        {DEMO_ROLES.map(({ role: demoRole, label, icon }) => <Button key={demoRole} label={t(label)} leftIcon={icon}
          variant="secondary" size="sm" onPress={() => { setDemoOpen(false); quickDemoLogin(demoRole); useInteractiveMode.setState({ demo: true }); }} />)}
      </BottomSheet>}
      {providerChoice && providerButton && (
        <BottomSheet visible onClose={() => setProviderChoice(null)} title={t(providerButton.label)} subtitle={t('ui.auth.demoProviderHelp')}>
          {demoProviderIdentities[providerChoice].map((identity) => (
            <Pressable key={identity.id} accessibilityRole="button" onPress={() => selectProviderIdentity(providerChoice, identity)}
              style={({ pressed }) => [styles.identityRow, {
                backgroundColor: pressed ? colors.primaryLight : colors.surface,
                borderColor: colors.border,
              }]}>
              <View style={styles.roleCopy}>
                <AppText variant="bodyBold">{identity.name}</AppText>
                <AppText variant="bodySmall" tone="secondary">{identity.email}</AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primary} accessible={false} />
            </Pressable>
          ))}
        </BottomSheet>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  statusBarBackground: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
  scroll: { flexGrow: 1, alignItems: 'center', paddingHorizontal: spacing.lg },
  page: { width: '100%', maxWidth: 500, gap: spacing.lg },
  signInScroll: { paddingHorizontal: 0 },
  signInPage: { flexGrow: 1, gap: 0 },
  topbar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  languages: { maxWidth: 194 },
  masthead: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl },
  mastheadRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  languageButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44,
    paddingHorizontal: spacing.md, borderRadius: radius.full, borderWidth: 1 },
  signInPanel: { flexGrow: 1, marginTop: -radius.xxl, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl,
    paddingTop: spacing.xl, paddingHorizontal: spacing.xl, gap: spacing.lg },
  signInTitle: { fontSize: 32, lineHeight: 42 },
  signInFields: { gap: spacing.md },
  signInError: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  heading: { gap: spacing.xs },
  form: { gap: spacing.md },
  providerButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  signInProvider: { flexGrow: 1, flexBasis: 124 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    padding: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  signInFooter: { alignItems: 'center' },
  signupEntry: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: spacing.xs },
  demoLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  demoLabel: { flexShrink: 1, textAlign: 'center' },
  roleCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1,
    borderRadius: radius.xl, padding: spacing.lg, minHeight: 98 },
  roleIcon: { width: 48, height: 48, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  roleCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  roleTag: { alignSelf: 'flex-start', flexDirection: 'row', gap: spacing.sm, alignItems: 'center',
    borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.xs },
  rememberActionsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, alignSelf: 'flex-start' },
  wrapText: { flexShrink: 1 },
  checkbox: { width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  codeInput: { fontVariant: ['tabular-nums'], letterSpacing: 6 },
});
