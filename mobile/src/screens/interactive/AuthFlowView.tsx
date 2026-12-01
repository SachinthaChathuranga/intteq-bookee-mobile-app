import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { appConfig } from '../../config/app';
import { useT } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import {
  detectIdentifierKind,
  findMatchingRegisteredUser,
  useMockAppStore,
  type AppRole,
  type SignupAccountRole,
} from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  AUTH_HERO_IMAGE,
  BottomSheet,
  LocationMapPicker,
  Skeleton,
  haptics,
  radius,
  spacing,
  useToast,
} from '../../ui';
import {
  fetchCurrentGpsLocation,
  type GeoLocation,
} from '../../utils/location';

export function BrandedSplashScreen() {
  const t = useT();
  const { colors, gradients } = useTheme();
  const finishSplash = useMockAppStore((s) => s.finishSplash);
  const scaleAnim = useRef(new Animated.Value(0.88)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      finishSplash();
    }, 1350);

    return () => clearTimeout(timer);
  }, [finishSplash, opacityAnim, scaleAnim]);

  return (
    <View
      style={[
        styles.splashContainer,
        {
          backgroundColor: colors.ink,
          experimental_backgroundImage: gradients.ink,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.splashCenter,
          { opacity: opacityAnim, transform: [{ scale: scaleAnim }] },
        ]}
      >
        <View
          style={[
            styles.splashLogoRing,
            {
              backgroundColor: colors.inkSubtle,
              borderColor: colors.inkBorder,
            },
          ]}
        >
          <View
            style={[
              styles.splashLogoBox,
              {
                backgroundColor: colors.primary,
                experimental_backgroundImage: gradients.brand,
              },
            ]}
          >
            <Ionicons name="cut" size={34} color={colors.onPrimary} />
          </View>
        </View>
        <AppText
          variant="heading1"
          style={{
            color: colors.onInk,
            fontSize: 30,
            marginTop: spacing.lg,
            letterSpacing: 0.4,
          }}
        >
          {appConfig.name}
        </AppText>
        <AppText
          variant="caption"
          style={{
            color: colors.onInkMuted,
            textAlign: 'center',
            marginTop: 6,
            fontSize: 12,
          }}
        >
          {t('ui.splash.tagline')}
        </AppText>

        <View style={styles.splashSkeletonWrap}>
          <Skeleton width={190} height={6} borderRadius={radius.full} />
          <AppText
            variant="caption"
            style={{ color: colors.onInkMuted, fontSize: 11, marginTop: 10 }}
          >
            {t('ui.splash.loading')}
          </AppText>
        </View>
      </Animated.View>
    </View>
  );
}

export function AuthFlowView() {
  const t = useT();
  const { colors, gradients } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const otpInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const authStage = useMockAppStore((s) => s.authStage);
  const registeredUsers = useMockAppStore((s) => s.registeredUsers);
  const pendingAuthDraft = useMockAppStore((s) => s.pendingAuthDraft);
  const startSignInWithIdentifier = useMockAppStore(
    (s) => s.startSignInWithIdentifier,
  );
  const startSignUp = useMockAppStore((s) => s.startSignUp);
  const verifyOtpAndEnter = useMockAppStore((s) => s.verifyOtpAndEnter);
  const signInWithGoogle = useMockAppStore((s) => s.signInWithGoogle);
  const quickDemoLogin = useMockAppStore((s) => s.quickDemoLogin);
  const signOutToAuth = useMockAppStore((s) => s.signOutToAuth);

  const [authTab, setAuthTab] = useState<'SIGNIN' | 'SIGNUP'>('SIGNIN');
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Sign In input
  const [signInIdentifier, setSignInIdentifier] = useState('');

  // Sign Up inputs
  const [signupRole, setSignupRole] = useState<SignupAccountRole>('CUSTOMER');
  const [signupName, setSignupName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupLocation, setSignupLocation] = useState<GeoLocation | null>(null);
  const [signupSalonName, setSignupSalonName] = useState('');
  const [signupSalonLocation, setSignupSalonLocation] =
    useState<GeoLocation | null>(null);
  const [mapPickerTarget, setMapPickerTarget] = useState<
    'USER' | 'SALON' | null
  >(null);
  const [locatingTarget, setLocatingTarget] = useState<'USER' | 'SALON' | null>(
    null,
  );

  // OTP input
  const [otpCode, setOtpCode] = useState('123456');

  // Google Login Sheet state
  const [googleSheetOpen, setGoogleSheetOpen] = useState(false);
  const [customGmail, setCustomGmail] = useState('');
  const [customGmailName, setCustomGmailName] = useState('');

  const handleFetchGpsForSignup = async (target: 'USER' | 'SALON') => {
    haptics.light();
    setLocatingTarget(target);
    const res = await fetchCurrentGpsLocation();
    setLocatingTarget(null);
    if (res.ok && res.location) {
      if (target === 'USER') {
        setSignupLocation(res.location);
      } else {
        setSignupSalonLocation(res.location);
      }
      showToast({
        title: t('ui.location.gpsUpdatedToast', { area: res.location.label }),
        tone: 'success',
      });
    } else {
      showToast({
        title: res.permissionDenied
          ? t('ui.location.permissionDenied')
          : t('ui.location.gpsUnavailable'),
        tone: 'warning',
      });
    }
  };

  if (authStage === 'splash') {
    return <BrandedSplashScreen />;
  }

  const matchedSignInUser = findMatchingRegisteredUser(
    registeredUsers,
    signInIdentifier,
  );
  const signInKind = detectIdentifierKind(signInIdentifier);
  const signInLeadingIcon: keyof typeof Ionicons.glyphMap =
    signInIdentifier.trim().length === 0
      ? 'person-circle-outline'
      : signInKind === 'PHONE'
        ? 'call-outline'
        : signInKind === 'EMAIL'
          ? 'mail-outline'
          : 'at-outline';

  // Quick demo roles
  const demoRoles: {
    key: AppRole;
    label: string;
    sub: string;
    icon: keyof typeof Ionicons.glyphMap;
    accentColor: string;
    accentBg: string;
  }[] = [
    {
      key: 'customer',
      label: t('ui.role.customer'),
      sub: 'Nimal Perera',
      icon: 'person-outline',
      accentColor: colors.primary,
      accentBg: colors.primaryLight,
    },
    {
      key: 'owner',
      label: t('ui.role.owner'),
      sub: 'Kasun Jayasuriya',
      icon: 'business-outline',
      accentColor: colors.info,
      accentBg: colors.infoLight,
    },
    {
      key: 'receptionist',
      label: t('ui.role.receptionist'),
      sub: 'Samanthi De Silva',
      icon: 'desktop-outline',
      accentColor: colors.purple,
      accentBg: colors.purpleLight,
    },
    {
      key: 'barber',
      label: t('ui.role.barber'),
      sub: 'Amal Perera',
      icon: 'cut-outline',
      accentColor: colors.success,
      accentBg: colors.successLight,
    },
  ];

  const otpDigits = Array.from({ length: 6 }, (_, i) => otpCode[i] ?? '');

  return (
    <View style={[styles.flex, { backgroundColor: colors.surface }]}>
      {/* =================================================================== */}
      {/* OTP VERIFICATION SCREEN (FULL-BLEED HERO + ROUNDED-TOP WHITE SHEET) */}
      {/* =================================================================== */}
      {authStage === 'otp' ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.fullBleedScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* Full-Bleed Background Hero Image */}
          <AppImage
            source={AUTH_HERO_IMAGE}
            scrim="strong"
            borderRadius={0}
            style={[
              styles.fullBleedHero,
              {
                paddingTop: Math.max(insets.top + spacing.sm, spacing.lg),
              },
            ]}
          >
            {/* Top Navigation Row on Hero Image */}
            <View style={styles.rowBetween}>
              <Pressable
                onPress={signOutToAuth}
                style={[
                  styles.heroBackBtn,
                  {
                    backgroundColor: colors.glass,
                    borderColor: colors.inkBorder,
                  },
                ]}
              >
                <Ionicons name="arrow-back" size={18} color={colors.onInk} />
              </Pressable>

              <View
                style={[
                  styles.heroBrandPill,
                  {
                    backgroundColor: colors.glass,
                    borderColor: colors.inkBorder,
                  },
                ]}
              >
                <View
                  style={[
                    styles.heroBrandIcon,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Ionicons
                    name="lock-closed"
                    size={12}
                    color={colors.onPrimary}
                  />
                </View>
                <AppText
                  variant="label"
                  style={{ color: colors.onInk, fontSize: 11 }}
                >
                  {appConfig.name}
                </AppText>
              </View>
            </View>

            {/* Hero Title & Subtitle */}
            <View style={{ gap: 4 }}>
              <AppText
                variant="heading1"
                style={{
                  color: colors.onInk,
                  fontSize: 25,
                  lineHeight: 31,
                }}
              >
                {t('ui.auth.otpTitle')}
              </AppText>
              <AppText
                variant="caption"
                style={{
                  color: colors.onGlassMuted,
                  fontSize: 12,
                  lineHeight: 17,
                }}
              >
                {t('ui.auth.otpSub', {
                  target:
                    pendingAuthDraft?.identifier ||
                    pendingAuthDraft?.phone ||
                    pendingAuthDraft?.email ||
                    '',
                })}
              </AppText>
            </View>
          </AppImage>

          {/* Overlapping Rounded-Top White/Surface Sheet */}
          <View
            style={[
              styles.roundedTopSheet,
              {
                backgroundColor: colors.surface,
                paddingBottom: Math.max(insets.bottom + spacing.xl, spacing.xxl),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandleBar,
                { backgroundColor: colors.border },
              ]}
            />

            <View
              style={[
                styles.otpHeroCircle,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <View
                style={[
                  styles.otpInnerCircle,
                  {
                    backgroundColor: colors.primary,
                    experimental_backgroundImage: gradients.brand,
                  },
                ]}
              >
                <Ionicons
                  name="shield-checkmark"
                  size={26}
                  color={colors.onPrimary}
                />
              </View>
            </View>

            {/* 6-Digit Visual OTP Cells + Hidden Input */}
            <Pressable
              onPress={() => otpInputRef.current?.focus()}
              style={styles.otpBoxesRow}
            >
              {otpDigits.map((digit, idx) => {
                const isFilled = digit.length > 0;
                const isActive =
                  otpCode.length === idx ||
                  (otpCode.length === 6 && idx === 5);
                return (
                  <View
                    key={idx}
                    style={[
                      styles.otpDigitBox,
                      {
                        backgroundColor: isFilled
                          ? colors.primaryLight
                          : colors.inputBackground,
                        borderColor: isActive
                          ? colors.primary
                          : isFilled
                            ? colors.primaryBorder
                            : colors.border,
                        borderWidth: isActive ? 2 : 1.5,
                      },
                    ]}
                  >
                    <AppText
                      variant="heading2"
                      style={{
                        color: isFilled ? colors.primary : colors.placeholder,
                        fontSize: 20,
                      }}
                    >
                      {digit || '•'}
                    </AppText>
                  </View>
                );
              })}
              <TextInput
                ref={otpInputRef}
                value={otpCode}
                onChangeText={(txt) =>
                  setOtpCode(txt.replace(/\D/g, '').slice(0, 6))
                }
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
                style={styles.hiddenOtpInput}
              />
            </Pressable>

            {/* One-Tap Auto-Fill Demo OTP Pill */}
            <Pressable
              onPress={() => {
                haptics.selection();
                setOtpCode('123456');
              }}
              style={[
                styles.otpHintPill,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.miniIconBadge,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={13}
                  color={colors.primary}
                />
              </View>
              <AppText
                variant="label"
                style={{ color: colors.textSecondary, fontSize: 11 }}
              >
                {t('ui.auth.otpDemoHint')}
              </AppText>
            </Pressable>

            {/* Primary Gradient Verify CTA */}
            <Pressable
              onPress={() => {
                haptics.medium();
                const res = verifyOtpAndEnter(otpCode);
                if (!res.ok && res.errorKey) {
                  showToast({
                    title: t(res.errorKey as TranslationKey),
                    tone: 'warning',
                  });
                }
              }}
              style={[
                styles.gradientCtaBtn,
                {
                  backgroundColor: colors.primary,
                  experimental_backgroundImage: gradients.brand,
                },
              ]}
            >
              <AppText
                variant="bodyBold"
                style={{ color: colors.onPrimary, fontSize: 14 }}
              >
                {t('ui.auth.verifyAndEnterBtn')}
              </AppText>
              <View
                style={[
                  styles.ctaArrowCircle,
                  { backgroundColor: colors.glass },
                ]}
              >
                <Ionicons
                  name="checkmark"
                  size={16}
                  color={colors.onPrimary}
                />
              </View>
            </Pressable>

            <Pressable
              onPress={signOutToAuth}
              style={{ alignSelf: 'center', paddingVertical: 6 }}
            >
              <AppText
                variant="label"
                style={{ color: colors.textSecondary, fontSize: 12 }}
              >
                {t('ui.auth.backToSignIn')}
              </AppText>
            </Pressable>
          </View>
        </ScrollView>
      ) : (
        /* =================================================================== */
        /* SIGN IN & SIGN UP (FULL-BLEED HERO IMAGE + ROUNDED-TOP WHITE SHEET) */
        /* =================================================================== */
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.fullBleedScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >
          {/* Edge-to-Edge Top Background Image */}
          <AppImage
            source={AUTH_HERO_IMAGE}
            scrim="strong"
            borderRadius={0}
            style={[
              styles.fullBleedHero,
              {
                paddingTop: Math.max(insets.top + spacing.sm, spacing.lg),
              },
            ]}
          >
            {/* Top Brand Row inside Hero Image */}
            <View style={styles.rowBetween}>
              <View
                style={[
                  styles.heroBrandPill,
                  {
                    backgroundColor: colors.glass,
                    borderColor: colors.inkBorder,
                  },
                ]}
              >
                <View
                  style={[
                    styles.heroBrandIcon,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Ionicons name="cut" size={13} color={colors.onPrimary} />
                </View>
                <AppText
                  variant="label"
                  style={{ color: colors.onInk, fontSize: 12 }}
                >
                  {appConfig.name}
                </AppText>
              </View>

              <View
                style={[
                  styles.heroTagPill,
                  { backgroundColor: colors.glass },
                ]}
              >
                <Ionicons
                  name="sparkles"
                  size={11}
                  color={colors.inkAccent}
                />
                <AppText
                  variant="label"
                  style={{ color: colors.onInk, fontSize: 10 }}
                >
                  {t('ui.splash.tagline')}
                </AppText>
              </View>
            </View>

            {/* Hero Headline & Subtitle */}
            <View style={{ gap: 4 }}>
              <AppText
                variant="heading1"
                style={{
                  color: colors.onInk,
                  fontSize: 26,
                  lineHeight: 32,
                }}
              >
                {t('ui.auth.welcomeTitle', { app: appConfig.name })}
              </AppText>
              <AppText
                variant="caption"
                style={{
                  color: colors.onGlassMuted,
                  fontSize: 12,
                  lineHeight: 17,
                }}
              >
                {authTab === 'SIGNIN'
                  ? t('ui.auth.signInSub')
                  : t('ui.auth.signUpSub')}
              </AppText>
            </View>
          </AppImage>

          {/* Overlapping Rounded-Top White/Surface Sheet Container */}
          <View
            style={[
              styles.roundedTopSheet,
              {
                backgroundColor: colors.surface,
                paddingBottom: Math.max(insets.bottom + spacing.xl, spacing.xxl),
              },
            ]}
          >
            {/* Subtle Sheet Pull Handle */}
            <View
              style={[
                styles.sheetHandleBar,
                { backgroundColor: colors.border },
              ]}
            />

            {/* Segmented Tab Switcher (Sign In | Sign Up) inside the White Sheet */}
            <View
              style={[
                styles.segmentedContainer,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              {(
                [
                  {
                    key: 'SIGNIN',
                    label: t('ui.auth.signInTab'),
                    icon: 'log-in-outline',
                  },
                  {
                    key: 'SIGNUP',
                    label: t('ui.auth.signUpTab'),
                    icon: 'person-add-outline',
                  },
                ] as const
              ).map((tab) => {
                const active = authTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      haptics.selection();
                      setAuthTab(tab.key);
                    }}
                    style={[
                      styles.segmentedTabBtn,
                      active && {
                        backgroundColor: colors.primary,
                        experimental_backgroundImage: gradients.brand,
                      },
                    ]}
                  >
                    <Ionicons
                      name={tab.icon}
                      size={15}
                      color={active ? colors.onPrimary : colors.textSecondary}
                    />
                    <AppText
                      variant="bodyBold"
                      style={{
                        color: active ? colors.onPrimary : colors.textSecondary,
                        fontSize: 13,
                      }}
                    >
                      {tab.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            {authTab === 'SIGNIN' ? (
              <>
                {/* Sign In Form Content directly inside the White Sheet */}
                <View style={styles.sheetSectionStack}>
                  {/* Input Field with Leading Icon & Live Account Match */}
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <AppText
                        variant="label"
                        style={{ color: colors.textSecondary, fontSize: 11 }}
                      >
                        {t('ui.auth.identifierLabel')}
                      </AppText>
                      {signInIdentifier.trim().length > 0 ? (
                        <View
                          style={[
                            styles.detectedKindBadge,
                            { backgroundColor: colors.primaryLight },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{ color: colors.primary, fontSize: 9 }}
                          >
                            {signInKind}
                          </AppText>
                        </View>
                      ) : null}
                    </View>

                    <View
                      style={[
                        styles.modernInputRow,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: matchedSignInUser
                            ? colors.success
                            : focusedField === 'signin_id'
                              ? colors.primary
                              : colors.border,
                          borderWidth:
                            focusedField === 'signin_id' || matchedSignInUser
                              ? 1.5
                              : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.inputLeadingIconBox,
                          {
                            backgroundColor: matchedSignInUser
                              ? colors.successLight
                              : focusedField === 'signin_id'
                                ? colors.primaryLight
                                : colors.surface,
                          },
                        ]}
                      >
                        <Ionicons
                          name={signInLeadingIcon}
                          size={17}
                          color={
                            matchedSignInUser
                              ? colors.success
                              : focusedField === 'signin_id'
                                ? colors.primary
                                : colors.textSecondary
                          }
                        />
                      </View>

                      <TextInput
                        value={signInIdentifier}
                        onChangeText={setSignInIdentifier}
                        onFocus={() => setFocusedField('signin_id')}
                        onBlur={() => setFocusedField(null)}
                        autoCapitalize="none"
                        placeholder={t('ui.auth.identifierPlaceholder')}
                        placeholderTextColor={colors.placeholder}
                        style={[styles.modernTextInput, { color: colors.text }]}
                      />

                      {signInIdentifier.length > 0 ? (
                        <Pressable
                          onPress={() => setSignInIdentifier('')}
                          style={{ padding: 4 }}
                        >
                          <Ionicons
                            name="close-circle"
                            size={17}
                            color={colors.textMuted}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {/* Matched Account Live Preview Card */}
                    {matchedSignInUser ? (
                      <View
                        style={[
                          styles.matchedUserCard,
                          {
                            backgroundColor: colors.successLight,
                            borderColor: colors.successBorder,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.matchedAvatar,
                            { backgroundColor: colors.success },
                          ]}
                        >
                          <AppText
                            variant="bodyBold"
                            style={{ color: colors.onPrimary, fontSize: 12 }}
                          >
                            {matchedSignInUser.name.charAt(0)}
                          </AppText>
                        </View>
                        <View style={styles.flex}>
                          <AppText
                            variant="bodyBold"
                            style={{ color: colors.text, fontSize: 12 }}
                          >
                            {matchedSignInUser.name}
                          </AppText>
                          <AppText
                            variant="caption"
                            style={{ color: colors.success, fontSize: 11 }}
                          >
                            {t('ui.auth.matchedAccount', {
                              name: matchedSignInUser.name,
                              username: matchedSignInUser.username,
                            })}
                          </AppText>
                        </View>
                        <Ionicons
                          name="checkmark-circle"
                          size={20}
                          color={colors.success}
                        />
                      </View>
                    ) : null}
                  </View>

                  {/* Primary Gradient Sign-In Button */}
                  <Pressable
                    onPress={() => {
                      haptics.medium();
                      const res = startSignInWithIdentifier(signInIdentifier);
                      if (!res.ok && res.errorKey) {
                        showToast({
                          title: t(res.errorKey as TranslationKey),
                          tone: 'warning',
                        });
                      }
                    }}
                    style={[
                      styles.gradientCtaBtn,
                      {
                        backgroundColor: colors.primary,
                        experimental_backgroundImage: gradients.brand,
                      },
                    ]}
                  >
                    <AppText
                      variant="bodyBold"
                      style={{ color: colors.onPrimary, fontSize: 14 }}
                    >
                      {t('ui.auth.continueBtn')}
                    </AppText>
                    <View
                      style={[
                        styles.ctaArrowCircle,
                        { backgroundColor: colors.glass },
                      ]}
                    >
                      <Ionicons
                        name="arrow-forward"
                        size={15}
                        color={colors.onPrimary}
                      />
                    </View>
                  </Pressable>

                  {/* OR Divider */}
                  <View style={styles.orRow}>
                    <View
                      style={[
                        styles.orLine,
                        { backgroundColor: colors.divider },
                      ]}
                    />
                    <View
                      style={[
                        styles.orPill,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.textMuted, fontSize: 10 }}
                      >
                        {t('ui.auth.orDivider')}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.orLine,
                        { backgroundColor: colors.divider },
                      ]}
                    />
                  </View>

                  {/* Modern Continue with Google Button */}
                  <Pressable
                    onPress={() => {
                      haptics.light();
                      setGoogleSheetOpen(true);
                    }}
                    style={[
                      styles.modernGoogleBtn,
                      {
                        backgroundColor: colors.inputBackground,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.googleLogoCircle,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name="logo-google"
                        size={16}
                        color={colors.primary}
                      />
                    </View>
                    <AppText
                      variant="bodyBold"
                      style={{ color: colors.text, fontSize: 13 }}
                    >
                      {t('ui.auth.googleBtn')}
                    </AppText>
                  </Pressable>
                </View>

                {/* Quick Demo Role Switcher Section inside the White Sheet */}
                <View
                  style={[
                    styles.demoSectionBox,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={styles.flex}>
                      <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                        {t('ui.auth.quickDemoTitle')}
                      </AppText>
                      <AppText variant="caption" style={{ fontSize: 11 }}>
                        {t('ui.auth.quickDemoSub')}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.miniIconBadge,
                        { backgroundColor: colors.primaryLight },
                      ]}
                    >
                      <Ionicons
                        name="flash-outline"
                        size={15}
                        color={colors.primary}
                      />
                    </View>
                  </View>

                  <View style={styles.demoRoleGrid}>
                    {demoRoles.map((r) => (
                      <Pressable
                        key={r.key}
                        onPress={() => {
                          haptics.medium();
                          quickDemoLogin(r.key);
                        }}
                        style={[
                          styles.demoRoleTile,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.demoRoleIcon,
                            { backgroundColor: r.accentBg },
                          ]}
                        >
                          <Ionicons
                            name={r.icon}
                            size={16}
                            color={r.accentColor}
                          />
                        </View>
                        <View style={styles.flex}>
                          <AppText
                            variant="bodyBold"
                            style={{ fontSize: 12 }}
                            numberOfLines={1}
                          >
                            {r.label}
                          </AppText>
                          <AppText
                            variant="caption"
                            style={{ fontSize: 10 }}
                            numberOfLines={1}
                          >
                            {r.sub}
                          </AppText>
                        </View>
                        <Ionicons
                          name="chevron-forward"
                          size={14}
                          color={colors.textMuted}
                        />
                      </Pressable>
                    ))}
                  </View>
                </View>
              </>
            ) : (
              /* =============================================================== */
              /* MODERN SIGN UP FORM INSIDE THE ROUNDED-TOP WHITE SHEET          */
              /* =============================================================== */
              <View style={styles.sheetSectionStack}>
              {/* Role Selection: Customer or Salon Owner */}
              <View style={{ gap: 10 }}>
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.text, fontSize: 13 }}
                >
                  {t('ui.auth.chooseRoleLabel')}
                </AppText>

                {(
                  [
                    {
                      key: 'CUSTOMER',
                      title: t('ui.auth.roleCustomerTitle'),
                      desc: t('ui.auth.roleCustomerDesc'),
                      icon: 'person-outline',
                    },
                    {
                      key: 'OWNER',
                      title: t('ui.auth.roleOwnerTitle'),
                      desc: t('ui.auth.roleOwnerDesc'),
                      icon: 'storefront-outline',
                    },
                  ] as const
                ).map((item) => {
                  const active = signupRole === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => {
                        haptics.selection();
                        setSignupRole(item.key);
                      }}
                      style={[
                        styles.modernRoleCard,
                        {
                          backgroundColor: active
                            ? colors.primaryLight
                            : colors.inputBackground,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.roleIconSquare,
                          {
                            backgroundColor: active
                              ? colors.primary
                              : colors.surface,
                            borderColor: active
                              ? colors.primary
                              : colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name={item.icon}
                          size={18}
                          color={active ? colors.onPrimary : colors.primary}
                        />
                      </View>
                      <View style={styles.flex}>
                        <AppText
                          variant="bodyBold"
                          style={{
                            fontSize: 13,
                            color: active ? colors.primary : colors.text,
                          }}
                        >
                          {item.title}
                        </AppText>
                        <AppText
                          variant="caption"
                          style={{
                            color: colors.textSecondary,
                            fontSize: 11,
                            lineHeight: 15,
                          }}
                        >
                          {item.desc}
                        </AppText>
                      </View>
                      <View
                        style={[
                          styles.modernCheckCircle,
                          {
                            borderColor: active
                              ? colors.primary
                              : colors.border,
                            backgroundColor: active
                              ? colors.primary
                              : colors.surface,
                          },
                        ]}
                      >
                        {active ? (
                          <Ionicons
                            name="checkmark"
                            size={12}
                            color={colors.onPrimary}
                          />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}

                {/* Note for Barbers & Receptionists */}
                <View
                  style={[
                    styles.staffHintBox,
                    {
                      backgroundColor: colors.infoLight,
                      borderColor: colors.infoBorder,
                    },
                  ]}
                >
                  <Ionicons
                    name="information-circle"
                    size={17}
                    color={colors.info}
                  />
                  <AppText
                    variant="caption"
                    style={{
                      color: colors.info,
                      flex: 1,
                      fontSize: 11,
                      lineHeight: 15,
                    }}
                  >
                    {t('ui.auth.staffSignupNote')}
                  </AppText>
                </View>
              </View>

              {/* Modern Sign Up Fields with Leading Icons */}
              <View style={{ gap: 6 }}>
                <AppText
                  variant="label"
                  style={{ color: colors.textSecondary, fontSize: 11 }}
                >
                  {t('ui.auth.fullNameLabel')}
                </AppText>
                <View
                  style={[
                    styles.modernInputRow,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor:
                        focusedField === 'su_name'
                          ? colors.primary
                          : colors.border,
                      borderWidth: focusedField === 'su_name' ? 1.5 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.inputLeadingIconBox,
                      {
                        backgroundColor:
                          focusedField === 'su_name'
                            ? colors.primaryLight
                            : colors.surface,
                      },
                    ]}
                  >
                    <Ionicons
                      name="person-outline"
                      size={16}
                      color={
                        focusedField === 'su_name'
                          ? colors.primary
                          : colors.textSecondary
                      }
                    />
                  </View>
                  <TextInput
                    value={signupName}
                    onChangeText={setSignupName}
                    onFocus={() => setFocusedField('su_name')}
                    onBlur={() => setFocusedField(null)}
                    placeholder={t('ui.auth.fullNamePlaceholder')}
                    placeholderTextColor={colors.placeholder}
                    style={[styles.modernTextInput, { color: colors.text }]}
                  />
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <AppText
                  variant="label"
                  style={{ color: colors.textSecondary, fontSize: 11 }}
                >
                  {t('ui.auth.phoneLabel')}
                </AppText>
                <View
                  style={[
                    styles.modernInputRow,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor:
                        focusedField === 'su_phone'
                          ? colors.primary
                          : colors.border,
                      borderWidth: focusedField === 'su_phone' ? 1.5 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.inputLeadingIconBox,
                      {
                        backgroundColor:
                          focusedField === 'su_phone'
                            ? colors.primaryLight
                            : colors.surface,
                      },
                    ]}
                  >
                    <Ionicons
                      name="call-outline"
                      size={16}
                      color={
                        focusedField === 'su_phone'
                          ? colors.primary
                          : colors.textSecondary
                      }
                    />
                  </View>
                  <TextInput
                    value={signupPhone}
                    onChangeText={setSignupPhone}
                    onFocus={() => setFocusedField('su_phone')}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="phone-pad"
                    placeholder={t('ui.auth.phonePlaceholder')}
                    placeholderTextColor={colors.placeholder}
                    style={[styles.modernTextInput, { color: colors.text }]}
                  />
                </View>
              </View>

              {/* Customer Location Picker (Map + Live GPS) */}
              {signupRole === 'CUSTOMER' ? (
                <View style={{ gap: 6 }}>
                  <AppText
                    variant="label"
                    style={{ color: colors.textSecondary, fontSize: 11 }}
                  >
                    {t('ui.location.yourLocationLabel')}
                  </AppText>
                  <View
                    style={[
                      styles.locationBox,
                      {
                        backgroundColor: colors.inputBackground,
                        borderColor: signupLocation
                          ? colors.primaryBorder
                          : colors.border,
                      },
                    ]}
                  >
                    <View style={styles.locationTopRow}>
                      <View
                        style={[
                          styles.inputLeadingIconBox,
                          {
                            backgroundColor: signupLocation
                              ? colors.primaryLight
                              : colors.surface,
                          },
                        ]}
                      >
                        <Ionicons
                          name="location-outline"
                          size={16}
                          color={
                            signupLocation
                              ? colors.primary
                              : colors.textSecondary
                          }
                        />
                      </View>
                      <View style={styles.flex}>
                        <AppText
                          variant="bodyBold"
                          style={{
                            fontSize: 12,
                            color: signupLocation
                              ? colors.text
                              : colors.placeholder,
                          }}
                          numberOfLines={1}
                        >
                          {signupLocation
                            ? signupLocation.label
                            : t('ui.location.notSelectedYet')}
                        </AppText>
                        <AppText variant="caption" style={{ fontSize: 10 }}>
                          {signupLocation
                            ? `${signupLocation.lat.toFixed(4)}, ${signupLocation.lng.toFixed(4)}`
                            : t('ui.location.nearbySalonsHint')}
                        </AppText>
                      </View>
                    </View>
                    <View style={styles.locationBtnRow}>
                      <Pressable
                        onPress={() => handleFetchGpsForSignup('USER')}
                        disabled={locatingTarget === 'USER'}
                        style={[
                          styles.locationActionBtn,
                          {
                            backgroundColor: colors.primaryLight,
                            borderColor: colors.primaryBorder,
                          },
                        ]}
                      >
                        {locatingTarget === 'USER' ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primary}
                          />
                        ) : (
                          <Ionicons
                            name="locate"
                            size={14}
                            color={colors.primary}
                          />
                        )}
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 11 }}
                        >
                          {t('ui.location.useCurrentGps')}
                        </AppText>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          haptics.light();
                          setMapPickerTarget('USER');
                        }}
                        style={[
                          styles.locationActionBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="map-outline"
                          size={14}
                          color={colors.text}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.text, fontSize: 11 }}
                        >
                          {t('ui.location.pickOnMapBtn')}
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : null}

              {signupRole === 'OWNER' ? (
                <>
                  <View style={{ gap: 6 }}>
                    <AppText
                      variant="label"
                      style={{ color: colors.textSecondary, fontSize: 11 }}
                    >
                      {t('ui.auth.salonNameLabel')}
                    </AppText>
                    <View
                      style={[
                        styles.modernInputRow,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor:
                            focusedField === 'su_salon'
                              ? colors.primary
                              : colors.border,
                          borderWidth: focusedField === 'su_salon' ? 1.5 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.inputLeadingIconBox,
                          {
                            backgroundColor:
                              focusedField === 'su_salon'
                                ? colors.primaryLight
                                : colors.surface,
                          },
                        ]}
                      >
                        <Ionicons
                          name="storefront-outline"
                          size={16}
                          color={
                            focusedField === 'su_salon'
                              ? colors.primary
                              : colors.textSecondary
                          }
                        />
                      </View>
                      <TextInput
                        value={signupSalonName}
                        onChangeText={setSignupSalonName}
                        onFocus={() => setFocusedField('su_salon')}
                        onBlur={() => setFocusedField(null)}
                        placeholder={t('ui.auth.salonNamePlaceholder')}
                        placeholderTextColor={colors.placeholder}
                        style={[styles.modernTextInput, { color: colors.text }]}
                      />
                    </View>
                  </View>

                  {/* Exact Salon Location Picker (Required for Salon Owner Registration) */}
                  <View style={{ gap: 6 }}>
                    <AppText
                      variant="label"
                      style={{ color: colors.textSecondary, fontSize: 11 }}
                    >
                      {t('ui.location.salonExactLocationLabel')}
                    </AppText>
                    <View
                      style={[
                        styles.locationBox,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: signupSalonLocation
                            ? colors.primaryBorder
                            : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.locationTopRow}>
                        <View
                          style={[
                            styles.inputLeadingIconBox,
                            {
                              backgroundColor: signupSalonLocation
                                ? colors.primaryLight
                                : colors.surface,
                            },
                          ]}
                        >
                          <Ionicons
                            name="pin-outline"
                            size={16}
                            color={
                              signupSalonLocation
                                ? colors.primary
                                : colors.textSecondary
                            }
                          />
                        </View>
                        <View style={styles.flex}>
                          <AppText
                            variant="bodyBold"
                            style={{
                              fontSize: 12,
                              color: signupSalonLocation
                                ? colors.text
                                : colors.placeholder,
                            }}
                            numberOfLines={1}
                          >
                            {signupSalonLocation
                              ? signupSalonLocation.label
                              : t('ui.location.tapToPinSalon')}
                          </AppText>
                          <AppText variant="caption" style={{ fontSize: 10 }}>
                            {signupSalonLocation
                              ? `${signupSalonLocation.lat.toFixed(5)}, ${signupSalonLocation.lng.toFixed(5)}`
                              : t('ui.location.salonExactHint')}
                          </AppText>
                        </View>
                      </View>
                      <View style={styles.locationBtnRow}>
                        <Pressable
                          onPress={() => handleFetchGpsForSignup('SALON')}
                          disabled={locatingTarget === 'SALON'}
                          style={[
                            styles.locationActionBtn,
                            {
                              backgroundColor: colors.primaryLight,
                              borderColor: colors.primaryBorder,
                            },
                          ]}
                        >
                          {locatingTarget === 'SALON' ? (
                            <ActivityIndicator
                              size="small"
                              color={colors.primary}
                            />
                          ) : (
                            <Ionicons
                              name="locate"
                              size={14}
                              color={colors.primary}
                            />
                          )}
                          <AppText
                            variant="label"
                            style={{ color: colors.primary, fontSize: 11 }}
                          >
                            {t('ui.location.useCurrentGps')}
                          </AppText>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            haptics.light();
                            setMapPickerTarget('SALON');
                          }}
                          style={[
                            styles.locationActionBtn,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <Ionicons
                            name="map-outline"
                            size={14}
                            color={colors.text}
                          />
                          <AppText
                            variant="label"
                            style={{ color: colors.text, fontSize: 11 }}
                          >
                            {t('ui.location.pickOnMapBtn')}
                          </AppText>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </>
              ) : null}

              <Pressable
                onPress={() => {
                  haptics.medium();
                  const res = startSignUp({
                    name: signupName,
                    phone: signupPhone,
                    accountRole: signupRole,
                    location: signupLocation ?? undefined,
                    salonName: signupSalonName,
                    salonLocation: signupSalonLocation ?? undefined,
                  });
                  if (!res.ok && res.errorKey) {
                    showToast({
                      title: t(res.errorKey as TranslationKey),
                      tone: 'warning',
                    });
                  }
                }}
                style={[
                  styles.gradientCtaBtn,
                  {
                    backgroundColor: colors.primary,
                    experimental_backgroundImage: gradients.brand,
                  },
                ]}
              >
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.onPrimary, fontSize: 14 }}
                >
                  {t('ui.auth.createAccountBtn')}
                </AppText>
                <View
                  style={[
                    styles.ctaArrowCircle,
                    { backgroundColor: colors.glass },
                  ]}
                >
                  <Ionicons
                    name="arrow-forward"
                    size={15}
                    color={colors.onPrimary}
                  />
                </View>
              </Pressable>

              <View style={styles.orRow}>
                <View
                  style={[styles.orLine, { backgroundColor: colors.divider }]}
                />
                <View
                  style={[
                    styles.orPill,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{ color: colors.textMuted, fontSize: 10 }}
                  >
                    {t('ui.auth.orDivider')}
                  </AppText>
                </View>
                <View
                  style={[styles.orLine, { backgroundColor: colors.divider }]}
                />
              </View>

              <Pressable
                onPress={() => {
                  haptics.light();
                  setGoogleSheetOpen(true);
                }}
                style={[
                  styles.modernGoogleBtn,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.googleLogoCircle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name="logo-google"
                    size={16}
                    color={colors.primary}
                  />
                </View>
                  <AppText
                    variant="bodyBold"
                    style={{ color: colors.text, fontSize: 13 }}
                  >
                    {t('ui.auth.googleBtn')}
                  </AppText>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      )}

      {/* =================================================================== */}
      {/* INTERACTIVE OPENSTREETMAP LOCATION PICKER MODAL                     */}
      {/* =================================================================== */}
      <LocationMapPicker
        visible={mapPickerTarget !== null}
        initialLocation={
          mapPickerTarget === 'SALON' ? signupSalonLocation : signupLocation
        }
        title={
          mapPickerTarget === 'SALON'
            ? t('ui.location.salonExactLocationLabel')
            : t('ui.location.yourLocationLabel')
        }
        subtitle={
          mapPickerTarget === 'SALON'
            ? t('ui.location.salonExactHint')
            : t('ui.location.nearbySalonsHint')
        }
        onClose={() => setMapPickerTarget(null)}
        onConfirm={(loc) => {
          if (mapPickerTarget === 'SALON') {
            setSignupSalonLocation(loc);
          } else {
            setSignupLocation(loc);
          }
          setMapPickerTarget(null);
        }}
      />

      {/* =================================================================== */}
      {/* GOOGLE ACCOUNT PICKER BOTTOM SHEET                                  */}
      {/* =================================================================== */}
      <BottomSheet
        visible={googleSheetOpen}
        onClose={() => setGoogleSheetOpen(false)}
        title={t('ui.auth.googleSheetTitle')}
        subtitle={t('ui.auth.googleSheetSub')}
      >
        {registeredUsers
          .filter((u) => Boolean(u.email))
          .map((u) => (
            <Pressable
              key={u.id}
              onPress={() => {
                haptics.medium();
                setGoogleSheetOpen(false);
                signInWithGoogle({
                  email: u.email,
                  name: u.name,
                  accountRole: u.accountRole,
                });
              }}
              style={[
                styles.googleAccountCard,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.demoRoleIcon,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <AppText variant="bodyBold" style={{ color: colors.primary }}>
                  {u.name.charAt(0)}
                </AppText>
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {u.name}
                </AppText>
                <AppText variant="caption" style={{ fontSize: 11 }}>
                  {u.email}
                </AppText>
              </View>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.textMuted}
              />
            </Pressable>
          ))}

        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.divider,
            paddingTop: spacing.md,
            gap: spacing.sm,
          }}
        >
          <View
            style={[
              styles.modernInputRow,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.inputLeadingIconBox,
                { backgroundColor: colors.surface },
              ]}
            >
              <Ionicons
                name="person-outline"
                size={15}
                color={colors.textSecondary}
              />
            </View>
            <TextInput
              value={customGmailName}
              onChangeText={setCustomGmailName}
              placeholder={t('ui.auth.googleCustomName')}
              placeholderTextColor={colors.placeholder}
              style={[styles.modernTextInput, { color: colors.text }]}
            />
          </View>
          <View
            style={[
              styles.modernInputRow,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.inputLeadingIconBox,
                { backgroundColor: colors.surface },
              ]}
            >
              <Ionicons
                name="mail-outline"
                size={15}
                color={colors.textSecondary}
              />
            </View>
            <TextInput
              value={customGmail}
              onChangeText={setCustomGmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder={t('ui.auth.googleCustomEmail')}
              placeholderTextColor={colors.placeholder}
              style={[styles.modernTextInput, { color: colors.text }]}
            />
          </View>
          <Pressable
            onPress={() => {
              const email = customGmail.trim();
              if (!email.includes('@')) {
                showToast({
                  title: t('ui.auth.errEnterIdentifier'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              setGoogleSheetOpen(false);
              signInWithGoogle({
                email,
                name: customGmailName.trim() || (email.split('@')[0] ?? 'User'),
                accountRole: authTab === 'SIGNUP' ? signupRole : 'CUSTOMER',
              });
            }}
            style={[
              styles.gradientCtaBtn,
              {
                backgroundColor: colors.primary,
                experimental_backgroundImage: gradients.brand,
              },
            ]}
          >
            <AppText
              variant="bodyBold"
              style={{ color: colors.onPrimary, fontSize: 13 }}
            >
              {t('ui.auth.googleUseCustom')}
            </AppText>
            <View
              style={[
                styles.ctaArrowCircle,
                { backgroundColor: colors.glass },
              ]}
            >
              <Ionicons
                name="arrow-forward"
                size={15}
                color={colors.onPrimary}
              />
            </View>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  splashContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  splashCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogoRing: {
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogoBox: {
    width: 78,
    height: 78,
    borderRadius: radius.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashSkeletonWrap: {
    marginTop: spacing.xxl,
    alignItems: 'center',
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md + 2,
    paddingBottom: spacing.xxl,
  },
  fullBleedScroll: {
    flexGrow: 1,
  },
  fullBleedHero: {
    height: 248,
    paddingHorizontal: spacing.lg,
    paddingBottom: 46,
    justifyContent: 'space-between',
  },
  roundedTopSheet: {
    flex: 1,
    marginTop: -30,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  sheetHandleBar: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 2,
  },
  sheetSectionStack: {
    gap: spacing.md + 2,
  },
  demoSectionBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md + 2,
    gap: spacing.md,
    marginTop: 4,
  },
  heroBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modernHero: {
    height: 172,
    padding: spacing.lg,
    justifyContent: 'space-between',
  },
  heroBrandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  heroBrandIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  segmentedContainer: {
    flexDirection: 'row',
    padding: 5,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: 6,
  },
  segmentedTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: radius.lg,
  },
  modernCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md + 2,
  },
  detectedKindBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  modernInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: spacing.sm,
  },
  inputLeadingIconBox: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modernTextInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 6,
  },
  matchedUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    padding: spacing.sm + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  matchedAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradientCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 13,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
  },
  ctaArrowCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  orLine: {
    flex: 1,
    height: 1,
  },
  orPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  modernGoogleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm + 2,
    paddingVertical: 11,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  googleLogoCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniIconBadge: {
    width: 28,
    height: 28,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoRoleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  demoRoleTile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  demoRoleIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modernRoleCard: {
    borderRadius: radius.lg,
    borderWidth: 1.5,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  roleIconSquare: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modernCheckCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staffHintBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  floatingBackBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  securityBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  otpHeroCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  otpInnerCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    position: 'relative',
  },
  otpDigitBox: {
    flex: 1,
    height: 54,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenOtpInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    opacity: 0,
  },
  otpHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  googleAccountCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  locationBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  locationTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  locationBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  locationActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
