import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { SUPPORTED_LANGUAGES, useT, type Language } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import {
  normalizeDigits,
  useMockAppStore,
  type AudienceFilter,
  type AudienceType,
  type ServiceTone,
} from '../../store/mockAppStore';
import { useSettingsStore, type ThemePreference } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  BottomSheet,
  SALON_COVERS,
  SkeletonCard,
  haptics,
  radius,
  spacing,
  useToast,
} from '../../ui';
import { SalonCardSkeleton } from '../../ui/InteractiveSkeletons';
import { formatCurrency } from '../../utils/format';

const BOOKING_DATES = ['Today, Nov 23', 'Tomorrow, Nov 24', 'Wed, Nov 25', 'Thu, Nov 26'];
const BOOKING_SLOTS = [
  '09:30 AM',
  '10:30 AM',
  '11:30 AM',
  '01:30 PM',
  '02:30 PM',
  '04:00 PM',
  '05:15 PM',
  '06:30 PM',
  '07:30 PM',
];

export function AudienceBadge({ audience, inverse = false }: { audience: AudienceType; inverse?: boolean }) {
  const t = useT();
  const { colors } = useTheme();

  const label =
    audience === 'MENS'
      ? t('ui.aud.mens')
      : audience === 'LADIES'
        ? t('ui.aud.ladies')
        : t('ui.aud.unisex');

  const styleMap = inverse
    ? { bg: colors.primary, fg: colors.onPrimary, border: colors.primary }
    : audience === 'MENS'
      ? { bg: colors.infoLight, fg: colors.info, border: colors.infoBorder }
      : audience === 'LADIES'
        ? { bg: colors.dangerLight, fg: colors.danger, border: colors.dangerBorder }
        : { bg: colors.primaryLight, fg: colors.primary, border: colors.primaryBorder };

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: styleMap.bg,
          borderColor: styleMap.border,
          borderWidth: 1,
        },
      ]}
    >
      <AppText variant="label" style={{ color: styleMap.fg, fontSize: 10 }}>
        {label}
      </AppText>
    </View>
  );
}

export function ServiceThumbBox({
  tone,
  label,
  size = 44,
}: {
  tone: ServiceTone;
  label: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const bgMap: Record<ServiceTone, string> = {
    primary: colors.primary,
    danger: colors.danger,
    warning: colors.warning,
    success: colors.success,
    purple: colors.purple,
  };
  return (
    <View
      style={[
        styles.serviceThumb,
        {
          width: size,
          height: size,
          backgroundColor: bgMap[tone],
        },
      ]}
    >
      <AppText
        variant="label"
        style={{ color: colors.onPrimary, fontSize: 9, textAlign: 'center', lineHeight: 11 }}
        numberOfLines={2}
      >
        {label}
      </AppText>
    </View>
  );
}

export function getBranchCover(branchId: string, coverIndex?: number) {
  if (typeof coverIndex === 'number' && coverIndex >= 0) {
    return SALON_COVERS[coverIndex % SALON_COVERS.length]!;
  }
  if (branchId === 'br-1') return SALON_COVERS[0]!;
  if (branchId === 'br-2') return SALON_COVERS[1]!;
  if (branchId === 'br-3') return SALON_COVERS[4]!;
  return SALON_COVERS[2]!;
}

export function CustomerModeView() {
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();

  const isLoading = useMockAppStore((s) => s.isLoading);
  const triggerSkeleton = useMockAppStore((s) => s.triggerSkeleton);
  const customerTab = useMockAppStore((s) => s.customerTab);
  const switchCustomerTab = useMockAppStore((s) => s.switchCustomerTab);
  const custAudience = useMockAppStore((s) => s.custAudience);
  const setCustAudience = useMockAppStore((s) => s.setCustAudience);
  const custSearch = useMockAppStore((s) => s.custSearch);
  const setCustSearch = useMockAppStore((s) => s.setCustSearch);
  const custBookingTab = useMockAppStore((s) => s.custBookingTab);
  const setCustBookingTab = useMockAppStore((s) => s.setCustBookingTab);
  const showFavoritesScreen = useMockAppStore((s) => s.showFavoritesScreen);
  const setShowFavoritesScreen = useMockAppStore((s) => s.setShowFavoritesScreen);

  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const bookings = useMockAppStore((s) => s.bookings);
  const currentUser = useMockAppStore((s) => s.currentUser);
  const acceptMyStaffInvite = useMockAppStore((s) => s.acceptMyStaffInvite);
  const declineMyStaffInvite = useMockAppStore((s) => s.declineMyStaffInvite);

  const toggleSalonFav = useMockAppStore((s) => s.toggleSalonFav);
  const toggleBarberFav = useMockAppStore((s) => s.toggleBarberFav);
  const cancelBooking = useMockAppStore((s) => s.cancelBooking);
  const openRescheduleBookingFlow = useMockAppStore((s) => s.openRescheduleBookingFlow);
  const openFullScreenSalonBooking = useMockAppStore((s) => s.openFullScreenSalonBooking);
  const signOutToAuth = useMockAppStore((s) => s.signOutToAuth);

  const language = useSettingsStore((s) => s.language) ?? 'en';
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);

  const [cancelConfirmBookingId, setCancelConfirmBookingId] = useState<string | null>(null);
  const bookingToCancel = cancelConfirmBookingId
    ? bookings.find((b) => b.id === cancelConfirmBookingId) ?? null
    : null;
  const bookingToCancelBranch = bookingToCancel
    ? branches.find((br) => br.id === bookingToCancel.branchId)
    : null;
  const bookingToCancelBarber = bookingToCancel
    ? staff.find((st) => st.id === bookingToCancel.barberId)
    : null;

  const handleToggleSalonFav = (branchId: string) => {
    haptics.light();
    const added = toggleSalonFav(branchId);
    showToast({
      title: added ? t('ui.toast.addedFav') : t('ui.toast.removedFav'),
      tone: 'success',
    });
  };

  const handleToggleBarberFav = (barberId: string) => {
    haptics.light();
    const added = toggleBarberFav(barberId);
    showToast({
      title: added ? t('ui.toast.addedFav') : t('ui.toast.removedFav'),
      tone: 'success',
    });
  };

  // Pending Salon Team Invitation Request for the currently logged-in user
  const myNormPhone = normalizeDigits(currentUser.phone);
  const myEmail = currentUser.email.trim().toLowerCase();
  const myPendingInvite = staff.find((st) => {
    if (st.inviteStatus !== 'PENDING') return false;
    if (st.userId && st.userId === currentUser.id) return true;
    if (myNormPhone.length >= 9 && normalizeDigits(st.phone) === myNormPhone) return true;
    if (myEmail && st.email && st.email.toLowerCase() === myEmail) return true;
    if (
      currentUser.username &&
      st.username &&
      st.username.toLowerCase() === currentUser.username.toLowerCase()
    ) {
      return true;
    }
    return false;
  });

  // Next scheduled slot banner for current customer
  const nextBooking = bookings.find(
    (b) =>
      (b.customerName === currentUser.name || b.customerName === 'Nimal Perera') &&
      (b.status === 'UPCOMING' || b.status === 'IN_CHAIR'),
  );
  const nextBranch = nextBooking
    ? branches.find((b) => b.id === nextBooking.branchId)
    : null;
  const nextBarber = nextBooking
    ? staff.find((st) => st.id === nextBooking.barberId)
    : null;

  // Filtered salons in Explore
  const q = custSearch.trim().toLowerCase();
  const filteredBranches = branches.filter((br) => {
    const matchAud = custAudience === 'ALL' || br.audience === custAudience;
    const matchQ =
      !q ||
      br.name.toLowerCase().includes(q) ||
      br.area.toLowerCase().includes(q);
    return matchAud && matchQ;
  });

  // Customer bookings list
  const myBookings = bookings.filter(
    (b) =>
      (b.customerName === currentUser.name || b.customerName === 'Nimal Perera') &&
      (custBookingTab === 'UPCOMING'
        ? b.status === 'UPCOMING' || b.status === 'IN_CHAIR'
        : b.status === 'COMPLETED' || b.status === 'CANCELLED'),
  );

  const userInitials = (currentUser.name || 'NP')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

  const renderInviteRequestBanner = () => {
    if (!myPendingInvite) return null;
    const roleLabel =
      myPendingInvite.role === 'BARBER'
        ? t('ui.role.barberStylist')
        : t('ui.role.receptionist');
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
            onPress={() => {
              haptics.success();
              acceptMyStaffInvite(myPendingInvite.id);
              showToast({
                title: t('ui.invite.acceptedToast'),
                tone: 'success',
              });
            }}
            style={[
              styles.bookSlotBtn,
              styles.flex,
              {
                backgroundColor: colors.success,
                alignItems: 'center',
                paddingVertical: 10,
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
            onPress={() => {
              haptics.light();
              declineMyStaffInvite(myPendingInvite.id);
              showToast({
                title: t('ui.invite.declinedToast'),
                tone: 'info',
              });
            }}
            style={[
              styles.smallActionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                paddingVertical: 10,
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

  const favSalons = branches.filter((b) => b.isFavorite);
  const favBarbers = staff.filter((s) => s.role === 'BARBER' && s.isFavorite);

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={() => triggerSkeleton(420)}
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
              <View
                style={[
                  styles.nextBanner,
                  {
                    backgroundColor: colors.primary,
                    experimental_backgroundImage: gradients.brand,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <AppText
                    variant="label"
                    style={{ color: colors.onInkMuted, fontSize: 10 }}
                  >
                    {t('ui.cust.nextSlot')}
                  </AppText>
                  <View style={[styles.pill, { backgroundColor: colors.glass }]}>
                    <AppText
                      variant="label"
                      style={{ color: colors.onPrimary, fontSize: 10 }}
                    >
                      {`${nextBooking.dateLabel} • ${nextBooking.timeSlot}`}
                    </AppText>
                  </View>
                </View>
                <AppText
                  variant="heading3"
                  style={{ color: colors.onPrimary, marginTop: 4 }}
                >
                  {nextBranch ? nextBranch.name : t('term.salon')}
                </AppText>
                <View style={[styles.rowBetween, { marginTop: 4 }]}>
                  <AppText
                    variant="caption"
                    style={{ color: colors.onInkMuted }}
                  >
                    {t('ui.cust.barberLabel', {
                      name: nextBarber ? nextBarber.name : t('ui.booking.anyBarber'),
                    })}
                  </AppText>
                  <Pressable
                    onPress={() => switchCustomerTab('bookings')}
                    style={[
                      styles.manageBtn,
                      { backgroundColor: colors.onPrimary },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{ color: colors.primary, fontSize: 10 }}
                    >
                      {t('ui.cust.manage')}
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Search Box */}
            <View
              style={[
                styles.searchBox,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Ionicons name="search-outline" size={16} color={colors.textMuted} />
              <TextInput
                value={custSearch}
                onChangeText={setCustSearch}
                placeholder={t('ui.cust.searchPlaceholder')}
                placeholderTextColor={colors.placeholder}
                style={[styles.searchInput, { color: colors.text }]}
              />
              {custSearch.length > 0 ? (
                <Pressable onPress={() => setCustSearch('')}>
                  <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                </Pressable>
              ) : null}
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
                    onPress={() => {
                      haptics.selection();
                      setCustAudience(item.key);
                    }}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active ? colors.text : colors.surface,
                        borderColor: active ? colors.text : colors.border,
                      },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{
                        color: active ? colors.surface : colors.textSecondary,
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
            <View style={styles.rowBetween}>
              <AppText variant="label" style={{ color: colors.textMuted }}>
                {t('ui.cust.salonsAndBranches')}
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
              filteredBranches.map((br) => {
                const branchBarbers = staff.filter(
                  (s) => s.role === 'BARBER' && s.assignedBranchId === br.id,
                );
                return (
                  <Pressable
                    key={br.id}
                    onPress={() => {
                      haptics.light();
                      openFullScreenSalonBooking(br.id);
                    }}
                    style={({ pressed }) => [
                      styles.salonCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                      },
                    ]}
                  >
                    <AppImage
                      source={getBranchCover(br.id, br.coverIndex)}
                      scrim="strong"
                      style={styles.salonCover}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.rowGapSm}>
                          <AudienceBadge audience={br.audience} />
                          <View
                            style={[
                              styles.pill,
                              {
                                backgroundColor: br.isOpenToday
                                  ? colors.success
                                  : colors.danger,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.onPrimary, fontSize: 10 }}
                            >
                              {br.isOpenToday
                                ? t('ui.status.openToday')
                                : t('ui.status.closedToday')}
                            </AppText>
                          </View>
                        </View>

                        <Pressable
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
                            name={br.isFavorite ? 'heart' : 'heart-outline'}
                            size={16}
                            color={
                              br.isFavorite ? colors.favourite : colors.textMuted
                            }
                          />
                        </Pressable>
                      </View>

                      <View>
                        <View style={styles.rowBetween}>
                          <AppText
                            variant="heading3"
                            style={{ color: colors.onInk, flex: 1 }}
                            numberOfLines={1}
                          >
                            {br.name}
                          </AppText>
                          <AppText
                            variant="label"
                            style={{ color: colors.star, fontSize: 12 }}
                          >
                            {`★ ${br.rating}`}
                          </AppText>
                        </View>
                        <AppText
                          variant="caption"
                          style={{ color: colors.onGlassMuted }}
                          numberOfLines={1}
                        >
                          {br.area}
                        </AppText>
                      </View>
                    </AppImage>

                    <View style={styles.salonFooter}>
                      <View style={[styles.rowGapSm, styles.flex]}>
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
                              count: branchBarbers.length,
                            })}
                          </AppText>
                          {` • ${t('ui.cust.servicesCount', {
                            count: br.assignedServiceIds.length,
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
                const bar = staff.find((x) => x.id === b.barberId);
                const canModify = b.status === 'UPCOMING';
                const statusColors =
                  b.status === 'COMPLETED'
                    ? { bg: colors.surfaceMuted, fg: colors.textSecondary }
                    : b.status === 'CANCELLED'
                      ? { bg: colors.dangerLight, fg: colors.danger }
                      : { bg: colors.successLight, fg: colors.success };

                return (
                  <View
                    key={b.id}
                    style={[
                      styles.cardBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <AppText
                        variant="label"
                        style={{ color: colors.primary, fontSize: 12 }}
                      >
                        {`${b.dateLabel} • ${b.timeSlot}`}
                      </AppText>
                      <View
                        style={[
                          styles.pill,
                          { backgroundColor: statusColors.bg },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: statusColors.fg, fontSize: 10 }}
                        >
                          {b.status}
                        </AppText>
                      </View>
                    </View>

                    <View>
                      <AppText variant="heading3">
                        {br ? br.name : t('term.salon')}
                      </AppText>
                      <AppText variant="caption">
                        {t('ui.cust.barberLabel', {
                          name: bar ? bar.name : t('ui.booking.anyBarber'),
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
                        {b.serviceNames.join(' + ')}
                      </AppText>
                    </View>

                    <View style={styles.rowBetween}>
                      <AppText variant="bodyBold">
                        {formatCurrency(b.amount)}
                      </AppText>
                      {canModify ? (
                        <View style={styles.rowGapSm}>
                          <Pressable
                            onPress={() => {
                              haptics.light();
                              openRescheduleBookingFlow(b.id);
                            }}
                            style={[
                              styles.smallActionBtn,
                              { backgroundColor: colors.surfaceMuted },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.text, fontSize: 11 }}
                            >
                              {t('ui.cust.reschedule')}
                            </AppText>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              haptics.medium();
                              setCancelConfirmBookingId(b.id);
                            }}
                            style={[
                              styles.smallActionBtn,
                              { backgroundColor: colors.dangerLight },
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

        {/* 1C. PROFILE TAB & 1D. FAVORITES SCREEN */}
        {customerTab === 'profile' ? (
          showFavoritesScreen ? (
            <View style={styles.sectionStack}>
              <View style={styles.rowGapSm}>
                <Pressable
                  onPress={() => setShowFavoritesScreen(false)}
                  style={[
                    styles.backSquareBtn,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Ionicons name="arrow-back" size={16} color={colors.text} />
                </Pressable>
                <View>
                  <AppText variant="heading3">{t('ui.cust.myFavorites')}</AppText>
                  <AppText variant="caption">{t('ui.cust.favSubtitle')}</AppText>
                </View>
              </View>

              {isLoading ? (
                <SkeletonCard />
              ) : (
                <>
                  <View style={styles.subStack}>
                    <AppText variant="label" style={{ color: colors.textMuted }}>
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
                      favSalons.map((br) => (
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
                            <View style={styles.rowGapSm}>
                              <AppText
                                variant="bodyBold"
                                style={{ fontSize: 13 }}
                                numberOfLines={1}
                              >
                                {br.name}
                              </AppText>
                              <AudienceBadge audience={br.audience} />
                            </View>
                            <AppText variant="caption" numberOfLines={1}>
                              {br.area}
                            </AppText>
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
                              onPress={() => openFullScreenSalonBooking(br.id)}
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
                      ))
                    )}
                  </View>

                  <View style={styles.subStack}>
                    <AppText variant="label" style={{ color: colors.textMuted }}>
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
                            <View style={[styles.rowGapSm, styles.flex]}>
                              <View
                                style={[
                                  styles.initialSquare,
                                  { backgroundColor: colors.primaryLight },
                                ]}
                              >
                                <AppText
                                  variant="label"
                                  style={{ color: colors.primary }}
                                >
                                  {bar.name.charAt(0)}
                                </AppText>
                              </View>
                              <View style={styles.flex}>
                                <AppText variant="bodyBold" numberOfLines={1}>
                                  {bar.name}
                                </AppText>
                                <AppText variant="caption" numberOfLines={1}>
                                  {bar.specialty}
                                </AppText>
                                <AppText
                                  variant="label"
                                  style={{ color: colors.primary, fontSize: 10 }}
                                  numberOfLines={1}
                                >
                                  {br ? br.name : t('ui.header.unassigned')}
                                </AppText>
                              </View>
                            </View>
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
                                    openFullScreenSalonBooking(br.id, bar.id)
                                  }
                                  style={[
                                    styles.bookSlotBtn,
                                    { backgroundColor: colors.success },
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
                </>
              )}
            </View>
          ) : (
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
                <View
                  style={[
                    styles.avatarLg,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <AppText
                    variant="heading2"
                    style={{ color: colors.onPrimary }}
                  >
                    {userInitials}
                  </AppText>
                </View>
                <View style={styles.flex}>
                  <AppText variant="heading3">{currentUser.name}</AppText>
                  <AppText variant="caption">
                    {currentUser.phone ||
                      currentUser.email ||
                      `@${currentUser.username}`}
                  </AppText>
                  <View style={styles.rowGapSm}>
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: colors.successLight,
                          borderColor: colors.successBorder,
                          borderWidth: 1,
                          marginTop: 4,
                        },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.success, fontSize: 10 }}
                      >
                        {t('ui.cust.verifiedMember')}
                      </AppText>
                    </View>
                  </View>
                </View>
              </View>

              {/* Prominent "My Favorites" Navigation Button Card */}
              <Pressable
                onPress={() => {
                  haptics.light();
                  setShowFavoritesScreen(true);
                }}
                style={[
                  styles.favoritesBanner,
                  {
                    backgroundColor: colors.favourite,
                    experimental_backgroundImage: gradients.favorites,
                  },
                ]}
              >
                <View style={styles.rowGapSm}>
                  <View
                    style={[
                      styles.favIconBox,
                      { backgroundColor: colors.glass },
                    ]}
                  >
                    <Ionicons name="heart" size={20} color={colors.onPrimary} />
                  </View>
                  <View>
                    <AppText
                      variant="heading3"
                      style={{ color: colors.onPrimary }}
                    >
                      {t('ui.cust.myFavorites')}
                    </AppText>
                    <AppText
                      variant="caption"
                      style={{ color: colors.onGlassMuted }}
                    >
                      {t('ui.cust.favSummary', {
                        salons: favSalons.length,
                        barbers: favBarbers.length,
                      })}
                    </AppText>
                  </View>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={colors.onPrimary}
                />
              </Pressable>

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
                  <View
                    style={[
                      styles.pill,
                      { backgroundColor: colors.successLight },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{ color: colors.success, fontSize: 11 }}
                    >
                      {t('ui.cust.smsPushOn')}
                    </AppText>
                  </View>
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
          )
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
              {active ? (
                <View
                  style={[
                    styles.navActiveBar,
                    { backgroundColor: colors.primary },
                  ]}
                />
              ) : null}
              <Ionicons
                name={active ? tab.activeIcon : tab.icon}
                size={20}
                color={active ? colors.primary : colors.textMuted}
              />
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

      {/* FULL-SCREEN OVERLAY 1: CUSTOMER SALON BOOKING SCREEN */}
      <FullScreenSalonBookingModal />

      {/* FULL-SCREEN OVERLAY 2: SALON PORTFOLIO & BRANCH INFO SCREEN */}
      <FullScreenSalonPortfolioModal />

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
              onPress={() => {
                if (!bookingToCancel) return;
                haptics.medium();
                cancelBooking(bookingToCancel.id);
                setCancelConfirmBookingId(null);
                showToast({
                  title: t('ui.toast.bookingCancelled'),
                  tone: 'warning',
                });
              }}
              style={[
                styles.choiceChip,
                {
                  backgroundColor: colors.danger,
                  borderColor: colors.danger,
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
                    {`${bookingToCancel.dateLabel} • ${bookingToCancel.timeSlot}`}
                  </AppText>
                </View>
              </View>
              <AppText variant="heading3">
                {bookingToCancelBranch
                  ? bookingToCancelBranch.name
                  : t('term.salon')}
              </AppText>
              <AppText variant="caption" style={{ color: colors.textSecondary }}>
                {`${t('ui.cust.barberLabel', {
                  name: bookingToCancelBarber
                    ? bookingToCancelBarber.name
                    : t('ui.booking.anyBarber'),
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
    </View>
  );
}

function FullScreenSalonBookingModal() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const visible = useMockAppStore((s) => s.bookingOverlayOpen);
  const bookingFlow = useMockAppStore((s) => s.bookingFlow);
  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const categories = useMockAppStore((s) => s.categories);
  const masterServices = useMockAppStore((s) => s.masterServices);

  const closeFullScreenSalonBooking = useMockAppStore(
    (s) => s.closeFullScreenSalonBooking,
  );
  const openFullScreenSalonPortfolio = useMockAppStore(
    (s) => s.openFullScreenSalonPortfolio,
  );
  const toggleSalonFav = useMockAppStore((s) => s.toggleSalonFav);
  const toggleBarberFav = useMockAppStore((s) => s.toggleBarberFav);
  const goToBookingStep = useMockAppStore((s) => s.goToBookingStep);
  const setBookingBarber = useMockAppStore((s) => s.setBookingBarber);
  const setBookingCategory = useMockAppStore((s) => s.setBookingCategory);
  const toggleBookingService = useMockAppStore((s) => s.toggleBookingService);
  const setBookingDate = useMockAppStore((s) => s.setBookingDate);
  const setBookingTimeSlot = useMockAppStore((s) => s.setBookingTimeSlot);
  const confirmCustomerAppointment = useMockAppStore(
    (s) => s.confirmCustomerAppointment,
  );
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);

  const branch = branches.find((b) => b.id === bookingFlow.branchId);
  if (!visible || !branch) return null;

  const branchBarbers = [...staff]
    .filter((s) => s.role === 'BARBER' && s.assignedBranchId === branch.id)
    .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));

  const branchServices = masterServices.filter((s) =>
    branch.assignedServiceIds.includes(s.id),
  );
  const availableCatIds = Array.from(
    new Set(branchServices.map((s) => s.categoryId)),
  );
  const activeCatId = availableCatIds.includes(bookingFlow.activeCatId)
    ? bookingFlow.activeCatId
    : (availableCatIds[0] ?? 'cat-1');
  const visibleServices = branchServices.filter(
    (s) => s.categoryId === activeCatId,
  );

  const pickedServices = masterServices.filter((s) =>
    bookingFlow.selectedServiceIds.includes(s.id),
  );
  const totalAmount = pickedServices.reduce((sum, s) => sum + s.price, 0);
  const totalDuration = pickedServices.reduce((sum, s) => sum + s.duration, 0);

  const selectedBarberObj =
    bookingFlow.barberId === 'ANY'
      ? null
      : staff.find((s) => s.id === bookingFlow.barberId);

  const handleNext = () => {
    haptics.light();
    if (bookingFlow.step === 1) {
      goToBookingStep(2);
    } else if (bookingFlow.step === 2) {
      if (bookingFlow.selectedServiceIds.length === 0) {
        showToast({ title: t('ui.toast.selectOneService'), tone: 'warning' });
        return;
      }
      goToBookingStep(3);
    } else {
      setConfirmSheetOpen(true);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={closeFullScreenSalonBooking}
    >
      <View
        style={[
          styles.flex,
          { backgroundColor: colors.background, paddingBottom: insets.bottom },
        ]}
      >
        {/* Top Hero Cover Photo */}
        <AppImage
          source={getBranchCover(branch.id, branch.coverIndex)}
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

            <View style={styles.rowGapSm}>
              <Pressable
                onPress={openFullScreenSalonPortfolio}
                style={[
                  styles.portfolioPillBtn,
                  { backgroundColor: colors.glassStrong },
                ]}
              >
                <Ionicons
                  name="images-outline"
                  size={14}
                  color={colors.primary}
                />
                <AppText
                  variant="label"
                  style={{ color: colors.text, fontSize: 11 }}
                >
                  {t('ui.booking.portfolioInfoBtn')}
                </AppText>
              </Pressable>

              <Pressable
                onPress={() => {
                  haptics.light();
                  const added = toggleSalonFav(branch.id);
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
                  name={branch.isFavorite ? 'heart' : 'heart-outline'}
                  size={18}
                  color={
                    branch.isFavorite ? colors.favourite : colors.textSecondary
                  }
                />
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 4 }}>
            <View style={styles.rowGapSm}>
              <AudienceBadge audience={branch.audience} inverse />
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor: branch.isOpenToday
                      ? colors.success
                      : colors.danger,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.onPrimary, fontSize: 10 }}
                >
                  {branch.isOpenToday
                    ? t('ui.status.openToday')
                    : t('ui.status.closedToday')}
                </AppText>
              </View>
              <AppText
                variant="label"
                style={{ color: colors.star, fontSize: 11 }}
              >
                {`★ ${branch.rating}`}
              </AppText>
            </View>
            <AppText
              variant="heading2"
              style={{ color: colors.onInk }}
              numberOfLines={1}
            >
              {branch.name}
            </AppText>
            <AppText
              variant="caption"
              style={{ color: colors.onGlassMuted }}
              numberOfLines={1}
            >
              {branch.area}
            </AppText>
          </View>
        </AppImage>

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
            return (
              <Pressable
                key={item.step}
                onPress={() => goToBookingStep(item.step)}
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
                    <View style={[styles.rowGapSm, styles.flex]}>
                      <View
                        style={[
                          styles.initialSquare,
                          { backgroundColor: colors.secondaryLight },
                        ]}
                      >
                        <AppText
                          variant="bodyBold"
                          style={{ color: colors.primary }}
                        >
                          {b.name.charAt(0)}
                        </AppText>
                      </View>
                      <View style={styles.flex}>
                        <View style={styles.rowGapSm}>
                          <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                            {b.name}
                          </AppText>
                          {b.isFavorite ? (
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: colors.dangerLight },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.danger, fontSize: 9 }}
                              >
                                {t('ui.booking.favoriteTag')}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                        <AppText variant="caption">{b.specialty}</AppText>
                      </View>
                    </View>

                    <View style={styles.rowGapSm}>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          toggleBarberFav(b.id);
                        }}
                        style={[
                          styles.iconSquareBtn,
                          {
                            backgroundColor: b.isFavorite
                              ? colors.dangerLight
                              : colors.surfaceMuted,
                          },
                        ]}
                      >
                        <Ionicons
                          name={b.isFavorite ? 'heart' : 'heart-outline'}
                          size={14}
                          color={
                            b.isFavorite ? colors.favourite : colors.textMuted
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

          {/* STEP 2: SELECT SERVICES BY CATEGORY */}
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

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPills}
              >
                {availableCatIds.map((cid) => {
                  const cat = categories.find((c) => c.id === cid);
                  const active = activeCatId === cid;
                  return (
                    <Pressable
                      key={cid}
                      onPress={() => setBookingCategory(cid)}
                      style={[
                        styles.filterPill,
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
                        {cat ? cat.name : 'Service'}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {visibleServices.map((s) => {
                const checked = bookingFlow.selectedServiceIds.includes(s.id);
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => toggleBookingService(s.id)}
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
                      <ServiceThumbBox tone={s.tone} label={s.imgLabel} />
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
              })}
            </View>
          ) : null}

          {/* STEP 3: SELECT DATE & TIME SLOT (Booking Summary opens in Form Sheet on Confirm) */}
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
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {t('ui.booking.selectDate')}
                </AppText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalPills}
                >
                  {BOOKING_DATES.map((d) => {
                    const active = bookingFlow.dateLabel === d;
                    return (
                      <Pressable
                        key={d}
                        onPress={() => setBookingDate(d)}
                        style={[
                          styles.filterPill,
                          {
                            backgroundColor: active
                              ? colors.text
                              : colors.surface,
                            borderColor: active ? colors.text : colors.border,
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{
                            color: active
                              ? colors.surface
                              : colors.textSecondary,
                            fontSize: 11,
                          }}
                        >
                          {d}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.subStack}>
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {t('ui.booking.availableSlots')}
                </AppText>
                <View style={styles.slotsGrid}>
                  {BOOKING_SLOTS.map((slot) => {
                    const active = bookingFlow.timeSlot === slot;
                    return (
                      <Pressable
                        key={slot}
                        onPress={() => setBookingTimeSlot(slot)}
                        style={[
                          styles.slotCell,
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
                        <AppText
                          variant="label"
                          style={{
                            color: active
                              ? colors.onPrimary
                              : colors.textSecondary,
                            fontSize: 11,
                          }}
                        >
                          {slot}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {/* Bottom Sticky Action Bar */}
        <View
          style={[
            styles.stickyFooter,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
            },
          ]}
        >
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
          <View style={styles.rowGapSm}>
            {bookingFlow.step > 1 ? (
              <Pressable
                onPress={() =>
                  goToBookingStep((bookingFlow.step - 1) as 1 | 2)
                }
                style={[
                  styles.footerBackBtn,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <AppText variant="label" style={{ color: colors.text }}>
                  {t('ui.booking.back')}
                </AppText>
              </Pressable>
            ) : null}
            <Pressable
              onPress={handleNext}
              style={[
                styles.footerNextBtn,
                { backgroundColor: colors.primary },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 12 }}
              >
                {bookingFlow.step === 1
                  ? t('ui.booking.nextServices')
                  : bookingFlow.step === 2
                    ? t('ui.booking.nextTimeSlot')
                    : t('ui.booking.confirmAppointment')}
              </AppText>
            </Pressable>
          </View>
        </View>

        {/* Booking Summary Confirmation Bottom Form Sheet */}
        <BottomSheet
          visible={confirmSheetOpen}
          onClose={() => setConfirmSheetOpen(false)}
          title={t('ui.booking.confirmSheetTitle')}
          subtitle={t('ui.booking.confirmSheetSub')}
          footer={
            <Pressable
              onPress={() => {
                haptics.success();
                setConfirmSheetOpen(false);
                const { slot, isReschedule } = confirmCustomerAppointment();
                showToast({
                  title: isReschedule
                    ? t('ui.toast.rescheduledTo', { slot })
                    : t('ui.toast.appointmentBooked', { slot }),
                  tone: 'success',
                });
              }}
              style={[
                styles.confirmSheetBtn,
                { backgroundColor: colors.primary },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 13 }}
              >
                {bookingFlow.reschedulingBookingId
                  ? t('ui.booking.confirmRescheduleBtn')
                  : t('ui.booking.confirmAndBookBtn')}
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
                {`${bookingFlow.dateLabel} • ${bookingFlow.timeSlot}`}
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
                {`${formatCurrency(totalAmount)} (${totalDuration}m)`}
              </AppText>
            </View>
          </View>
        </BottomSheet>
      </View>
    </Modal>
  );
}

function FullScreenSalonPortfolioModal() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const visible = useMockAppStore((s) => s.portfolioOverlayOpen);
  const bookingFlow = useMockAppStore((s) => s.bookingFlow);
  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const masterServices = useMockAppStore((s) => s.masterServices);

  const closeFullScreenSalonPortfolio = useMockAppStore(
    (s) => s.closeFullScreenSalonPortfolio,
  );
  const openFullScreenSalonBooking = useMockAppStore(
    (s) => s.openFullScreenSalonBooking,
  );
  const toggleBarberFav = useMockAppStore((s) => s.toggleBarberFav);

  const branch = branches.find((b) => b.id === bookingFlow.branchId);
  if (!visible || !branch) return null;

  const services = masterServices.filter((s) =>
    branch.assignedServiceIds.includes(s.id),
  );
  const barbers = staff.filter(
    (s) => s.role === 'BARBER' && s.assignedBranchId === branch.id,
  );
  const otherBranches = branches.filter(
    (b) => b.groupName === branch.groupName && b.id !== branch.id,
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={closeFullScreenSalonPortfolio}
    >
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
              onPress={closeFullScreenSalonPortfolio}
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
          <Pressable
            onPress={closeFullScreenSalonPortfolio}
            style={[styles.bookSlotBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 11 }}
            >
              {t('ui.portfolio.bookSlot')}
            </AppText>
          </Pressable>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Cover + 3-column Gallery Strip */}
          <View style={styles.subStack}>
            <AppImage
              source={getBranchCover(branch.id, branch.coverIndex)}
              scrim="strong"
              borderRadius={radius.lg}
              style={styles.portfolioCover}
            >
              <View style={styles.rowGapSm}>
                <AudienceBadge audience={branch.audience} />
                <View style={[styles.pill, { backgroundColor: colors.glass }]}>
                  <AppText
                    variant="label"
                    style={{ color: colors.onPrimary, fontSize: 10 }}
                  >
                    {`★ ${branch.rating}`}
                  </AppText>
                </View>
              </View>
              <AppText variant="heading2" style={{ color: colors.onInk }}>
                {branch.name}
              </AppText>
              <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                {branch.area}
              </AppText>
            </AppImage>

            <View style={styles.galleryRow}>
              {branch.gallery.map((g, i) => (
                <AppImage
                  key={`${g.title}-${i}`}
                  source={
                    SALON_COVERS[
                      (typeof g.coverIndex === 'number' ? g.coverIndex : i + 1) %
                        SALON_COVERS.length
                    ]
                  }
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
            </View>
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
                  {branch.openHours}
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
                  <ServiceThumbBox tone={s.tone} label={s.imgLabel} size={40} />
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
            {barbers.map((b) => (
              <View key={b.id} style={styles.rowBetween}>
                <View style={styles.rowGapSm}>
                  <View
                    style={[
                      styles.initialSquare,
                      { backgroundColor: colors.primaryLight },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ color: colors.primary }}>
                      {b.name.charAt(0)}
                    </AppText>
                  </View>
                  <View>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {b.name}
                    </AppText>
                    <AppText variant="caption">{b.specialty}</AppText>
                  </View>
                </View>
                <Pressable
                  onPress={() => toggleBarberFav(b.id)}
                  style={[
                    styles.iconSquareBtn,
                    {
                      backgroundColor: b.isFavorite
                        ? colors.dangerLight
                        : colors.surfaceMuted,
                    },
                  ]}
                >
                  <Ionicons
                    name={b.isFavorite ? 'heart' : 'heart-outline'}
                    size={14}
                    color={b.isFavorite ? colors.favourite : colors.textMuted}
                  />
                </Pressable>
              </View>
            ))}
          </View>

          {/* Other Related Branches */}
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
                  closeFullScreenSalonPortfolio();
                  openFullScreenSalonBooking(ob.id);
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
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
    padding: spacing.md + 2,
  },
  manageBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    height: 42,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    paddingVertical: 0,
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
    borderRadius: radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  salonCover: {
    height: 144,
    padding: spacing.md + 2,
    justifyContent: 'space-between',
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
  avatarLg: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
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
  navActiveBar: {
    position: 'absolute',
    top: -6,
    width: 28,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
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
    flex: 1,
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
});
