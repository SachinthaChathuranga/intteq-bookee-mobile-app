import { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { StaffWorkspaceTabs } from '../../navigation/workspaces/StaffWorkspaceTabs';
import { useBonusSettingsStore } from '../../features/salon/bonusSettingsStore';
import { getBranchBookingRequests, getStaffWorkspaceBranch, getStaffWorkspaceMember, isOwnedBranch, staffWorkspaceRoles } from '../../features/salon/staffScheduling';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { useMinuteClock } from '../../hooks/useMinuteClock';
import { appConfig } from '../../config/app';
import { useT } from '../../i18n';
import { normalizeDigits, type AppRole } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { getTintedShadow, haptics, radius, spacing, StatusDotLabel } from '../../ui';
import { AuthFlowView } from './AuthFlowView';
import { CustomerModeView } from './CustomerModeView';
import { StaffWorkspacesView } from './StaffWorkspacesView';
import { SuperAdminWorkspace } from './SuperAdminWorkspace';

export function InteractiveAppShell() {
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  const t = useT();
  const { colors, gradients } = useTheme();
  const insets = useSafeAreaInsets();

  const authStage = useInteractiveStore((s) => s.authStage);
  const currentUser = useInteractiveStore((s) => s.currentUser);
  const role = useInteractiveStore((s) => s.role);
  const ownerTab = useInteractiveStore((s) => s.ownerTab);
  const switchRole = useInteractiveStore((s) => s.switchRole);
  const activeBranch = useInteractiveStore(getStaffWorkspaceBranch);
  const staff = useInteractiveStore((s) => s.staff);
  const bookings = useInteractiveStore((s) => s.bookings);
  const activeStaff = useInteractiveStore(getStaffWorkspaceMember);
  const recordWorkdays = useInteractiveStore((s) => s.recordWorkdays);
  const bonusSettingsReady = useBonusSettingsStore((s) => s.hydrated);
  const today = getLocalTodayIso(useMinuteClock());
  const hasPendingSalon = useInteractiveStore((state) => state.role === 'owner' && state.branches.some((branch) =>
    !branch.archived && isOwnedBranch(branch, state.currentUser.id) && branch.publicationStatus === 'PENDING'));

  useEffect(() => {
    if (authStage === 'signedIn' && bonusSettingsReady) recordWorkdays();
  }, [authStage, bonusSettingsReady, currentUser.id, recordWorkdays, role, staff, today]);

  // Show Splash / Sign In / Sign Up / OTP flow before entering app
  if (authStage !== 'signedIn') {
    return <AuthFlowView />;
  }

  // Check if the logged-in user holds a staff workspace (Owner or Accepted Barber/Receptionist)
  const myNormPhone = normalizeDigits(currentUser.phone);
  const myEmail = currentUser.email.trim().toLowerCase();
  const myAcceptedStaff = staff.find((st) => {
    if (st.inviteStatus !== 'ACCEPTED') return false;
    if (st.userId) return st.userId === currentUser.id;
    if (myNormPhone.length >= 9 && normalizeDigits(st.phone) === myNormPhone)
      return true;
    if (myEmail && st.email && st.email.toLowerCase() === myEmail) return true;
    return false;
  });

  const primaryStaffRole: AppRole | null =
    currentUser.isSuperAdmin ? 'superAdmin' : currentUser.accountRole === 'OWNER'
      ? 'owner'
      : myAcceptedStaff ? staffWorkspaceRoles[myAcceptedStaff.role] : null;

  const staffBranch = activeBranch;
  const showStaffTabs = role === 'barber' || role === 'receptionist' || role === 'manager';
  const pendingCount = staffBranch
    ? getBranchBookingRequests(bookings, staffBranch.id, today, role, activeStaff)
        .filter((booking) => booking.status === 'PENDING').length
    : 0;

  let headerTitle: string = appConfig.name;
  let headerBadge: string = t('ui.role.customer');
  let headerSubtitle: string = t('ui.header.custSubtitle', {
    name: currentUser.name,
  });

  if (role === 'superAdmin') {
    headerBadge = t('ui.role.superAdmin');
    headerSubtitle = currentUser.name;
  } else if (role === 'owner') {
    headerTitle = currentUser.salonName || appConfig.name;
    headerBadge = t('ui.role.ownerShort');
    headerSubtitle = currentUser.name;
  } else if (showStaffTabs) {
    headerTitle = activeStaff?.name ?? currentUser.name;
    headerBadge = t(role === 'manager' ? 'ui.role.manager' : role === 'barber' ? 'ui.role.barber' : 'ui.role.receptionist');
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
          paddingBottom: showStaffTabs ? 0 : Math.max(insets.bottom, 4),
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
                  style={{ fontSize: 14, flexShrink: 1 }}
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

          {showStaffTabs && staffBranch ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('ui.payroll.requests')}
              accessibilityValue={pendingCount > 0 ? { text: t('ui.payroll.pendingCount', { count: pendingCount }) } : undefined}
              onPress={() => {
                haptics.selection();
                navigation.push('Requests', { branchId: staffBranch.id });
              }}
              style={({ pressed }) => [
                styles.headerBell,
                { backgroundColor: pressed ? colors.surfaceMuted : colors.primaryLight, borderColor: colors.primaryBorder },
              ]}
            >
              <Ionicons name="notifications-outline" size={20} color={colors.primary} />
              {pendingCount > 0 && (
                <View style={[styles.headerBellCount, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
                  <AppText variant="label" tone="onPrimary" style={styles.headerBellCountText}>{pendingCount}</AppText>
                </View>
              )}
            </Pressable>
          ) : role === 'customer' && primaryStaffRole ? (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  haptics.selection();
                  switchRole(primaryStaffRole);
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
                  {t('ui.header.switchToWorkspace')}
                </AppText>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {hasPendingSalon && ownerTab === 'dashboard' && (
        <View style={[styles.pendingNotice, { backgroundColor: colors.warningLight }]}>
          <StatusDotLabel label={t('ui.salon.pendingApproval')} tone="warning" />
          <AppText variant="caption">{t('ui.salon.signupReviewHint')}</AppText>
        </View>
      )}

      {/* MAIN CONTENT & ROLE BOTTOM NAVIGATION */}
      <View style={styles.flex}>
        {role === 'customer' && <CustomerModeView />}
        {role === 'owner' && <StaffWorkspacesView />}
        {role === 'superAdmin' && currentUser.isSuperAdmin && <SuperAdminWorkspace />}
        {showStaffTabs && <StaffWorkspaceTabs key={role} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pendingNotice: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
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
  headerBell: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBellCount: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 19,
    paddingHorizontal: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
  },
  headerBellCountText: { fontSize: 10 },
});
