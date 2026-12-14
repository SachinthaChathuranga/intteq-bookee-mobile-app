import { useQuery } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { bookingErrorKey, customerSlots } from '../../features/salon/bookeeActions';
import { branchDate } from '../../features/salon/bookeeModels';
import { useUnratedVisits } from '../../features/salon/bookeeReviews';
import { loadCustomerBookings, refreshWorkspace, useCustomerData } from '../../features/salon/bookeeWorkspace';
import { useInteractiveMode } from '../../store/interactiveStore';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModalToastViewport } from '../../ui/Toast';
import { AppText } from '../../components/AppText';
import { SUPPORTED_LANGUAGES, useT, type Language } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import { type AudienceFilter, type AudienceType, type FixedCategoryId, type SalonBooking, type ServiceIconName, type ServiceTone, type StaffMember } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useSettingsStore, type ThemePreference } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  Avatar,
  IconButton,
  BottomSheet,
  Button,
  Card,
  ConfirmationDialog,
  LocationMapPicker,
  MetaTag,
  SALON_COVERS,
  ServiceIconTile,
  SkeletonCard,
  StatusDotLabel,
  getShadow,
  haptics,
  radius,
  spacing,
  useToast,
  type StatusTone,
} from '../../ui';
import { SalonCardSkeleton } from '../../ui/InteractiveSkeletons';
import { useMinuteClock } from '../../hooks/useMinuteClock';
import { isPublishedBranch, isSameSalon } from '../../features/salon/onboarding';
import { branchOpenNow, canRequestOnlineBooking, formatBranchHours, getBranchBookingWindows } from '../../utils/branchHours';
import { bookingServiceIds, canCustomerChangeBookingTime, canTakeBookings, customerBarbersForServices, CUSTOMER_BOOKING_CHANGE_MINUTES } from '../../features/salon/staffScheduling';
import { useStaffHistoryName } from '../../features/salon/useStaffHistoryName';
import { evaluateTodayCustomerSlots, getLocalTodayIso, SCHEDULE_ACTIVE_STATUSES } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatBookingDate, getBookingIsoDate } from '../../utils/reportDates';
import { CustomerReviewSheet } from './CustomerReviewSheet';
import {
  fetchCurrentGpsLocation,
  formatDistanceKm,
  haversineDistanceKm,
  startLiveGpsWatch,
} from '../../utils/location';

/**
 * Quiet read-only audience label ("Men's", "Ladies", "Unisex") — styled as
 * understated metadata instead of a clickable button pill.
 */
export function AudienceBadge({
  audience,
  inverse = false,
}: {
  audience: AudienceType;
  inverse?: boolean;
}) {
  const t = useT();

  const label =
    audience === 'MENS'
      ? t('ui.aud.mens')
      : audience === 'LADIES'
        ? t('ui.aud.ladies')
        : t('ui.aud.unisex');

  const tone: StatusTone = 'muted';

  return (
    <MetaTag
      label={label}
      tone={tone}
      icon={
        audience === 'MENS'
          ? 'male-outline'
          : audience === 'LADIES'
            ? 'female-outline'
            : 'people-outline'
      }
      onDark={inverse}
    />
  );
}

/**
 * Minimalist icon tile for service cards (replaces the old colored text box).
 */
export function ServiceThumbBox({
  tone,
  label: _label,
  categoryId,
  iconName,
  size = 42,
}: {
  tone?: ServiceTone;
  label?: string;
  categoryId?: string;
  iconName?: ServiceIconName;
  size?: number;
}) {
  const resolvedCategoryId =
    categoryId ??
    (tone === 'purple'
      ? 'cat-package'
      : tone === 'warning' || tone === 'success'
        ? 'cat-special'
        : 'cat-standard');
  return (
    <ServiceIconTile
      categoryId={resolvedCategoryId}
      iconName={iconName}
      size={size}
    />
  );
}

export function getBranchCover(branchId: string, coverIndex?: number, coverUri?: string) {
  if (coverUri) return { uri: coverUri };
  if (typeof coverIndex === 'number' && coverIndex >= 0) {
    return SALON_COVERS[coverIndex % SALON_COVERS.length]!;
  }
  if (branchId === 'br-1') return SALON_COVERS[0]!;
  if (branchId === 'br-2') return SALON_COVERS[1]!;
  if (branchId === 'br-3') return SALON_COVERS[4]!;
  return SALON_COVERS[2]!;
}

const barberStatuses = {
  AVAILABLE: { label: 'ui.booking.barberAvailableNow', tone: 'success' },
  SERVING: { label: 'ui.booking.barberServing', tone: 'warning' },
  PAUSED: { label: 'shift.paused', tone: 'warning' },
  ON_SHIFT: { label: 'owner.status.onShift', tone: 'info' },
  OFF_SHIFT: { label: 'owner.status.off', tone: 'muted' },
  UNAVAILABLE: { label: 'ui.booking.barberUnavailable', tone: 'muted' },
} as const;

function CustomerBarberIdentity({ member, branchName }: { member: StaffMember; branchName?: string }) {
  const t = useT();
  const status = member.liveStatus ? barberStatuses[member.liveStatus]
    : member.onShift === undefined ? undefined : barberStatuses[member.onShift ? 'AVAILABLE' : 'OFF_SHIFT'];
  return <View style={[styles.rowGapSm, styles.flex]}>
    <Avatar name={member.name} uri={member.avatarUrl} size="sm" />
    <View style={styles.flex}>
      <AppText variant="bodyBold">{member.name}</AppText>
      {member.specialty ? <AppText variant="caption">{member.specialty}</AppText> : null}
      {branchName && <AppText variant="caption" tone="primary">{branchName}</AppText>}
      {status && <StatusDotLabel size="xs" tone={status.tone} label={t(status.label)} />}
      {member.rating != null && member.rating > 0 && <AppText variant="caption">{`★ ${member.rating.toFixed(1)}`}</AppText>}
    </View>
  </View>;
}

export function CustomerModeView() {
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  const isFocused = useIsFocused();
  const now = useMinuteClock();
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();

  const isLoading = useInteractiveStore((s) => s.isLoading);
  const triggerSkeleton = useInteractiveStore((s) => s.triggerSkeleton);
  const customerTab = useInteractiveStore((s) => s.customerTab);
  const switchCustomerTab = useInteractiveStore((s) => s.switchCustomerTab);
  const custAudience = useInteractiveStore((s) => s.custAudience);
  const setCustAudience = useInteractiveStore((s) => s.setCustAudience);
  const custSearch = useInteractiveStore((s) => s.custSearch);
  const setCustSearch = useInteractiveStore((s) => s.setCustSearch);
  const custBookingTab = useInteractiveStore((s) => s.custBookingTab);
  const setCustBookingTab = useInteractiveStore((s) => s.setCustBookingTab);
  const userLocation = useInteractiveStore((s) => s.userLocation);
  const setUserLocation = useInteractiveStore((s) => s.setUserLocation);

  const allBranches = useInteractiveStore((s) => s.branches);
  const staff = useInteractiveStore((s) => s.staff);
  const staffHistoryName = useStaffHistoryName();
  const demoBookings = useInteractiveStore((s) => s.bookings);
  const demo = useInteractiveMode((s) => s.demo);
  const { directory, branches: catalog, favouriteBarbers, bookings: savedBookings } = useCustomerData();
  const branches = useMemo(() => demo ? allBranches.filter(isPublishedBranch) : directory, [demo, allBranches, directory]);
  const bookings = demo ? demoBookings : savedBookings;
  const [refreshing, setRefreshing] = useState(false);
  const currentUser = useInteractiveStore((s) => s.currentUser);
  const branchOverlayOpen = useInteractiveStore((s) => s.bookingOverlayOpen || s.portfolioOverlayOpen);
  const unratedVisits = useUnratedVisits(currentUser.id, !demo);
  const [requestedReviewId, setRequestedReviewId] = useState<string | null>(null);
  const [deferredReviews, setDeferredReviews] = useState<Set<string>>(() => new Set());
  const { favoriteBranchIds: favoriteBranches, favoriteStaffIds: favoriteStaff } = currentUser;
  const switchRole = useInteractiveStore((s) => s.switchRole);
  const acceptMyStaffInvite = useInteractiveStore((s) => s.acceptMyStaffInvite);
  const declineMyStaffInvite = useInteractiveStore((s) => s.declineMyStaffInvite);

  const toggleSalonFav = useInteractiveStore((s) => s.toggleSalonFav);
  const toggleBarberFav = useInteractiveStore((s) => s.toggleBarberFav);
  const cancelBooking = useInteractiveStore((s) => s.cancelBooking);
  const acceptSuggestedTime = useInteractiveStore((s) => s.acceptSuggestedTime);
  const openRescheduleBookingFlow = useInteractiveStore((s) => s.openRescheduleBookingFlow);
  const openFullScreenSalonBooking = useInteractiveStore((s) => s.openFullScreenSalonBooking);
  const signOutToAuth = useInteractiveStore((s) => s.signOutToAuth);

  const openSalon = async (branchId: string, barberId?: string) => {
    if (await openFullScreenSalonBooking(branchId, barberId) === false) {
      showToast({ title: t('common.error.network'), tone: 'warning' });
    }
  };

  const refresh = async () => {
    if (demo) {
      triggerSkeleton(420);
      return;
    }
    setRefreshing(true);
    try {
      if (customerTab === 'bookings') await loadCustomerBookings();
      else await refreshWorkspace();
    } catch {
      showToast({ title: t('common.error.network'), tone: 'warning' });
    } finally {
      setRefreshing(false);
    }
  };

  const language = useSettingsStore((s) => s.language) ?? 'en';
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);

  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [searchLocationExpanded, setSearchLocationExpanded] = useState(false);
  const [refreshingGps, setRefreshingGps] = useState(false);

  // Automatically keep customer location updated live via GPS if permitted
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    let active = true;
    startLiveGpsWatch((loc) => {
      if (active) setUserLocation(loc, true);
    }, false).then((stop) => {
      if (!active && stop) {
        stop();
      } else {
        cleanup = stop;
      }
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [setUserLocation]);

  const openLocationPicker = () => {
    haptics.light();
    Keyboard.dismiss();
    setLocationPickerOpen(true);
  };

  const handleRefreshLiveGps = async () => {
    haptics.light();
    setRefreshingGps(true);
    const res = await fetchCurrentGpsLocation();
    setRefreshingGps(false);
    if (res.ok && res.location) {
      setUserLocation(res.location, true);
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

  const [cancelConfirmBookingId, setCancelConfirmBookingId] = useState<string | null>(null);
  const [cancellingBooking, setCancellingBooking] = useState(false);
  const [acceptingBookingId, setAcceptingBookingId] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [deletionConfirmOpen, setDeletionConfirmOpen] = useState(false);
  const [submittingDeletion, setSubmittingDeletion] = useState(false);
  const deletionRequest = useQuery({
    queryKey: ['bookee-my-deletion-request', currentUser.id],
    enabled: !demo && customerTab === 'profile' && Boolean(currentUser.id),
    queryFn: () => bookee<{ id: string; status: 'PENDING' | 'IN_REVIEW' | 'COMPLETED' | 'REJECTED'; requestedAt: string } | null>('/profile/deletion-request'),
  });
  const bookingToCancel = cancelConfirmBookingId
    ? bookings.find((b) => b.id === cancelConfirmBookingId) ?? null
    : null;
  const bookingToCancelBranch = bookingToCancel
    ? branches.find((br) => br.id === bookingToCancel.branchId)
    : null;
  const bookingToCancelBarber = bookingToCancel
    ? staff.find((st) => st.id === bookingToCancel.barberId)
    : null;
  const review = isFocused && !branchOverlayOpen && !locationPickerOpen && !bookingToCancel
    ? unratedVisits.find((visit) => visit.id === requestedReviewId) ??
      unratedVisits.find((visit) => !deferredReviews.has(visit.id))
    : undefined;

  const deferReviews = () => {
    setDeferredReviews((previous) => new Set([...previous, ...unratedVisits.map(({ id }) => id)]));
    setRequestedReviewId(null);
  };

  const handleToggleSalonFav = async (branchId: string) => {
    haptics.light();
    const added = (await toggleSalonFav(branchId));
    showToast({
      title: t(added === null ? 'ui.action.saveFailed' : added ? 'ui.toast.addedFav' : 'ui.toast.removedFav'),
      tone: added === null ? 'warning' : 'success',
    });
  };

  const handleToggleBarberFav = async (barberId: string) => {
    haptics.light();
    const added = (await toggleBarberFav(barberId));
    showToast({
      title: t(added === null ? 'ui.action.saveFailed' : added ? 'ui.toast.addedFav' : 'ui.toast.removedFav'),
      tone: added === null ? 'warning' : 'success',
    });
  };

  const myPendingInvite = staff.find((member) => member.inviteStatus === 'PENDING' && member.userId === currentUser.id);

  const isMyBooking = (booking: SalonBooking) => booking.customerId === currentUser.id;

  const today = getLocalTodayIso(now);
  const isUpcoming = (booking: SalonBooking) =>
    SCHEDULE_ACTIVE_STATUSES.has(booking.status) &&
      getBookingIsoDate(booking) >= (demo ? today : branchDate(now.toISOString(), booking.timeZone));
  const nextBooking = bookings.filter((booking) => isMyBooking(booking) && isUpcoming(booking))
    .sort((a, b) => (a.startsAt ?? '').localeCompare(b.startsAt ?? ''))[0];
  const nextBranch = nextBooking
    ? branches.find((b) => b.id === nextBooking.branchId)
    : null;

  // Filtered salons in Explore, sorted NEAREST-FIRST by distance from userLocation
  const q = custSearch.trim().toLowerCase();
  const filteredBranches = useMemo(() => {
    return branches
      .map((br) => ({
        branch: br,
        distanceKm: haversineDistanceKm(
          userLocation.lat,
          userLocation.lng,
          br.lat,
          br.lng,
        ),
      }))
      .filter(({ branch: br }) => {
        const matchAud = custAudience === 'ALL' || br.audience === custAudience;
        const matchQ =
          !q ||
          br.name.toLowerCase().includes(q) ||
          br.area.toLowerCase().includes(q);
        return matchAud && matchQ;
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [branches, custAudience, q, userLocation.lat, userLocation.lng]);

  const myBookings = bookings.filter((booking) => isMyBooking(booking) &&
    (custBookingTab === 'UPCOMING' ? isUpcoming(booking) : !isUpcoming(booking)));
  const bookingDateLabel = (booking: SalonBooking) => formatBookingDate(booking, t, now, language);

  const renderInviteRequestBanner = () => {
    if (!myPendingInvite) return null;
    const roleLabel =
      myPendingInvite.role === 'BARBER'
        ? t('ui.role.barberStylist')
        : t(myPendingInvite.role === 'MANAGER' ? 'ui.role.manager' : 'ui.role.receptionist');
    return (
      <View
        style={[
          styles.cardBox,
          {
            backgroundColor: colors.warningLight,
            borderColor: colors.warning,
            borderWidth: 1.5,
          },
        ]}
      >
        <View style={styles.rowGapSm}>
          <Ionicons name="mail-unread-outline" size={18} color={colors.warning} />
          <AppText
            variant="label"
            style={{ color: colors.warning, fontSize: 10 }}
          >
            {t('ui.invite.requestEyebrow')}
          </AppText>
        </View>
        <AppText variant="heading3" style={{ color: colors.text }}>
          {t('ui.invite.requestTitle', { role: roleLabel })}
        </AppText>
        <AppText variant="caption" style={{ color: colors.textSecondary }}>
          {t('ui.invite.requestDesc')}
        </AppText>
        <View style={styles.rowGapSm}>
          <Pressable
            disabled={inviteBusy}
            onPress={async () => {
              if (inviteBusy) return;
              setInviteBusy(true);
              try {
                if (!(await acceptMyStaffInvite(myPendingInvite.id))) {
                  showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
                  return;
                }
                haptics.success();
                showToast({
                  title: t('ui.invite.acceptedToast'),
                  tone: 'success',
                });
              } finally {
                setInviteBusy(false);
              }
            }}
            style={[
              styles.bookSlotBtn,
              styles.flex,
              {
                backgroundColor: colors.success,
                alignItems: 'center',
                paddingVertical: 10,
                opacity: inviteBusy ? 0.6 : 1,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.invite.acceptBtn')}
            </AppText>
          </Pressable>
          <Pressable
            disabled={inviteBusy}
            onPress={async () => {
              if (inviteBusy) return;
              setInviteBusy(true);
              haptics.light();
              try {
                const ok = await declineMyStaffInvite(myPendingInvite.id);
                if (ok === false) {
                  showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
                  return;
                }
                showToast({
                  title: t('ui.invite.declinedToast'),
                  tone: 'info',
                });
              } finally {
                setInviteBusy(false);
              }
            }}
            style={[
              styles.smallActionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                paddingVertical: 10,
                opacity: inviteBusy ? 0.6 : 1,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{ color: colors.danger, fontSize: 11 }}
            >
              {t('ui.invite.declineBtn')}
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  };

  const favSalons = branches.filter((b) => favoriteBranches?.includes(b.id));
  const favBarbers = !demo ? favouriteBarbers : staff.filter((member) => canTakeBookings(member) && favoriteStaff?.includes(member.id) &&
    !allBranches.some((branch) => branch.id === member.assignedBranchId && !isPublishedBranch(branch)));

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={demo ? isLoading : refreshing}
            onRefresh={() => { void refresh(); }}
            tintColor={colors.primary}
          />
        }
      >
        {/* 1A. EXPLORE TAB */}
        {customerTab === 'explore' ? (
          <View style={styles.sectionStack}>
            {/* Pending Salon Team Invitation Request Card */}
            {renderInviteRequestBanner()}

            {/* Next Appointment Banner */}
            {nextBooking ? (
              <Card
                variant="ink"
                padding="sm"
                style={[styles.rowGapSm, styles.nextBanner]}
                onPress={() => {
                  if (custBookingTab !== 'UPCOMING') setCustBookingTab('UPCOMING');
                  switchCustomerTab('bookings');
                }}
              >
                <Ionicons name="calendar-outline" size={18} color={colors.onInkMuted} accessible={false} />
                <View style={styles.flex}>
                  <AppText variant="bodyBold" numberOfLines={1} style={{ color: colors.onInk }}>
                    {t('home.upcomingAppointment')}
                  </AppText>
                  <View style={styles.rowGapSm}>
                    <AppText variant="caption" numberOfLines={1} style={[styles.flex, { color: colors.onInkMuted }]}>
                      {nextBranch?.name ?? nextBooking.branchName ?? t('term.salon')}
                    </AppText>
                    <AppText
                      variant="caption"
                      numberOfLines={1}
                      ellipsizeMode="head"
                      style={[styles.nextBannerTime, { color: colors.onInkMuted }]}
                    >
                      {`${bookingDateLabel(nextBooking)} · ${nextBooking.timeSlot}`}
                    </AppText>
                  </View>
                </View>
                <Ionicons name="arrow-forward" size={16} color={colors.onInk} accessible={false} />
              </Card>
            ) : null}

            <View
              style={[
                styles.exploreSearch,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
                getShadow(colors),
              ]}
            >
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={19} color={colors.primary} />
                <TextInput
                  accessibilityLabel={t('ui.cust.searchPlaceholder')}
                  value={custSearch}
                  onChangeText={setCustSearch}
                  placeholder={t('ui.cust.searchPlaceholder')}
                  placeholderTextColor={colors.placeholder}
                  returnKeyType="search"
                  style={[styles.searchInput, { color: colors.text }]}
                />
                {custSearch.length > 0 && (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('explore.clearSearch')} hitSlop={10} onPress={() => setCustSearch('')}>
                    <Ionicons name="close-circle" size={19} color={colors.textMuted} />
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('ui.location.yourLocationLabel')}
                  accessibilityState={{ expanded: searchLocationExpanded }}
                  onPress={() => {
                    haptics.selection();
                    setSearchLocationExpanded((expanded) => !expanded);
                  }}
                  style={({ pressed }) => [styles.searchLocationToggle, (pressed || searchLocationExpanded) && { backgroundColor: colors.primaryLight }]}
                >
                  <Ionicons name={searchLocationExpanded ? 'location' : 'location-outline'} size={19} color={colors.primary} />
                </Pressable>
              </View>
              {searchLocationExpanded && (
                <View style={[styles.searchLocationRow, { borderTopColor: colors.divider }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('ui.location.pickOnMapBtn')}
                    accessibilityValue={{ text: userLocation.label }}
                    onPress={openLocationPicker}
                    style={({ pressed }) => [styles.searchLocationButton, pressed && { backgroundColor: colors.primaryLight }]}
                  >
                    <Ionicons name="location-outline" size={17} color={colors.primary} />
                    <AppText variant="caption" tone="secondary" style={styles.shrink} numberOfLines={1}>
                      {userLocation.label}
                    </AppText>
                    <Ionicons name="chevron-down" size={13} color={colors.textMuted} />
                  </Pressable>
                  {userLocation.isLive && (
                    <View style={styles.searchGpsStatus}>
                      <StatusDotLabel label={t('ui.location.liveGpsTag')} tone="success" size="xs" />
                    </View>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('ui.location.useCurrentGps')}
                    accessibilityState={{ busy: refreshingGps, disabled: refreshingGps }}
                    disabled={refreshingGps}
                    onPress={handleRefreshLiveGps}
                    style={({ pressed }) => [styles.searchGpsButton, { borderStartColor: colors.divider }, pressed && { backgroundColor: colors.primaryLight }]}
                  >
                    {refreshingGps ? <ActivityIndicator size="small" color={colors.primary} /> : (
                      <Ionicons name="locate-outline" size={19} color={colors.primary} />
                    )}
                  </Pressable>
                </View>
              )}
            </View>

            {/* Audience Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalPills}
            >
              {(
                [
                  { key: 'ALL', label: t('ui.aud.all') },
                  { key: 'MENS', label: t('ui.aud.mens') },
                  { key: 'LADIES', label: t('ui.aud.ladies') },
                  { key: 'BOTH', label: t('ui.aud.unisex') },
                ] as { key: AudienceFilter; label: string }[]
              ).map((item) => {
                const active = custAudience === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      haptics.selection();
                      setCustAudience(item.key);
                    }}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{
                        color: active ? colors.onPrimary : colors.textSecondary,
                        fontSize: 12,
                      }}
                    >
                      {item.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Salons & Branches Header */}
            <View style={[styles.rowBetween, styles.wrap]}>
              <AppText variant="heading3">
                {t('ui.location.nearbySalonsHeader')}
              </AppText>
              <AppText variant="caption" style={{ color: colors.textMuted }}>
                {filteredBranches.length === 1
                  ? t('ui.cust.branchSingle')
                  : t('ui.cust.branchesCount', { count: filteredBranches.length })}
              </AppText>
            </View>

            {/* Salon Cards or Skeletons */}
            {isLoading ? (
              <View style={styles.sectionStack}>
                <SalonCardSkeleton />
                <SalonCardSkeleton />
              </View>
            ) : filteredBranches.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <AppText variant="caption" style={{ textAlign: 'center' }}>
                  {t('ui.cust.noSalonsFound')}
                </AppText>
              </View>
            ) : (
              filteredBranches.map(({ branch: br, distanceKm }) => {
                const branchBarbers = demo ? staff.filter(
                  (s) => canTakeBookings(s) && s.assignedBranchId === br.id,
                ) : catalog[br.id]?.barbers ?? [];
                const isOpen = branchOpenNow(br, now);
                return (
                  <Pressable
                    key={br.id}
                    accessibilityRole="button"
                    onPress={() => {
                      haptics.light();
                      void openSalon(br.id);
                    }}
                    style={({ pressed }) => [
                      styles.salonCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        experimental_backgroundImage: gradients.card,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                      },
                      getShadow(colors, 'sm'),
                    ]}
                  >
                    <AppImage
                      source={getBranchCover(br.id, br.coverIndex, br.coverUri)}
                      scrim="bottom"
                      borderRadius={radius.lg}
                      style={styles.salonCover}
                    >
                      <View style={styles.rowEnd}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('ui.booking.favoriteTag')}
                          accessibilityState={{ selected: favoriteBranches?.includes(br.id) }}
                          hitSlop={4}
                          onPress={(e) => {
                            e.stopPropagation();
                            handleToggleSalonFav(br.id);
                          }}
                          style={[
                            styles.heartCircle,
                            { backgroundColor: colors.glassStrong },
                          ]}
                        >
                          <Ionicons
                            name={favoriteBranches?.includes(br.id) ? 'heart' : 'heart-outline'}
                            size={16}
                            color={
                              favoriteBranches?.includes(br.id) ? colors.favourite : colors.ink
                            }
                          />
                        </Pressable>
                      </View>
                      <View style={[styles.salonCoverInfo, { backgroundColor: colors.overlay }]}>
                        <View style={styles.salonRating}>
                          {br.rating > 0 && <Ionicons name="star" size={13} color={colors.star} />}
                          <AppText variant="label" style={[styles.shrink, { color: colors.onInk }]}>
                            {br.rating > 0 ? `${br.rating.toFixed(1)} · ` : ''}{formatDistanceKm(distanceKm)}
                          </AppText>
                        </View>
                        <View style={styles.salonMetaLine}>
                          <StatusDotLabel
                            label={t(isOpen ? 'ui.status.openToday' : 'ui.status.closedToday')}
                            tone={isOpen ? 'success' : 'danger'}
                            onDark
                          />
                          <AudienceBadge audience={br.audience} inverse />
                        </View>
                      </View>
                    </AppImage>

                    <View style={styles.salonCardBody}>
                      <AppText variant="heading3" numberOfLines={2}>{br.name}</AppText>
                      <MetaTag label={br.area} tone="muted" icon="location-outline" />

                      <View style={[styles.rowGapSm, styles.salonTeam, { borderTopColor: colors.border }]}>
                        <View style={styles.avatarOverlapRow}>
                          {branchBarbers.slice(0, 3).map((b, idx) => (
                            <View
                              key={b.id}
                              style={[
                                styles.miniAvatar,
                                {
                                  backgroundColor: colors.secondaryLight,
                                  borderColor: colors.surface,
                                  marginLeft: idx === 0 ? 0 : -8,
                                },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.primary, fontSize: 10 }}
                              >
                                {b.name.charAt(0)}
                              </AppText>
                            </View>
                          ))}
                        </View>
                        <AppText
                          variant="caption"
                          style={{ color: colors.textSecondary, flex: 1 }}
                          numberOfLines={1}
                        >
                          <AppText
                            variant="label"
                            style={{ color: colors.text, fontSize: 11 }}
                          >
                            {t('ui.cust.barbersCount', {
                              count: demo ? branchBarbers.length : br.barberCount ?? branchBarbers.length,
                            })}
                          </AppText>
                          {` • ${t('ui.cust.servicesCount', {
                            count: demo ? br.assignedServiceIds.length : br.serviceCount ?? br.assignedServiceIds.length,
                          })}`}
                        </AppText>
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        ) : null}

        {/* 1B. BOOKINGS TAB */}
        {customerTab === 'bookings' ? (
          <View style={styles.sectionStack}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="heading2">{t('ui.cust.myBookings')}</AppText>
                <AppText variant="caption">{t('ui.cust.myBookingsSub')}</AppText>
              </View>
              <View
                style={[
                  styles.segWrap,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                {(['UPCOMING', 'PAST'] as const).map((tab) => {
                  const active = custBookingTab === tab;
                  return (
                    <Pressable
                      key={tab}
                      onPress={() => {
                        haptics.selection();
                        setCustBookingTab(tab);
                      }}
                      style={[
                        styles.segBtn,
                        active && { backgroundColor: colors.surface },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{
                          color: active ? colors.text : colors.textSecondary,
                          fontSize: 11,
                        }}
                      >
                        {tab === 'UPCOMING'
                          ? t('ui.cust.upcoming')
                          : t('ui.cust.past')}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {isLoading ? (
              <View style={styles.sectionStack}>
                <SkeletonCard />
                <SkeletonCard />
              </View>
            ) : myBookings.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <AppText variant="caption" style={{ textAlign: 'center' }}>
                  {t('ui.cust.noBookings')}
                </AppText>
              </View>
            ) : (
              myBookings.map((b) => {
                const br = branches.find((x) => x.id === b.branchId);
                const visitToRate = b.status === 'COMPLETED' ? unratedVisits.find((visit) =>
                  visit.appointmentId === b.id || (b.queueEntryId && visit.queueEntryId === b.queueEntryId)) : undefined;
                const bar = staff.find((x) => x.id === b.barberId);
                const suggestedBar = b.suggestedBarberId
                  ? staff.find((x) => x.id === b.suggestedBarberId)
                  : bar;
                const canCancel = b.canChange !== false && canCustomerChangeBookingTime(b, now);

                const statusMeta: { tone: StatusTone; label: string } =
                  b.status === 'PENDING'
                    ? {
                        tone: 'warning',
                        label: t('ui.approval.statusPending'),
                      }
                    : b.status === 'SUGGESTED'
                      ? {
                          tone: 'info',
                          label: t('ui.approval.statusSuggested'),
                        }
                      : b.status === 'IN_CHAIR'
                        ? {
                            tone: 'primary',
                            label: t('ui.approval.statusInChair'),
                          }
                        : b.status === 'COMPLETED'
                          ? {
                              tone: 'muted',
                              label: t('ui.approval.statusCompleted'),
                            }
                          : b.status === 'REJECTED'
                            ? {
                                tone: 'danger',
                                label: t('ui.approval.statusRejected'),
                              }
                            : b.status === 'CANCELLED'
                              ? {
                                  tone: 'danger',
                                  label: t('ui.approval.statusCancelled'),
                                }
                              : b.status === 'NO_SHOW'
                                ? {
                                    tone: 'warning',
                                    label: t('ui.noshow.confirmedBadge'),
                                  }
                                : b.noShowFlagged
                                  ? {
                                      tone: 'warning',
                                      label: t('ui.noshow.pendingBadge'),
                                    }
                                  : {
                                      tone: 'success',
                                      label: t('ui.approval.statusApproved'),
                                    };

                return (
                  <View
                    key={b.id}
                    style={[
                      styles.cardBox,
                      getShadow(colors, 'sm'),
                      {
                        backgroundColor: colors.surface,
                        experimental_backgroundImage: gradients.card,
                        borderColor:
                          b.status === 'SUGGESTED'
                            ? colors.infoBorder
                            : b.noShowFlagged
                              ? colors.warningBorder
                              : colors.border,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={[styles.appointmentDate, { backgroundColor: colors.primaryLight }]}>
                        <Ionicons name="time-outline" size={15} color={colors.primary} />
                        <AppText variant="label" tone="primary" style={styles.shrink}>
                          {`${bookingDateLabel(b)} • ${b.timeSlot}`}
                        </AppText>
                      </View>
                      <StatusDotLabel
                        label={statusMeta.label}
                        tone={statusMeta.tone}
                      />
                    </View>

                    {b.status === 'PENDING' ? (
                      <AppText
                        variant="caption"
                        style={{ color: colors.warning, fontSize: 11 }}
                      >
                        {b.requestedTarget === 'BARBER' && (bar?.name ?? b.historicalBarberName)
                          ? t('ui.approval.waitingBarberHint', { name: (bar?.name ?? b.historicalBarberName)! })
                          : t('ui.approval.waitingReceptionistHint')}
                      </AppText>
                    ) : null}

                    {b.shiftedByMinutes ? (
                      <AppText
                        variant="caption"
                        style={{ color: colors.info, fontSize: 11 }}
                      >
                        {t('ui.approval.shiftedNotice', {
                          mins: b.shiftedByMinutes,
                          slot: b.timeSlot,
                        })}
                      </AppText>
                    ) : null}

                    {b.status === 'SUGGESTED' && b.suggestedTimeSlot ? (
                      <View
                        style={[
                          styles.suggestedBox,
                          {
                            backgroundColor: colors.infoLight,
                            borderColor: colors.infoBorder,
                          },
                        ]}
                      >
                        <View style={styles.rowGapSm}>
                          <Ionicons
                            name="time-outline"
                            size={15}
                            color={colors.info}
                          />
                          <AppText
                            variant="bodyBold"
                            style={{ color: colors.info, fontSize: 12, flex: 1 }}
                          >
                            {t('ui.approval.suggestedSlotBanner', {
                              slot: b.suggestedTimeSlot,
                              barber: suggestedBar
                                ? suggestedBar.name
                                : b.historicalBarberName ?? t('ui.booking.anyBarber'),
                            })}
                          </AppText>
                        </View>
                        {b.suggestedNote ? (
                          <AppText
                            variant="caption"
                            style={{ color: colors.info, fontSize: 11 }}
                          >
                            {b.suggestedNote}
                          </AppText>
                        ) : null}
                        <View style={styles.rowGapSm}>
                          <Pressable
                            disabled={acceptingBookingId === b.id}
                            onPress={async () => {
                              if (acceptingBookingId === b.id) return;
                              setAcceptingBookingId(b.id);
                              try {
                                if (!(await acceptSuggestedTime(b.id))) {
                                  showToast({ title: t('ui.audit.bookingChanged'), tone: 'warning' });
                                  return;
                                }
                                haptics.success();
                                showToast({
                                  title: t('ui.approval.acceptedSuggestionToast', {
                                    slot: b.suggestedTimeSlot!,
                                  }),
                                  tone: 'success',
                                });
                              } finally {
                                setAcceptingBookingId(null);
                              }
                            }}
                            style={[
                              styles.smallActionBtn,
                              { backgroundColor: colors.primary, opacity: acceptingBookingId === b.id ? 0.6 : 1 },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.onPrimary, fontSize: 11 }}
                            >
                              {t('ui.approval.acceptNewTimeBtn')}
                            </AppText>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              haptics.medium();
                              setCancelConfirmBookingId(b.id);
                            }}
                            style={[
                              styles.smallActionBtn,
                              {
                                backgroundColor: colors.surface,
                                borderColor: colors.dangerBorder,
                                borderWidth: 1,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.danger, fontSize: 11 }}
                            >
                              {t('ui.cust.cancel')}
                            </AppText>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    {b.noShowFlagged && b.status === 'APPROVED' ? (
                      <AppText
                        variant="caption"
                        style={{
                          color: colors.warning,
                          fontSize: 11,
                          lineHeight: 15,
                        }}
                      >
                        {t('ui.noshow.pendingHint')}
                      </AppText>
                    ) : null}

                    <View>
                      <AppText variant="heading3">
                        {br?.name ?? b.branchName ?? t('term.salon')}
                      </AppText>
                      <AppText variant="caption">
                        {t('ui.cust.barberLabel', {
                          name:
                            b.requestedBarberId === 'ANY' &&
                            b.status === 'PENDING'
                              ? t('ui.booking.anyBarber')
                              : b.historicalBarberName ?? staffHistoryName(b.barberId) ?? t('ui.booking.anyBarber'),
                        })}
                      </AppText>
                    </View>

                    <View
                      style={[
                        styles.serviceSummaryChip,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.divider,
                        },
                      ]}
                    >
                      <AppText
                        variant="caption"
                        style={{ color: colors.textSecondary }}
                      >
                        {`${b.serviceNames.join(' + ')} • ${t('ui.booking.mins', {
                          mins: b.duration,
                        })}`}
                      </AppText>
                    </View>

                    <View style={styles.rowBetween}>
                      <AppText variant="bodyBold">
                        {formatCurrency(b.amount)}
                      </AppText>
                      {visitToRate && <Button label={t('ui.review.title')} size="sm" variant="secondary" fullWidth={false}
                        leftIcon="star-outline" onPress={() => setRequestedReviewId(visitToRate.id)} />}
                      {!canCancel && b.status === 'APPROVED' && isUpcoming(b) && !b.isWalkIn &&
                        <AppText variant="caption" style={styles.flex}>{t('ui.booking.changeCutoff', { minutes: CUSTOMER_BOOKING_CHANGE_MINUTES })}</AppText>}
                      {canCancel && b.status !== 'SUGGESTED' ? (
                        <View style={styles.rowGapSm}>
                          {b.status === 'APPROVED' && !(b.isWalkIn && b.joinedAt !== undefined) ? (
                            <Pressable
                              onPress={async () => {
                                haptics.light();
                                if (!(await openRescheduleBookingFlow(b.id))) showToast({ title: t('ui.audit.rescheduleUnavailable'), tone: 'warning' });
                              }}
                              style={[
                                styles.smallActionBtn,
                                {
                                  backgroundColor: colors.surfaceMuted,
                                  borderColor: colors.border,
                                  borderWidth: 1,
                                },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.text, fontSize: 11 }}
                              >
                                {t('ui.cust.reschedule')}
                              </AppText>
                            </Pressable>
                          ) : null}
                          <Pressable
                            onPress={() => {
                              haptics.medium();
                              setCancelConfirmBookingId(b.id);
                            }}
                            style={[
                              styles.smallActionBtn,
                              {
                                backgroundColor: colors.surface,
                                borderColor: colors.dangerBorder,
                                borderWidth: 1,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.danger, fontSize: 11 }}
                            >
                              {t('ui.cust.cancel')}
                            </AppText>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* 1C. PROFILE TAB (with My Favorites INLINE directly on Profile!) */}
        {customerTab === 'profile' ? (
          <View style={styles.sectionStack}>
            {/* Pending Salon Team Invitation Request Card */}
            {renderInviteRequestBanner()}

            {/* Profile Identity Card */}
            <View
              style={[
                styles.cardBoxRow,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  padding: spacing.lg,
                },
              ]}
            >
              <Avatar name={currentUser.name} uri={currentUser.avatarUrl} size="lg" />
              <View style={styles.flex}>
                <AppText variant="heading3">{currentUser.name}</AppText>
                {!!(currentUser.phone || currentUser.email) && <AppText variant="caption">{currentUser.phone || currentUser.email}</AppText>}
                <View style={{ marginTop: 4 }}>
                  <StatusDotLabel
                    label={t('ui.cust.verifiedMember')}
                    tone="success"
                    size="xs"
                  />
                </View>
              </View>
              <IconButton icon="pencil-outline" accessibilityLabel={t('ui.account.editProfile')}
                onPress={() => navigation.push('EditProfile')} />
            </View>

            {currentUser.isSuperAdmin && (
              <Card>
                <AppText variant="heading3">{t('profile.workspaces')}</AppText>
                <Button label={t('ui.role.superAdmin')} variant="secondary" size="sm"
                  leftIcon="shield-checkmark-outline" onPress={() => switchRole('superAdmin')} />
              </Card>
            )}

            {/* Saved / Live Location Card */}
            <View
              style={[
                styles.cardBoxRow,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.rowGapSm, styles.flex]}>
                <View
                  style={[
                    styles.locIconBox,
                    { backgroundColor: colors.primaryLight },
                  ]}
                >
                  <Ionicons name="location" size={16} color={colors.primary} />
                </View>
                <View style={styles.flex}>
                  <View style={styles.rowGapSm}>
                    <AppText variant="label" style={{ color: colors.textMuted, fontSize: 10 }}>
                      {t('ui.location.yourLocationLabel')}
                    </AppText>
                    {userLocation.isLive ? (
                      <StatusDotLabel
                        label={t('ui.location.liveGpsTag')}
                        tone="success"
                        size="xs"
                      />
                    ) : null}
                  </View>
                  <AppText variant="bodyBold" style={{ fontSize: 12 }} numberOfLines={1}>
                    {userLocation.label}
                  </AppText>
                </View>
              </View>
              <Pressable
                onPress={openLocationPicker}
                style={[
                  styles.locChangeBtn,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons name="map-outline" size={13} color={colors.text} />
                <AppText variant="label" style={{ color: colors.text, fontSize: 11 }}>
                  {t('ui.location.changeBtn')}
                </AppText>
              </Pressable>
            </View>

            {/* INLINE MY FAVORITES SECTION (No separate screen!) */}
            <View style={styles.subStack}>
              <View style={styles.rowBetween}>
                <View style={styles.rowGapSm}>
                  <Ionicons name="heart" size={15} color={colors.favourite} />
                  <AppText variant="heading3" style={{ fontSize: 14 }}>
                    {t('ui.cust.myFavorites')}
                  </AppText>
                </View>
                <AppText variant="caption" style={{ fontSize: 11 }}>
                  {t('ui.cust.favSummary', {
                    salons: favSalons.length,
                    barbers: favBarbers.length,
                  })}
                </AppText>
              </View>

              {/* Favourite Salons */}
              <AppText variant="label" style={{ color: colors.textMuted, fontSize: 10 }}>
                {t('ui.cust.favSalonsHeader')}
              </AppText>
              {favSalons.length === 0 ? (
                <View
                  style={[
                    styles.emptyBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText variant="caption" style={{ textAlign: 'center' }}>
                    {t('ui.cust.noFavSalons')}
                  </AppText>
                </View>
              ) : (
                favSalons.map((br) => {
                  const dist = haversineDistanceKm(
                    userLocation.lat,
                    userLocation.lng,
                    br.lat,
                    br.lng,
                  );
                  return (
                    <View
                      key={br.id}
                      style={[
                        styles.cardBoxRow,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.flex}>
                        <AppText
                          variant="bodyBold"
                          style={{ fontSize: 13 }}
                          numberOfLines={1}
                        >
                          {br.name}
                        </AppText>
                        <View style={styles.salonMetaLine}>
                          <AudienceBadge audience={br.audience} />
                          <AppText variant="caption" style={{ color: colors.textMuted }}>
                            •
                          </AppText>
                          <MetaTag
                            label={formatDistanceKm(dist)}
                            tone="primary"
                            icon="navigate-outline"
                          />
                        </View>
                      </View>
                      <View style={styles.rowGapSm}>
                        <Pressable
                          onPress={() => handleToggleSalonFav(br.id)}
                          style={[
                            styles.iconSquareBtn,
                            { backgroundColor: colors.dangerLight },
                          ]}
                        >
                          <Ionicons
                            name="heart"
                            size={16}
                            color={colors.favourite}
                          />
                        </Pressable>
                        <Pressable
                          onPress={() => void openSalon(br.id)}
                          style={[
                            styles.bookSlotBtn,
                            { backgroundColor: colors.primary },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{ color: colors.onPrimary, fontSize: 11 }}
                          >
                            {t('ui.cust.book')}
                          </AppText>
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}

              {/* Favourite Barbers */}
              <AppText
                variant="label"
                style={{ color: colors.textMuted, fontSize: 10, marginTop: 4 }}
              >
                {t('ui.cust.favBarbersHeader')}
              </AppText>
              {favBarbers.length === 0 ? (
                <View
                  style={[
                    styles.emptyBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText variant="caption" style={{ textAlign: 'center' }}>
                    {t('ui.cust.noFavBarbers')}
                  </AppText>
                </View>
              ) : (
                favBarbers.map((bar) => {
                  const br = branches.find(
                    (b) => b.id === bar.assignedBranchId,
                  );
                  return (
                    <View
                      key={bar.id}
                      style={[
                        styles.cardBoxRow,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <CustomerBarberIdentity member={bar} branchName={br?.name} />
                      <View style={styles.rowGapSm}>
                        <Pressable
                          onPress={() => handleToggleBarberFav(bar.id)}
                          style={[
                            styles.iconSquareBtn,
                            { backgroundColor: colors.dangerLight },
                          ]}
                        >
                          <Ionicons
                            name="heart"
                            size={16}
                            color={colors.favourite}
                          />
                        </Pressable>
                        {br ? (
                          <Pressable
                            onPress={() =>
                              void openSalon(br.id, bar.id)
                            }
                            style={[
                              styles.bookSlotBtn,
                              { backgroundColor: colors.primary },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{
                                color: colors.onPrimary,
                                fontSize: 11,
                              }}
                            >
                              {t('ui.cust.book')}
                            </AppText>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            {/* Account Preferences (with interactive Language & Theme switchers) */}
              <View
                style={[
                  styles.prefsCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.prefSection,
                    { borderBottomColor: colors.divider },
                  ]}
                >
                  <View style={styles.rowGapSm}>
                    <Ionicons
                      name="globe-outline"
                      size={16}
                      color={colors.primary}
                    />
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.appLanguage')}
                    </AppText>
                  </View>
                  <View style={styles.chipChoiceRow}>
                    {SUPPORTED_LANGUAGES.map((lang: Language) => {
                      const active = language === lang;
                      return (
                        <Pressable
                          key={lang}
                          onPress={() => {
                            haptics.selection();
                            setLanguage(lang);
                          }}
                          style={[
                            styles.choiceChip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.inputBackground,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{
                              color: active
                                ? colors.onPrimary
                                : colors.textSecondary,
                              fontSize: 11,
                            }}
                          >
                            {t(`language.${lang}` as TranslationKey)}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View
                  style={[
                    styles.prefSection,
                    { borderBottomColor: colors.divider },
                  ]}
                >
                  <View style={styles.rowGapSm}>
                    <Ionicons
                      name="contrast-outline"
                      size={16}
                      color={colors.primary}
                    />
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.appTheme')}
                    </AppText>
                  </View>
                  <View style={styles.chipChoiceRow}>
                    {(['light', 'dark', 'system'] as ThemePreference[]).map(
                      (th) => {
                        const active = theme === th;
                        return (
                          <Pressable
                            key={th}
                            onPress={() => {
                              haptics.selection();
                              setTheme(th);
                            }}
                            style={[
                              styles.choiceChip,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.inputBackground,
                                borderColor: active
                                  ? colors.primary
                                  : colors.border,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{
                                color: active
                                  ? colors.onPrimary
                                  : colors.textSecondary,
                                fontSize: 11,
                              }}
                            >
                              {t(`profile.theme.${th}` as TranslationKey)}
                            </AppText>
                          </Pressable>
                        );
                      },
                    )}
                  </View>
                </View>

                <View
                  style={[
                    styles.prefRow,
                    { borderBottomColor: colors.divider },
                  ]}
                >
                  <View style={styles.rowGapSm}>
                    <Ionicons
                      name="notifications-outline"
                      size={16}
                      color={colors.primary}
                    />
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.reminders')}
                    </AppText>
                  </View>
                  <StatusDotLabel
                    label={t('ui.cust.smsPushOn')}
                    tone="success"
                    size="xs"
                  />
                </View>

                <View style={styles.prefRowLast}>
                  <View style={styles.rowGapSm}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={16}
                      color={colors.primary}
                    />
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.paymentPref')}
                    </AppText>
                  </View>
                  <AppText variant="caption">{t('ui.cust.payAtSalon')}</AppText>
                </View>
              </View>

              {/* Account Deletion Request (Live Mode) */}
              {!demo && !currentUser.isSuperAdmin && (
                deletionRequest.data && ['PENDING', 'IN_REVIEW'].includes(deletionRequest.data.status) ? (
                  <Card padding="sm" style={styles.rowGapSm}>
                    <Ionicons name="time-outline" size={16} color={colors.warning} />
                    <AppText variant="caption" tone="warning" style={styles.flex}>
                      {t('ui.account.deleteAccountPending', {
                        status: t(deletionRequest.data.status === 'IN_REVIEW' ? 'ui.deletion.inReview' : 'ui.deletion.pending'),
                      })}
                    </AppText>
                  </Card>
                ) : (
                  <Button
                    label={t('ui.account.deleteAccount')}
                    variant="ghost"
                    leftIcon="trash-outline"
                    disabled={submittingDeletion}
                    onPress={() => setDeletionConfirmOpen(true)}
                  />
                )
              )}

              {/* Sign Out Button in Profile */}
              <Pressable
                onPress={() => {
                  haptics.medium();
                  signOutToAuth();
                }}
                style={[
                  styles.signOutProfileBtn,
                  {
                    backgroundColor: colors.dangerLight,
                    borderColor: colors.dangerBorder,
                  },
                ]}
              >
                <Ionicons
                  name="log-out-outline"
                  size={16}
                  color={colors.danger}
                />
                <AppText
                  variant="label"
                  style={{ color: colors.danger, fontSize: 12 }}
                >
                  {t('ui.header.signOut')}
                </AppText>
              </Pressable>
            </View>
        ) : null}
      </ScrollView>

      {/* BOTTOM NAVIGATION: CUSTOMER (3 TABS: Explore, Bookings, Profile) */}
      <View
        style={[
          styles.bottomNav,
          {
            backgroundColor: colors.tabBar,
            borderTopColor: colors.border,
          },
        ]}
      >
        {(
          [
            {
              key: 'explore',
              label: t('ui.cust.tab.explore'),
              icon: 'compass-outline',
              activeIcon: 'compass',
            },
            {
              key: 'bookings',
              label: t('ui.cust.tab.bookings'),
              icon: 'calendar-outline',
              activeIcon: 'calendar',
            },
            {
              key: 'profile',
              label: t('ui.cust.tab.profile'),
              icon: 'person-outline',
              activeIcon: 'person',
            },
          ] as const
        ).map((tab) => {
          const active = customerTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => {
                haptics.selection();
                switchCustomerTab(tab.key);
              }}
              style={styles.navTabBtn}
            >
              <View style={[styles.navIconPill, active && { backgroundColor: colors.primaryLight }]}>
                <Ionicons
                  name={active ? tab.activeIcon : tab.icon}
                  size={20}
                  color={active ? colors.primary : colors.textMuted}
                />
              </View>
              <AppText
                variant="label"
                style={{
                  color: active ? colors.primary : colors.textMuted,
                  fontSize: 10,
                  marginTop: 2,
                }}
              >
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {/* FULL-SCREEN OVERLAY: CUSTOMER SALON BOOKING & PORTFOLIO SCREEN */}
      <FullScreenSalonBookingModal now={now} />

      {review && <CustomerReviewSheet key={review.id} visit={review} userId={currentUser.id}
        onClose={deferReviews} onSaved={() => setRequestedReviewId(null)} />}

      {/* CUSTOMER LOCATION MAP PICKER */}
      <LocationMapPicker
        visible={locationPickerOpen}
        initialLocation={userLocation}
        title={t('ui.location.yourLocationLabel')}
        subtitle={t('ui.location.nearbySalonsHint')}
        onClose={() => setLocationPickerOpen(false)}
        onConfirm={(loc) => {
          setUserLocation(loc, false);
          setLocationPickerOpen(false);
          showToast({
            title: t('ui.location.gpsUpdatedToast', { area: loc.label }),
            tone: 'success',
          });
        }}
      />

      {/* CUSTOMER CANCEL BOOKING CONFIRMATION BOTTOM SHEET */}
      <BottomSheet
        visible={Boolean(bookingToCancel)}
        onClose={() => setCancelConfirmBookingId(null)}
        title={t('ui.delete.sheetTitle')}
        subtitle={t('ui.delete.sheetSub')}
        footer={
          <View style={styles.chipChoiceRow}>
            <Pressable
              onPress={() => setCancelConfirmBookingId(null)}
              style={[
                styles.choiceChip,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border,
                },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.text, fontSize: 12 }}
              >
                {t('common.back')}
              </AppText>
            </Pressable>
            <Pressable
              disabled={cancellingBooking}
              onPress={async () => {
                if (!bookingToCancel || cancellingBooking) return;
                setCancellingBooking(true);
                haptics.medium();
                try {
                  const cancelled = await cancelBooking(bookingToCancel.id);
                  setCancelConfirmBookingId(null);
                  showToast({
                    title: t(cancelled ? 'ui.toast.bookingCancelled' : 'ui.audit.bookingChanged'),
                    tone: 'warning',
                  });
                } finally {
                  setCancellingBooking(false);
                }
              }}
              style={[
                styles.choiceChip,
                {
                  backgroundColor: colors.danger,
                  borderColor: colors.danger,
                  opacity: cancellingBooking ? 0.6 : 1,
                },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 12 }}
              >
                {t('ui.delete.confirmBtn')}
              </AppText>
            </Pressable>
          </View>
        }
      >
        {bookingToCancel ? (
          <View style={{ gap: spacing.md }}>
            <View
              style={[
                styles.cardBox,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <AppText
                  variant="label"
                  style={{ color: colors.textMuted, fontSize: 10 }}
                >
                  {t('ui.delete.itemToDeleteLabel')}
                </AppText>
                <View
                  style={[
                    styles.pill,
                    { backgroundColor: colors.dangerLight },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{ color: colors.danger, fontSize: 9 }}
                  >
                    {`${bookingDateLabel(bookingToCancel)} • ${bookingToCancel.timeSlot}`}
                  </AppText>
                </View>
              </View>
              <AppText variant="heading3">
                {bookingToCancelBranch?.name ?? bookingToCancel.branchName ?? t('term.salon')}
              </AppText>
              <AppText variant="caption" style={{ color: colors.textSecondary }}>
                {`${t('ui.cust.barberLabel', {
                  name: bookingToCancelBarber?.name ?? bookingToCancel.historicalBarberName ?? t('ui.booking.anyBarber'),
                })} • ${bookingToCancel.serviceNames.join(' + ')} • ${formatCurrency(
                  bookingToCancel.amount,
                )}`}
              </AppText>
            </View>

            <View
              style={[
                styles.cardBox,
                {
                  backgroundColor: colors.dangerLight,
                  borderColor: colors.dangerBorder,
                },
              ]}
            >
              <View style={styles.rowGapSm}>
                <Ionicons
                  name="warning-outline"
                  size={18}
                  color={colors.danger}
                />
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.danger, fontSize: 12, flex: 1 }}
                >
                  {t('ui.delete.warningTitle')}
                </AppText>
              </View>
              <AppText
                variant="caption"
                style={{ color: colors.danger, fontSize: 11, lineHeight: 16 }}
              >
                {t('ui.delete.warningBooking')}
              </AppText>
            </View>
          </View>
        ) : null}
      </BottomSheet>

      <ConfirmationDialog
        visible={deletionConfirmOpen}
        title={t('ui.account.deleteAccount')}
        description={t('ui.account.deleteAccountConfirm')}
        confirmLabel={t('common.confirm')}
        cancelLabel={t('common.cancel')}
        tone="danger"
        loading={submittingDeletion}
        onCancel={() => { if (!submittingDeletion) setDeletionConfirmOpen(false); }}
        onConfirm={async () => {
          if (submittingDeletion) return;
          setSubmittingDeletion(true);
          try {
            await bookee('/profile/deletion-request', 'POST', { confirm: true });
            setDeletionConfirmOpen(false);
            await deletionRequest.refetch();
            showToast({ title: t('ui.account.deleteAccountSubmitted'), tone: 'success' });
          } catch {
            showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
          } finally {
            setSubmittingDeletion(false);
          }
        }}
      />
    </View>
  );
}

function FullScreenSalonBookingModal({ now }: { now: Date }) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const bookingVisible = useInteractiveStore((s) => s.bookingOverlayOpen);
  const portfolioVisible = useInteractiveStore((s) => s.portfolioOverlayOpen);
  const visible = bookingVisible || portfolioVisible;
  const bookingFlow = useInteractiveStore((s) => s.bookingFlow);
  const demo = useInteractiveMode((state) => state.demo);
  const detail = useCustomerData((state) => state.branches[bookingFlow.branchId]);
  const branches = useInteractiveStore((s) => s.branches);
  const staff = useInteractiveStore((s) => s.staff);
  const { favoriteBranchIds: favoriteBranches, favoriteStaffIds: favoriteStaff } = useInteractiveStore((s) => s.currentUser);
  const demoBookings = useInteractiveStore((s) => s.bookings);
  const savedBookings = useCustomerData((state) => state.bookings);
  const bookings = demo ? demoBookings : savedBookings;
  const masterServices = useInteractiveStore((s) => s.masterServices);
  const userLocation = useInteractiveStore((s) => s.userLocation);

  const closeFullScreenSalonBooking = useInteractiveStore(
    (s) => s.closeFullScreenSalonBooking,
  );
  const openFullScreenSalonPortfolio = useInteractiveStore(
    (s) => s.openFullScreenSalonPortfolio,
  );
  const closeFullScreenSalonPortfolio = useInteractiveStore(
    (s) => s.closeFullScreenSalonPortfolio,
  );
  const toggleSalonFav = useInteractiveStore((s) => s.toggleSalonFav);
  const toggleBarberFav = useInteractiveStore((s) => s.toggleBarberFav);
  const goToBookingStep = useInteractiveStore((s) => s.goToBookingStep);
  const setBookingBarber = useInteractiveStore((s) => s.setBookingBarber);
  const setBookingCategory = useInteractiveStore((s) => s.setBookingCategory);
  const toggleBookingService = useInteractiveStore((s) => s.toggleBookingService);
  const setBookingTimeSlot = useInteractiveStore((s) => s.setBookingTimeSlot);
  const confirmCustomerAppointment = useInteractiveStore(
    (s) => s.confirmCustomerAppointment,
  );
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const branch = demo ? branches.find((b) => b.id === bookingFlow.branchId && isPublishedBranch(b)) : detail?.branch;
  const demoDrawerClosed = useInteractiveStore((state) => Boolean(state.cashierVerifications[`${bookingFlow.branchId}:${getLocalTodayIso(now)}`]));
  const drawerClosed = demo ? demoDrawerClosed : branch?.cashierClosed;
  const onlineBookingAvailable = branch !== undefined && !drawerClosed && canRequestOnlineBooking(branch, now);

  const branchServices = useMemo(
    () =>
      !demo ? detail?.services ?? [] : branch
        ? masterServices.filter((s) => branch.assignedServiceIds.includes(s.id))
        : [],
    [demo, detail, branch, masterServices],
  );

  const pickedServices = useMemo(
    () =>
      branchServices.filter((s) => bookingFlow.selectedServiceIds.includes(s.id)),
    [branchServices, bookingFlow.selectedServiceIds],
  );
  const previous = bookings.find((booking) => booking.id === bookingFlow.reschedulingBookingId);
  const branchBarbers = customerBarbersForServices(demo
    ? staff.filter((s) => canTakeBookings(s) && s.inviteStatus !== 'PENDING' && s.assignedBranchId === branch?.id)
    : detail?.barbers ?? [], 'ANY', []).sort((a, b) => Number(!!favoriteStaff?.includes(b.id)) - Number(!!favoriteStaff?.includes(a.id)));
  const chosenBarbers = customerBarbersForServices(branchBarbers, bookingFlow.barberId, []);
  const selectedBarberUnavailable = !bookingFlow.reschedulingBookingId && bookingFlow.barberId !== 'ANY' && !chosenBarbers.length;
  const canContinue = onlineBookingAvailable && (Boolean(bookingFlow.reschedulingBookingId) || chosenBarbers.length > 0);
  const hasMatchingServices = customerBarbersForServices(chosenBarbers, bookingFlow.barberId, bookingFlow.selectedServiceIds).length > 0;
  const originalIds = previous ? bookingServiceIds(previous, pickedServices) : [];
  const keepOriginal = previous && (!demo || (pickedServices.length > 0 && originalIds.length === pickedServices.length));
  const totalAmount = keepOriginal ? previous.amount : pickedServices.reduce((sum, service) => sum + service.price, 0);
  const totalDuration = keepOriginal ? previous.duration : pickedServices.reduce((sum, service) => sum + service.duration, 0);

  // Evaluate today-only slots (>= exact current time + 60 mins) matched to selected service duration
  const demoEvaluatedSlots = useMemo(() => {
    if (!branch || drawerClosed) return [];
    const eligible = staff.filter((member) => canTakeBookings(member) && member.assignedBranchId === branch.id &&
      pickedServices.every((service) => !member.assignedServiceIds || member.assignedServiceIds.includes(service.id)));
    if (!eligible.some((member) => bookingFlow.barberId === 'ANY' || bookingFlow.barberId === member.id)) return [];
    const all = evaluateTodayCustomerSlots({
      branchId: branch.id,
      barberId: bookingFlow.barberId,
      durationMinutes: totalDuration || 30,
      barbers: eligible,
      bookings,
      ignoreBookingId: bookingFlow.reschedulingBookingId,
      windows: getBranchBookingWindows(branch, now),
      now,
    });
    // For "Any Barber", show slots where a barber is free or has a tight gap
    if (bookingFlow.barberId === 'ANY') {
      return all.filter((s) => s.state !== 'CONFLICT');
    }
    return all;
  }, [
    branch,
    drawerClosed,
    bookingFlow.barberId,
    bookingFlow.reschedulingBookingId,
    now,
    totalDuration,
    pickedServices,
    staff,
    bookings,
  ]);

  const slots = useQuery({
    queryKey: ['bookee-slots', bookingFlow.branchId, bookingFlow.barberId, bookingFlow.selectedServiceIds, bookingFlow.reschedulingBookingId],
    enabled: !demo && visible && bookingFlow.step >= 3 && (Boolean(bookingFlow.reschedulingBookingId) || (pickedServices.length > 0 && hasMatchingServices)),
    queryFn: () => customerSlots(bookingFlow),
    refetchInterval: 30_000,
  });
  const evaluatedSlots = demo ? demoEvaluatedSlots : (hasMatchingServices || bookingFlow.reschedulingBookingId ? slots.data ?? [] : []);

  const selectedEvaluatedSlot =
    evaluatedSlots.find((s) => s.slot === bookingFlow.timeSlot) ?? null;

  // Ensure a valid today slot is selected when entering Step 3
  useEffect(() => {
    if (visible && selectedBarberUnavailable && bookingFlow.step !== 1) goToBookingStep(1);
  }, [visible, selectedBarberUnavailable, bookingFlow.step, goToBookingStep]);

  useEffect(() => {
    if (!visible || bookingFlow.step !== 3 || evaluatedSlots.length === 0) return;
    const stillValid = evaluatedSlots.some(
      (s) => s.slot === bookingFlow.timeSlot,
    );
    if (!stillValid) {
      const preferred =
        evaluatedSlots.find((s) => s.state === 'FREE') ?? evaluatedSlots[0];
      if (preferred) {
        setBookingTimeSlot(preferred.slot);
      }
    }
  }, [
    visible,
    bookingFlow.step,
    bookingFlow.timeSlot,
    evaluatedSlots,
    setBookingTimeSlot,
  ]);

  if (!visible || !branch) return null;

  const branchDistanceKm = haversineDistanceKm(
    userLocation.lat,
    userLocation.lng,
    branch.lat,
    branch.lng,
  );

  // Fixed 3 catalog tabs: All / Special / Packages
  const fixedCatalogTabs: { id: 'ALL' | FixedCategoryId; label: string }[] = [
    { id: 'ALL', label: t('ui.catalog.tabAll') },
    { id: 'cat-special', label: t('ui.catalog.tabSpecial') },
    { id: 'cat-package', label: t('ui.catalog.tabPackages') },
  ];
  const activeCatId: 'ALL' | FixedCategoryId =
    bookingFlow.activeCatId === 'cat-special' ||
    bookingFlow.activeCatId === 'cat-package'
      ? bookingFlow.activeCatId
      : 'ALL';
  const visibleServices = branchServices.filter((service) =>
    (activeCatId === 'ALL' || service.categoryId === activeCatId) &&
    (bookingFlow.selectedServiceIds.includes(service.id) ||
      customerBarbersForServices(chosenBarbers, bookingFlow.barberId, [...bookingFlow.selectedServiceIds, service.id]).length > 0));


  const selectedBarberObj =
    bookingFlow.barberId === 'ANY'
      ? null
      : branchBarbers.find((s) => s.id === bookingFlow.barberId);

  const requestTargetLabel =
    selectedBarberObj &&
    selectedBarberObj.hasSmartphone &&
    selectedBarberObj.inviteStatus === 'ACCEPTED'
      ? selectedBarberObj.name
      : t('ui.role.receptionist');

  const handleNext = () => {
    if (!canContinue) return;
    if (bookingFlow.step > 1 && !bookingFlow.reschedulingBookingId && !hasMatchingServices) {
      showToast({ title: t('ui.booking.noMatchingBarber'), tone: 'warning' });
      goToBookingStep(2);
      return;
    }
    haptics.light();
    if (bookingFlow.step === 1) {
      goToBookingStep(2);
    } else if (bookingFlow.step === 2) {
      if (bookingFlow.selectedServiceIds.length === 0 && !bookingFlow.reschedulingBookingId) {
        showToast({ title: t('ui.toast.selectOneService'), tone: 'warning' });
        return;
      }
      goToBookingStep(3);
    } else {
      if (bookingFlow.selectedServiceIds.length === 0 && !bookingFlow.reschedulingBookingId) {
        showToast({ title: t('ui.toast.selectOneService'), tone: 'warning' });
        goToBookingStep(2);
        return;
      }
      if (!selectedEvaluatedSlot) {
        showToast({ title: t(!demo && slots.isLoading ? 'app.loading' : 'ui.booking.noSlotsToday'), tone: 'warning' });
        return;
      }
      setConfirmSheetOpen(true);
    }
  };

  const handleRequestClose = () => {
    if (portfolioVisible) {
      closeFullScreenSalonPortfolio();
    } else {
      closeFullScreenSalonBooking();
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={handleRequestClose}
    >
      {portfolioVisible ? (
        <SalonPortfolioContent now={now} />
      ) : (
        <View
          style={[
            styles.flex,
            { backgroundColor: colors.background, paddingBottom: insets.bottom },
          ]}
        >
          {/* Clean Decluttered Hero Cover Photo */}
          <AppImage
            source={getBranchCover(branch.id, branch.coverIndex, branch.coverUri)}
            scrim="strong"
            style={[styles.fsbHero, { paddingTop: Math.max(insets.top, 12) }]}
          >
            <View style={styles.rowBetween}>
              <Pressable
                onPress={closeFullScreenSalonBooking}
                style={[
                  styles.heroCircleBtn,
                  { backgroundColor: colors.glassStrong },
                ]}
              >
                <Ionicons name="arrow-back" size={18} color={colors.text} />
              </Pressable>

              <Pressable
                onPress={async () => {
                  haptics.light();
                  const added = await toggleSalonFav(branch.id);
                  if (added === null) {
                    showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
                    return;
                  }
                  showToast({
                    title: added
                      ? t('ui.toast.addedFav')
                      : t('ui.toast.removedFav'),
                    tone: 'success',
                  });
                }}
                style={[
                  styles.heroCircleBtn,
                  { backgroundColor: colors.glassStrong },
                ]}
              >
                <Ionicons
                  name={favoriteBranches?.includes(branch.id) ? 'heart' : 'heart-outline'}
                  size={18}
                  color={
                    favoriteBranches?.includes(branch.id) ? colors.favourite : colors.textSecondary
                  }
                />
              </Pressable>
            </View>

            <View style={{ gap: 6 }}>
              {/* Tappable Salon Name + ">" icon opens Salon Portfolio & Info */}
              <Pressable
                onPress={() => {
                  haptics.light();
                  openFullScreenSalonPortfolio();
                }}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.heroNameLink,
                  { opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <AppText
                  variant="heading2"
                  style={{ color: colors.onInk, flexShrink: 1 }}
                  numberOfLines={1}
                >
                  {branch.name}
                </AppText>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={colors.onInk}
                />
              </Pressable>

              {/* Calm non-button metadata row: Status · Type · Rating · Distance */}
              <View style={styles.heroMetaRow}>
                <StatusDotLabel
                  label={
                    branchOpenNow(branch, now)
                      ? t('ui.status.openToday')
                      : t('ui.status.closedToday')
                  }
                  tone={branchOpenNow(branch, now) ? 'success' : 'danger'}
                  onDark
                  size="xs"
                />
                <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                  •
                </AppText>
                <AudienceBadge audience={branch.audience} inverse />
                {branch.rating > 0 && <>
                  <AppText variant="caption" style={{ color: colors.onGlassMuted }}>•</AppText>
                  <AppText variant="label" style={{ color: colors.star, fontSize: 11 }}>
                    {`★ ${branch.rating.toFixed(1)}`}
                  </AppText>
                </>}
                <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                  •
                </AppText>
                <AppText
                  variant="caption"
                  style={{ color: colors.onGlassMuted, fontSize: 11 }}
                >
                  {formatDistanceKm(branchDistanceKm)}
                </AppText>
              </View>
            </View>
          </AppImage>

        {!onlineBookingAvailable && (
          <View style={[styles.onlineBookingNotice, { backgroundColor: colors.warningLight }]}>
            <Ionicons name="information-circle-outline" size={16} color={colors.warning} />
            <AppText accessibilityLiveRegion="polite" variant="caption" tone="warning" style={styles.flex}>
              {t(drawerClosed ? 'ui.booking.cashierClosed'
                : branch.onlineBookingsPaused ? 'ui.owner.onlineBookingsPaused' : 'ui.booking.outsideHours')}
            </AppText>
          </View>
        )}

        {/* 3-Step Indicator Bar */}
        <View
          style={[
            styles.stepBar,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          {(
            [
              { step: 1, label: t('ui.booking.step1') },
              { step: 2, label: t('ui.booking.step2') },
              { step: 3, label: t('ui.booking.step3') },
            ] as const
          ).map((item) => {
            const isCurrent = bookingFlow.step === item.step;
            const isDone = bookingFlow.step > item.step;
            const locked = Boolean(bookingFlow.reschedulingBookingId && item.step < 3) ||
              (!bookingFlow.reschedulingBookingId && item.step === 3 && pickedServices.length === 0);
            return (
              <Pressable
                key={item.step}
                disabled={locked}
                onPress={() => { if (!locked) goToBookingStep(item.step); }}
                style={[
                  styles.stepPill,
                  {
                    backgroundColor: isCurrent
                      ? colors.primary
                      : isDone
                        ? colors.successLight
                        : colors.surfaceMuted,
                    borderColor: isDone ? colors.successBorder : colors.border,
                    borderWidth: isDone ? 1 : 0,
                    opacity: locked ? 0.55 : 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: isCurrent
                      ? colors.onPrimary
                      : isDone
                        ? colors.success
                        : colors.textMuted,
                    fontSize: 11,
                  }}
                >
                  {item.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {/* Scrollable Step Content */}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* STEP 1: SELECT BARBER */}
          {bookingFlow.step === 1 ? (
            <View style={styles.subStack}>
              {selectedBarberUnavailable && <AppText variant="caption" tone="warning">{t('ui.booking.chooseAnotherBarber')}</AppText>}
              <View style={styles.rowBetween}>
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {t('ui.booking.selectBarber')}
                </AppText>
                <AppText variant="caption" style={{ fontSize: 10 }}>
                  {t('ui.booking.favPinned')}
                </AppText>
              </View>

              {/* Any Available Barber */}
              <Pressable
                onPress={() => setBookingBarber('ANY')}
                style={[
                  styles.optionCard,
                  {
                    backgroundColor:
                      bookingFlow.barberId === 'ANY'
                        ? colors.primaryLight
                        : colors.surface,
                    borderColor:
                      bookingFlow.barberId === 'ANY'
                        ? colors.primary
                        : colors.border,
                  },
                ]}
              >
                <View style={[styles.rowGapSm, styles.flex]}>
                  <View
                    style={[
                      styles.initialSquare,
                      { backgroundColor: colors.surfaceMuted },
                    ]}
                  >
                    <AppText variant="bodyBold">★</AppText>
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                      {t('ui.booking.anyBarber')}
                    </AppText>
                    <AppText variant="caption">
                      {t('ui.booking.anyBarberSub')}
                    </AppText>
                  </View>
                </View>
                <View
                  style={[
                    styles.radioCircle,
                    {
                      borderColor:
                        bookingFlow.barberId === 'ANY'
                          ? colors.primary
                          : colors.border,
                      backgroundColor:
                        bookingFlow.barberId === 'ANY'
                          ? colors.primary
                          : colors.surface,
                    },
                  ]}
                />
              </Pressable>

              {/* Branch Barbers */}
              {branchBarbers.length === 0 && <AppText variant="caption">{t('ui.booking.noMatchingBarber')}</AppText>}
              {branchBarbers.map((b) => {
                const selected = bookingFlow.barberId === b.id;
                return (
                  <Pressable
                    key={b.id}
                    onPress={() => setBookingBarber(b.id)}
                    style={[
                      styles.optionCard,
                      {
                        backgroundColor: selected
                          ? colors.primaryLight
                          : colors.surface,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <CustomerBarberIdentity member={b} />

                    <View style={styles.rowGapSm}>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          haptics.light();
                          void toggleBarberFav(b.id);
                        }}
                        style={[
                          styles.iconSquareBtn,
                          {
                            backgroundColor: favoriteStaff?.includes(b.id)
                              ? colors.dangerLight
                              : colors.surfaceMuted,
                          },
                        ]}
                      >
                        <Ionicons
                          name={favoriteStaff?.includes(b.id) ? 'heart' : 'heart-outline'}
                          size={14}
                          color={
                            favoriteStaff?.includes(b.id) ? colors.favourite : colors.textMuted
                          }
                        />
                      </Pressable>
                      <View
                        style={[
                          styles.radioCircle,
                          {
                            borderColor: selected
                              ? colors.primary
                              : colors.border,
                            backgroundColor: selected
                              ? colors.primary
                              : colors.surface,
                          },
                        ]}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* STEP 2: SELECT SERVICES (Fixed 3 Catalog Tabs: All / Special / Packages) */}
          {bookingFlow.step === 2 ? (
            <View style={styles.subStack}>
              <View style={styles.rowBetween}>
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {t('ui.booking.chooseServices')}
                </AppText>
                <AppText variant="caption" style={{ fontSize: 10 }}>
                  {t('ui.booking.tapMultiple')}
                </AppText>
              </View>

              <View style={styles.fixedCatRow}>
                {fixedCatalogTabs.map((tab) => {
                  const active = activeCatId === tab.id;
                  return (
                    <Pressable
                      key={tab.id}
                      onPress={() => {
                        haptics.selection();
                        setBookingCategory(tab.id);
                      }}
                      style={[
                        styles.fixedCatBtn,
                        {
                          backgroundColor: active
                            ? colors.primary
                            : colors.surface,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{
                          color: active
                            ? colors.onPrimary
                            : colors.textSecondary,
                          fontSize: 12,
                        }}
                      >
                        {tab.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              {visibleServices.length === 0 ? (
                <View
                  style={[
                    styles.emptyBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText variant="caption" style={{ textAlign: 'center' }}>
                    {t('ui.owner.noServicesInCategory')}
                  </AppText>
                </View>
              ) : (
                visibleServices.map((s) => {
                  const checked = bookingFlow.selectedServiceIds.includes(s.id);
                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => {
                        haptics.selection();
                        toggleBookingService(s.id);
                      }}
                      style={[
                        styles.optionCard,
                        {
                          backgroundColor: checked
                            ? colors.primaryLight
                            : colors.surface,
                          borderColor: checked ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View style={[styles.rowGapSm, styles.flex]}>
                        <ServiceIconTile
                          categoryId={s.categoryId}
                          iconName={s.icon}
                        />
                        <View style={styles.flex}>
                          <AppText
                            variant="bodyBold"
                            style={{ fontSize: 13 }}
                            numberOfLines={2}
                          >
                            {s.name}
                          </AppText>
                          <AppText variant="caption">
                            {t('ui.booking.mins', { mins: s.duration })}
                          </AppText>
                        </View>
                      </View>
                      <View style={styles.rowGapSm}>
                        <AppText
                          variant="bodyBold"
                          style={{ color: colors.success, fontSize: 12 }}
                        >
                          {formatCurrency(s.price)}
                        </AppText>
                        <View
                          style={[
                            styles.checkboxSquare,
                            {
                              backgroundColor: checked
                                ? colors.primary
                                : colors.surface,
                              borderColor: checked
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          {checked ? (
                            <Ionicons
                              name="checkmark"
                              size={13}
                              color={colors.onPrimary}
                            />
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>
          ) : null}

          {/* STEP 3: TODAY-ONLY TIME SLOTS (Min 1 Hour Lead Time + Duration/Gap Check) */}
          {bookingFlow.step === 3 ? (
            <View style={styles.sectionStack}>
              {bookingFlow.reschedulingBookingId ? (
                <View
                  style={[
                    styles.rescheduleBanner,
                    {
                      backgroundColor: colors.infoLight,
                      borderColor: colors.infoBorder,
                    },
                  ]}
                >
                  <Ionicons name="time-outline" size={16} color={colors.info} />
                  <AppText
                    variant="label"
                    style={{ color: colors.info, fontSize: 11 }}
                  >
                    {t('ui.booking.rescheduleModePill')}
                  </AppText>
                </View>
              ) : null}

              <View style={styles.subStack}>
                <View style={styles.rowBetween}>
                  <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                    {t('ui.booking.todaySlotsTitle')}
                  </AppText>
                  <StatusDotLabel
                    label={t('ui.booking.leadTimeHint')}
                    tone="info"
                    size="xs"
                  />
                </View>

                <AppText variant="caption" style={{ fontSize: 11 }}>
                  {t('ui.booking.durationMatchHint', {
                    mins: totalDuration || 30,
                  })}
                </AppText>

                {evaluatedSlots.length === 0 ? (
                  <View
                    style={[
                      styles.emptyBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <AppText variant="caption" style={{ textAlign: 'center' }}>
                      {t(!demo && slots.isError ? 'common.error.network' : !demo && slots.isLoading ? 'app.loading' : 'ui.booking.noSlotsToday')}
                    </AppText>
                  </View>
                ) : (
                  <View style={styles.slotsGrid}>
                    {evaluatedSlots.map((item) => {
                      const active = bookingFlow.timeSlot === item.slot;
                      const isTight = item.state === 'TIGHT_GAP';
                      const isConflict = item.state === 'CONFLICT';
                      return (
                        <Pressable
                          key={item.slot}
                          onPress={() => {
                            haptics.selection();
                            setBookingTimeSlot(item.slot);
                          }}
                          style={[
                            styles.slotCell,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : isTight
                                  ? colors.warningLight
                                  : isConflict
                                    ? colors.surfaceMuted
                                    : colors.surface,
                              borderColor: active
                                ? colors.primary
                                : isTight
                                  ? colors.warningBorder
                                  : isConflict
                                    ? colors.dangerBorder
                                    : colors.border,
                            },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{
                              color: active
                                ? colors.onPrimary
                                : isTight
                                  ? colors.warning
                                  : isConflict
                                    ? colors.danger
                                    : colors.text,
                              fontSize: 11,
                            }}
                          >
                            {item.slot}
                          </AppText>
                          {isTight || isConflict ? (
                            <View style={styles.slotWarnRow}>
                              <Ionicons
                                name="alert-circle-outline"
                                size={10}
                                color={
                                  active
                                    ? colors.onPrimary
                                    : isTight
                                      ? colors.warning
                                      : colors.danger
                                }
                              />
                              <AppText
                                variant="caption"
                                style={{
                                  fontSize: 9,
                                  color: active
                                    ? colors.onPrimary
                                    : isTight
                                      ? colors.warning
                                      : colors.danger,
                                }}
                              >
                                {isTight
                                  ? t('ui.booking.tightGapShort')
                                  : t('ui.booking.busyShort')}
                              </AppText>
                            </View>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                {/* Small Gap or Busy Warning Banner */}
                {selectedEvaluatedSlot?.state === 'TIGHT_GAP' ? (
                  <View
                    style={[
                      styles.warningBannerBox,
                      {
                        backgroundColor: colors.warningLight,
                        borderColor: colors.warningBorder,
                      },
                    ]}
                  >
                    <Ionicons
                      name="alert-circle-outline"
                      size={16}
                      color={colors.warning}
                    />
                    <AppText
                      variant="caption"
                      style={{
                        color: colors.warning,
                        flex: 1,
                        fontSize: 11,
                        lineHeight: 16,
                      }}
                    >
                      {t('ui.booking.tightGapWarning')}
                    </AppText>
                  </View>
                ) : selectedEvaluatedSlot?.state === 'CONFLICT' ? (
                  <View
                    style={[
                      styles.warningBannerBox,
                      {
                        backgroundColor: colors.dangerLight,
                        borderColor: colors.dangerBorder,
                      },
                    ]}
                  >
                    <Ionicons
                      name="warning-outline"
                      size={16}
                      color={colors.danger}
                    />
                    <AppText
                      variant="caption"
                      style={{
                        color: colors.danger,
                        flex: 1,
                        fontSize: 11,
                        lineHeight: 16,
                      }}
                    >
                      {t('ui.booking.conflictWarning')}
                    </AppText>
                  </View>
                ) : null}

                {/* Approval routing info */}
                <View
                  style={[
                    styles.approvalInfoRow,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={15}
                    color={colors.primary}
                  />
                  <AppText
                    variant="caption"
                    style={{
                      color: colors.textSecondary,
                      flex: 1,
                      fontSize: 11,
                      lineHeight: 15,
                    }}
                  >
                    {t('ui.approval.requestRouteHint', {
                      target: requestTargetLabel,
                    })}
                  </AppText>
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {/* Bottom Sticky Action Bar (No Back btn; hide price/duration until services are selected) */}
        <View
          style={[
            styles.stickyFooter,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
            },
          ]}
        >
          {pickedServices.length > 0 ? (
            <View>
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {t('ui.booking.selectedTotal')}
              </AppText>
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {`${formatCurrency(totalAmount)} • ${t('ui.booking.mins', {
                  mins: totalDuration,
                })}`}
              </AppText>
            </View>
          ) : null}
          <Pressable
            disabled={!canContinue}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canContinue }}
            onPress={handleNext}
            style={[
              styles.footerNextBtn,
              pickedServices.length === 0 && styles.flex,
              { backgroundColor: colors.primary, opacity: canContinue ? 1 : 0.5 },
            ]}
          >
            <AppText
              variant="label"
              style={{
                color: colors.onPrimary,
                fontSize: 12,
                textAlign: 'center',
              }}
            >
              {bookingFlow.step === 1
                ? t('ui.booking.selectServicesBtn')
                : bookingFlow.step === 2
                  ? t('ui.booking.selectTimeSlotBtn')
                  : t('ui.booking.sendRequestBtn')}
            </AppText>
          </Pressable>
        </View>

        {/* Booking Request Summary Confirmation Bottom Form Sheet */}
        <BottomSheet
          visible={confirmSheetOpen}
          inModal
          onClose={() => { if (!submittingBooking) setConfirmSheetOpen(false); }}
          title={t('ui.booking.confirmSheetTitle')}
          subtitle={t('ui.approval.confirmSheetSub', {
            target: requestTargetLabel,
          })}
          footer={
            <Pressable
              disabled={submittingBooking || !canContinue || !selectedEvaluatedSlot}
              accessibilityRole="button"
              accessibilityState={{ disabled: submittingBooking || !canContinue || !selectedEvaluatedSlot }}
              onPress={async () => {
                if (submittingBooking) return;
                setSubmittingBooking(true);
                try {
                  const result = await Promise.resolve(confirmCustomerAppointment(selectedEvaluatedSlot && 'startAt' in selectedEvaluatedSlot
                    ? selectedEvaluatedSlot.startAt : undefined)).catch((error: unknown) => {
                    showToast({ title: t(bookingErrorKey(error)), tone: 'warning' });
                    void slots.refetch();
                    return undefined;
                  });
                  setConfirmSheetOpen(false);
                  if (result === undefined) return;
                  if (!result) {
                    showToast({ title: t('ui.booking.slotChanged'), tone: 'warning' });
                    return;
                  }
                  haptics.success();
                  const { slot, isReschedule, routedTo } = result;
                  showToast({
                    title: isReschedule
                      ? t('ui.toast.rescheduledTo', { slot })
                      : routedTo === 'BARBER'
                        ? t('ui.approval.sentToBarberToast', { slot })
                        : t('ui.approval.sentToReceptionistToast', { slot }),
                    tone: 'success',
                  });
                } finally {
                  setSubmittingBooking(false);
                }
              }}
              style={[
                styles.confirmSheetBtn,
                { backgroundColor: colors.primary, opacity: canContinue && selectedEvaluatedSlot ? 1 : 0.5 },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 13 }}
              >
                {bookingFlow.reschedulingBookingId
                  ? t('ui.booking.confirmRescheduleBtn')
                  : t('ui.booking.sendRequestBtn')}
              </AppText>
            </Pressable>
          }
        >
          <View
            style={[
              styles.cardBox,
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
              {t('ui.booking.summaryTitle')}
            </AppText>
            <View style={styles.rowBetween}>
              <AppText variant="caption">{t('ui.booking.branchLabel')}</AppText>
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                {branch.name}
              </AppText>
            </View>
            <View style={styles.rowBetween}>
              <AppText variant="caption">{t('ui.booking.barberCol')}</AppText>
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                {selectedBarberObj
                  ? selectedBarberObj.name
                  : t('ui.booking.anyBarber')}
              </AppText>
            </View>
            <View style={styles.rowBetween}>
              <AppText variant="caption">{t('ui.booking.servicesCol')}</AppText>
              <AppText
                variant="caption"
                style={{
                  color: colors.text,
                  fontWeight: '600',
                  maxWidth: '65%',
                  textAlign: 'right',
                }}
              >
                {pickedServices.map((s) => s.name).join(', ')}
              </AppText>
            </View>
            <View style={styles.rowBetween}>
              <AppText variant="caption">{t('ui.booking.dateSlotCol')}</AppText>
              <AppText
                variant="bodyBold"
                style={{ color: colors.primary, fontSize: 12 }}
              >
                {`${t('ui.owner.date.today')} • ${bookingFlow.timeSlot}`}
              </AppText>
            </View>
            <View
              style={[
                styles.rowBetween,
                {
                  borderTopWidth: 1,
                  borderTopColor: colors.divider,
                  paddingTop: spacing.sm,
                  marginTop: 4,
                },
              ]}
            >
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                {t('ui.booking.totalPayable')}
              </AppText>
              <AppText variant="heading3" style={{ color: colors.success }}>
                {`${formatCurrency(totalAmount)} (${t('ui.booking.mins', { mins: totalDuration })})`}
              </AppText>
            </View>
          </View>
        </BottomSheet>
      </View>
      )}
      <ModalToastViewport visible={visible} />
    </Modal>
  );
}

function SalonPortfolioContent({ now }: { now: Date }) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const bookingFlow = useInteractiveStore((s) => s.bookingFlow);
  const demo = useInteractiveMode((state) => state.demo);
  const detail = useCustomerData((state) => state.branches[bookingFlow.branchId]);
  const directory = useCustomerData((state) => state.directory);
  const branches = useInteractiveStore((s) => s.branches);
  const staff = useInteractiveStore((s) => s.staff);
  const favoriteStaff = useInteractiveStore((s) => s.currentUser.favoriteStaffIds);
  const masterServices = useInteractiveStore((s) => s.masterServices);

  const closeFullScreenSalonPortfolio = useInteractiveStore(
    (s) => s.closeFullScreenSalonPortfolio,
  );
  const openFullScreenSalonBooking = useInteractiveStore(
    (s) => s.openFullScreenSalonBooking,
  );
  const toggleBarberFav = useInteractiveStore((s) => s.toggleBarberFav);

  const branch = demo ? branches.find((b) => b.id === bookingFlow.branchId && isPublishedBranch(b)) : detail?.branch;
  const demoDrawerClosed = useInteractiveStore((state) => Boolean(state.cashierVerifications[`${bookingFlow.branchId}:${getLocalTodayIso(now)}`]));
  const drawerClosed = demo ? demoDrawerClosed : branch?.cashierClosed;
  if (!branch) return null;

  const services = demo ? masterServices.filter((s) => branch.assignedServiceIds.includes(s.id)) : detail?.services ?? [];
  const barbers = demo ? staff.filter(
    (s) => canTakeBookings(s) && s.assignedBranchId === branch.id,
  ) : detail?.barbers ?? [];
  const otherBranches = (demo ? branches : directory).filter(
    (b) => b.id !== branch.id && isPublishedBranch(b) && isSameSalon(branch, b),
  );

  return (
    <View
      style={[
        styles.flex,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.modalTopBar,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={[styles.rowGapSm, styles.flex]}>
          <Pressable
            onPress={() => {
              haptics.light();
              closeFullScreenSalonPortfolio();
            }}
            style={[
              styles.backSquareBtn,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons name="arrow-back" size={16} color={colors.text} />
          </Pressable>
          <View style={styles.flex}>
            <AppText variant="bodyBold" numberOfLines={1}>
              {branch.name}
            </AppText>
            <AppText variant="caption" style={{ fontSize: 10 }}>
              {t('ui.portfolio.sub')}
            </AppText>
          </View>
        </View>
        {!drawerClosed && canRequestOnlineBooking(branch, now) && <Pressable
          onPress={() => {
            haptics.light();
            closeFullScreenSalonPortfolio();
          }}
          style={[styles.bookSlotBtn, { backgroundColor: colors.primary }]}
        >
          <AppText
            variant="label"
            style={{ color: colors.onPrimary, fontSize: 11 }}
          >
            {t('ui.portfolio.bookSlot')}
          </AppText>
        </Pressable>}
      </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Cover + 3-column Gallery Strip */}
          <View style={styles.subStack}>
            <AppImage
              source={getBranchCover(branch.id, branch.coverIndex, branch.coverUri)}
              scrim="strong"
              borderRadius={radius.lg}
              style={styles.portfolioCover}
            >
              <AppText variant="heading2" style={{ color: colors.onInk }}>
                {branch.name}
              </AppText>
              <View style={styles.heroMetaRow}>
                <StatusDotLabel
                  label={
                    branchOpenNow(branch, now)
                      ? t('ui.status.openToday')
                      : t('ui.status.closedToday')
                  }
                  tone={branchOpenNow(branch, now) ? 'success' : 'danger'}
                  onDark
                  size="xs"
                />
                <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                  •
                </AppText>
                <AudienceBadge audience={branch.audience} inverse />
                {branch.rating > 0 && <>
                  <AppText variant="caption" style={{ color: colors.onGlassMuted }}>•</AppText>
                  <AppText variant="label" style={{ color: colors.star, fontSize: 11 }}>
                    {`★ ${branch.rating.toFixed(1)}`}
                  </AppText>
                </>}
              </View>
              <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                {branch.area}
              </AppText>
            </AppImage>

            {branch.gallery.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.galleryRow}>
                {branch.gallery.map((g, i) => (
                  <AppImage
                    key={`${g.title}-${i}`}
                    source={g.imageUri ?? SALON_COVERS[(g.coverIndex ?? i + 2) % SALON_COVERS.length]}
                    scrim="strong"
                    borderRadius={radius.md}
                    style={styles.galleryTile}
                  >
                    <AppText
                      variant="label"
                      style={{ color: colors.onInk, fontSize: 10 }}
                    >
                      {g.title}
                    </AppText>
                  </AppImage>
                ))}
              </ScrollView>
            ) : null}
          </View>

          {/* About This Branch */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText variant="bodyBold" style={{ fontSize: 13 }}>
              {t('ui.portfolio.aboutBranch')}
            </AppText>
            <AppText
              variant="caption"
              style={{ color: colors.textSecondary, lineHeight: 18 }}
            >
              {branch.description}
            </AppText>
            {branch.publicPhone && <Button label={branch.publicPhone} size="sm" variant="secondary"
              leftIcon="call-outline" onPress={() => {
                void Linking.openURL('tel:' + branch.publicPhone).catch(() => {
                  showToast({ title: t('ui.team.dialerUnavailable'), tone: 'warning' });
                });
              }} />}

            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: colors.divider,
                paddingTop: spacing.sm,
                gap: 6,
              }}
            >
              <View style={styles.rowGapSm}>
                <Ionicons
                  name="time-outline"
                  size={14}
                  color={colors.primary}
                />
                <AppText variant="caption" style={{ color: colors.text }}>
                  {formatBranchHours(branch, t)}
                </AppText>
              </View>
              <View style={styles.rowGapSm}>
                <Ionicons
                  name="location-outline"
                  size={14}
                  color={colors.danger}
                />
                <AppText variant="caption" style={{ color: colors.text }}>
                  {branch.area}
                </AppText>
              </View>
            </View>
          </View>

          {/* Services & Style Gallery */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText variant="bodyBold" style={{ fontSize: 13 }}>
              {t('ui.portfolio.servicesGallery', { count: services.length })}
            </AppText>
            {services.map((s) => (
              <View
                key={s.id}
                style={[
                  styles.nestedItemRow,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.divider,
                  },
                ]}
              >
                <View style={[styles.rowGapSm, styles.flex]}>
                  <ServiceIconTile
                    categoryId={s.categoryId}
                    iconName={s.icon}
                    size={40}
                  />
                  <View style={styles.flex}>
                    <AppText
                      variant="bodyBold"
                      style={{ fontSize: 12 }}
                      numberOfLines={1}
                    >
                      {s.name}
                    </AppText>
                    <AppText variant="caption">
                      {t('ui.booking.mins', { mins: s.duration })}
                    </AppText>
                  </View>
                </View>
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.success, fontSize: 12 }}
                >
                  {formatCurrency(s.price)}
                </AppText>
              </View>
            ))}
          </View>

          {/* Assigned Barbers */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText variant="bodyBold" style={{ fontSize: 13 }}>
              {t('ui.portfolio.assignedBarbers', { count: barbers.length })}
            </AppText>
            {barbers.length === 0 && <AppText variant="caption">{t('barber.noBarbers')}</AppText>}
            {barbers.map((b) => (
              <View key={b.id} style={styles.rowBetween}>
                <CustomerBarberIdentity member={b} />
                <Pressable
                  onPress={async () => {
                    haptics.light();
                    const added = (await toggleBarberFav(b.id));
                    showToast({
                      title: t(added === null ? 'ui.action.saveFailed' : added ? 'ui.toast.addedFav' : 'ui.toast.removedFav'),
                      tone: added === null ? 'warning' : 'success',
                    });
                  }}
                  style={[
                    styles.iconSquareBtn,
                    {
                      backgroundColor: favoriteStaff?.includes(b.id)
                        ? colors.dangerLight
                        : colors.surfaceMuted,
                    },
                  ]}
                >
                  <Ionicons
                    name={favoriteStaff?.includes(b.id) ? 'heart' : 'heart-outline'}
                    size={14}
                    color={favoriteStaff?.includes(b.id) ? colors.favourite : colors.textMuted}
                  />
                </Pressable>
              </View>
            ))}
          </View>

          {/* Other Related Branches */}
          {otherBranches.length > 0 ? (
            <View
              style={[
                styles.cardBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {t('ui.portfolio.otherBranches', { group: branch.groupName })}
              </AppText>
              {otherBranches.map((ob) => (
                <Pressable
                  key={ob.id}
                  onPress={() => {
                    haptics.light();
                    void (async () => {
                      if (await openFullScreenSalonBooking(ob.id) === false) {
                        showToast({ title: t('common.error.network'), tone: 'warning' });
                      }
                    })();
                  }}
                  style={[
                    styles.nestedItemRow,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <View style={styles.rowGapSm}>
                      <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                        {ob.name}
                      </AppText>
                      <AudienceBadge audience={ob.audience} />
                    </View>
                    <AppText variant="caption">{ob.area}</AppText>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.textMuted}
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
  );
}

const styles = StyleSheet.create({
  onlineBookingNotice: { flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: spacing.sm },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  wrap: { flexWrap: 'wrap' },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  sectionStack: { gap: spacing.lg },
  subStack: { gap: spacing.sm + 2 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowGapSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  tinyTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  nextBanner: {
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
  },
  nextBannerTime: { maxWidth: '55%', textAlign: 'right' },
  exploreSearch: {
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: 14,
    paddingVertical: spacing.sm,
    paddingHorizontal: 0,
    textAlignVertical: 'center',
  },
  searchLocationToggle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  searchLocationRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  searchLocationButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
    borderBottomStartRadius: radius.lg,
  },
  searchGpsStatus: { maxWidth: '32%', marginEnd: spacing.sm },
  searchGpsButton: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderStartWidth: StyleSheet.hairlineWidth,
    borderBottomEndRadius: radius.lg,
  },
  horizontalPills: {
    gap: spacing.sm,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  salonCard: {
    borderRadius: radius.xxl,
    borderWidth: 1,
    padding: spacing.sm,
  },
  salonCover: {
    minHeight: 144,
    padding: spacing.md + 2,
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  heartCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  salonFooter: {
    padding: spacing.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  avatarOverlapRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookSlotBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  segWrap: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.md,
  },
  segBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  cardBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md + 2,
    gap: spacing.sm + 2,
  },
  cardBoxRow: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  serviceSummaryChip: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  smallActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  favoritesBanner: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  favIconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefsCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  prefSection: {
    padding: spacing.md + 2,
    borderBottomWidth: 1,
    gap: spacing.sm,
  },
  prefRow: {
    padding: spacing.md + 2,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  prefRowLast: {
    padding: spacing.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipChoiceRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  choiceChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSquareBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSquareBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialSquare: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomNav: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
  },
  navTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    position: 'relative',
  },
  navIconPill: { width: 52, height: 28, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  fsbHero: {
    height: 196,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    justifyContent: 'space-between',
  },
  heroCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portfolioPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  stepBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
  },
  stepPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCard: {
    borderRadius: radius.lg,
    borderWidth: 1.5,
    padding: spacing.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  serviceThumb: {
    borderRadius: radius.md,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSquare: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  slotCell: {
    width: '31%',
    flexGrow: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  footerBackBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  footerNextBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  modalTopBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  portfolioCover: {
    height: 160,
    padding: spacing.lg,
    justifyContent: 'flex-end',
    gap: 4,
  },
  galleryRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  galleryTile: {
    width: 124,
    height: 76,
    padding: spacing.sm,
    justifyContent: 'flex-end',
  },
  nestedItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  signOutProfileBtn: {
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  rescheduleBanner: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  confirmSheetBtn: {
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locIconBox: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locChangeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  rowEnd: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  salonCoverInfo: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: spacing.xs,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  salonRating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  salonCardBody: {
    padding: spacing.sm,
    gap: spacing.sm,
  },
  salonTeam: { paddingTop: spacing.sm, borderTopWidth: 1 },
  appointmentDate: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  salonMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  suggestedBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 2,
    gap: spacing.sm,
  },
  heroNameLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  fixedCatRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  fixedCatBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotWarnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 2,
  },
  warningBannerBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  approvalInfoRow: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
