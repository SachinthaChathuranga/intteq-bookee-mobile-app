import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { SUPPORTED_LANGUAGES, useT, type Language } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import {
  detectIdentifierKind,
  findMatchingRegisteredUser,
  useMockAppStore,
  type AppRole,
  type AudienceType,
  type DateFilterKey,
  type GalleryItem,
  type PaymentMethod,
  type StaffMemberRole,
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
import { ChairDeskSkeleton, DashboardSkeleton } from '../../ui/InteractiveSkeletons';
import { formatCurrency } from '../../utils/format';
import { AudienceBadge, ServiceThumbBox, getBranchCover } from './CustomerModeView';

interface BranchPickerConfig {
  visible: boolean;
  title: string;
  includeAll: boolean;
  includeUnassign: boolean;
  selectedId: string | null;
  onSelect: (branchId: string | null) => void;
}

interface DeleteConfirmConfig {
  visible: boolean;
  entityTypeLabel: string;
  itemName: string;
  itemDetails: string;
  warningText: string;
  onConfirm: () => void;
}

export function StaffWorkspacesView() {
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();

  const role = useMockAppStore((s) => s.role);
  const isLoading = useMockAppStore((s) => s.isLoading);
  const triggerSkeleton = useMockAppStore((s) => s.triggerSkeleton);

  const ownerTab = useMockAppStore((s) => s.ownerTab);
  const switchOwnerTab = useMockAppStore((s) => s.switchOwnerTab);
  const ownerCatalogSub = useMockAppStore((s) => s.ownerCatalogSub);
  const setOwnerCatalogSub = useMockAppStore((s) => s.setOwnerCatalogSub);
  const ownerDashBranchId = useMockAppStore((s) => s.ownerDashBranchId);
  const setOwnerDashBranch = useMockAppStore((s) => s.setOwnerDashBranch);
  const ownerDashDateKey = useMockAppStore((s) => s.ownerDashDateKey);
  const setOwnerDashDate = useMockAppStore((s) => s.setOwnerDashDate);
  const ownerDeskBranchId = useMockAppStore((s) => s.ownerDeskBranchId);
  const setOwnerDeskBranch = useMockAppStore((s) => s.setOwnerDeskBranch);

  const receptionistBranchId = useMockAppStore((s) => s.receptionistBranchId);
  const loggedInBarberId = useMockAppStore((s) => s.loggedInBarberId);

  const categories = useMockAppStore((s) => s.categories);
  const masterServices = useMockAppStore((s) => s.masterServices);
  const staff = useMockAppStore((s) => s.staff);
  const branches = useMockAppStore((s) => s.branches);
  const bookings = useMockAppStore((s) => s.bookings);
  const recentActivities = useMockAppStore((s) => s.recentActivities);

  const openOwnerBranchDetail = useMockAppStore((s) => s.openOwnerBranchDetail);
  const setBranchAudience = useMockAppStore((s) => s.setBranchAudience);
  const toggleBranchOpenToday = useMockAppStore((s) => s.toggleBranchOpenToday);
  const toggleBranchService = useMockAppStore((s) => s.toggleBranchService);
  const toggleBranchBarber = useMockAppStore((s) => s.toggleBranchBarber);
  const createBranch = useMockAppStore((s) => s.createBranch);
  const removeBranch = useMockAppStore((s) => s.removeBranch);
  const addCategory = useMockAppStore((s) => s.addCategory);
  const updateCategory = useMockAppStore((s) => s.updateCategory);
  const removeCategory = useMockAppStore((s) => s.removeCategory);
  const addMasterService = useMockAppStore((s) => s.addMasterService);
  const updateMasterService = useMockAppStore((s) => s.updateMasterService);
  const removeMasterService = useMockAppStore((s) => s.removeMasterService);
  const registeredUsers = useMockAppStore((s) => s.registeredUsers);
  const addStaffMemberByIdentifier = useMockAppStore((s) => s.addStaffMemberByIdentifier);
  const updateStaffMember = useMockAppStore((s) => s.updateStaffMember);
  const removeStaffMember = useMockAppStore((s) => s.removeStaffMember);
  const simulateAcceptInvite = useMockAppStore((s) => s.simulateAcceptInvite);
  const assignStaffBranch = useMockAppStore((s) => s.assignStaffBranch);
  const seatBooking = useMockAppStore((s) => s.seatBooking);
  const addWalkInBooking = useMockAppStore((s) => s.addWalkInBooking);
  const updateQueueBooking = useMockAppStore((s) => s.updateQueueBooking);
  const removeQueueBooking = useMockAppStore((s) => s.removeQueueBooking);
  const completeBookingWork = useMockAppStore((s) => s.completeBookingWork);
  const signOutToAuth = useMockAppStore((s) => s.signOutToAuth);

  const language = useSettingsStore((s) => s.language) ?? 'en';
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);

  // Sheet states
  const [branchPicker, setBranchPicker] = useState<BranchPickerConfig>({
    visible: false,
    title: '',
    includeAll: false,
    includeUnassign: false,
    selectedId: null,
    onSelect: () => {},
  });
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [assignServicesBranchId, setAssignServicesBranchId] = useState<string | null>(null);
  const [assignBarbersBranchId, setAssignBarbersBranchId] = useState<string | null>(null);

  // Add Staff Sheet state (Identifier lookup: Phone, Email, or Username)
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [stIdentifier, setStIdentifier] = useState('');
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState<StaffMemberRole>('BARBER');
  const [stSpecialty, setStSpecialty] = useState('');
  const [stHasPhone, setStHasPhone] = useState(true);

  const matchedStaffUser = findMatchingRegisteredUser(registeredUsers, stIdentifier);
  const stIdKind = detectIdentifierKind(stIdentifier);

  // Create Branch Sheet state
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [nbName, setNbName] = useState('');
  const [nbArea, setNbArea] = useState('');
  const [nbDesc, setNbDesc] = useState('');
  const [nbAud, setNbAud] = useState<AudienceType>('BOTH');

  // Catalog form sheets, category filter & edit states
  const [catalogFilterCatId, setCatalogFilterCatId] = useState<string>('ALL');
  const [addCategorySheetOpen, setAddCategorySheetOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [addServiceSheetOpen, setAddServiceSheetOpen] = useState(false);
  const [editingSrvId, setEditingSrvId] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [newSrvName, setNewSrvName] = useState('');
  const [newSrvCatId, setNewSrvCatId] = useState('cat-1');
  const [newSrvPrice, setNewSrvPrice] = useState('');
  const [newSrvDur, setNewSrvDur] = useState('');

  // Edit Staff Member Sheet state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editStName, setEditStName] = useState('');
  const [editStRole, setEditStRole] = useState<StaffMemberRole>('BARBER');
  const [editStSpecialty, setEditStSpecialty] = useState('');
  const [editStPhone, setEditStPhone] = useState('');
  const [editStHasPhone, setEditStHasPhone] = useState(true);

  // Edit Queue / Walk-In Booking Sheet state
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [editBkName, setEditBkName] = useState('');
  const [editBkBarberId, setEditBkBarberId] = useState('');
  const [editBkServiceId, setEditBkServiceId] = useState('');
  const [editBkTimeSlot, setEditBkTimeSlot] = useState('');

  // Universal Delete Confirmation Bottom Sheet state
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmConfig>({
    visible: false,
    entityTypeLabel: '',
    itemName: '',
    itemDetails: '',
    warningText: '',
    onConfirm: () => {},
  });

  const requestDeleteConfirm = (config: Omit<DeleteConfirmConfig, 'visible'>) => {
    haptics.medium();
    setDeleteConfirm({
      ...config,
      visible: true,
    });
  };

  const openAddCategorySheet = () => {
    haptics.light();
    setEditingCatId(null);
    setNewCatName('');
    setAddCategorySheetOpen(true);
  };

  const openEditCategorySheet = (catId: string, currentName: string) => {
    haptics.light();
    setEditingCatId(catId);
    setNewCatName(currentName);
    setAddCategorySheetOpen(true);
  };

  const openAddServiceSheet = () => {
    haptics.light();
    setEditingSrvId(null);
    setNewSrvName('');
    setNewSrvCatId(
      catalogFilterCatId !== 'ALL'
        ? catalogFilterCatId
        : (categories[0]?.id ?? 'cat-1'),
    );
    setNewSrvPrice('');
    setNewSrvDur('');
    setAddServiceSheetOpen(true);
  };

  const openEditServiceSheet = (srvId: string) => {
    const srv = masterServices.find((s) => s.id === srvId);
    if (!srv) return;
    haptics.light();
    setEditingSrvId(srv.id);
    setNewSrvName(srv.name);
    setNewSrvCatId(srv.categoryId);
    setNewSrvPrice(String(srv.price));
    setNewSrvDur(String(srv.duration));
    setAddServiceSheetOpen(true);
  };

  const openEditStaffSheet = (staffId: string) => {
    const st = staff.find((s) => s.id === staffId);
    if (!st) return;
    haptics.light();
    setEditingStaffId(st.id);
    setEditStName(st.name);
    setEditStRole(st.role);
    setEditStSpecialty(st.specialty);
    setEditStPhone(st.phone || st.email || '');
    setEditStHasPhone(st.hasSmartphone);
  };

  const openEditBookingSheet = (bookingId: string) => {
    const bk = bookings.find((b) => b.id === bookingId);
    if (!bk) return;
    haptics.light();
    const matchedSrv = masterServices.find((s) =>
      bk.serviceNames.includes(s.name),
    );
    setEditingBookingId(bk.id);
    setEditBkName(bk.customerName);
    setEditBkBarberId(bk.barberId);
    setEditBkServiceId(matchedSrv?.id ?? masterServices[0]?.id ?? 'srv-1');
    setEditBkTimeSlot(bk.timeSlot);
  };

  // Walk-In Sheet state
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [wiRoleContext, setWiRoleContext] = useState<AppRole>('owner');
  const [wiBranchId, setWiBranchId] = useState('br-1');
  const [wiBarberId, setWiBarberId] = useState('st-1');
  const [wiServiceId, setWiServiceId] = useState('srv-1');
  const [wiCustName, setWiCustName] = useState('');

  // Complete Work Sheet state (NO tip field!)
  const [completeBookingId, setCompleteBookingId] = useState<string | null>(null);
  const [cwAmount, setCwAmount] = useState('');
  const [cwPayment, setCwPayment] = useState<PaymentMethod>('CASH');

  // Dedicated Completed Bookings Screen state (Default: All Branches, All Barbers, Today)
  const [completedScreenOpen, setCompletedScreenOpen] = useState(false);
  const [cbBranchId, setCbBranchId] = useState<string>('ALL');
  const [cbBarberId, setCbBarberId] = useState<string>('ALL');
  const [cbDateKey, setCbDateKey] = useState<DateFilterKey>('TODAY');

  const openCompletedBookingsScreen = () => {
    haptics.light();
    setCbBranchId('ALL');
    setCbBarberId('ALL');
    setCbDateKey('TODAY');
    setCompletedScreenOpen(true);
  };

  const openWalkInSheet = (ctxRole: AppRole) => {
    haptics.light();
    let branchId = ownerDeskBranchId;
    let defaultBarberId: string | undefined;

    if (ctxRole === 'receptionist') {
      branchId = receptionistBranchId;
    } else if (ctxRole === 'barber') {
      const barber = staff.find((s) => s.id === loggedInBarberId);
      branchId = barber?.assignedBranchId ?? 'br-1';
      defaultBarberId = barber?.id;
    }

    const br = branches.find((b) => b.id === branchId) ?? branches[0]!;
    const brBarbers = staff.filter(
      (s) => s.role === 'BARBER' && s.assignedBranchId === br.id,
    );
    const brServices = masterServices.filter((s) =>
      br.assignedServiceIds.includes(s.id),
    );

    setWiRoleContext(ctxRole);
    setWiBranchId(br.id);
    setWiBarberId(defaultBarberId ?? brBarbers[0]?.id ?? 'st-1');
    setWiServiceId(brServices[0]?.id ?? 'srv-1');
    setWiCustName('');
    setWalkInOpen(true);
  };

  const openCompleteWorkSheet = (bookingId: string) => {
    const bk = bookings.find((b) => b.id === bookingId);
    if (!bk) return;
    haptics.light();
    setCompleteBookingId(bookingId);
    setCwAmount(String(bk.amount));
    setCwPayment('CASH');
  };

  // Owner Dashboard computed values
  const dashBranchObj =
    ownerDashBranchId === 'ALL'
      ? null
      : branches.find((b) => b.id === ownerDashBranchId);
  const dashBranchLabel = dashBranchObj
    ? dashBranchObj.name.replace('Velvet Blade — ', '')
    : t('ui.owner.allBranches');
  const dashDateLabel =
    ownerDashDateKey === 'TODAY'
      ? t('ui.owner.date.today')
      : ownerDashDateKey === 'YESTERDAY'
        ? t('ui.owner.date.yesterday')
        : ownerDashDateKey === 'WEEK'
          ? t('ui.owner.date.week')
          : t('ui.owner.date.month');

  const matchingBookings = bookings.filter((b) => {
    const matchBranch =
      ownerDashBranchId === 'ALL' || b.branchId === ownerDashBranchId;
    const matchDate =
      ownerDashDateKey === 'MONTH'
        ? true
        : ownerDashDateKey === 'WEEK'
          ? b.dateKey === 'TODAY' ||
            b.dateKey === 'YESTERDAY' ||
            b.dateKey === 'WEEK'
          : ownerDashDateKey === 'YESTERDAY'
            ? b.dateKey === 'YESTERDAY'
            : b.dateKey === 'TODAY';
    return matchBranch && matchDate && b.status !== 'CANCELLED';
  });

  // Yesterday summary for the selected branch filter
  const yesterdayCompleted = bookings.filter((b) => {
    const matchBranch =
      ownerDashBranchId === 'ALL' || b.branchId === ownerDashBranchId;
    return matchBranch && b.dateKey === 'YESTERDAY' && b.status === 'COMPLETED';
  });
  const yesterdayIncome = yesterdayCompleted.reduce(
    (sum, b) => sum + b.amount,
    0,
  );

  const completedBookings = matchingBookings.filter(
    (b) => b.status === 'COMPLETED',
  );
  const totalIncome = completedBookings.reduce((sum, b) => sum + b.amount, 0);
  const activeBarbersCount = staff.filter(
    (s) =>
      s.role === 'BARBER' &&
      (ownerDashBranchId === 'ALL'
        ? Boolean(s.assignedBranchId)
        : s.assignedBranchId === ownerDashBranchId),
  ).length;

  // Shared Branch Chair Cards renderer (Owner Floor Desk & Receptionist Desk)
  const renderBranchChairCards = (branchId: string) => {
    const branchBarbers = staff.filter(
      (s) => s.role === 'BARBER' && s.assignedBranchId === branchId,
    );
    if (branchBarbers.length === 0) {
      return (
        <View
          style={[
            styles.emptyBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <AppText variant="caption">{t('ui.desk.noBarbersToday')}</AppText>
        </View>
      );
    }

    return (
      <View style={styles.subStack}>
        {branchBarbers.map((barber) => {
          const inChair = bookings.find(
            (b) =>
              b.branchId === branchId &&
              b.barberId === barber.id &&
              b.status === 'IN_CHAIR',
          );
          const upcoming = bookings.filter(
            (b) =>
              b.branchId === branchId &&
              b.barberId === barber.id &&
              b.status === 'UPCOMING',
          );

          return (
            <View
              key={barber.id}
              style={[
                styles.cardBox,
                {
                  backgroundColor: colors.surface,
                  borderColor: !barber.hasSmartphone
                    ? colors.warningBorder
                    : colors.border,
                  borderWidth: !barber.hasSmartphone ? 1.5 : 1,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <View style={[styles.rowGapSm, styles.flex]}>
                  <View
                    style={[
                      styles.initialSquare,
                      { backgroundColor: colors.primaryLight },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ color: colors.primary }}>
                      {barber.name.charAt(0)}
                    </AppText>
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.rowGapSm}>
                      <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                        {barber.name}
                      </AppText>
                      <View
                        style={[
                          styles.tinyTag,
                          {
                            backgroundColor: !barber.hasSmartphone
                              ? colors.warningLight
                              : colors.infoLight,
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{
                            color: !barber.hasSmartphone
                              ? colors.warning
                              : colors.info,
                            fontSize: 9,
                          }}
                        >
                          {!barber.hasSmartphone
                            ? t('ui.owner.noPhoneDesk')
                            : t('ui.owner.appShort')}
                        </AppText>
                      </View>
                    </View>
                    <AppText variant="caption" style={{ fontSize: 10 }}>
                      {barber.specialty}
                    </AppText>
                  </View>
                </View>

                <View
                  style={[
                    styles.pill,
                    {
                      backgroundColor: inChair
                        ? colors.warningLight
                        : colors.successLight,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: inChair ? colors.warning : colors.success,
                      fontSize: 10,
                    }}
                  >
                    {inChair ? t('ui.desk.inChair') : t('ui.desk.available')}
                  </AppText>
                </View>
              </View>

              {inChair ? (
                <View
                  style={[
                    styles.inChairBox,
                    {
                      backgroundColor: colors.successLight,
                      borderColor: colors.successBorder,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <AppText
                      variant="label"
                      style={{ color: colors.success, fontSize: 11 }}
                    >
                      {t('ui.desk.servingNow', { slot: inChair.timeSlot })}
                    </AppText>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {formatCurrency(inChair.amount)}
                    </AppText>
                  </View>
                  <View>
                    <View style={styles.rowGapSm}>
                      <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                        {inChair.customerName}
                      </AppText>
                      {inChair.isWalkIn ? (
                        <View
                          style={[
                            styles.tinyTag,
                            { backgroundColor: colors.surface },
                          ]}
                        >
                          <AppText variant="label" style={{ fontSize: 9 }}>
                            {t('ui.desk.walkInTag')}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                    <AppText
                      variant="caption"
                      style={{ color: colors.textSecondary }}
                    >
                      {inChair.serviceNames.join(' + ')}
                    </AppText>
                  </View>
                  <Pressable
                    onPress={() => openCompleteWorkSheet(inChair.id)}
                    style={[
                      styles.fullActionBtn,
                      { backgroundColor: colors.success },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{ color: colors.onPrimary, fontSize: 12 }}
                    >
                      {t('ui.desk.completeWork')}
                    </AppText>
                  </Pressable>
                </View>
              ) : (
                <View
                  style={[
                    styles.openChairBox,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText variant="caption">{t('ui.desk.chairOpen')}</AppText>
                  {upcoming[0] ? (
                    <Pressable
                      onPress={() => {
                        haptics.medium();
                        const name = seatBooking(upcoming[0]!.id);
                        showToast({
                          title: t('ui.toast.startedServiceFor', { name }),
                          tone: 'success',
                        });
                      }}
                      style={[
                        styles.seatNextBtn,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.onPrimary, fontSize: 11 }}
                      >
                        {t('ui.desk.seatNext', {
                          name: upcoming[0].customerName,
                          slot: upcoming[0].timeSlot,
                        })}
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              )}

              {upcoming.length > 0 ? (
                <View style={{ gap: 6, paddingTop: 2 }}>
                  <AppText
                    variant="label"
                    style={{ color: colors.textMuted, fontSize: 10 }}
                  >
                    {t('ui.desk.upcomingCount', { count: upcoming.length })}
                  </AppText>
                  {upcoming.map((u) => (
                    <View
                      key={u.id}
                      style={[
                        styles.upcomingRow,
                        { backgroundColor: colors.inputBackground },
                      ]}
                    >
                      <View style={[styles.rowGapSm, styles.flex]}>
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 11 }}
                        >
                          {u.timeSlot}
                        </AppText>
                        <AppText
                          variant="bodyBold"
                          style={{ fontSize: 11, flex: 1 }}
                          numberOfLines={1}
                        >
                          {u.customerName}
                        </AppText>
                      </View>
                      <View style={styles.rowGapSm}>
                        {!inChair ? (
                          <Pressable
                            onPress={() => {
                              haptics.medium();
                              const name = seatBooking(u.id);
                              showToast({
                                title: t('ui.toast.startedServiceFor', { name }),
                                tone: 'success',
                              });
                            }}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.primary, fontSize: 11 }}
                            >
                              {t('ui.desk.seatBtn')}
                            </AppText>
                          </Pressable>
                        ) : (
                          <AppText variant="caption" style={{ fontSize: 10 }}>
                            {formatCurrency(u.amount)}
                          </AppText>
                        )}
                        <Pressable
                          onPress={() => openEditBookingSheet(u.id)}
                          style={{ padding: 3 }}
                        >
                          <Ionicons
                            name="create-outline"
                            size={14}
                            color={colors.textSecondary}
                          />
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            requestDeleteConfirm({
                              entityTypeLabel: t('ui.delete.typeBooking'),
                              itemName: u.customerName,
                              itemDetails: `${u.timeSlot} • ${u.serviceNames.join(' + ')} • ${formatCurrency(u.amount)}`,
                              warningText: t('ui.delete.warningBooking'),
                              onConfirm: () => {
                                removeQueueBooking(u.id);
                                showToast({
                                  title: t('ui.toast.removedBooking', {
                                    name: u.customerName,
                                  }),
                                  tone: 'info',
                                });
                              },
                            })
                          }
                          style={{ padding: 3 }}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color={colors.danger}
                          />
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  // Current completing booking object
  const completingBooking = completeBookingId
    ? bookings.find((b) => b.id === completeBookingId)
    : null;
  const completingBarber = completingBooking
    ? staff.find((s) => s.id === completingBooking.barberId)
    : null;

  // Assign services & barbers target branches
  const assignServicesBranch = assignServicesBranchId
    ? branches.find((b) => b.id === assignServicesBranchId)
    : null;
  const assignBarbersBranch = assignBarbersBranchId
    ? branches.find((b) => b.id === assignBarbersBranchId)
    : null;

  // Walk-in sheet branch options
  const wiBranch = branches.find((b) => b.id === wiBranchId) ?? branches[0]!;
  const wiBarbers = staff.filter(
    (s) => s.role === 'BARBER' && s.assignedBranchId === wiBranch.id,
  );
  const wiServices = masterServices.filter((s) =>
    wiBranch.assignedServiceIds.includes(s.id),
  );

  // Receptionist & Barber current context
  const recBranch =
    branches.find((b) => b.id === receptionistBranchId) ?? branches[0]!;
  const loggedBarber =
    staff.find((s) => s.id === loggedInBarberId) ?? staff[0]!;
  const barberBranch = branches.find(
    (b) => b.id === loggedBarber.assignedBranchId,
  );
  const barberBookingsToday = bookings.filter(
    (b) => b.barberId === loggedBarber.id && b.dateKey === 'TODAY',
  );
  const barberInChair = barberBookingsToday.find(
    (b) => b.status === 'IN_CHAIR',
  );
  const barberUpcoming = barberBookingsToday.filter(
    (b) => b.status === 'UPCOMING',
  );
  const barberCompleted = barberBookingsToday.filter(
    (b) => b.status === 'COMPLETED',
  );
  const barberEarnings = barberCompleted.reduce((sum, b) => sum + b.amount, 0);

  const deskBranch =
    branches.find((b) => b.id === ownerDeskBranchId) ?? branches[0]!;

  return (
    <View style={styles.flex}>
      {/* =================================================================== */}
      {/* DEDICATED FIXED TOP HEADERS FOR OWNER DESK, BRANCHES & CATALOG      */}
      {/* =================================================================== */}
      {role === 'owner' && ownerTab === 'desk' ? (
        <View
          style={[
            styles.ownerFixedHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              gap: spacing.sm + 4,
            },
          ]}
        >
          {/* Top Row: Floor Desk Title + Add Walk-In Button */}
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <AppText variant="heading2">
                {t('ui.owner.tab.desk')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 11 }}>
                {t('ui.desk.recSub')}
              </AppText>
            </View>

            <Pressable
              onPress={() => openWalkInSheet('owner')}
              style={[
                styles.walkInHeaderBtn,
                {
                  backgroundColor: colors.success,
                  paddingVertical: 9,
                  paddingHorizontal: 14,
                },
              ]}
            >
              <Ionicons
                name="person-add-outline"
                size={14}
                color={colors.onPrimary}
              />
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 12 }}
              >
                {t('ui.desk.addWalkIn')}
              </AppText>
            </Pressable>
          </View>

          {/* Full-Width Spacious Branch Selector Bar */}
          <Pressable
            onPress={() =>
              setBranchPicker({
                visible: true,
                title: t('ui.sheet.selectDeskBranch'),
                includeAll: false,
                includeUnassign: false,
                selectedId: deskBranch.id,
                onSelect: (id) => {
                  if (id) setOwnerDeskBranch(id);
                },
              })
            }
            style={[
              styles.deskHeaderBranchPill,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={[styles.rowGapSm, styles.flex]}>
              <View
                style={[
                  styles.qaIconBox,
                  {
                    backgroundColor: colors.primaryLight,
                    width: 34,
                    height: 34,
                  },
                ]}
              >
                <Ionicons
                  name="storefront-outline"
                  size={16}
                  color={colors.primary}
                />
              </View>
              <View style={[styles.flex, { gap: 2 }]}>
                <AppText
                  variant="caption"
                  style={{ color: colors.textMuted, fontSize: 10 }}
                >
                  {t('ui.desk.selectedBranch')}
                </AppText>
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 13 }}
                  numberOfLines={1}
                >
                  {deskBranch.name}
                </AppText>
              </View>
            </View>

            <View
              style={[
                styles.miniTypeBtn,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.primary, fontSize: 11 }}
              >
                {t('ui.desk.change')}
              </AppText>
              <Ionicons
                name="chevron-expand"
                size={13}
                color={colors.primary}
              />
            </View>
          </Pressable>
        </View>
      ) : null}

      {role === 'owner' && ownerTab === 'branches' ? (
        <View
          style={[
            styles.ownerFixedHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <AppText variant="heading2">
                {t('ui.owner.salonBranches')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 11 }}>
                {t('ui.owner.salonBranchesSub')}
              </AppText>
            </View>
            <Pressable
              onPress={() => setNewBranchOpen(true)}
              style={[
                styles.bookSlotBtn,
                { backgroundColor: colors.primary, paddingVertical: 9 },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 11 }}
              >
                {t('ui.owner.addBranchBtn')}
              </AppText>
            </Pressable>
          </View>
        </View>
      ) : null}

      {role === 'owner' && ownerTab === 'catalog' ? (
        <View
          style={[
            styles.ownerFixedHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              gap: spacing.sm + 2,
            },
          ]}
        >
          <View>
            <AppText variant="heading2">{t('ui.owner.catalogTitle')}</AppText>
            <AppText variant="caption" style={{ fontSize: 11 }}>
              {t('ui.owner.catalogSub')}
            </AppText>
          </View>

          {/* Pinned Sub-Tab Switcher (Does NOT scroll!) */}
          <View
            style={[styles.subTabBar, { backgroundColor: colors.surfaceMuted }]}
          >
            {(['CATALOG', 'TEAM'] as const).map((sub) => {
              const active = ownerCatalogSub === sub;
              return (
                <Pressable
                  key={sub}
                  onPress={() => {
                    haptics.selection();
                    setOwnerCatalogSub(sub);
                  }}
                  style={[
                    styles.subTabBtn,
                    active && { backgroundColor: colors.surface },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.text : colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {sub === 'CATALOG'
                      ? t('ui.owner.subCatalog')
                      : t('ui.owner.subTeam')}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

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
        {/* ================================================================= */}
        {/* 2. SALON OWNER MODE                                               */}
        {/* ================================================================= */}
        {role === 'owner' ? (
          <>
            {/* 2A. OWNER DASHBOARD TAB */}
            {ownerTab === 'dashboard' ? (
              isLoading ? (
                <DashboardSkeleton />
              ) : (
                <View style={styles.sectionStack}>
                  {/* Branch & Date Filter Pills (Opens Bottom Form Sheets) */}
                  <View style={styles.grid2}>
                    <Pressable
                      onPress={() =>
                        setBranchPicker({
                          visible: true,
                          title: t('ui.sheet.filterByBranch'),
                          includeAll: true,
                          includeUnassign: false,
                          selectedId: ownerDashBranchId,
                          onSelect: (id) => setOwnerDashBranch(id ?? 'ALL'),
                        })
                      }
                      style={[
                        styles.filterTriggerCard,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.flex}>
                        <AppText variant="caption" style={{ fontSize: 10 }}>
                          {t('ui.owner.branchFilter')}
                        </AppText>
                        <AppText
                          variant="bodyBold"
                          style={{ fontSize: 12 }}
                          numberOfLines={1}
                        >
                          {dashBranchLabel}
                        </AppText>
                      </View>
                      <Ionicons
                        name="chevron-expand"
                        size={15}
                        color={colors.textMuted}
                      />
                    </Pressable>

                    <Pressable
                      onPress={() => setDateSheetOpen(true)}
                      style={[
                        styles.filterTriggerCard,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.flex}>
                        <AppText variant="caption" style={{ fontSize: 10 }}>
                          {t('ui.owner.dateRange')}
                        </AppText>
                        <AppText
                          variant="bodyBold"
                          style={{ fontSize: 12 }}
                          numberOfLines={1}
                        >
                          {dashDateLabel}
                        </AppText>
                      </View>
                      <Ionicons
                        name="calendar-outline"
                        size={15}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  </View>

                  {/* KPI Summary Card */}
                  <View
                    style={[
                      styles.kpiHeroCard,
                      {
                        backgroundColor: colors.ink,
                        experimental_backgroundImage: gradients.ink,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <AppText
                        variant="label"
                        style={{ color: colors.onInkMuted, fontSize: 11 }}
                      >
                        {t('ui.owner.totalIncome')}
                      </AppText>
                      <View
                        style={[
                          styles.pill,
                          { backgroundColor: colors.inkBorder },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.inkAccent, fontSize: 10 }}
                        >
                          {`${dashBranchLabel} • ${dashDateLabel}`}
                        </AppText>
                      </View>
                    </View>

                    <AppText
                      variant="heading1"
                      style={{ color: colors.onInk, fontSize: 26 }}
                    >
                      {formatCurrency(totalIncome)}
                    </AppText>

                    <View
                      style={[
                        styles.kpiSubGrid,
                        { borderTopColor: colors.inkBorder },
                      ]}
                    >
                      <View
                        style={[
                          styles.kpiSubBox,
                          { backgroundColor: colors.inkSubtle },
                        ]}
                      >
                        <AppText
                          variant="caption"
                          style={{ color: colors.onInkMuted, fontSize: 10 }}
                        >
                          {t('ui.owner.totalBookings')}
                        </AppText>
                        <AppText
                          variant="heading3"
                          style={{ color: colors.onInk }}
                        >
                          {String(matchingBookings.length)}
                        </AppText>
                      </View>
                      <View
                        style={[
                          styles.kpiSubBox,
                          { backgroundColor: colors.inkSubtle },
                        ]}
                      >
                        <AppText
                          variant="caption"
                          style={{ color: colors.onInkMuted, fontSize: 10 }}
                        >
                          {t('ui.owner.activeBarbers')}
                        </AppText>
                        <AppText
                          variant="heading3"
                          style={{ color: colors.inkAccent }}
                        >
                          {String(activeBarbersCount)}
                        </AppText>
                      </View>
                    </View>
                  </View>

                  {/* Primary CTA: Open Floor Desk */}
                  <Pressable
                    onPress={() => switchOwnerTab('desk')}
                    style={[
                      styles.primaryCtaRow,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <View style={styles.rowGapSm}>
                      <Ionicons
                        name="grid-outline"
                        size={16}
                        color={colors.onPrimary}
                      />
                      <AppText
                        variant="label"
                        style={{ color: colors.onPrimary, fontSize: 12 }}
                      >
                        {t('ui.owner.openFloorDeskCta')}
                      </AppText>
                    </View>
                    <Ionicons
                      name="arrow-forward"
                      size={16}
                      color={colors.onPrimary}
                    />
                  </Pressable>

                  {/* Quick Actions Row: + Add Service, + Add Staff, + Add Branch */}
                  <View style={styles.grid2}>
                    <Pressable
                      onPress={() => {
                        switchOwnerTab('catalog');
                        setOwnerCatalogSub('CATALOG');
                        openAddServiceSheet();
                      }}
                      style={[
                        styles.quickActionTile,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.qaIconBox,
                          { backgroundColor: colors.primaryLight },
                        ]}
                      >
                        <Ionicons
                          name="cut-outline"
                          size={15}
                          color={colors.primary}
                        />
                      </View>
                      <AppText
                        variant="label"
                        style={{ fontSize: 11, textAlign: 'center' }}
                      >
                        {t('ui.owner.addServiceBtn')}
                      </AppText>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        switchOwnerTab('catalog');
                        setOwnerCatalogSub('TEAM');
                        setAddStaffOpen(true);
                      }}
                      style={[
                        styles.quickActionTile,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.qaIconBox,
                          { backgroundColor: colors.successLight },
                        ]}
                      >
                        <Ionicons
                          name="person-add-outline"
                          size={15}
                          color={colors.success}
                        />
                      </View>
                      <AppText
                        variant="label"
                        style={{ fontSize: 11, textAlign: 'center' }}
                      >
                        {t('ui.owner.addStaffBtn')}
                      </AppText>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        switchOwnerTab('branches');
                        setNewBranchOpen(true);
                      }}
                      style={[
                        styles.quickActionTile,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.qaIconBox,
                          { backgroundColor: colors.warningLight },
                        ]}
                      >
                        <Ionicons
                          name="storefront-outline"
                          size={15}
                          color={colors.warning}
                        />
                      </View>
                      <AppText
                        variant="label"
                        style={{ fontSize: 11, textAlign: 'center' }}
                      >
                        {t('ui.owner.addBranchBtn')}
                      </AppText>
                    </Pressable>
                  </View>

                  {/* Recent Activities Feed */}
                  <View
                    style={[
                      styles.cardBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                        {t('ui.owner.recentActivities')}
                      </AppText>
                      <AppText variant="caption" style={{ fontSize: 10 }}>
                        {t('ui.owner.liveLog')}
                      </AppText>
                    </View>
                    {recentActivities.slice(0, 4).map((act, idx) => {
                      const iconColor =
                        act.tone === 'success'
                          ? colors.success
                          : act.tone === 'warning'
                            ? colors.warning
                            : colors.primary;
                      return (
                        <View
                          key={act.id}
                          style={[
                            styles.activityRow,
                            idx > 0 && {
                              borderTopWidth: 1,
                              borderTopColor: colors.divider,
                            },
                          ]}
                        >
                          <Ionicons
                            name={act.icon}
                            size={16}
                            color={iconColor}
                            style={{ marginTop: 2 }}
                          />
                          <View style={styles.flex}>
                            <AppText
                              variant="caption"
                              style={{ color: colors.text, fontWeight: '500' }}
                            >
                              {act.text}
                            </AppText>
                            <AppText variant="caption" style={{ fontSize: 10 }}>
                              {`${act.branch} • ${act.time}`}
                            </AppText>
                          </View>
                        </View>
                      );
                    })}
                  </View>

                  {/* Completed Bookings History (No Tip!) + Button to Open Full Completed Bookings Screen */}
                  <View
                    style={[
                      styles.cardBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={styles.rowGapSm}>
                        <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                          {t('ui.owner.completedBookings')}
                        </AppText>
                        <View
                          style={[
                            styles.pill,
                            { backgroundColor: colors.successLight },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{ color: colors.success, fontSize: 10 }}
                          >
                            {t('ui.owner.completedBadge', {
                              count: completedBookings.length,
                            })}
                          </AppText>
                        </View>
                      </View>

                      <Pressable
                        onPress={openCompletedBookingsScreen}
                        style={[
                          styles.miniTypeBtn,
                          {
                            backgroundColor: colors.primaryLight,
                            borderColor: colors.primaryBorder,
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 11 }}
                        >
                          {t('ui.owner.viewAllCompletedBtn')}
                        </AppText>
                      </Pressable>
                    </View>

                    {completedBookings.length === 0 ? (
                      <AppText
                        variant="caption"
                        style={{ textAlign: 'center', paddingVertical: spacing.md }}
                      >
                        {t('ui.owner.noCompletedBookings')}
                      </AppText>
                    ) : (
                      completedBookings.map((c) => {
                        const br = branches.find((b) => b.id === c.branchId);
                        const bar = staff.find((s) => s.id === c.barberId);
                        return (
                          <View
                            key={c.id}
                            style={[
                              styles.completedItemBox,
                              {
                                backgroundColor: colors.inputBackground,
                                borderColor: colors.divider,
                              },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                                {c.customerName}
                              </AppText>
                              <AppText
                                variant="bodyBold"
                                style={{ color: colors.success, fontSize: 12 }}
                              >
                                {formatCurrency(c.amount)}
                              </AppText>
                            </View>
                            <AppText
                              variant="caption"
                              style={{ color: colors.textSecondary }}
                            >
                              {c.serviceNames.join(' + ')}
                            </AppText>
                            <View style={styles.rowBetween}>
                              <AppText variant="caption" style={{ fontSize: 10 }}>
                                {`${t('ui.cust.barberLabel', {
                                  name: bar ? bar.name : 'Staff',
                                })} • ${
                                  br
                                    ? br.name.replace('Velvet Blade — ', '')
                                    : ''
                                }`}
                              </AppText>
                              <View
                                style={[
                                  styles.tinyTag,
                                  {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.border,
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <AppText variant="label" style={{ fontSize: 9 }}>
                                  {c.paymentMethod ?? 'CASH'}
                                </AppText>
                              </View>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>
                </View>
              )
            ) : null}

            {/* 2B. OWNER FLOOR DESK TAB (Fixed Header is above ScrollView) */}
            {ownerTab === 'desk' ? (
              isLoading ? (
                <ChairDeskSkeleton />
              ) : (
                <View style={styles.sectionStack}>
                  {renderBranchChairCards(deskBranch.id)}
                </View>
              )
            ) : null}

            {/* 2C. OWNER BRANCHES TAB (Fixed Header is above ScrollView) */}
            {ownerTab === 'branches' ? (
              <View style={styles.sectionStack}>
                {isLoading ? (
                  <View style={styles.sectionStack}>
                    <SkeletonCard />
                    <SkeletonCard />
                  </View>
                ) : (
                  branches.map((br) => {
                    const barberCount = staff.filter(
                      (s) => s.role === 'BARBER' && s.assignedBranchId === br.id,
                    ).length;
                    return (
                      <Pressable
                        key={br.id}
                        onPress={() => openOwnerBranchDetail(br.id)}
                        style={[
                          styles.cardBox,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <View style={styles.flex}>
                            <View style={styles.rowGapSm}>
                              <AudienceBadge audience={br.audience} />
                              <View
                                style={[
                                  styles.pill,
                                  {
                                    backgroundColor: br.isOpenToday
                                      ? colors.successLight
                                      : colors.dangerLight,
                                    borderColor: br.isOpenToday
                                      ? colors.successBorder
                                      : colors.dangerBorder,
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <AppText
                                  variant="label"
                                  style={{
                                    color: br.isOpenToday
                                      ? colors.success
                                      : colors.danger,
                                    fontSize: 10,
                                  }}
                                >
                                  {br.isOpenToday
                                    ? t('ui.status.openToday')
                                    : t('ui.status.closedToday')}
                                </AppText>
                              </View>
                            </View>
                            <AppText
                              variant="heading3"
                              style={{ marginTop: 4 }}
                            >
                              {br.name}
                            </AppText>
                            <AppText variant="caption">{br.area}</AppText>
                          </View>
                          <View style={styles.rowGapSm}>
                            <Pressable
                              onPress={() => openOwnerBranchDetail(br.id)}
                              style={[
                                styles.iconActionBtn,
                                {
                                  backgroundColor: colors.primaryLight,
                                  borderColor: colors.primaryBorder,
                                },
                              ]}
                            >
                              <Ionicons
                                name="create-outline"
                                size={15}
                                color={colors.primary}
                              />
                            </Pressable>
                            <Pressable
                              onPress={() =>
                                requestDeleteConfirm({
                                  entityTypeLabel: t('ui.delete.typeBranch'),
                                  itemName: br.name,
                                  itemDetails: `${br.area} • ${br.openHours}`,
                                  warningText: t('ui.delete.warningBranch'),
                                  onConfirm: () => {
                                    removeBranch(br.id);
                                    showToast({
                                      title: t('ui.toast.removedBranch', {
                                        name: br.name,
                                      }),
                                      tone: 'info',
                                    });
                                  },
                                })
                              }
                              style={[
                                styles.iconActionBtn,
                                {
                                  backgroundColor: colors.dangerLight,
                                  borderColor: colors.dangerBorder,
                                },
                              ]}
                            >
                              <Ionicons
                                name="trash-outline"
                                size={15}
                                color={colors.danger}
                              />
                            </Pressable>
                          </View>
                        </View>

                        {/* Audience Pills + Open/Closed Today Toggle */}
                        <View style={styles.rowBetween}>
                          <View style={{ flexDirection: 'row', gap: 4 }}>
                            {(['MENS', 'LADIES', 'BOTH'] as AudienceType[]).map(
                              (aud) => {
                                const active = br.audience === aud;
                                const label =
                                  aud === 'MENS'
                                    ? t('ui.aud.mens')
                                    : aud === 'LADIES'
                                      ? t('ui.aud.ladies')
                                      : t('ui.aud.both');
                                return (
                                  <Pressable
                                    key={aud}
                                    onPress={() => {
                                      haptics.selection();
                                      setBranchAudience(br.id, aud);
                                      showToast({
                                        title: t('ui.toast.branchTypeUpdated', {
                                          type: label,
                                        }),
                                        tone: 'info',
                                      });
                                    }}
                                    style={[
                                      styles.miniTypeBtn,
                                      {
                                        backgroundColor: active
                                          ? colors.primaryLight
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
                                          ? colors.primary
                                          : colors.textMuted,
                                        fontSize: 10,
                                      }}
                                    >
                                      {label}
                                    </AppText>
                                  </Pressable>
                                );
                              },
                            )}
                          </View>

                          <Pressable
                            onPress={() => {
                              haptics.light();
                              const isOpen = toggleBranchOpenToday(br.id);
                              showToast({
                                title: t('ui.toast.branchOpenStatus', {
                                  name: br.name,
                                  status: isOpen ? 'OPEN' : 'CLOSED',
                                }),
                                tone: isOpen ? 'success' : 'warning',
                              });
                            }}
                            style={[
                              styles.miniTypeBtn,
                              {
                                backgroundColor: br.isOpenToday
                                  ? colors.dangerLight
                                  : colors.successLight,
                                borderColor: br.isOpenToday
                                  ? colors.dangerBorder
                                  : colors.successBorder,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{
                                color: br.isOpenToday
                                  ? colors.danger
                                  : colors.success,
                                fontSize: 10,
                              }}
                            >
                              {br.isOpenToday
                                ? t('ui.status.setClosedToday')
                                : t('ui.status.setOpenToday')}
                            </AppText>
                          </Pressable>
                        </View>

                        {/* Assign Services & Assign Barbers Buttons */}
                        <View style={styles.grid2}>
                          <Pressable
                            onPress={() => setAssignServicesBranchId(br.id)}
                            style={[
                              styles.assignHalfBtn,
                              {
                                backgroundColor: colors.primaryLight,
                                borderColor: colors.primaryBorder,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.primary, fontSize: 11 }}
                            >
                              {t('ui.owner.assignServicesBtn', {
                                count: br.assignedServiceIds.length,
                              })}
                            </AppText>
                          </Pressable>

                          <Pressable
                            onPress={() => setAssignBarbersBranchId(br.id)}
                            style={[
                              styles.assignHalfBtn,
                              {
                                backgroundColor: colors.successLight,
                                borderColor: colors.successBorder,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.success, fontSize: 11 }}
                            >
                              {t('ui.owner.assignBarbersBtn', {
                                count: barberCount,
                              })}
                            </AppText>
                          </Pressable>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>
            ) : null}

            {/* 2D. OWNER CATALOG & TEAM TAB (Fixed Header + Pinned Sub-Tab Switcher are above ScrollView) */}
            {ownerTab === 'catalog' ? (
              <View style={styles.sectionStack}>
                {isLoading ? (
                  <SkeletonCard />
                ) : ownerCatalogSub === 'CATALOG' ? (
                  <View style={styles.sectionStack}>
                    {/* Two Action Buttons: + Add Category & + Add Service (Open Form Sheets) */}
                    <View style={styles.grid2}>
                      <Pressable
                        onPress={openAddCategorySheet}
                        style={[
                          styles.fullActionBtn,
                          styles.flex,
                          styles.rowGapSm,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.primaryBorder,
                            borderWidth: 1.5,
                            justifyContent: 'center',
                          },
                        ]}
                      >
                        <Ionicons
                          name="pricetags-outline"
                          size={15}
                          color={colors.primary}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 12 }}
                        >
                          {t('ui.owner.addCategoryBtn')}
                        </AppText>
                      </Pressable>

                      <Pressable
                        onPress={openAddServiceSheet}
                        style={[
                          styles.fullActionBtn,
                          styles.flex,
                          styles.rowGapSm,
                          {
                            backgroundColor: colors.primary,
                            justifyContent: 'center',
                          },
                        ]}
                      >
                        <Ionicons
                          name="cut-outline"
                          size={15}
                          color={colors.onPrimary}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.onPrimary, fontSize: 12 }}
                        >
                          {t('ui.owner.addServiceBtn')}
                        </AppText>
                      </Pressable>
                    </View>

                    {/* Master Services Header + Category Filter Pills Below It (NO separate Service Categories card) */}
                    <View style={{ gap: spacing.sm }}>
                      <View style={styles.rowBetween}>
                        <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                          {t('ui.owner.masterServicesListTitle', {
                            count:
                              catalogFilterCatId === 'ALL'
                                ? masterServices.length
                                : masterServices.filter(
                                    (s) => s.categoryId === catalogFilterCatId,
                                  ).length,
                          })}
                        </AppText>
                      </View>

                      {/* Filter Buttons: All + Category Types */}
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.horizontalPills}
                      >
                        <Pressable
                          onPress={() => {
                            haptics.selection();
                            setCatalogFilterCatId('ALL');
                          }}
                          style={[
                            styles.filterPill,
                            {
                              backgroundColor:
                                catalogFilterCatId === 'ALL'
                                  ? colors.primary
                                  : colors.surface,
                              borderColor:
                                catalogFilterCatId === 'ALL'
                                  ? colors.primary
                                  : colors.border,
                            },
                          ]}
                        >
                          <AppText
                            variant="label"
                            style={{
                              color:
                                catalogFilterCatId === 'ALL'
                                  ? colors.onPrimary
                                  : colors.textSecondary,
                              fontSize: 12,
                            }}
                          >
                            {t('ui.owner.catFilterAll', {
                              count: masterServices.length,
                            })}
                          </AppText>
                        </Pressable>

                        {categories.map((c) => {
                          const active = catalogFilterCatId === c.id;
                          const catCount = masterServices.filter(
                            (s) => s.categoryId === c.id,
                          ).length;
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => {
                                haptics.selection();
                                setCatalogFilterCatId(c.id);
                              }}
                              style={[
                                styles.filterPill,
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
                                  fontSize: 12,
                                }}
                              >
                                {`${c.name} (${catCount})`}
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </ScrollView>

                      {/* Quick Edit & Remove Controls for Selected Category Filter */}
                      {catalogFilterCatId !== 'ALL' ? (
                        (() => {
                          const activeCat = categories.find(
                            (c) => c.id === catalogFilterCatId,
                          );
                          if (!activeCat) return null;
                          const activeCatSrvCount = masterServices.filter(
                            (s) => s.categoryId === activeCat.id,
                          ).length;
                          return (
                            <View style={styles.rowGapSm}>
                              <Pressable
                                onPress={() =>
                                  openEditCategorySheet(
                                    activeCat.id,
                                    activeCat.name,
                                  )
                                }
                                style={[
                                  styles.miniTypeBtn,
                                  styles.rowGapSm,
                                  {
                                    backgroundColor: colors.primaryLight,
                                    borderColor: colors.primaryBorder,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={13}
                                  color={colors.primary}
                                />
                                <AppText
                                  variant="label"
                                  style={{ color: colors.primary, fontSize: 11 }}
                                >
                                  {t('ui.owner.editCategoryBtn', {
                                    name: activeCat.name,
                                  })}
                                </AppText>
                              </Pressable>

                              {categories.length > 1 ? (
                                <Pressable
                                  onPress={() =>
                                    requestDeleteConfirm({
                                      entityTypeLabel: t(
                                        'ui.delete.typeCategory',
                                      ),
                                      itemName: activeCat.name,
                                      itemDetails: t(
                                        'ui.owner.masterServicesListTitle',
                                        { count: activeCatSrvCount },
                                      ),
                                      warningText: t(
                                        'ui.delete.warningCategory',
                                      ),
                                      onConfirm: () => {
                                        removeCategory(activeCat.id);
                                        setCatalogFilterCatId('ALL');
                                        showToast({
                                          title: t('ui.toast.removedCategory', {
                                            name: activeCat.name,
                                          }),
                                          tone: 'info',
                                        });
                                      },
                                    })
                                  }
                                  style={[
                                    styles.miniTypeBtn,
                                    styles.rowGapSm,
                                    {
                                      backgroundColor: colors.dangerLight,
                                      borderColor: colors.dangerBorder,
                                    },
                                  ]}
                                >
                                  <Ionicons
                                    name="trash-outline"
                                    size={13}
                                    color={colors.danger}
                                  />
                                  <AppText
                                    variant="label"
                                    style={{
                                      color: colors.danger,
                                      fontSize: 11,
                                    }}
                                  >
                                    {t('ui.owner.removeCategoryBtn', {
                                      name: activeCat.name,
                                    })}
                                  </AppText>
                                </Pressable>
                              ) : null}
                            </View>
                          );
                        })()
                      ) : null}
                    </View>

                    {/* Filtered Master Services List with Edit & Remove on every service */}
                    <View style={styles.subStack}>
                      {masterServices
                        .filter(
                          (s) =>
                            catalogFilterCatId === 'ALL' ||
                            s.categoryId === catalogFilterCatId,
                        )
                        .map((s) => {
                          const cat = categories.find(
                            (c) => c.id === s.categoryId,
                          );
                          const branchCount = branches.filter((b) =>
                            b.assignedServiceIds.includes(s.id),
                          ).length;
                          return (
                            <View
                              key={s.id}
                              style={[
                                styles.cardBoxRow,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor: colors.border,
                                },
                              ]}
                            >
                              <View style={[styles.rowGapSm, styles.flex]}>
                                <ServiceThumbBox
                                  tone={s.tone}
                                  label={s.imgLabel}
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
                                  <AppText
                                    variant="caption"
                                    style={{ fontSize: 10 }}
                                  >
                                    {`${cat ? cat.name : ''} • ${
                                      s.duration
                                    }m • ${t('ui.owner.inBranchesCount', {
                                      count: branchCount,
                                    })}`}
                                  </AppText>
                                  <AppText
                                    variant="bodyBold"
                                    style={{
                                      color: colors.success,
                                      fontSize: 12,
                                      marginTop: 2,
                                    }}
                                  >
                                    {formatCurrency(s.price)}
                                  </AppText>
                                </View>
                              </View>

                              <View style={styles.rowGapSm}>
                                <Pressable
                                  onPress={() => openEditServiceSheet(s.id)}
                                  style={[
                                    styles.iconActionBtn,
                                    {
                                      backgroundColor: colors.primaryLight,
                                      borderColor: colors.primaryBorder,
                                    },
                                  ]}
                                >
                                  <Ionicons
                                    name="create-outline"
                                    size={15}
                                    color={colors.primary}
                                  />
                                </Pressable>
                                <Pressable
                                  onPress={() =>
                                    requestDeleteConfirm({
                                      entityTypeLabel: t(
                                        'ui.delete.typeService',
                                      ),
                                      itemName: s.name,
                                      itemDetails: `${cat ? cat.name : ''} • ${s.duration}m • ${formatCurrency(s.price)}`,
                                      warningText: t(
                                        'ui.delete.warningService',
                                      ),
                                      onConfirm: () => {
                                        removeMasterService(s.id);
                                        showToast({
                                          title: t('ui.toast.removedService', {
                                            name: s.name,
                                          }),
                                          tone: 'info',
                                        });
                                      },
                                    })
                                  }
                                  style={[
                                    styles.iconActionBtn,
                                    {
                                      backgroundColor: colors.dangerLight,
                                      borderColor: colors.dangerBorder,
                                    },
                                  ]}
                                >
                                  <Ionicons
                                    name="trash-outline"
                                    size={15}
                                    color={colors.danger}
                                  />
                                </Pressable>
                              </View>
                            </View>
                          );
                        })}

                      {masterServices.filter(
                        (s) =>
                          catalogFilterCatId === 'ALL' ||
                          s.categoryId === catalogFilterCatId,
                      ).length === 0 ? (
                        <View
                          style={[
                            styles.emptyBox,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <AppText variant="caption">
                            {t('ui.owner.noServicesInCategory')}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                  </View>
                ) : (
                  /* TEAM SUB-PANEL */
                  <View style={styles.sectionStack}>
                    <View style={styles.rowBetween}>
                      <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                        {t('ui.owner.barbersAndRecs')}
                      </AppText>
                      <Pressable
                        onPress={() => setAddStaffOpen(true)}
                        style={[
                          styles.bookSlotBtn,
                          { backgroundColor: colors.success },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.onPrimary, fontSize: 11 }}
                        >
                          {t('ui.owner.addStaffBtn')}
                        </AppText>
                      </Pressable>
                    </View>

                    {/* 1 Branch Per Day Info Banner */}
                    <View
                      style={[
                        styles.infoBanner,
                        {
                          backgroundColor: colors.warningLight,
                          borderColor: colors.warningBorder,
                        },
                      ]}
                    >
                      <Ionicons
                        name="information-circle-outline"
                        size={16}
                        color={colors.warning}
                      />
                      <AppText
                        variant="caption"
                        style={{ color: colors.warning, flex: 1, fontSize: 11 }}
                      >
                        {t('ui.owner.oneBranchInfo')}
                      </AppText>
                    </View>

                    {staff.map((st) => {
                      const assignedBr = branches.find(
                        (b) => b.id === st.assignedBranchId,
                      );
                      const statusColors =
                        st.inviteStatus === 'PENDING'
                          ? {
                              bg: colors.warningLight,
                              fg: colors.warning,
                              border: colors.warningBorder,
                              label: t('ui.owner.invitePending'),
                            }
                          : st.inviteStatus === 'NO_PHONE'
                            ? {
                                bg: colors.surfaceMuted,
                                fg: colors.textSecondary,
                                border: colors.border,
                                label: t('ui.owner.noPhoneDesk'),
                              }
                            : {
                                bg: colors.successLight,
                                fg: colors.success,
                                border: colors.successBorder,
                                label: t('ui.owner.appActive'),
                              };

                      return (
                        <View
                          key={st.id}
                          style={[
                            styles.cardBox,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <View style={styles.flex}>
                              <View style={styles.rowGapSm}>
                                <AppText
                                  variant="bodyBold"
                                  style={{ fontSize: 13 }}
                                >
                                  {st.name}
                                </AppText>
                                <View
                                  style={[
                                    styles.pill,
                                    {
                                      backgroundColor:
                                        st.role === 'RECEPTIONIST'
                                          ? colors.purpleLight
                                          : colors.infoLight,
                                      borderColor:
                                        st.role === 'RECEPTIONIST'
                                          ? colors.purpleBorder
                                          : colors.infoBorder,
                                      borderWidth: 1,
                                    },
                                  ]}
                                >
                                  <AppText
                                    variant="label"
                                    style={{
                                      color:
                                        st.role === 'RECEPTIONIST'
                                          ? colors.purple
                                          : colors.info,
                                      fontSize: 9,
                                    }}
                                  >
                                    {st.role}
                                  </AppText>
                                </View>
                              </View>
                              <AppText variant="caption">
                                {`${st.specialty}${
                                  st.phone ? ` • ${st.phone}` : ''
                                }`}
                              </AppText>
                            </View>

                            <View
                              style={[
                                styles.pill,
                                {
                                  backgroundColor: statusColors.bg,
                                  borderColor: statusColors.border,
                                  borderWidth: 1,
                                },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: statusColors.fg, fontSize: 9 }}
                              >
                                {statusColors.label}
                              </AppText>
                            </View>
                          </View>

                          {st.inviteStatus === 'PENDING' ? (
                            <View
                              style={[
                                styles.pendingBanner,
                                {
                                  backgroundColor: colors.warningLight,
                                  borderColor: colors.warningBorder,
                                },
                              ]}
                            >
                              <AppText
                                variant="caption"
                                style={{
                                  color: colors.warning,
                                  flex: 1,
                                  fontSize: 11,
                                }}
                              >
                                {t('ui.owner.waitingAccept', { name: st.name })}
                              </AppText>
                              <Pressable
                                onPress={() => {
                                  haptics.medium();
                                  simulateAcceptInvite(st.id);
                                  showToast({
                                    title: t('ui.toast.acceptedInvite', {
                                      name: st.name,
                                    }),
                                    tone: 'success',
                                  });
                                }}
                                style={[
                                  styles.simAcceptBtn,
                                  { backgroundColor: colors.warning },
                                ]}
                              >
                                <AppText
                                  variant="label"
                                  style={{
                                    color: colors.onPrimary,
                                    fontSize: 10,
                                  }}
                                >
                                  {t('ui.owner.simulateAccept')}
                                </AppText>
                              </Pressable>
                            </View>
                          ) : null}

                          <View
                            style={[
                              styles.rowBetween,
                              {
                                borderTopWidth: 1,
                                borderTopColor: colors.divider,
                                paddingTop: spacing.sm,
                              },
                            ]}
                          >
                            <View style={styles.rowGapSm}>
                              <AppText variant="caption" style={{ fontSize: 11 }}>
                                {t('ui.owner.todayCol')}
                              </AppText>
                              <View
                                style={[
                                  styles.tinyTag,
                                  {
                                    backgroundColor: assignedBr
                                      ? colors.primaryLight
                                      : colors.surfaceMuted,
                                  },
                                ]}
                              >
                                <AppText
                                  variant="label"
                                  style={{
                                    color: assignedBr
                                      ? colors.primary
                                      : colors.textMuted,
                                    fontSize: 10,
                                  }}
                                >
                                  {assignedBr
                                    ? assignedBr.name.replace(
                                        'Velvet Blade — ',
                                        '',
                                      )
                                    : t('ui.header.unassigned')}
                                </AppText>
                              </View>
                            </View>

                            <View style={styles.rowGapSm}>
                              <Pressable
                                onPress={() =>
                                  setBranchPicker({
                                    visible: true,
                                    title: t('ui.sheet.assignBranchForStaff', {
                                      name: st.name,
                                    }),
                                    includeAll: false,
                                    includeUnassign: true,
                                    selectedId: st.assignedBranchId,
                                    onSelect: (branchId) => {
                                      assignStaffBranch(st.id, branchId);
                                      const br = branches.find(
                                        (b) => b.id === branchId,
                                      );
                                      showToast({
                                        title: br
                                          ? t('ui.toast.staffAssignedTo', {
                                              name: st.name,
                                              branch: br.name,
                                            })
                                          : t('ui.toast.staffUnassigned', {
                                              name: st.name,
                                            }),
                                        tone: 'success',
                                      });
                                    },
                                  })
                                }
                                style={[
                                  styles.changeBranchBtn,
                                  { backgroundColor: colors.text },
                                ]}
                              >
                                <AppText
                                  variant="label"
                                  style={{ color: colors.surface, fontSize: 10 }}
                                >
                                  {assignedBr
                                    ? t('ui.owner.changeBranch')
                                    : t('ui.owner.assignBranch')}
                                </AppText>
                              </Pressable>

                              <Pressable
                                onPress={() => openEditStaffSheet(st.id)}
                                style={[
                                  styles.iconActionBtn,
                                  {
                                    backgroundColor: colors.primaryLight,
                                    borderColor: colors.primaryBorder,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={14}
                                  color={colors.primary}
                                />
                              </Pressable>

                              <Pressable
                                onPress={() =>
                                  requestDeleteConfirm({
                                    entityTypeLabel: t('ui.delete.typeStaff'),
                                    itemName: st.name,
                                    itemDetails: `${st.role} • ${st.specialty}${st.phone ? ` • ${st.phone}` : ''}`,
                                    warningText: t('ui.delete.warningStaff'),
                                    onConfirm: () => {
                                      removeStaffMember(st.id);
                                      showToast({
                                        title: t('ui.toast.removedStaff', {
                                          name: st.name,
                                        }),
                                        tone: 'info',
                                      });
                                    },
                                  })
                                }
                                style={[
                                  styles.iconActionBtn,
                                  {
                                    backgroundColor: colors.dangerLight,
                                    borderColor: colors.dangerBorder,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="trash-outline"
                                  size={14}
                                  color={colors.danger}
                                />
                              </Pressable>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : null}

            {/* 2E. OWNER PROFILE TAB */}
            {ownerTab === 'profile' ? (
              <View style={styles.sectionStack}>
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
                      { backgroundColor: colors.ink },
                    ]}
                  >
                    <AppText
                      variant="heading2"
                      style={{ color: colors.onInk }}
                    >
                      KJ
                    </AppText>
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="heading3">Kasun Jayasuriya</AppText>
                    <AppText variant="caption">
                      {t('ui.owner.ownerRoleSub', {
                        phone: '+94 77 000 0200',
                      })}
                    </AppText>
                    <View style={styles.rowGapSm}>
                      <View
                        style={[
                          styles.pill,
                          {
                            backgroundColor: colors.primaryLight,
                            marginTop: 4,
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 10 }}
                        >
                          Velvet Blade Group
                        </AppText>
                      </View>
                    </View>
                  </View>
                </View>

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
                      styles.prefRow,
                      { borderBottomColor: colors.divider },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.owner.activeBranchesRow')}
                    </AppText>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.branchesCount', { count: branches.length })}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.prefRow,
                      { borderBottomColor: colors.divider },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.owner.totalStaffRow')}
                    </AppText>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.owner.staffCountVal', { count: staff.length })}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.prefRow,
                      { borderBottomColor: colors.divider },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.owner.deskAssistedMode')}
                    </AppText>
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
                        {t('ui.owner.enabled')}
                      </AppText>
                    </View>
                  </View>

                  {/* Language & Theme Controls */}
                  <View
                    style={[
                      styles.prefSection,
                      { borderBottomColor: colors.divider },
                    ]}
                  >
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.appLanguage')}
                    </AppText>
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

                  <View style={styles.prefSectionLast}>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {t('ui.cust.appTheme')}
                    </AppText>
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
                </View>

                {/* Sign Out Button in Owner Profile */}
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
          </>
        ) : null}

        {/* ================================================================= */}
        {/* 3. RECEPTIONIST MODE (LOCKED TO ASSIGNED BRANCH)                  */}
        {/* ================================================================= */}
        {role === 'receptionist' ? (
          isLoading ? (
            <ChairDeskSkeleton />
          ) : (
            <View style={styles.sectionStack}>
              <View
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
                    variant="label"
                    style={{ color: colors.purple, fontSize: 10 }}
                  >
                    {t('ui.desk.assignedBranch')}
                  </AppText>
                  <AppText variant="heading3">{recBranch.name}</AppText>
                  <AppText variant="caption">{t('ui.desk.recSub')}</AppText>
                </View>
                <Pressable
                  onPress={() => openWalkInSheet('receptionist')}
                  style={[
                    styles.bookSlotBtn,
                    { backgroundColor: colors.success },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{ color: colors.onPrimary, fontSize: 12 }}
                  >
                    {t('ui.desk.walkInShort')}
                  </AppText>
                </Pressable>
              </View>

              {renderBranchChairCards(recBranch.id)}
            </View>
          )
        ) : null}

        {/* ================================================================= */}
        {/* 4. BARBER MODE (OWN SCHEDULE + ADD WALK-IN + COMPLETE WORK)       */}
        {/* ================================================================= */}
        {role === 'barber' ? (
          isLoading ? (
            <ChairDeskSkeleton />
          ) : (
            <View style={styles.sectionStack}>
              {/* Barber Today Summary */}
              <View
                style={[
                  styles.barberHeroCard,
                  {
                    backgroundColor: colors.primary,
                    experimental_backgroundImage: gradients.brand,
                  },
                ]}
              >
                <View style={styles.flex}>
                  <AppText
                    variant="label"
                    style={{ color: colors.onInkMuted, fontSize: 10 }}
                  >
                    {barberBranch
                      ? barberBranch.name
                      : t('ui.desk.assignedBranch')}
                  </AppText>
                  <AppText
                    variant="heading1"
                    style={{ color: colors.onPrimary, marginTop: 2 }}
                  >
                    {formatCurrency(barberEarnings)}
                  </AppText>
                  <AppText
                    variant="caption"
                    style={{ color: colors.onInkMuted, marginTop: 2 }}
                  >
                    {t('ui.barber.completedUpcoming', {
                      completed: barberCompleted.length,
                      upcoming: barberUpcoming.length,
                    })}
                  </AppText>
                </View>
                <Pressable
                  onPress={() => openWalkInSheet('barber')}
                  style={[
                    styles.bookSlotBtn,
                    { backgroundColor: colors.onPrimary },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{ color: colors.primary, fontSize: 12 }}
                  >
                    {t('ui.desk.walkInShort')}
                  </AppText>
                </Pressable>
              </View>

              {/* Current Chair */}
              <View style={styles.subStack}>
                <AppText variant="label" style={{ color: colors.textMuted }}>
                  {t('ui.barber.currentChair')}
                </AppText>
                {barberInChair ? (
                  <View
                    style={[
                      styles.cardBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.success,
                        borderWidth: 2,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View
                        style={[
                          styles.pill,
                          { backgroundColor: colors.successLight },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.success, fontSize: 10 }}
                        >
                          {t('ui.barber.inServiceSlot', {
                            slot: barberInChair.timeSlot,
                          })}
                        </AppText>
                      </View>
                      <AppText variant="heading3">
                        {formatCurrency(barberInChair.amount)}
                      </AppText>
                    </View>
                    <View>
                      <AppText variant="heading3">
                        {barberInChair.customerName}
                      </AppText>
                      <AppText
                        variant="caption"
                        style={{ color: colors.textSecondary }}
                      >
                        {barberInChair.serviceNames.join(' + ')}
                      </AppText>
                    </View>
                    <Pressable
                      onPress={() => openCompleteWorkSheet(barberInChair.id)}
                      style={[
                        styles.fullActionBtn,
                        { backgroundColor: colors.success },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.onPrimary, fontSize: 12 }}
                      >
                        {t('ui.desk.completeWork')}
                      </AppText>
                    </Pressable>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.openChairBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      style={{ textAlign: 'center' }}
                    >
                      {t('ui.barber.noCustomerSeated')}
                    </AppText>
                  </View>
                )}
              </View>

              {/* My Bookings Today */}
              <View style={styles.subStack}>
                <AppText variant="label" style={{ color: colors.textMuted }}>
                  {t('ui.barber.myBookingsToday', {
                    count: barberUpcoming.length,
                  })}
                </AppText>
                {barberUpcoming.length === 0 ? (
                  <View
                    style={[
                      styles.emptyBox,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <AppText variant="caption">
                      {t('ui.barber.noRemaining')}
                    </AppText>
                  </View>
                ) : (
                  barberUpcoming.map((u) => (
                    <View
                      key={u.id}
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
                            variant="label"
                            style={{ color: colors.primary, fontSize: 12 }}
                          >
                            {u.timeSlot}
                          </AppText>
                          <AppText
                            variant="bodyBold"
                            style={{ fontSize: 12 }}
                            numberOfLines={1}
                          >
                            {u.customerName}
                          </AppText>
                          {u.isWalkIn ? (
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: colors.warningLight },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.warning, fontSize: 9 }}
                              >
                                {t('ui.desk.walkInTag')}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                        <AppText variant="caption" numberOfLines={1}>
                          {u.serviceNames.join(' + ')}
                        </AppText>
                      </View>
                      <View style={styles.rowGapSm}>
                        {!barberInChair ? (
                          <Pressable
                            onPress={() => {
                              haptics.medium();
                              const name = seatBooking(u.id);
                              showToast({
                                title: t('ui.toast.startedServiceFor', { name }),
                                tone: 'success',
                              });
                            }}
                            style={[
                              styles.bookSlotBtn,
                              { backgroundColor: colors.primary },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.onPrimary, fontSize: 11 }}
                            >
                              {t('ui.barber.start')}
                            </AppText>
                          </Pressable>
                        ) : (
                          <AppText
                            variant="bodyBold"
                            style={{ color: colors.textMuted, fontSize: 12 }}
                          >
                            {formatCurrency(u.amount)}
                          </AppText>
                        )}
                        <Pressable
                          onPress={() => openEditBookingSheet(u.id)}
                          style={[
                            styles.iconActionBtn,
                            {
                              backgroundColor: colors.primaryLight,
                              borderColor: colors.primaryBorder,
                            },
                          ]}
                        >
                          <Ionicons
                            name="create-outline"
                            size={14}
                            color={colors.primary}
                          />
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            requestDeleteConfirm({
                              entityTypeLabel: t('ui.delete.typeBooking'),
                              itemName: u.customerName,
                              itemDetails: `${u.timeSlot} • ${u.serviceNames.join(' + ')} • ${formatCurrency(u.amount)}`,
                              warningText: t('ui.delete.warningBooking'),
                              onConfirm: () => {
                                removeQueueBooking(u.id);
                                showToast({
                                  title: t('ui.toast.removedBooking', {
                                    name: u.customerName,
                                  }),
                                  tone: 'info',
                                });
                              },
                            })
                          }
                          style={[
                            styles.iconActionBtn,
                            {
                              backgroundColor: colors.dangerLight,
                              borderColor: colors.dangerBorder,
                            },
                          ]}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color={colors.danger}
                          />
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>
          )
        ) : null}
      </ScrollView>

      {/* =================================================================== */}
      {/* BOTTOM NAVIGATION BARS PER ROLE                                     */}
      {/* =================================================================== */}
      {role === 'owner' ? (
        <View
          style={[
            styles.bottomNav,
            { backgroundColor: colors.tabBar, borderTopColor: colors.border },
          ]}
        >
          {(
            [
              {
                key: 'dashboard',
                label: t('ui.owner.tab.dashboard'),
                icon: 'grid-outline',
                activeIcon: 'grid',
              },
              {
                key: 'desk',
                label: t('ui.owner.tab.desk'),
                icon: 'clipboard-outline',
                activeIcon: 'clipboard',
              },
              {
                key: 'branches',
                label: t('ui.owner.tab.branches'),
                icon: 'storefront-outline',
                activeIcon: 'storefront',
              },
              {
                key: 'catalog',
                label: t('ui.owner.tab.catalog'),
                icon: 'layers-outline',
                activeIcon: 'layers',
              },
              {
                key: 'profile',
                label: t('ui.owner.tab.profile'),
                icon: 'person-circle-outline',
                activeIcon: 'person-circle',
              },
            ] as const
          ).map((tab) => {
            const active = ownerTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  haptics.selection();
                  switchOwnerTab(tab.key);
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
                  size={18}
                  color={active ? colors.primary : colors.textMuted}
                />
                <AppText
                  variant="label"
                  style={{
                    color: active ? colors.primary : colors.textMuted,
                    fontSize: 9,
                    marginTop: 2,
                  }}
                  numberOfLines={1}
                >
                  {tab.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {role === 'receptionist' ? (
        <View
          style={[
            styles.bottomActionFooter,
            { backgroundColor: colors.tabBar, borderTopColor: colors.border },
          ]}
        >
          <AppText variant="bodyBold" style={{ fontSize: 11 }}>
            {t('ui.desk.assignedShort', {
              name: recBranch.name.replace('Velvet Blade — ', ''),
            })}
          </AppText>
          <Pressable
            onPress={() => openWalkInSheet('receptionist')}
            style={[
              styles.walkInFooterBtn,
              { backgroundColor: colors.success },
            ]}
          >
            <Ionicons
              name="person-add-outline"
              size={14}
              color={colors.onPrimary}
            />
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.desk.addWalkIn')}
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {role === 'barber' ? (
        <View
          style={[
            styles.bottomActionFooter,
            { backgroundColor: colors.tabBar, borderTopColor: colors.border },
          ]}
        >
          <AppText variant="bodyBold" style={{ fontSize: 11 }}>
            {t('ui.barber.myChairToday')}
          </AppText>
          <Pressable
            onPress={() => openWalkInSheet('barber')}
            style={[
              styles.walkInFooterBtn,
              { backgroundColor: colors.primary },
            ]}
          >
            <Ionicons
              name="person-add-outline"
              size={14}
              color={colors.onPrimary}
            />
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.desk.addWalkIn')}
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {/* =================================================================== */}
      {/* FULL-SCREEN OVERLAY 3: OWNER BRANCH DETAIL & MANAGEMENT VIEW        */}
      {/* =================================================================== */}
      <FullScreenOwnerBranchDetailModal
        onOpenAssignServices={(id) => setAssignServicesBranchId(id)}
        onOpenAssignBarbers={(id) => setAssignBarbersBranchId(id)}
      />

      {/* =================================================================== */}
      {/* FULL-SCREEN OVERLAY 4: DEDICATED COMPLETED BOOKINGS SCREEN          */}
      {/* =================================================================== */}
      <FullScreenOwnerCompletedBookingsModal
        visible={completedScreenOpen}
        onClose={() => setCompletedScreenOpen(false)}
        branchId={cbBranchId}
        barberId={cbBarberId}
        dateKey={cbDateKey}
        onChangeBranch={setCbBranchId}
        onChangeBarber={setCbBarberId}
        onChangeDate={setCbDateKey}
      />

      {/* =================================================================== */}
      {/* BOTTOM SHEET 1: GENERIC BRANCH SELECTOR                             */}
      {/* =================================================================== */}
      <BottomSheet
        visible={branchPicker.visible}
        onClose={() => setBranchPicker((p) => ({ ...p, visible: false }))}
        title={branchPicker.title}
      >
        {branchPicker.includeAll ? (
          <Pressable
            onPress={() => {
              haptics.selection();
              branchPicker.onSelect('ALL');
              setBranchPicker((p) => ({ ...p, visible: false }));
            }}
            style={[
              styles.sheetOptionCard,
              {
                backgroundColor:
                  branchPicker.selectedId === 'ALL'
                    ? colors.primaryLight
                    : colors.surface,
                borderColor:
                  branchPicker.selectedId === 'ALL'
                    ? colors.primary
                    : colors.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {t('ui.owner.allBranches')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {t('ui.owner.allBranchesSub')}
              </AppText>
            </View>
            {branchPicker.selectedId === 'ALL' ? (
              <Ionicons name="checkmark" size={18} color={colors.primary} />
            ) : null}
          </Pressable>
        ) : null}

        {branches.map((br) => {
          const active = branchPicker.selectedId === br.id;
          return (
            <Pressable
              key={br.id}
              onPress={() => {
                haptics.selection();
                branchPicker.onSelect(br.id);
                setBranchPicker((p) => ({ ...p, visible: false }));
              }}
              style={[
                styles.sheetOptionCard,
                {
                  backgroundColor: active
                    ? colors.primaryLight
                    : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <View style={styles.flex}>
                <View style={styles.rowGapSm}>
                  <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                    {br.name}
                  </AppText>
                  <AudienceBadge audience={br.audience} />
                </View>
                <AppText variant="caption" style={{ fontSize: 10 }}>
                  {br.area}
                </AppText>
              </View>
              {active ? (
                <Ionicons name="checkmark" size={18} color={colors.primary} />
              ) : null}
            </Pressable>
          );
        })}

        {branchPicker.includeUnassign ? (
          <Pressable
            onPress={() => {
              haptics.selection();
              branchPicker.onSelect(null);
              setBranchPicker((p) => ({ ...p, visible: false }));
            }}
            style={[
              styles.sheetOptionCard,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <AppText
              variant="bodyBold"
              style={{ color: colors.danger, fontSize: 12 }}
            >
              {t('ui.sheet.unassignToday')}
            </AppText>
          </Pressable>
        ) : null}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 2: OWNER DASHBOARD DATE RANGE PICKER                   */}
      {/* =================================================================== */}
      <BottomSheet
        visible={dateSheetOpen}
        onClose={() => setDateSheetOpen(false)}
        title={t('ui.sheet.filterByDate')}
      >
        {(
          [
            {
              key: 'TODAY',
              label: t('ui.owner.date.todayFull'),
              isDefault: true,
            },
            {
              key: 'YESTERDAY',
              label: t('ui.owner.date.yesterdayFull'),
              isDefault: false,
            },
            {
              key: 'WEEK',
              label: t('ui.owner.date.weekFull'),
              isDefault: false,
            },
            {
              key: 'MONTH',
              label: t('ui.owner.date.monthFull'),
              isDefault: false,
            },
          ] as { key: DateFilterKey; label: string; isDefault: boolean }[]
        ).map((d) => {
          const active = ownerDashDateKey === d.key;
          return (
            <Pressable
              key={d.key}
              onPress={() => {
                haptics.selection();
                setOwnerDashDate(d.key);
                setDateSheetOpen(false);
              }}
              style={[
                styles.sheetOptionCard,
                {
                  backgroundColor: active
                    ? colors.primaryLight
                    : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {d.label}
              </AppText>
              {d.isDefault ? (
                <AppText
                  variant="label"
                  style={{ color: colors.primary, fontSize: 10 }}
                >
                  {t('ui.owner.defaultTag')}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 3: ASSIGN SERVICES TO BRANCH                           */}
      {/* =================================================================== */}
      <BottomSheet
        visible={assignServicesBranch !== null}
        onClose={() => {
          setAssignServicesBranchId(null);
          showToast({
            title: t('ui.toast.branchServicesUpdated'),
            tone: 'success',
          });
        }}
        title={t('ui.sheet.assignServicesTitle', {
          branch: assignServicesBranch?.name ?? '',
        })}
        subtitle={t('ui.sheet.branchMenu')}
        footer={
          <Pressable
            onPress={() => {
              setAssignServicesBranchId(null);
              showToast({
                title: t('ui.toast.branchServicesUpdated'),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.doneSaveMenu')}
            </AppText>
          </Pressable>
        }
      >
        {assignServicesBranch
          ? masterServices.map((s) => {
              const checked =
                assignServicesBranch.assignedServiceIds.includes(s.id);
              return (
                <Pressable
                  key={s.id}
                  onPress={() => {
                    haptics.selection();
                    toggleBranchService(assignServicesBranch.id, s.id);
                  }}
                  style={[
                    styles.sheetOptionCard,
                    {
                      backgroundColor: checked
                        ? colors.primaryLight
                        : colors.surface,
                      borderColor: checked ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                      {s.name}
                    </AppText>
                    <AppText variant="caption" style={{ fontSize: 10 }}>
                      {`${formatCurrency(s.price)} • ${t('ui.booking.mins', {
                        mins: s.duration,
                      })}`}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.checkboxSquare,
                      {
                        backgroundColor: checked
                          ? colors.primary
                          : colors.surface,
                        borderColor: checked ? colors.primary : colors.border,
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
                </Pressable>
              );
            })
          : null}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 4: ASSIGN BARBERS TO BRANCH                            */}
      {/* =================================================================== */}
      <BottomSheet
        visible={assignBarbersBranch !== null}
        onClose={() => {
          setAssignBarbersBranchId(null);
          showToast({
            title: t('ui.toast.branchRosterUpdated'),
            tone: 'success',
          });
        }}
        title={t('ui.sheet.assignBarbersTitle', {
          branch: assignBarbersBranch?.name ?? '',
        })}
        subtitle={t('ui.sheet.assignBarbersSub')}
        footer={
          <Pressable
            onPress={() => {
              setAssignBarbersBranchId(null);
              showToast({
                title: t('ui.toast.branchRosterUpdated'),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.success }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.doneUpdateRoster')}
            </AppText>
          </Pressable>
        }
      >
        {assignBarbersBranch
          ? staff
              .filter((s) => s.role === 'BARBER')
              .map((b) => {
                const assignedHere =
                  b.assignedBranchId === assignBarbersBranch.id;
                const otherBr =
                  b.assignedBranchId && !assignedHere
                    ? branches.find((x) => x.id === b.assignedBranchId)
                    : null;
                return (
                  <Pressable
                    key={b.id}
                    onPress={() => {
                      haptics.selection();
                      toggleBranchBarber(assignBarbersBranch.id, b.id);
                    }}
                    style={[
                      styles.sheetOptionCard,
                      {
                        backgroundColor: assignedHere
                          ? colors.successLight
                          : colors.surface,
                        borderColor: assignedHere
                          ? colors.success
                          : colors.border,
                      },
                    ]}
                  >
                    <View style={styles.flex}>
                      <View style={styles.rowGapSm}>
                        <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                          {b.name}
                        </AppText>
                        {!b.hasSmartphone ? (
                          <View
                            style={[
                              styles.tinyTag,
                              { backgroundColor: colors.warningLight },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{ color: colors.warning, fontSize: 9 }}
                            >
                              {t('ui.owner.noPhoneShort')}
                            </AppText>
                          </View>
                        ) : null}
                      </View>
                      <AppText variant="caption" style={{ fontSize: 10 }}>
                        {assignedHere
                          ? t('ui.sheet.assignedHereToday')
                          : otherBr
                            ? t('ui.sheet.currentlyAtOther', {
                                branch: otherBr.name.replace(
                                  'Velvet Blade — ',
                                  '',
                                ),
                              })
                            : t('ui.sheet.currentlyUnassigned')}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.checkboxSquare,
                        {
                          backgroundColor: assignedHere
                            ? colors.success
                            : colors.surface,
                          borderColor: assignedHere
                            ? colors.success
                            : colors.border,
                        },
                      ]}
                    >
                      {assignedHere ? (
                        <Ionicons
                          name="checkmark"
                          size={13}
                          color={colors.onPrimary}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
          : null}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 5: ADD NEW STAFF (IDENTIFIER LOOKUP + AUTO-FILL)       */}
      {/* =================================================================== */}
      <BottomSheet
        visible={addStaffOpen}
        onClose={() => setAddStaffOpen(false)}
        title={t('ui.sheet.addTeamMember')}
        footer={
          <Pressable
            onPress={() => {
              haptics.medium();
              const res = addStaffMemberByIdentifier({
                identifier: stIdentifier,
                customName: stName,
                role: stRole,
                specialty: stSpecialty.trim(),
                hasSmartphone: stHasPhone,
              });
              if (!res.ok) {
                if (res.errorKey) {
                  showToast({
                    title: t(res.errorKey as TranslationKey),
                    tone: 'warning',
                  });
                }
                return;
              }
              const finalName = res.resolvedName ?? 'Staff';
              setStIdentifier('');
              setStName('');
              setStSpecialty('');
              setAddStaffOpen(false);
              showToast({
                title: stHasPhone
                  ? t('ui.toast.inviteSentTo', { name: finalName })
                  : t('ui.toast.staffAddedDesk', { name: finalName }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.saveSendInvite')}
            </AppText>
          </Pressable>
        }
      >
        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.staff.identifierLabel')}
          </AppText>
          <TextInput
            value={stIdentifier}
            onChangeText={setStIdentifier}
            autoCapitalize="none"
            placeholder={t('ui.staff.identifierPlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: matchedStaffUser
                  ? colors.success
                  : stIdentifier.trim().length > 0 && stIdKind === 'USERNAME'
                    ? colors.danger
                    : colors.border,
                color: colors.text,
              },
            ]}
          />

          {/* Auto-fill / Unregistered feedback banner */}
          {matchedStaffUser ? (
            <View
              style={[
                styles.infoBanner,
                {
                  backgroundColor: colors.successLight,
                  borderColor: colors.successBorder,
                },
              ]}
            >
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={colors.success}
              />
              <AppText
                variant="caption"
                style={{ color: colors.success, flex: 1, fontSize: 11 }}
              >
                {t('ui.staff.userFoundAutoFilled', {
                  name: matchedStaffUser.name,
                })}
              </AppText>
            </View>
          ) : stIdentifier.trim().length > 0 ? (
            stIdKind === 'USERNAME' ? (
              <View
                style={[
                  styles.infoBanner,
                  {
                    backgroundColor: colors.dangerLight,
                    borderColor: colors.dangerBorder,
                  },
                ]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={16}
                  color={colors.danger}
                />
                <AppText
                  variant="caption"
                  style={{ color: colors.danger, flex: 1, fontSize: 11 }}
                >
                  {t('ui.staff.errUnregisteredUsername')}
                </AppText>
              </View>
            ) : (
              <View
                style={[
                  styles.infoBanner,
                  {
                    backgroundColor: colors.infoLight,
                    borderColor: colors.infoBorder,
                  },
                ]}
              >
                <Ionicons
                  name="information-circle-outline"
                  size={16}
                  color={colors.info}
                />
                <AppText
                  variant="caption"
                  style={{ color: colors.info, flex: 1, fontSize: 11 }}
                >
                  {t('ui.staff.unregisteredNewInfo', { kind: stIdKind })}
                </AppText>
              </View>
            )
          ) : null}
        </View>

        {/* Auto-filled Name (if registered) or Optional Name (if unregistered phone/email) */}
        {matchedStaffUser ? (
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.success }}>
              {t('ui.staff.autoFilledNameLabel')}
            </AppText>
            <TextInput
              value={matchedStaffUser.name}
              editable={false}
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.successLight,
                  borderColor: colors.successBorder,
                  color: colors.text,
                  fontWeight: '700',
                },
              ]}
            />
          </View>
        ) : stIdentifier.trim().length > 0 && stIdKind !== 'USERNAME' ? (
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.staff.optionalNameLabel')}
            </AppText>
            <TextInput
              value={stName}
              onChangeText={setStName}
              placeholder={t('ui.sheet.fullNamePlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>
        ) : null}

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectStaffRole')}
          </AppText>
          <View style={styles.grid2}>
            {(
              [
                { key: 'BARBER', label: t('ui.role.barberStylist') },
                { key: 'RECEPTIONIST', label: t('ui.role.receptionist') },
              ] as { key: StaffMemberRole; label: string }[]
            ).map((r) => {
              const active = stRole === r.key;
              return (
                <Pressable
                  key={r.key}
                  onPress={() => setStRole(r.key)}
                  style={[
                    styles.choiceChip,
                    {
                      backgroundColor: active
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {r.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <TextInput
          value={stSpecialty}
          onChangeText={setStSpecialty}
          placeholder={t('ui.sheet.specialtyPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <View
          style={[
            styles.switchBox,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.flex}>
            <AppText variant="bodyBold" style={{ fontSize: 12 }}>
              {t('ui.sheet.hasOwnSmartphone')}
            </AppText>
            <AppText
              variant="caption"
              style={{
                color: stHasPhone ? colors.primary : colors.warning,
                fontSize: 10,
              }}
            >
              {stHasPhone
                ? t('ui.sheet.phoneHintYes')
                : t('ui.sheet.phoneHintNo')}
            </AppText>
          </View>
          <Switch
            value={stHasPhone}
            onValueChange={setStHasPhone}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 5B: ADD / EDIT SERVICE CATEGORY                        */}
      {/* =================================================================== */}
      <BottomSheet
        visible={addCategorySheetOpen}
        onClose={() => {
          setAddCategorySheetOpen(false);
          setEditingCatId(null);
          setNewCatName('');
        }}
        title={
          editingCatId
            ? t('ui.sheet.editCategoryTitle')
            : t('ui.sheet.addCategoryTitle')
        }
        subtitle={t('ui.sheet.addCategorySub')}
        footer={
          <Pressable
            onPress={() => {
              const val = newCatName.trim();
              if (!val) {
                showToast({
                  title: t('ui.toast.enterCategoryName'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              if (editingCatId) {
                updateCategory(editingCatId, val);
                showToast({
                  title: t('ui.toast.updatedCategory', { name: val }),
                  tone: 'success',
                });
              } else {
                addCategory(val);
                showToast({
                  title: t('ui.toast.addedCategory', { name: val }),
                  tone: 'success',
                });
              }
              setNewCatName('');
              setEditingCatId(null);
              setAddCategorySheetOpen(false);
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {editingCatId
                ? t('ui.sheet.updateCategoryBtn')
                : t('ui.sheet.saveCategoryBtn')}
            </AppText>
          </Pressable>
        }
      >
        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.categoryNameLabel')}
          </AppText>
          <TextInput
            value={newCatName}
            onChangeText={setNewCatName}
            placeholder={t('ui.owner.catPlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <View style={{ gap: 8 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.existingCategoriesLabel')}
          </AppText>
          <View style={styles.subStack}>
            {categories.map((c) => {
              const isEditingThis = editingCatId === c.id;
              return (
                <View
                  key={c.id}
                  style={[
                    styles.upcomingRow,
                    {
                      backgroundColor: isEditingThis
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: isEditingThis
                        ? colors.primary
                        : colors.border,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <AppText
                    variant="bodyBold"
                    style={{
                      color: isEditingThis ? colors.primary : colors.text,
                      fontSize: 12,
                      flex: 1,
                    }}
                  >
                    {c.name}
                  </AppText>
                  <View style={styles.rowGapSm}>
                    <Pressable
                      onPress={() => {
                        haptics.selection();
                        setEditingCatId(c.id);
                        setNewCatName(c.name);
                      }}
                      style={[
                        styles.iconActionBtn,
                        {
                          backgroundColor: colors.primaryLight,
                          borderColor: colors.primaryBorder,
                        },
                      ]}
                    >
                      <Ionicons
                        name="create-outline"
                        size={14}
                        color={colors.primary}
                      />
                    </Pressable>
                    {categories.length > 1 ? (
                      <Pressable
                        onPress={() => {
                          const catSrvCount = masterServices.filter(
                            (s) => s.categoryId === c.id,
                          ).length;
                          setAddCategorySheetOpen(false);
                          requestDeleteConfirm({
                            entityTypeLabel: t('ui.delete.typeCategory'),
                            itemName: c.name,
                            itemDetails: t(
                              'ui.owner.masterServicesListTitle',
                              { count: catSrvCount },
                            ),
                            warningText: t('ui.delete.warningCategory'),
                            onConfirm: () => {
                              removeCategory(c.id);
                              if (catalogFilterCatId === c.id) {
                                setCatalogFilterCatId('ALL');
                              }
                              if (editingCatId === c.id) {
                                setEditingCatId(null);
                                setNewCatName('');
                              }
                              showToast({
                                title: t('ui.toast.removedCategory', {
                                  name: c.name,
                                }),
                                tone: 'info',
                              });
                            },
                          });
                        }}
                        style={[
                          styles.iconActionBtn,
                          {
                            backgroundColor: colors.dangerLight,
                            borderColor: colors.dangerBorder,
                          },
                        ]}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={14}
                          color={colors.danger}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 5C: ADD / EDIT MASTER SERVICE                          */}
      {/* =================================================================== */}
      <BottomSheet
        visible={addServiceSheetOpen}
        onClose={() => {
          setAddServiceSheetOpen(false);
          setEditingSrvId(null);
        }}
        title={
          editingSrvId
            ? t('ui.sheet.editServiceTitle')
            : t('ui.owner.addMasterService')
        }
        subtitle={
          editingSrvId
            ? t('ui.sheet.editServiceSub')
            : t('ui.sheet.addServiceSub')
        }
        footer={
          <Pressable
            onPress={() => {
              const name = newSrvName.trim();
              const price = parseInt(newSrvPrice, 10);
              const duration = parseInt(newSrvDur, 10) || 30;
              if (!name || !price) {
                showToast({
                  title: t('ui.toast.enterSrvNamePrice'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              if (editingSrvId) {
                updateMasterService(editingSrvId, {
                  name,
                  categoryId: newSrvCatId,
                  price,
                  duration,
                });
                showToast({
                  title: t('ui.toast.updatedService', { name }),
                  tone: 'success',
                });
              } else {
                addMasterService({
                  name,
                  categoryId: newSrvCatId,
                  price,
                  duration,
                });
                showToast({
                  title: t('ui.toast.savedMasterService', { name }),
                  tone: 'success',
                });
              }
              setNewSrvName('');
              setNewSrvPrice('');
              setNewSrvDur('');
              setEditingSrvId(null);
              setAddServiceSheetOpen(false);
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {editingSrvId
                ? t('ui.sheet.updateServiceBtn')
                : t('ui.owner.saveMasterService')}
            </AppText>
          </Pressable>
        }
      >
        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.serviceNameLabel')}
          </AppText>
          <TextInput
            value={newSrvName}
            onChangeText={setNewSrvName}
            placeholder={t('ui.owner.srvNamePlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectCategoryLabel')}
          </AppText>
          <View style={styles.wrapRow}>
            {categories.map((c) => {
              const active = newSrvCatId === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setNewSrvCatId(c.id)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {c.name}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.priceAndDurationLabel')}
          </AppText>
          <View style={styles.grid2}>
            <TextInput
              value={newSrvPrice}
              onChangeText={setNewSrvPrice}
              keyboardType="numeric"
              placeholder={t('ui.owner.pricePlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[
                styles.formInput,
                styles.flex,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <TextInput
              value={newSrvDur}
              onChangeText={setNewSrvDur}
              keyboardType="numeric"
              placeholder={t('ui.owner.minsPlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[
                styles.formInput,
                styles.flex,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 5D: EDIT TEAM MEMBER                                   */}
      {/* =================================================================== */}
      <BottomSheet
        visible={Boolean(editingStaffId)}
        onClose={() => setEditingStaffId(null)}
        title={t('ui.sheet.editStaffTitle')}
        subtitle={t('ui.sheet.editStaffSub')}
        footer={
          <Pressable
            onPress={() => {
              if (!editingStaffId) return;
              const name = editStName.trim() || 'Team Member';
              haptics.medium();
              updateStaffMember(editingStaffId, {
                name,
                role: editStRole,
                specialty: editStSpecialty,
                phone: editStPhone,
                hasSmartphone: editStHasPhone,
              });
              setEditingStaffId(null);
              showToast({
                title: t('ui.toast.updatedStaff', { name }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.updateStaffBtn')}
            </AppText>
          </Pressable>
        }
      >
        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.auth.fullNameLabel')}
          </AppText>
          <TextInput
            value={editStName}
            onChangeText={setEditStName}
            placeholder={t('ui.sheet.fullNamePlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectStaffRole')}
          </AppText>
          <View style={styles.grid2}>
            {(
              [
                { key: 'BARBER', label: t('ui.role.barberStylist') },
                { key: 'RECEPTIONIST', label: t('ui.role.receptionist') },
              ] as { key: StaffMemberRole; label: string }[]
            ).map((r) => {
              const active = editStRole === r.key;
              return (
                <Pressable
                  key={r.key}
                  onPress={() => setEditStRole(r.key)}
                  style={[
                    styles.choiceChip,
                    {
                      backgroundColor: active
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {r.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.staff.identifierLabel')}
          </AppText>
          <TextInput
            value={editStPhone}
            onChangeText={setEditStPhone}
            placeholder={t('ui.staff.identifierPlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <TextInput
          value={editStSpecialty}
          onChangeText={setEditStSpecialty}
          placeholder={t('ui.sheet.specialtyPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <View
          style={[
            styles.switchBox,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.flex}>
            <AppText variant="bodyBold" style={{ fontSize: 12 }}>
              {t('ui.sheet.hasOwnSmartphone')}
            </AppText>
            <AppText
              variant="caption"
              style={{
                color: editStHasPhone ? colors.primary : colors.warning,
                fontSize: 10,
              }}
            >
              {editStHasPhone
                ? t('ui.sheet.phoneHintYes')
                : t('ui.sheet.phoneHintNo')}
            </AppText>
          </View>
          <Switch
            value={editStHasPhone}
            onValueChange={setEditStHasPhone}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 5E: EDIT QUEUE / WALK-IN BOOKING                       */}
      {/* =================================================================== */}
      <BottomSheet
        visible={Boolean(editingBookingId)}
        onClose={() => setEditingBookingId(null)}
        title={t('ui.sheet.editBookingTitle')}
        subtitle={t('ui.sheet.editBookingSub')}
        footer={
          <Pressable
            onPress={() => {
              if (!editingBookingId) return;
              const name = editBkName.trim() || 'Guest';
              haptics.medium();
              updateQueueBooking(editingBookingId, {
                customerName: name,
                barberId: editBkBarberId,
                serviceId: editBkServiceId,
                timeSlot: editBkTimeSlot,
              });
              setEditingBookingId(null);
              showToast({
                title: t('ui.toast.updatedBooking', { name }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.updateBookingBtn')}
            </AppText>
          </Pressable>
        }
      >
        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.auth.fullNameLabel')}
          </AppText>
          <TextInput
            value={editBkName}
            onChangeText={setEditBkName}
            placeholder={t('ui.sheet.custNamePlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.timeSlotLabel')}
          </AppText>
          <TextInput
            value={editBkTimeSlot}
            onChangeText={setEditBkTimeSlot}
            placeholder={t('ui.sheet.timeSlotLabel')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.formInput,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.assignBarberLabel')}
          </AppText>
          <View style={styles.wrapRow}>
            {staff
              .filter((s) => s.role === 'BARBER')
              .map((bar) => {
                const active = editBkBarberId === bar.id;
                return (
                  <Pressable
                    key={bar.id}
                    onPress={() => setEditBkBarberId(bar.id)}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active
                          ? colors.primaryLight
                          : colors.inputBackground,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{
                        color: active ? colors.primary : colors.textSecondary,
                        fontSize: 11,
                      }}
                    >
                      {bar.name}
                    </AppText>
                  </Pressable>
                );
              })}
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectServiceLabel')}
          </AppText>
          <View style={styles.wrapRow}>
            {masterServices.map((srv) => {
              const active = editBkServiceId === srv.id;
              return (
                <Pressable
                  key={srv.id}
                  onPress={() => setEditBkServiceId(srv.id)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontSize: 11,
                    }}
                  >
                    {`${srv.name} (${formatCurrency(srv.price)})`}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 6: CREATE NEW BRANCH                                   */}
      {/* =================================================================== */}
      <BottomSheet
        visible={newBranchOpen}
        onClose={() => setNewBranchOpen(false)}
        title={t('ui.sheet.createNewBranch')}
        footer={
          <Pressable
            onPress={() => {
              const name = nbName.trim();
              if (!name) {
                showToast({
                  title: t('ui.toast.enterBranchName'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              createBranch({
                name,
                area: nbArea.trim(),
                description: nbDesc.trim(),
                audience: nbAud,
              });
              setNbName('');
              setNbArea('');
              setNbDesc('');
              setNewBranchOpen(false);
              showToast({
                title: t('ui.toast.createdBranch', { name }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.createBranchBtn')}
            </AppText>
          </Pressable>
        }
      >
        <TextInput
          value={nbName}
          onChangeText={setNbName}
          placeholder={t('ui.sheet.branchNamePlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
        <TextInput
          value={nbArea}
          onChangeText={setNbArea}
          placeholder={t('ui.sheet.branchAreaPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
        <TextInput
          value={nbDesc}
          onChangeText={setNbDesc}
          multiline
          placeholder={t('ui.sheet.branchDescPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
              minHeight: 64,
              textAlignVertical: 'top',
            },
          ]}
        />

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.targetAudience')}
          </AppText>
          <View style={styles.grid2}>
            {(
              [
                { key: 'MENS', label: t('ui.aud.mens') },
                { key: 'LADIES', label: t('ui.aud.ladies') },
                { key: 'BOTH', label: t('ui.aud.unisex') },
              ] as { key: AudienceType; label: string }[]
            ).map((a) => {
              const active = nbAud === a.key;
              return (
                <Pressable
                  key={a.key}
                  onPress={() => setNbAud(a.key)}
                  style={[
                    styles.choiceChip,
                    {
                      backgroundColor: active
                        ? colors.primaryLight
                        : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText
                    variant="label"
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {a.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 7: ADD WALK-IN CUSTOMER (OWNER / REC / BARBER)         */}
      {/* =================================================================== */}
      <BottomSheet
        visible={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title={t('ui.sheet.addWalkInCustomer')}
        subtitle={t('ui.sheet.walkInReg')}
        footer={
          <Pressable
            onPress={() => {
              haptics.medium();
              const addedName = addWalkInBooking({
                branchId: wiBranchId,
                barberId: wiBarberId,
                serviceId: wiServiceId,
                customerName: wiCustName,
              });
              setWalkInOpen(false);
              showToast({
                title: t('ui.toast.addedWalkIn', { name: addedName }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.success }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.addWalkInSubmit')}
            </AppText>
          </Pressable>
        }
      >
        <TextInput
          value={wiCustName}
          onChangeText={setWiCustName}
          placeholder={t('ui.sheet.custNamePlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[
            styles.formInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        {/* Hidden when Barber adds walk-in for themselves */}
        {wiRoleContext !== 'barber' ? (
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.sheet.assignBarberLabel')}
            </AppText>
            <View style={styles.wrapRow}>
              {wiBarbers.map((b) => {
                const active = wiBarberId === b.id;
                return (
                  <Pressable
                    key={b.id}
                    onPress={() => setWiBarberId(b.id)}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active
                          ? colors.primaryLight
                          : colors.inputBackground,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <AppText
                      variant="label"
                      style={{
                        color: active ? colors.primary : colors.textSecondary,
                        fontSize: 12,
                      }}
                    >
                      {b.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectServiceLabel')}
          </AppText>
          {wiServices.map((s) => {
            const active = wiServiceId === s.id;
            return (
              <Pressable
                key={s.id}
                onPress={() => setWiServiceId(s.id)}
                style={[
                  styles.sheetOptionCard,
                  {
                    backgroundColor: active
                      ? colors.successLight
                      : colors.inputBackground,
                    borderColor: active ? colors.success : colors.border,
                  },
                ]}
              >
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 12, flex: 1 }}
                  numberOfLines={1}
                >
                  {s.name}
                </AppText>
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.success, fontSize: 12 }}
                >
                  {formatCurrency(s.price)}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 8: COMPLETE WORK & PAYMENT (NO TIP FIELD!)             */}
      {/* =================================================================== */}
      <BottomSheet
        visible={completingBooking !== null}
        onClose={() => setCompleteBookingId(null)}
        title={completingBooking?.customerName ?? ''}
        subtitle={t('ui.sheet.completeServiceEyebrow')}
        footer={
          <Pressable
            onPress={() => {
              if (!completingBooking) return;
              haptics.success();
              const amount = parseInt(cwAmount, 10) || completingBooking.amount;
              completeBookingWork({
                bookingId: completingBooking.id,
                amount,
                paymentMethod: cwPayment,
              });
              setCompleteBookingId(null);
              showToast({
                title: t('ui.toast.completedPayment', {
                  amount: amount.toLocaleString(),
                  method: cwPayment,
                }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.success }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.sheet.completeAndCollect')}
            </AppText>
          </Pressable>
        }
      >
        {completingBooking ? (
          <>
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
                <AppText variant="caption">{t('ui.booking.barberCol')}</AppText>
                <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                  {completingBarber ? completingBarber.name : t('term.barber')}
                </AppText>
              </View>
              <View style={styles.rowBetween}>
                <AppText variant="caption">
                  {t('ui.booking.servicesCol')}
                </AppText>
                <AppText
                  variant="caption"
                  style={{
                    color: colors.text,
                    fontWeight: '600',
                    maxWidth: '68%',
                    textAlign: 'right',
                  }}
                >
                  {completingBooking.serviceNames.join(' + ')}
                </AppText>
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <AppText variant="label" style={{ color: colors.textSecondary }}>
                {t('ui.sheet.finalAmountLabel')}
              </AppText>
              <TextInput
                value={cwAmount}
                onChangeText={setCwAmount}
                keyboardType="numeric"
                style={[
                  styles.formInput,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                    color: colors.text,
                    fontWeight: '800',
                    fontSize: 15,
                  },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <AppText variant="label" style={{ color: colors.textSecondary }}>
                {t('ui.sheet.paymentMethodLabel')}
              </AppText>
              <View style={styles.grid2}>
                {(
                  [
                    { key: 'CASH', label: t('ui.sheet.payCash') },
                    { key: 'CARD', label: t('ui.sheet.payCard') },
                    { key: 'TRANSFER', label: t('ui.sheet.payTransfer') },
                  ] as { key: PaymentMethod; label: string }[]
                ).map((pm) => {
                  const active = cwPayment === pm.key;
                  return (
                    <Pressable
                      key={pm.key}
                      onPress={() => setCwPayment(pm.key)}
                      style={[
                        styles.choiceChip,
                        {
                          backgroundColor: active
                            ? colors.successLight
                            : colors.inputBackground,
                          borderColor: active ? colors.success : colors.border,
                        },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{
                          color: active ? colors.success : colors.textSecondary,
                          fontSize: 12,
                        }}
                      >
                        {pm.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        ) : null}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 9: UNIVERSAL DELETE CONFIRMATION FORM SHEET            */}
      {/* =================================================================== */}
      <BottomSheet
        visible={deleteConfirm.visible}
        onClose={() =>
          setDeleteConfirm((prev) => ({ ...prev, visible: false }))
        }
        title={t('ui.delete.sheetTitle')}
        subtitle={t('ui.delete.sheetSub')}
        footer={
          <View style={styles.grid2}>
            <Pressable
              onPress={() =>
                setDeleteConfirm((prev) => ({ ...prev, visible: false }))
              }
              style={[
                styles.fullActionBtn,
                styles.flex,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border,
                  borderWidth: 1,
                },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.text, fontSize: 12 }}
              >
                {t('common.cancel')}
              </AppText>
            </Pressable>

            <Pressable
              onPress={() => {
                haptics.medium();
                deleteConfirm.onConfirm();
                setDeleteConfirm((prev) => ({ ...prev, visible: false }));
              }}
              style={[
                styles.fullActionBtn,
                styles.flex,
                styles.rowGapSm,
                {
                  backgroundColor: colors.danger,
                  justifyContent: 'center',
                },
              ]}
            >
              <Ionicons
                name="trash-outline"
                size={15}
                color={colors.onPrimary}
              />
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
        {/* Item Details Card */}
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
                {
                  backgroundColor: colors.dangerLight,
                  borderColor: colors.dangerBorder,
                  borderWidth: 1,
                },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.danger, fontSize: 9 }}
              >
                {deleteConfirm.entityTypeLabel}
              </AppText>
            </View>
          </View>
          <AppText variant="heading3">{deleteConfirm.itemName}</AppText>
          {deleteConfirm.itemDetails ? (
            <AppText variant="caption" style={{ color: colors.textSecondary }}>
              {deleteConfirm.itemDetails}
            </AppText>
          ) : null}
        </View>

        {/* Warning Box */}
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: colors.dangerLight,
              borderColor: colors.dangerBorder,
              alignItems: 'flex-start',
            },
          ]}
        >
          <Ionicons
            name="warning-outline"
            size={18}
            color={colors.danger}
            style={{ marginTop: 1 }}
          />
          <View style={[styles.flex, { gap: 2 }]}>
            <AppText
              variant="bodyBold"
              style={{ color: colors.danger, fontSize: 12 }}
            >
              {t('ui.delete.warningTitle')}
            </AppText>
            <AppText
              variant="caption"
              style={{ color: colors.danger, fontSize: 11, lineHeight: 16 }}
            >
              {deleteConfirm.warningText}
            </AppText>
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

function FullScreenOwnerCompletedBookingsModal({
  visible,
  onClose,
  branchId,
  barberId,
  dateKey,
  onChangeBranch,
  onChangeBarber,
  onChangeDate,
}: {
  visible: boolean;
  onClose: () => void;
  branchId: string;
  barberId: string;
  dateKey: DateFilterKey;
  onChangeBranch: (id: string) => void;
  onChangeBarber: (id: string) => void;
  onChangeDate: (key: DateFilterKey) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const bookings = useMockAppStore((s) => s.bookings);

  const [branchSheetOpen, setBranchSheetOpen] = useState(false);
  const [barberSheetOpen, setBarberSheetOpen] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);

  if (!visible) return null;

  const allBarbers = staff.filter((s) => s.role === 'BARBER');
  const selectedBranchObj =
    branchId === 'ALL' ? null : branches.find((b) => b.id === branchId);
  const selectedBarberObj =
    barberId === 'ALL' ? null : allBarbers.find((b) => b.id === barberId);

  const branchLabel = selectedBranchObj
    ? selectedBranchObj.name.replace('Velvet Blade — ', '')
    : t('ui.owner.allBranches');
  const barberLabel = selectedBarberObj
    ? selectedBarberObj.name
    : t('ui.owner.allBarbers');
  const dateLabel =
    dateKey === 'TODAY'
      ? t('ui.owner.date.today')
      : dateKey === 'YESTERDAY'
        ? t('ui.owner.date.yesterday')
        : dateKey === 'WEEK'
          ? t('ui.owner.date.week')
          : t('ui.owner.date.month');

  const filteredCompleted = bookings.filter((b) => {
    if (b.status !== 'COMPLETED') return false;
    const matchBranch = branchId === 'ALL' || b.branchId === branchId;
    const matchBarber = barberId === 'ALL' || b.barberId === barberId;
    const matchDate =
      dateKey === 'MONTH'
        ? true
        : dateKey === 'WEEK'
          ? b.dateKey === 'TODAY' ||
            b.dateKey === 'YESTERDAY' ||
            b.dateKey === 'WEEK'
          : dateKey === 'YESTERDAY'
            ? b.dateKey === 'YESTERDAY'
            : b.dateKey === 'TODAY';
    return matchBranch && matchBarber && matchDate;
  });

  const filteredRevenue = filteredCompleted.reduce(
    (sum, b) => sum + b.amount,
    0,
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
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
        {/* Fixed Top Header */}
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
              onPress={onClose}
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
              <AppText variant="bodyBold">
                {t('ui.owner.completedScreenTitle')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {t('ui.owner.completedScreenSub')}
              </AppText>
            </View>
          </View>
          <View
            style={[styles.pill, { backgroundColor: colors.successLight }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.success, fontSize: 10 }}
            >
              {t('ui.owner.completedBadge', {
                count: filteredCompleted.length,
              })}
            </AppText>
          </View>
        </View>

        {/* Pinned 3-Filter Bar (Branch, Barber, Date) */}
        <View
          style={[
            styles.ownerFixedHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              gap: spacing.sm,
            },
          ]}
        >
          <View style={styles.grid2}>
            <Pressable
              onPress={() => setBranchSheetOpen(true)}
              style={[
                styles.filterTriggerCard,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.flex}>
                <AppText variant="caption" style={{ fontSize: 9 }}>
                  {t('ui.owner.branchFilter')}
                </AppText>
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 11 }}
                  numberOfLines={1}
                >
                  {branchLabel}
                </AppText>
              </View>
              <Ionicons
                name="chevron-expand"
                size={13}
                color={colors.textMuted}
              />
            </Pressable>

            <Pressable
              onPress={() => setBarberSheetOpen(true)}
              style={[
                styles.filterTriggerCard,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.flex}>
                <AppText variant="caption" style={{ fontSize: 9 }}>
                  {t('ui.owner.barberFilter')}
                </AppText>
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 11 }}
                  numberOfLines={1}
                >
                  {barberLabel}
                </AppText>
              </View>
              <Ionicons
                name="person-outline"
                size={13}
                color={colors.textMuted}
              />
            </Pressable>

            <Pressable
              onPress={() => setDateSheetOpen(true)}
              style={[
                styles.filterTriggerCard,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.flex}>
                <AppText variant="caption" style={{ fontSize: 9 }}>
                  {t('ui.owner.dateRange')}
                </AppText>
                <AppText
                  variant="bodyBold"
                  style={{ fontSize: 11 }}
                  numberOfLines={1}
                >
                  {dateLabel}
                </AppText>
              </View>
              <Ionicons
                name="calendar-outline"
                size={13}
                color={colors.textMuted}
              />
            </Pressable>
          </View>

          <View
            style={[
              styles.rowBetween,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
                borderWidth: 1,
                borderRadius: radius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{ color: colors.primary, fontSize: 11 }}
            >
              {`${t('ui.owner.filteredRevenueLabel')} (${branchLabel} • ${barberLabel} • ${dateLabel})`}
            </AppText>
            <AppText
              variant="heading3"
              style={{ color: colors.primary, fontSize: 14 }}
            >
              {formatCurrency(filteredRevenue)}
            </AppText>
          </View>
        </View>

        {/* Scrollable Completed Bookings List */}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {filteredCompleted.length === 0 ? (
            <View
              style={[
                styles.emptyBox,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <AppText variant="caption">
                {t('ui.owner.noCompletedBookings')}
              </AppText>
            </View>
          ) : (
            filteredCompleted.map((c) => {
              const br = branches.find((b) => b.id === c.branchId);
              const bar = staff.find((s) => s.id === c.barberId);
              return (
                <View
                  key={c.id}
                  style={[
                    styles.cardBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                      {c.customerName}
                    </AppText>
                    <AppText
                      variant="bodyBold"
                      style={{ color: colors.success, fontSize: 13 }}
                    >
                      {formatCurrency(c.amount)}
                    </AppText>
                  </View>
                  <AppText
                    variant="caption"
                    style={{ color: colors.textSecondary }}
                  >
                    {c.serviceNames.join(' + ')}
                  </AppText>
                  <View style={styles.rowBetween}>
                    <AppText variant="caption" style={{ fontSize: 11 }}>
                      {`${t('ui.cust.barberLabel', {
                        name: bar ? bar.name : 'Staff',
                      })} • ${
                        br ? br.name.replace('Velvet Blade — ', '') : ''
                      } • ${c.dateLabel} (${c.timeSlot})`}
                    </AppText>
                    <View
                      style={[
                        styles.tinyTag,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.border,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <AppText variant="label" style={{ fontSize: 9 }}>
                        {c.paymentMethod ?? 'CASH'}
                      </AppText>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* Filter Sheet 1: Branch */}
        <BottomSheet
          visible={branchSheetOpen}
          onClose={() => setBranchSheetOpen(false)}
          title={t('ui.sheet.filterByBranch')}
        >
          <Pressable
            onPress={() => {
              haptics.selection();
              onChangeBranch('ALL');
              setBranchSheetOpen(false);
            }}
            style={[
              styles.sheetOptionCard,
              {
                backgroundColor:
                  branchId === 'ALL' ? colors.primaryLight : colors.surface,
                borderColor:
                  branchId === 'ALL' ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {t('ui.owner.allBranches')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {t('ui.owner.allBranchesSub')}
              </AppText>
            </View>
            {branchId === 'ALL' ? (
              <Ionicons name="checkmark" size={18} color={colors.primary} />
            ) : null}
          </Pressable>
          {branches.map((br) => {
            const active = branchId === br.id;
            return (
              <Pressable
                key={br.id}
                onPress={() => {
                  haptics.selection();
                  onChangeBranch(br.id);
                  setBranchSheetOpen(false);
                }}
                style={[
                  styles.sheetOptionCard,
                  {
                    backgroundColor: active
                      ? colors.primaryLight
                      : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <View style={styles.flex}>
                  <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                    {br.name}
                  </AppText>
                  <AppText variant="caption" style={{ fontSize: 10 }}>
                    {br.area}
                  </AppText>
                </View>
                {active ? (
                  <Ionicons name="checkmark" size={18} color={colors.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </BottomSheet>

        {/* Filter Sheet 2: Barber */}
        <BottomSheet
          visible={barberSheetOpen}
          onClose={() => setBarberSheetOpen(false)}
          title={t('ui.sheet.filterByBarber')}
        >
          <Pressable
            onPress={() => {
              haptics.selection();
              onChangeBarber('ALL');
              setBarberSheetOpen(false);
            }}
            style={[
              styles.sheetOptionCard,
              {
                backgroundColor:
                  barberId === 'ALL' ? colors.primaryLight : colors.surface,
                borderColor:
                  barberId === 'ALL' ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {t('ui.owner.allBarbers')}
              </AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {t('ui.owner.allBarbersSub')}
              </AppText>
            </View>
            {barberId === 'ALL' ? (
              <Ionicons name="checkmark" size={18} color={colors.primary} />
            ) : null}
          </Pressable>
          {allBarbers.map((bar) => {
            const active = barberId === bar.id;
            return (
              <Pressable
                key={bar.id}
                onPress={() => {
                  haptics.selection();
                  onChangeBarber(bar.id);
                  setBarberSheetOpen(false);
                }}
                style={[
                  styles.sheetOptionCard,
                  {
                    backgroundColor: active
                      ? colors.primaryLight
                      : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <View style={styles.flex}>
                  <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                    {bar.name}
                  </AppText>
                  <AppText variant="caption" style={{ fontSize: 10 }}>
                    {bar.specialty}
                  </AppText>
                </View>
                {active ? (
                  <Ionicons name="checkmark" size={18} color={colors.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </BottomSheet>

        {/* Filter Sheet 3: Date Range */}
        <BottomSheet
          visible={dateSheetOpen}
          onClose={() => setDateSheetOpen(false)}
          title={t('ui.sheet.filterByDate')}
        >
          {(
            [
              { key: 'TODAY', label: t('ui.owner.date.todayFull') },
              { key: 'YESTERDAY', label: t('ui.owner.date.yesterdayFull') },
              { key: 'WEEK', label: t('ui.owner.date.weekFull') },
              { key: 'MONTH', label: t('ui.owner.date.monthFull') },
            ] as { key: DateFilterKey; label: string }[]
          ).map((d) => {
            const active = dateKey === d.key;
            return (
              <Pressable
                key={d.key}
                onPress={() => {
                  haptics.selection();
                  onChangeDate(d.key);
                  setDateSheetOpen(false);
                }}
                style={[
                  styles.sheetOptionCard,
                  {
                    backgroundColor: active
                      ? colors.primaryLight
                      : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {d.label}
                </AppText>
                {active ? (
                  <Ionicons name="checkmark" size={18} color={colors.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </BottomSheet>
      </View>
    </Modal>
  );
}

function FullScreenOwnerBranchDetailModal({
  onOpenAssignServices,
  onOpenAssignBarbers,
}: {
  onOpenAssignServices: (branchId: string) => void;
  onOpenAssignBarbers: (branchId: string) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const branchId = useMockAppStore((s) => s.ownerBranchDetailId);
  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const masterServices = useMockAppStore((s) => s.masterServices);
  const closeOwnerBranchDetail = useMockAppStore(
    (s) => s.closeOwnerBranchDetail,
  );
  const setBranchAudience = useMockAppStore((s) => s.setBranchAudience);
  const toggleBranchOpenToday = useMockAppStore((s) => s.toggleBranchOpenToday);
  const toggleBranchService = useMockAppStore((s) => s.toggleBranchService);
  const updateBranchDetails = useMockAppStore((s) => s.updateBranchDetails);
  const removeBranch = useMockAppStore((s) => s.removeBranch);

  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editIsOpen, setEditIsOpen] = useState(true);
  const [editCoverIdx, setEditCoverIdx] = useState(0);
  const [editGallery, setEditGallery] = useState<GalleryItem[]>([]);
  const [branchDeleteConfirm, setBranchDeleteConfirm] =
    useState<DeleteConfirmConfig>({
      visible: false,
      entityTypeLabel: '',
      itemName: '',
      itemDetails: '',
      warningText: '',
      onConfirm: () => {},
    });

  const branch = branchId ? branches.find((b) => b.id === branchId) : null;
  if (!branch) return null;

  const openEditBranchSheet = () => {
    haptics.light();
    const defaultCover =
      typeof branch.coverIndex === 'number'
        ? branch.coverIndex
        : branch.id === 'br-1'
          ? 0
          : branch.id === 'br-2'
            ? 1
            : 4;
    setEditName(branch.name);
    setEditArea(branch.area);
    setEditDesc(branch.description);
    setEditHours(branch.openHours);
    setEditIsOpen(branch.isOpenToday);
    setEditCoverIdx(defaultCover);
    setEditGallery(
      branch.gallery.map((g, idx) => ({
        ...g,
        coverIndex:
          typeof g.coverIndex === 'number'
            ? g.coverIndex
            : (idx + 2) % SALON_COVERS.length,
      })),
    );
    setEditSheetOpen(true);
  };

  const services = masterServices.filter((s) =>
    branch.assignedServiceIds.includes(s.id),
  );
  const barbers = staff.filter(
    (s) => s.role === 'BARBER' && s.assignedBranchId === branch.id,
  );

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={closeOwnerBranchDetail}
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
              onPress={closeOwnerBranchDetail}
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
                {t('ui.owner.branchDetailSub')}
              </AppText>
            </View>
          </View>
          <View style={styles.rowGapSm}>
            <Pressable
              onPress={openEditBranchSheet}
              style={[
                styles.walkInHeaderBtn,
                { backgroundColor: colors.primary },
              ]}
            >
              <Ionicons
                name="create-outline"
                size={14}
                color={colors.onPrimary}
              />
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 11 }}
              >
                {t('ui.branchEdit.editBtn')}
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => {
                haptics.medium();
                setBranchDeleteConfirm({
                  visible: true,
                  entityTypeLabel: t('ui.delete.typeBranch'),
                  itemName: branch.name,
                  itemDetails: `${branch.area} • ${branch.openHours}`,
                  warningText: t('ui.delete.warningBranch'),
                  onConfirm: () => {
                    removeBranch(branch.id);
                    showToast({
                      title: t('ui.toast.removedBranch', { name: branch.name }),
                      tone: 'info',
                    });
                  },
                });
              }}
              style={[
                styles.iconActionBtn,
                {
                  backgroundColor: colors.dangerLight,
                  borderColor: colors.dangerBorder,
                },
              ]}
            >
              <Ionicons name="trash-outline" size={16} color={colors.danger} />
            </Pressable>
          </View>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Main Cover & Gallery */}
          <View style={styles.subStack}>
            <AppImage
              source={getBranchCover(branch.id, branch.coverIndex)}
              scrim="strong"
              borderRadius={radius.lg}
              style={styles.portfolioCover}
            >
              <View style={styles.rowBetween}>
                <View style={styles.rowGapSm}>
                  <AudienceBadge audience={branch.audience} />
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
                </View>
                <Pressable
                  onPress={openEditBranchSheet}
                  style={[
                    styles.miniTypeBtn,
                    {
                      backgroundColor: colors.glassStrong,
                      borderColor: colors.border,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    },
                  ]}
                >
                  <Ionicons
                    name="camera-outline"
                    size={13}
                    color={colors.text}
                  />
                  <AppText
                    variant="label"
                    style={{ color: colors.text, fontSize: 10 }}
                  >
                    {t('common.edit')}
                  </AppText>
                </Pressable>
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
                      (typeof g.coverIndex === 'number'
                        ? g.coverIndex
                        : i + 2) % SALON_COVERS.length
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

          {/* Branch Controls */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText variant="bodyBold" style={{ fontSize: 13 }}>
              {t('ui.owner.branchControls')}
            </AppText>
            <View style={styles.rowBetween}>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {(['MENS', 'LADIES', 'BOTH'] as AudienceType[]).map((aud) => {
                  const active = branch.audience === aud;
                  const label =
                    aud === 'MENS'
                      ? t('ui.aud.mens')
                      : aud === 'LADIES'
                        ? t('ui.aud.ladies')
                        : t('ui.aud.both');
                  return (
                    <Pressable
                      key={aud}
                      onPress={() => {
                        setBranchAudience(branch.id, aud);
                        showToast({
                          title: t('ui.toast.branchTypeUpdated', {
                            type: label,
                          }),
                          tone: 'info',
                        });
                      }}
                      style={[
                        styles.miniTypeBtn,
                        {
                          backgroundColor: active
                            ? colors.primaryLight
                            : colors.inputBackground,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{
                          color: active ? colors.primary : colors.textMuted,
                          fontSize: 10,
                        }}
                      >
                        {label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                onPress={() => {
                  const isOpen = toggleBranchOpenToday(branch.id);
                  showToast({
                    title: t('ui.toast.branchOpenStatus', {
                      name: branch.name,
                      status: isOpen ? 'OPEN' : 'CLOSED',
                    }),
                    tone: isOpen ? 'success' : 'warning',
                  });
                }}
                style={[
                  styles.miniTypeBtn,
                  {
                    backgroundColor: branch.isOpenToday
                      ? colors.dangerLight
                      : colors.successLight,
                    borderColor: branch.isOpenToday
                      ? colors.dangerBorder
                      : colors.successBorder,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: branch.isOpenToday ? colors.danger : colors.success,
                    fontSize: 10,
                  }}
                >
                  {branch.isOpenToday
                    ? t('ui.status.setClosedToday')
                    : t('ui.status.setOpenToday')}
                </AppText>
              </Pressable>
            </View>

            <View style={styles.grid2}>
              <Pressable
                onPress={() => onOpenAssignServices(branch.id)}
                style={[
                  styles.fullActionBtn,
                  styles.flex,
                  { backgroundColor: colors.primary },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.onPrimary, fontSize: 11 }}
                >
                  {t('ui.owner.assignServicesBtn', { count: services.length })}
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => onOpenAssignBarbers(branch.id)}
                style={[
                  styles.fullActionBtn,
                  styles.flex,
                  { backgroundColor: colors.success },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.onPrimary, fontSize: 11 }}
                >
                  {t('ui.owner.assignBarbersBtn', { count: barbers.length })}
                </AppText>
              </Pressable>
            </View>
          </View>

          {/* Description & Hours */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                {t('ui.owner.descAndHours')}
              </AppText>
              <Pressable
                onPress={openEditBranchSheet}
                style={[
                  styles.miniTypeBtn,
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
                  {t('common.edit')}
                </AppText>
              </Pressable>
            </View>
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
                gap: 4,
              }}
            >
              <AppText variant="caption" style={{ color: colors.text }}>
                <AppText variant="bodyBold" style={{ fontSize: 11 }}>
                  {`${t('ui.owner.openDaysTime')} `}
                </AppText>
                {branch.openHours}
              </AppText>
              <AppText variant="caption" style={{ color: colors.text }}>
                <AppText variant="bodyBold" style={{ fontSize: 11 }}>
                  {`${t('ui.owner.locationCol')} `}
                </AppText>
                {branch.area}
              </AppText>
            </View>
          </View>

          {/* Branch Services */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText variant="bodyBold" style={{ fontSize: 13 }}>
              {t('ui.owner.branchServicesTitle', { count: services.length })}
            </AppText>
            {services.map((s) => (
              <View
                key={s.id}
                style={[
                  styles.completedItemBox,
                  styles.rowBetween,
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
                    <AppText variant="caption" style={{ fontSize: 10 }}>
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
                  <Pressable
                    onPress={() => {
                      haptics.medium();
                      setBranchDeleteConfirm({
                        visible: true,
                        entityTypeLabel: t('ui.delete.typeBranchService'),
                        itemName: s.name,
                        itemDetails: `${t('ui.booking.mins', { mins: s.duration })} • ${formatCurrency(s.price)}`,
                        warningText: t('ui.delete.warningBranchService'),
                        onConfirm: () => {
                          toggleBranchService(branch.id, s.id);
                        },
                      });
                    }}
                    style={[
                      styles.iconActionBtn,
                      {
                        backgroundColor: colors.dangerLight,
                        borderColor: colors.dangerBorder,
                      },
                    ]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={14}
                      color={colors.danger}
                    />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>

        {/* EDIT BRANCH DETAILS & PHOTOS BOTTOM SHEET */}
        <BottomSheet
          visible={editSheetOpen}
          onClose={() => setEditSheetOpen(false)}
          title={t('ui.branchEdit.sheetTitle')}
          subtitle={t('ui.branchEdit.sheetSub')}
          footer={
            <Pressable
              onPress={() => {
                haptics.success();
                updateBranchDetails(branch.id, {
                  name: editName.trim() || branch.name,
                  area: editArea.trim() || branch.area,
                  description: editDesc.trim() || branch.description,
                  openHours: editHours.trim() || branch.openHours,
                  isOpenToday: editIsOpen,
                  coverIndex: editCoverIdx,
                  gallery: editGallery.filter((g) => g.title.trim().length > 0),
                });
                setEditSheetOpen(false);
                showToast({
                  title: t('ui.branchEdit.savedToast'),
                  tone: 'success',
                });
              }}
              style={[
                styles.fullActionBtn,
                { backgroundColor: colors.primary },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 12 }}
              >
                {t('ui.branchEdit.saveChangesBtn')}
              </AppText>
            </Pressable>
          }
        >
          {/* 1. Main Cover Photo Picker */}
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.mainPhotoLabel')}
            </AppText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalPills}
            >
              {SALON_COVERS.map((imgSrc, idx) => {
                const selected = editCoverIdx === idx;
                return (
                  <Pressable
                    key={idx}
                    onPress={() => {
                      haptics.selection();
                      setEditCoverIdx(idx);
                    }}
                    style={[
                      styles.photoChoiceThumb,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        borderWidth: selected ? 2.5 : 1,
                      },
                    ]}
                  >
                    <AppImage
                      source={imgSrc}
                      scrim="bottom"
                      borderRadius={radius.sm}
                      style={styles.photoChoiceImg}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.onInk, fontSize: 9 }}
                      >
                        {t('ui.branchEdit.photoOption', { num: idx + 1 })}
                      </AppText>
                    </AppImage>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* 2. Branch Title / Name */}
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.titleLabel')}
            </AppText>
            <TextInput
              value={editName}
              onChangeText={setEditName}
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>

          {/* 3. Location / Address */}
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.locationLabel')}
            </AppText>
            <TextInput
              value={editArea}
              onChangeText={setEditArea}
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>

          {/* 4. Branch Description */}
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.descriptionLabel')}
            </AppText>
            <TextInput
              value={editDesc}
              onChangeText={setEditDesc}
              multiline
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                  minHeight: 68,
                  textAlignVertical: 'top',
                },
              ]}
            />
          </View>

          {/* 5. Open Hours & Open/Closed Status */}
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.hoursLabel')}
            </AppText>
            <TextInput
              value={editHours}
              onChangeText={setEditHours}
              style={[
                styles.formInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>

          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.branchEdit.statusLabel')}
            </AppText>
            <View style={styles.grid2}>
              <Pressable
                onPress={() => setEditIsOpen(true)}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor: editIsOpen
                      ? colors.successLight
                      : colors.inputBackground,
                    borderColor: editIsOpen ? colors.success : colors.border,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: editIsOpen ? colors.success : colors.textSecondary,
                    fontSize: 12,
                  }}
                >
                  {t('ui.status.openToday')}
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setEditIsOpen(false)}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor: !editIsOpen
                      ? colors.dangerLight
                      : colors.inputBackground,
                    borderColor: !editIsOpen ? colors.danger : colors.border,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: !editIsOpen ? colors.danger : colors.textSecondary,
                    fontSize: 12,
                  }}
                >
                  {t('ui.status.closedToday')}
                </AppText>
              </Pressable>
            </View>
          </View>

          {/* 6. Gallery Images & Titles */}
          <View style={{ gap: 8 }}>
            <View style={styles.rowBetween}>
              <AppText variant="label" style={{ color: colors.textSecondary }}>
                {t('ui.branchEdit.galleryImagesLabel')}
              </AppText>
              <Pressable
                onPress={() => {
                  haptics.light();
                  setEditGallery((prev) => [
                    ...prev,
                    {
                      title: `Gallery ${prev.length + 1}`,
                      tone: 'primary',
                      coverIndex: prev.length % SALON_COVERS.length,
                    },
                  ]);
                }}
                style={[
                  styles.miniTypeBtn,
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
                  {t('ui.branchEdit.addGalleryImageBtn')}
                </AppText>
              </Pressable>
            </View>

            {editGallery.map((g, idx) => {
              const gCover =
                typeof g.coverIndex === 'number'
                  ? g.coverIndex
                  : idx % SALON_COVERS.length;
              return (
                <View
                  key={idx}
                  style={[
                    styles.galleryEditRow,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      haptics.selection();
                      setEditGallery((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                coverIndex:
                                  (gCover + 1) % SALON_COVERS.length,
                              }
                            : item,
                        ),
                      );
                    }}
                  >
                    <AppImage
                      source={SALON_COVERS[gCover % SALON_COVERS.length]}
                      scrim="bottom"
                      borderRadius={radius.sm}
                      style={styles.galleryEditThumb}
                    >
                      <Ionicons
                        name="camera-reverse-outline"
                        size={14}
                        color={colors.onInk}
                      />
                    </AppImage>
                  </Pressable>
                  <TextInput
                    value={g.title}
                    onChangeText={(txt) =>
                      setEditGallery((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: txt } : item,
                        ),
                      )
                    }
                    placeholder={t('ui.branchEdit.galleryTitlePlaceholder')}
                    placeholderTextColor={colors.placeholder}
                    style={[
                      styles.formInput,
                      styles.flex,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                  />
                  <Pressable
                    onPress={() =>
                      setEditGallery((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                    style={{ padding: 4 }}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={16}
                      color={colors.danger}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </BottomSheet>

        {/* DELETE CONFIRMATION SHEET INSIDE BRANCH DETAIL MODAL */}
        <BottomSheet
          visible={branchDeleteConfirm.visible}
          onClose={() =>
            setBranchDeleteConfirm((prev) => ({ ...prev, visible: false }))
          }
          title={t('ui.delete.sheetTitle')}
          subtitle={t('ui.delete.sheetSub')}
          footer={
            <View style={styles.grid2}>
              <Pressable
                onPress={() =>
                  setBranchDeleteConfirm((prev) => ({
                    ...prev,
                    visible: false,
                  }))
                }
                style={[
                  styles.fullActionBtn,
                  styles.flex,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.text, fontSize: 12 }}
                >
                  {t('common.cancel')}
                </AppText>
              </Pressable>

              <Pressable
                onPress={() => {
                  haptics.medium();
                  branchDeleteConfirm.onConfirm();
                  setBranchDeleteConfirm((prev) => ({
                    ...prev,
                    visible: false,
                  }));
                }}
                style={[
                  styles.fullActionBtn,
                  styles.flex,
                  styles.rowGapSm,
                  {
                    backgroundColor: colors.danger,
                    justifyContent: 'center',
                  },
                ]}
              >
                <Ionicons
                  name="trash-outline"
                  size={15}
                  color={colors.onPrimary}
                />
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
                  {
                    backgroundColor: colors.dangerLight,
                    borderColor: colors.dangerBorder,
                    borderWidth: 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.danger, fontSize: 9 }}
                >
                  {branchDeleteConfirm.entityTypeLabel}
                </AppText>
              </View>
            </View>
            <AppText variant="heading3">{branchDeleteConfirm.itemName}</AppText>
            {branchDeleteConfirm.itemDetails ? (
              <AppText
                variant="caption"
                style={{ color: colors.textSecondary }}
              >
                {branchDeleteConfirm.itemDetails}
              </AppText>
            ) : null}
          </View>

          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
                alignItems: 'flex-start',
              },
            ]}
          >
            <Ionicons
              name="warning-outline"
              size={18}
              color={colors.danger}
              style={{ marginTop: 1 }}
            />
            <View style={[styles.flex, { gap: 2 }]}>
              <AppText
                variant="bodyBold"
                style={{ color: colors.danger, fontSize: 12 }}
              >
                {t('ui.delete.warningTitle')}
              </AppText>
              <AppText
                variant="caption"
                style={{ color: colors.danger, fontSize: 11, lineHeight: 16 }}
              >
                {branchDeleteConfirm.warningText}
              </AppText>
            </View>
          </View>
        </BottomSheet>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  grid2: {
    flexDirection: 'row',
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
  filterTriggerCard: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  kpiHeroCard: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm + 2,
  },
  kpiSubGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderTopWidth: 1,
    paddingTop: spacing.md,
  },
  kpiSubBox: {
    flex: 1,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    gap: 2,
  },
  primaryCtaRow: {
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quickActionTile: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  qaIconBox: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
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
  activityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + 2,
    paddingVertical: 6,
  },
  completedItemBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 4,
  },
  walkInHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  deskBranchTrigger: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  initialSquare: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inChairBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  openChairBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  seatNextBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  fullActionBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upcomingRow: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookSlotBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  miniTypeBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  assignHalfBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.md,
    gap: 4,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formInput: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    fontSize: 12,
  },
  darkAddBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  horizontalPills: {
    gap: spacing.sm,
    paddingVertical: 2,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pendingBanner: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  simAcceptBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  changeBranchBtn: {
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
  prefsCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  prefRow: {
    padding: spacing.md + 2,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  prefSection: {
    padding: spacing.md + 2,
    borderBottomWidth: 1,
    gap: spacing.sm,
  },
  prefSectionLast: {
    padding: spacing.md + 2,
    gap: spacing.sm,
  },
  chipChoiceRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  choiceChip: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barberHeroCard: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  bottomNav: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 4,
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
    width: 24,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  bottomActionFooter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  walkInFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  sheetOptionCard: {
    borderRadius: radius.lg,
    borderWidth: 1.5,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  checkboxSquare: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  modalTopBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backSquareBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portfolioCover: {
    height: 148,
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
    height: 68,
    padding: spacing.sm,
    justifyContent: 'flex-end',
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
  photoChoiceThumb: {
    borderRadius: radius.sm + 2,
    overflow: 'hidden',
  },
  photoChoiceImg: {
    width: 76,
    height: 54,
    padding: 4,
    justifyContent: 'flex-end',
  },
  galleryEditRow: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  galleryEditThumb: {
    width: 48,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerFixedHeader: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  deskHeaderBranchPill: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
