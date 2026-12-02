import { Ionicons } from '@expo/vector-icons';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { useEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { canReviewRequest, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { getBookingIsoDate } from '../../utils/reportDates';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { appConfig } from '../../config/app';
import { SUPPORTED_LANGUAGES, useT } from '../../i18n';
import { normalizeDigits, useMockAppStore, type AppRole } from '../../store/mockAppStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { getTintedShadow, haptics, radius, spacing } from '../../ui';
import { AuthFlowView } from './AuthFlowView';
import { CustomerModeView } from './CustomerModeView';
import { StaffWorkspacesView } from './StaffWorkspacesView';

export function InteractiveAppShell() {
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  useEffect(() => {
    let pendingId: string | undefined;
    const openRequest = () => {
      if (!pendingId || AppState.currentState !== 'active') return;
      const state = useMockAppStore.getState();
      const booking = state.bookings.find((item) => item.id === pendingId && item.status === 'PENDING');
      pendingId = undefined;
      if (state.authStage === 'signedIn' && booking &&
        canReviewRequest(booking, state.role, getStaffWorkspaceMember(state))) {
        navigation.navigate('Requests', { branchId: booking.branchId });
      }
    };
    const unsubscribe = useMockAppStore.subscribe((next, previous) => {
      if (next.bookings === previous.bookings || next.authStage !== 'signedIn') return;
      const today = getLocalTodayIso();
      const member = getStaffWorkspaceMember(next);
      const booking = next.bookings.find((item) => item.status === 'PENDING' && getBookingIsoDate(item) === today &&
        canReviewRequest(item, next.role, member) &&
        previous.bookings.find((old) => old.id === item.id)?.status !== 'PENDING');
      if (!booking) return;
      pendingId = booking.id;
      openRequest();
    });
    const subscription = AppState.addEventListener('change', openRequest);
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [navigation]);

  const t = useT();
  const { colors, gradients, scheme, setPreference } = useTheme();
  const insets = useSafeAreaInsets();

  const authStage = useMockAppStore((s) => s.authStage);
  const currentUser = useMockAppStore((s) => s.currentUser);
  const role = useMockAppStore((s) => s.role);
  const ownerTab = useMockAppStore((s) => s.ownerTab);
  const switchRole = useMockAppStore((s) => s.switchRole);
  const signOutToAuth = useMockAppStore((s) => s.signOutToAuth);
  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const activeStaff = useMockAppStore(getStaffWorkspaceMember);

  const language = useSettingsStore((s) => s.language) ?? 'en';
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  // Show Splash / Sign In / Sign Up / OTP flow before entering app
  if (authStage !== 'signedIn') {
    return <AuthFlowView />;
  }

  const cycleLanguage = () => {
    haptics.selection();
    const idx = SUPPORTED_LANGUAGES.indexOf(language);
    const next =
      SUPPORTED_LANGUAGES[(idx + 1) % SUPPORTED_LANGUAGES.length] ?? 'en';
    setLanguage(next);
  };

  const toggleTheme = () => {
    haptics.selection();
    setPreference(scheme === 'dark' ? 'light' : 'dark');
  };

  // Check if the logged-in user holds a staff workspace (Owner or Accepted Barber/Receptionist)
  const myNormPhone = normalizeDigits(currentUser.phone);
  const myEmail = currentUser.email.trim().toLowerCase();
  const myAcceptedStaff = staff.find((st) => {
    if (st.inviteStatus !== 'ACCEPTED') return false;
    if (st.userId && st.userId === currentUser.id) return true;
    if (myNormPhone.length >= 9 && normalizeDigits(st.phone) === myNormPhone)
      return true;
    if (myEmail && st.email && st.email.toLowerCase() === myEmail) return true;
    return false;
  });

  const primaryStaffRole: AppRole | null =
    currentUser.accountRole === 'OWNER'
      ? 'owner'
      : myAcceptedStaff
        ? myAcceptedStaff.role === 'BARBER'
          ? 'barber'
          : 'receptionist'
        : null;

  const staffBranch = branches.find((b) => b.id === activeStaff?.assignedBranchId);

  let headerTitle: string = appConfig.name;
  let headerBadge: string = t('ui.role.customer');
  let headerSubtitle: string = t('ui.header.custSubtitle', {
    name: currentUser.name || 'Nimal Perera',
  });

  if (role === 'owner') {
    headerTitle = currentUser.salonName || 'Velvet Blade';
    headerBadge = t('ui.role.ownerShort');
    headerSubtitle = currentUser.name || 'Kasun Jayasuriya';
  } else if (role === 'receptionist') {
    headerTitle = t('ui.header.receptionTitle');
    headerBadge = t('ui.role.receptionist');
    headerSubtitle = staffBranch?.name ?? t('ui.header.unassigned');
  } else if (role === 'barber') {
    headerTitle = activeStaff?.name ?? currentUser.name;
    headerBadge = t('ui.role.barber');
    headerSubtitle = staffBranch?.name ?? t('ui.header.unassigned');
  }

  // In Owner mode, only show this top identity header on the Dashboard tab
  // (Floor Desk, Branches, and Catalog & Team have their own dedicated fixed top headers)
  const showGenericTopHeader =
    role !== 'owner' || ownerTab === 'dashboard' || ownerTab === 'profile';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 4),
        },
      ]}
    >
      {/* APP TOP HEADER (Shown on Owner Dashboard/Profile, Customer, Receptionist, and Barber) */}
      {showGenericTopHeader ? (
        <View
          style={[
            styles.topHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={[styles.headerLeft, styles.flex]}>
            <View
              style={[
                styles.brandMark,
                getTintedShadow(colors.primary, 'sm'),
                { backgroundColor: colors.primary, experimental_backgroundImage: gradients.brand },
              ]}
            >
              <AppText
                variant="heading3"
                style={{ color: colors.onPrimary, fontSize: 14 }}
              >
                {appConfig.name.charAt(0)}
              </AppText>
            </View>
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 14 }}
                  numberOfLines={1}
                >
                  {headerTitle}
                </AppText>
                <View
                  style={[
                    styles.roleBadge,
                    {
                      backgroundColor: colors.primaryLight,
                      borderColor: colors.primaryBorder,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{ color: colors.primary, fontSize: 10 }}
                  >
                    {headerBadge}
                  </AppText>
                </View>
              </View>
              <AppText
                variant="caption"
                style={{ fontSize: 11 }}
                numberOfLines={1}
              >
                {headerSubtitle}
              </AppText>
            </View>
          </View>

          {/* Right Control: Only Workspace <-> Customer Switcher if staff */}
          {primaryStaffRole ? (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  haptics.selection();
                  switchRole(
                    role === 'customer' ? primaryStaffRole : 'customer',
                  );
                }}
                style={[
                  styles.workspaceSwitchPill,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <Ionicons
                  name="swap-horizontal-outline"
                  size={13}
                  color={colors.primary}
                />
                <AppText
                  variant="label"
                  style={{ color: colors.primary, fontSize: 10 }}
                >
                  {role === 'customer'
                    ? t('ui.header.switchToWorkspace')
                    : t('ui.header.switchToCustomer')}
                </AppText>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* MAIN CONTENT & ROLE BOTTOM NAVIGATION */}
      <View style={styles.flex}>
        {role === 'customer' ? <CustomerModeView /> : <StaffWorkspacesView />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1 },
  topHeader: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  workspaceSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  headerChipBtn: {
    height: 30,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
