import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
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
  type CommissionType,
  type DateFilterKey,
  type FixedCategoryId,
  type GalleryItem,
  type MasterService,
  type PaymentMethod,
  type SalonBooking,
  type ServiceCategory,
  type StaffMemberRole,
} from '../../store/mockAppStore';
import { useSettingsStore, type ThemePreference } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  BottomSheet,
  LocationMapPicker,
  SALON_COVERS,
  ServiceIconTile,
  SkeletonCard,
  StatusDotLabel,
  haptics,
  radius,
  spacing,
  useToast,
} from '../../ui';
import { ChairDeskSkeleton, DashboardSkeleton } from '../../ui/InteractiveSkeletons';
import {
  evaluateStaffRequestImpact,
  formatMinutesToTimeSlot,
  generateDaySlotMinutes,
  getLocalTodayIso,
  checkBarberIntervalFit,
} from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { branchOpenNow } from '../../utils/branchHours';
import {
  bookingMatchesDateFilter,
  formatIsoDateReadable,
  formatIsoDateShort,
  getBookingIsoDate,
  getDateFilterMeta,
} from '../../utils/reportDates';
import {
  DEFAULT_SRI_LANKA_LOCATION,
  type GeoLocation,
} from '../../utils/location';
import { AudienceBadge, ServiceThumbBox, getBranchCover } from './CustomerModeView';
import { OwnerBranchAnalyticsModal } from './OwnerBranchAnalyticsModal';
import { OwnerDashboardCards } from './OwnerDashboardCards';
import { OwnerExpensesModal } from './OwnerExpensesModal';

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

const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const SALON_DAY_SLOTS = [
  '9:00 AM',
  '9:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '12:30 PM',
  '1:00 PM',
  '1:30 PM',
  '2:00 PM',
  '2:30 PM',
  '3:00 PM',
  '3:30 PM',
  '4:00 PM',
  '4:30 PM',
  '5:00 PM',
  '5:30 PM',
  '6:00 PM',
  '6:30 PM',
  '7:00 PM',
  '7:30 PM',
];

export function parseSlotToMins(slot: string): number {
  const trimmed = (slot || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'walk-in') {
    return 16 * 60; // default 4:00 PM for walk-in
  }
  const m = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 16 * 60;
  let h = parseInt(m[1]!, 10);
  const mins = parseInt(m[2]!, 10);
  const ampm = m[3]!.toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return h * 60 + mins;
}

export function minsToSlotStr(totalMins: number): string {
  const h24 = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function evaluateSlotForBarber(params: {
  slotStr: string;
  neededDuration: number;
  barberId: string;
  isoDate: string;
  excludeBookingId: string;
  bookings: SalonBooking[];
}): {
  available: boolean;
  startMins: number;
  endMins: number;
  endTimeStr: string;
  conflictBooking: SalonBooking | null;
} {
  const {
    slotStr,
    neededDuration,
    barberId,
    isoDate,
    excludeBookingId,
    bookings,
  } = params;
  const startMins = parseSlotToMins(slotStr);
  const duration = Math.max(neededDuration || 30, 15);
  const endMins = startMins + duration;
  const endTimeStr = minsToSlotStr(endMins);

  const otherActive = bookings.filter(
    (b) =>
      b.id !== excludeBookingId &&
      b.barberId === barberId &&
      getBookingIsoDate(b) === isoDate &&
      (b.status === 'APPROVED' || b.status === 'IN_CHAIR'),
  );

  for (const ob of otherActive) {
    const obStart = parseSlotToMins(ob.timeSlot);
    const obEnd = obStart + Math.max(ob.duration || 30, 15);
    if (startMins < obEnd && endMins > obStart) {
      return {
        available: false,
        startMins,
        endMins,
        endTimeStr,
        conflictBooking: ob,
      };
    }
  }

  // Closing time check (8:30 PM = 1230 mins)
  if (endMins > 20 * 60 + 30) {
    return {
      available: false,
      startMins,
      endMins,
      endTimeStr,
      conflictBooking: null,
    };
  }

  return {
    available: true,
    startMins,
    endMins,
    endTimeStr,
    conflictBooking: null,
  };
}

export function matchesScheduleDayKey(
  b: SalonBooking,
  dayKey: string,
): boolean {
  const todayIso = getLocalTodayIso();
  const iso = getBookingIsoDate(b);
  if (dayKey === 'ALL_UPCOMING') {
    return iso > todayIso;
  }
  return iso === dayKey;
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
  const setBranchOpenStatus = useMockAppStore((s) => s.setBranchOpenStatus);
  const toggleBranchService = useMockAppStore((s) => s.toggleBranchService);
  const toggleBranchBarber = useMockAppStore((s) => s.toggleBranchBarber);
  const createBranch = useMockAppStore((s) => s.createBranch);
  const removeBranch = useMockAppStore((s) => s.removeBranch);
  const addMasterService = useMockAppStore((s) => s.addMasterService);
  const updateMasterService = useMockAppStore((s) => s.updateMasterService);
  const removeMasterService = useMockAppStore((s) => s.removeMasterService);
  const registeredUsers = useMockAppStore((s) => s.registeredUsers);
  const addStaffMemberByIdentifier = useMockAppStore((s) => s.addStaffMemberByIdentifier);
  const updateStaffMember = useMockAppStore((s) => s.updateStaffMember);
  const updateStaffCommission = useMockAppStore((s) => s.updateStaffCommission);
  const removeStaffMember = useMockAppStore((s) => s.removeStaffMember);
  const simulateAcceptInvite = useMockAppStore((s) => s.simulateAcceptInvite);
  const assignStaffBranch = useMockAppStore((s) => s.assignStaffBranch);
  const seatBooking = useMockAppStore((s) => s.seatBooking);
  const approveBookingRequest = useMockAppStore((s) => s.approveBookingRequest);
  const suggestBookingTime = useMockAppStore((s) => s.suggestBookingTime);
  const rejectBookingRequest = useMockAppStore((s) => s.rejectBookingRequest);
  const toggleBookingNoShowFlag = useMockAppStore(
    (s) => s.toggleBookingNoShowFlag,
  );
  const confirmEndOfDayNoShows = useMockAppStore(
    (s) => s.confirmEndOfDayNoShows,
  );
  const addWalkInBooking = useMockAppStore((s) => s.addWalkInBooking);
  const updateQueueBooking = useMockAppStore((s) => s.updateQueueBooking);
  const removeQueueBooking = useMockAppStore((s) => s.removeQueueBooking);
  const completeBookingWork = useMockAppStore((s) => s.completeBookingWork);
  const signOutToAuth = useMockAppStore((s) => s.signOutToAuth);
  const currentUser = useMockAppStore((s) => s.currentUser);
  const updateCurrentUser = useMockAppStore((s) => s.updateCurrentUser);
  const enableOwnerBarber = useMockAppStore((s) => s.enableOwnerBarber);
  const switchRole = useMockAppStore((s) => s.switchRole);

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
  const [analyticsBranchId, setAnalyticsBranchId] = useState<string | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileBusinessName, setProfileBusinessName] = useState('');
  const [expensesBranchId, setExpensesBranchId] = useState<string | null>(null);
  const [barberBranchPickerOpen, setBarberBranchPickerOpen] = useState(false);

  useEffect(() => {
    if (role === 'owner' && ownerTab === 'dashboard' && branches.length === 1) {
      setAnalyticsBranchId(branches[0]?.id ?? null);
    }
  }, [role, ownerTab, branches.length]);

  // Add Staff Sheet state (Identifier lookup: Phone, Email, or Username)
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [stIdentifier, setStIdentifier] = useState('');
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState<StaffMemberRole>('BARBER');
  const [stSpecialty, setStSpecialty] = useState('');
  const [stHasPhone, setStHasPhone] = useState(true);
  const [stCommissionType, setStCommissionType] = useState<CommissionType>('PERCENT');
  const [stCommissionValue, setStCommissionValue] = useState('40');

  const matchedStaffUser = findMatchingRegisteredUser(registeredUsers, stIdentifier);
  const stIdKind = detectIdentifierKind(stIdentifier);

  // Create Branch Sheet state (with exact map location!)
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [nbName, setNbName] = useState('');
  const [nbArea, setNbArea] = useState('');
  const [nbLocation, setNbLocation] = useState<GeoLocation | null>(null);
  const [nbMapPickerOpen, setNbMapPickerOpen] = useState(false);
  const [nbDesc, setNbDesc] = useState('');
  const [nbAud, setNbAud] = useState<AudienceType>('BOTH');

  // Booking Request Approval & Suggest-Another-Time Sheet states
  const [requestBarberOverrides, setRequestBarberOverrides] = useState<
    Record<string, string>
  >({});
  const [suggestSheetBookingId, setSuggestSheetBookingId] = useState<
    string | null
  >(null);
  const [suggestSlot, setSuggestSlot] = useState('');
  const [suggestBarberId, setSuggestBarberId] = useState('');
  const [suggestNote, setSuggestNote] = useState('');

  // Catalog form sheets & fixed 3-tier category filter states
  const [catalogFilterCatId, setCatalogFilterCatId] = useState<string>('ALL');
  const [addServiceSheetOpen, setAddServiceSheetOpen] = useState(false);
  const [editingSrvId, setEditingSrvId] = useState<string | null>(null);
  const [newSrvName, setNewSrvName] = useState('');
  const [newSrvCatId, setNewSrvCatId] = useState<FixedCategoryId>('cat-standard');
  const [newSrvPrice, setNewSrvPrice] = useState('');
  const [newSrvDur, setNewSrvDur] = useState('');

  // Edit Staff Member Sheet state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editStName, setEditStName] = useState('');
  const [editStRole, setEditStRole] = useState<StaffMemberRole>('BARBER');
  const [editStSpecialty, setEditStSpecialty] = useState('');
  const [editStPhone, setEditStPhone] = useState('');
  const [editStHasPhone, setEditStHasPhone] = useState(true);
  const [editStCommissionType, setEditStCommissionType] = useState<CommissionType>('PERCENT');
  const [editStCommissionValue, setEditStCommissionValue] = useState('40');

  // Edit Queue / Walk-In Booking Sheet state (supports multiple services)
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [editBkName, setEditBkName] = useState('');
  const [editBkBarberId, setEditBkBarberId] = useState('');
  const [editBkServiceIds, setEditBkServiceIds] = useState<string[]>(['srv-1']);
  const [editBkTimeSlot, setEditBkTimeSlot] = useState('');

  // Schedule Day Filter (always anchored to real local today!)
  const todayIso = getLocalTodayIso();
  const [scheduleDayKey, setScheduleDayKey] = useState<string>(todayIso);
  const isTodaySchedule = scheduleDayKey === todayIso;

  const scheduleDayTabs = [
    { key: todayIso, label: t('ui.schedule.todayTab') },
  ];
  const activeScheduleDayLabel =
    scheduleDayTabs.find((d) => d.key === scheduleDayKey)?.label ??
    t('ui.schedule.todayTab');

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

  const openSuggestTimeSheet = (req: SalonBooking, targetBarberId: string) => {
    haptics.light();
    const impact = evaluateStaffRequestImpact({
      request: req,
      targetBarberId,
      bookings,
    });
    setSuggestSheetBookingId(req.id);
    setSuggestBarberId(targetBarberId);
    setSuggestSlot(impact.suggestedNextFreeSlot ?? req.timeSlot);
    setSuggestNote('');
  };

  const openAddServiceSheet = () => {
    haptics.light();
    setEditingSrvId(null);
    setNewSrvName('');
    setNewSrvCatId(
      catalogFilterCatId === 'cat-special' || catalogFilterCatId === 'cat-package'
        ? catalogFilterCatId
        : 'cat-standard',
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
    setEditStCommissionType(st.commissionType);
    setEditStCommissionValue(String(st.commissionValue));
  };

  const openEditBookingSheet = (bookingId: string) => {
    const bk = bookings.find((b) => b.id === bookingId);
    if (!bk) return;
    haptics.light();
    const matchedIds = masterServices
      .filter((s) => bk.serviceNames.includes(s.name))
      .map((s) => s.id);
    setEditingBookingId(bk.id);
    setEditBkName(bk.customerName);
    setEditBkBarberId(bk.barberId);
    setEditBkServiceIds(
      matchedIds.length > 0
        ? matchedIds
        : [masterServices[0]?.id ?? 'srv-1'],
    );
    setEditBkTimeSlot(bk.timeSlot);
  };

  const toggleEditBookingService = (serviceId: string) => {
    haptics.selection();
    setEditBkServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId],
    );
  };

  // Walk-In Sheet state (supports multiple services)
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [wiRoleContext, setWiRoleContext] = useState<AppRole>('owner');
  const [wiBranchId, setWiBranchId] = useState('br-1');
  const [wiBarberId, setWiBarberId] = useState('st-1');
  const [wiServiceIds, setWiServiceIds] = useState<string[]>(['srv-1']);
  const [wiCustName, setWiCustName] = useState('');

  const toggleWalkInService = (serviceId: string) => {
    haptics.selection();
    setWiServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId],
    );
  };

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
    setWiServiceIds([brServices[0]?.id ?? 'srv-1']);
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
  const dashDateMeta = getDateFilterMeta(ownerDashDateKey, t);
  const dashDateLabel = dashDateMeta.titleLabel;

  const matchingBookings = bookings.filter((b) => {
    const matchBranch =
      ownerDashBranchId === 'ALL' || b.branchId === ownerDashBranchId;
    const matchDate = bookingMatchesDateFilter(b, ownerDashDateKey, t);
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

    const branchFlaggedNoShows = bookings.filter(
      (b) =>
        b.branchId === branchId &&
        getBookingIsoDate(b) === todayIso &&
        b.status === 'APPROVED' &&
        Boolean(b.noShowFlagged),
    );

    const branchPendingRequests = bookings.filter(
      (b) =>
        b.branchId === branchId &&
        b.dateKey === 'TODAY' &&
        (b.status === 'PENDING' || b.status === 'SUGGESTED'),
    );

    const branchScheduledForDay = bookings.filter(
      (b) =>
        b.branchId === branchId &&
        b.status === 'APPROVED' &&
        matchesScheduleDayKey(b, scheduleDayKey),
    );
    const branchDayExpectedRevenue = branchScheduledForDay.reduce(
      (sum, b) => sum + b.amount,
      0,
    );
    const occupiedChairs = branchBarbers.filter((barber) =>
      bookings.some((booking) => booking.branchId === branchId && booking.barberId === barber.id && booking.status === 'IN_CHAIR'),
    ).length;

    return (
      <View style={styles.subStack}>
        <View style={[styles.floorStatusCard, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}>
          <View style={styles.rowGapSm}>
            <Ionicons name="people-outline" size={20} color={colors.textSecondary} />
            <AppText variant="heading3">{t('ui.desk.activeChairs')}</AppText>
          </View>
          <View style={styles.grid2}>
            <View style={[styles.floorStatusMetric, { backgroundColor: colors.surfaceMuted }]}>
              <AppText variant="heading2">{occupiedChairs}</AppText>
              <AppText variant="caption">{t('ui.desk.chairsBusy', { count: occupiedChairs })}</AppText>
            </View>
            <View style={[styles.floorStatusMetric, { backgroundColor: colors.surfaceMuted }]}>
              <AppText variant="heading2">{branchBarbers.length - occupiedChairs}</AppText>
              <AppText variant="caption">{t('ui.desk.chairsReady', { count: branchBarbers.length - occupiedChairs })}</AppText>
            </View>
          </View>
        </View>
        {/* Incoming Booking Requests (Approval Queue for Receptionist / Desk) */}
        {branchPendingRequests.length > 0 ? (
          <View style={styles.subStack}>
            <View style={styles.rowBetween}>
              <AppText variant="label" style={{ color: colors.warning }}>
                {t('ui.approval.pendingRequestsHeader', {
                  count: branchPendingRequests.length,
                })}
              </AppText>
              <StatusDotLabel
                label={t('ui.approval.approvalRequiredTag')}
                tone="warning"
                size="xs"
              />
            </View>

            {branchPendingRequests.map((req) => {
              const chosenBarberId =
                requestBarberOverrides[req.id] ??
                req.barberId ??
                branchBarbers[0]?.id ??
                '';
              const chosenBarber = staff.find((s) => s.id === chosenBarberId);
              const impact = evaluateStaffRequestImpact({
                request: req,
                targetBarberId: chosenBarberId,
                bookings,
              });
              const isSuggested = req.status === 'SUGGESTED';

              return (
                <View
                  key={req.id}
                  style={[
                    styles.cardBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: isSuggested
                        ? colors.infoBorder
                        : impact.state === 'CONFLICT'
                          ? colors.dangerBorder
                          : colors.warningBorder,
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={[styles.rowGapSm, styles.flex]}>
                      <AppText
                        variant="label"
                        style={{ color: colors.primary, fontSize: 12 }}
                      >
                        {req.timeSlot}
                      </AppText>
                      <AppText
                        variant="bodyBold"
                        style={{ fontSize: 13 }}
                        numberOfLines={1}
                      >
                        {req.customerName}
                      </AppText>
                    </View>
                    <StatusDotLabel
                      label={
                        isSuggested
                          ? t('ui.approval.awaitingCustomerTag')
                          : req.requestedBarberId === 'ANY'
                            ? t('ui.approval.anyBarberReqTag')
                            : t('ui.approval.statusPending')
                      }
                      tone={isSuggested ? 'info' : 'warning'}
                      size="xs"
                    />
                  </View>

                  <AppText variant="caption">
                    {`${req.serviceNames.join(' + ')} • ${req.duration}m • ${formatCurrency(req.amount)}`}
                  </AppText>

                  {/* Barber selector for Receptionist when request is ANY or unassigned */}
                  {!isSuggested && branchBarbers.length > 0 ? (
                    <View style={{ gap: 4 }}>
                      <AppText
                        variant="caption"
                        style={{ color: colors.textMuted, fontSize: 10 }}
                      >
                        {t('ui.approval.assignBarberLabel')}
                      </AppText>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.horizontalPills}
                      >
                        {branchBarbers.map((bar) => {
                          const active = chosenBarberId === bar.id;
                          return (
                            <Pressable
                              key={bar.id}
                              onPress={() => {
                                haptics.selection();
                                setRequestBarberOverrides((prev) => ({
                                  ...prev,
                                  [req.id]: bar.id,
                                }));
                              }}
                              style={[
                                styles.filterPill,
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
                                {bar.name}
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Schedule Conflict / Tight Gap Live Check */}
                  {isSuggested && req.suggestedTimeSlot ? (
                    <AppText
                      variant="caption"
                      style={{ color: colors.info, fontSize: 11 }}
                    >
                      {t('ui.approval.suggestedWaitingCustomer', {
                        slot: req.suggestedTimeSlot,
                      })}
                    </AppText>
                  ) : impact.state === 'FREE' ? (
                    <StatusDotLabel
                      label={t('ui.approval.slotFreeReady', {
                        barber: chosenBarber?.name ?? t('term.barber'),
                      })}
                      tone="success"
                      size="xs"
                    />
                  ) : impact.state === 'TIGHT_GAP' ? (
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
                        name="alert-circle-outline"
                        size={15}
                        color={colors.warning}
                      />
                      <AppText
                        variant="caption"
                        style={{ color: colors.warning, flex: 1, fontSize: 11 }}
                      >
                        {t('ui.approval.tightGapStaffWarn', {
                          customer: impact.affectedCustomerName ?? '',
                          slot: impact.affectedTimeSlot ?? '',
                          mins: impact.shiftMinutes ?? 10,
                        })}
                      </AppText>
                    </View>
                  ) : (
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
                        name="warning-outline"
                        size={15}
                        color={colors.danger}
                      />
                      <AppText
                        variant="caption"
                        style={{ color: colors.danger, flex: 1, fontSize: 11 }}
                      >
                        {t('ui.approval.conflictStaffWarn', {
                          customer: impact.affectedCustomerName ?? '',
                          slot: impact.affectedTimeSlot ?? '',
                        })}
                      </AppText>
                    </View>
                  )}

                  {/* Staff Decision Buttons: Accept / Suggest Time / Reject */}
                  {!isSuggested ? (
                    <View style={styles.approvalBtnRow}>
                      <Pressable
                        onPress={() => {
                          haptics.success();
                          const res = approveBookingRequest(
                            req.id,
                            chosenBarberId,
                          );
                          showToast({
                            title: res.shiftedCustomerName
                              ? t('ui.approval.approvedWithShiftToast', {
                                  customer: res.customerName,
                                  shifted: res.shiftedCustomerName,
                                  newSlot: res.shiftedToSlot ?? '',
                                })
                              : t('ui.approval.approvedToast', {
                                  customer: res.customerName,
                                }),
                            tone: 'success',
                          });
                        }}
                        style={[
                          styles.approvalActionBtn,
                          { backgroundColor: colors.success },
                        ]}
                      >
                        <Ionicons
                          name="checkmark"
                          size={14}
                          color={colors.onPrimary}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.onPrimary, fontSize: 11 }}
                        >
                          {t('ui.approval.acceptBtn')}
                        </AppText>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          openSuggestTimeSheet(req, chosenBarberId)
                        }
                        style={[
                          styles.approvalActionBtn,
                          {
                            backgroundColor: colors.primaryLight,
                            borderColor: colors.primaryBorder,
                            borderWidth: 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="time-outline"
                          size={14}
                          color={colors.primary}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 11 }}
                        >
                          {t('ui.approval.suggestBtn')}
                        </AppText>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          haptics.medium();
                          rejectBookingRequest(req.id);
                          showToast({
                            title: t('ui.approval.rejectedToast', {
                              customer: req.customerName,
                            }),
                            tone: 'warning',
                          });
                        }}
                        style={[
                          styles.approvalRejectBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.dangerBorder,
                            borderWidth: 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="close"
                          size={14}
                          color={colors.danger}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.danger, fontSize: 11 }}
                        >
                          {t('ui.approval.rejectBtn')}
                        </AppText>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Today Schedule Summary Header */}
        <View
          style={[
            styles.cardBox,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingVertical: spacing.sm + 2,
            },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.rowGapSm}>
              <Ionicons
                name="calendar-outline"
                size={15}
                color={colors.primary}
              />
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                {t('ui.schedule.todayTab')}
              </AppText>
            </View>
            <StatusDotLabel
              label={`${branchScheduledForDay.length} ${t('ui.approval.approvedBookingsLabel')}`}
              tone="primary"
              size="xs"
            />
          </View>
        </View>

        {/* End-of-Day Pending No-Show Banner (if any bookings in this branch are flagged today) */}
        {isTodaySchedule && branchFlaggedNoShows.length > 0 ? (
          <View
            style={[
              styles.cardBox,
              {
                backgroundColor: colors.warningLight,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <View style={styles.rowGapSm}>
              <Ionicons
                name="time-outline"
                size={18}
                color={colors.warning}
              />
              <AppText
                variant="bodyBold"
                style={{ color: colors.warning, fontSize: 12, flex: 1 }}
              >
                {t('ui.noshow.eodBannerTitle', {
                  count: branchFlaggedNoShows.length,
                })}
              </AppText>
            </View>
            <AppText
              variant="caption"
              style={{ color: colors.warning, fontSize: 11, lineHeight: 16 }}
            >
              {t('ui.noshow.eodBannerSub')}
            </AppText>
            <Pressable
              onPress={() => {
                haptics.medium();
                const count = confirmEndOfDayNoShows(branchId);
                showToast({
                  title: t('ui.noshow.eodConfirmedToast', { count }),
                  tone: 'warning',
                });
              }}
              style={[
                styles.fullActionBtn,
                { backgroundColor: colors.warning },
              ]}
            >
              <AppText
                variant="label"
                style={{ color: colors.onPrimary, fontSize: 11 }}
              >
                {t('ui.noshow.confirmEodBtn')}
              </AppText>
            </Pressable>
          </View>
        ) : null}

        {branchBarbers.map((barber) => {
          const inChair = isTodaySchedule
            ? bookings.find(
                (b) =>
                  b.branchId === branchId &&
                  b.barberId === barber.id &&
                  b.status === 'IN_CHAIR',
              )
            : undefined;
          const upcoming = bookings.filter(
            (b) =>
              b.branchId === branchId &&
              b.barberId === barber.id &&
              b.status === 'APPROVED' &&
              matchesScheduleDayKey(b, scheduleDayKey),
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
                      { backgroundColor: colors.surfaceMuted },
                    ]}
                  >
                    <AppText variant="bodyBold">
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
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <AppText
                      variant="label"
                      style={{ color: colors.textSecondary, fontSize: 11 }}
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
                  <View style={styles.grid2}>
                    <Pressable
                      onPress={() => openEditBookingSheet(inChair.id)}
                      style={[
                        styles.fullActionBtn,
                        styles.rowGapSm,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name="create-outline"
                        size={14}
                        color={colors.text}
                      />
                      <AppText
                        variant="label"
                        style={{ color: colors.text, fontSize: 11 }}
                      >
                        {t('ui.desk.editServicesBtn')}
                      </AppText>
                    </Pressable>
                  <Pressable
                    onPress={() => openCompleteWorkSheet(inChair.id)}
                    style={[
                      styles.fullActionBtn,
                      styles.flex,
                      styles.rowGapSm,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons name="checkmark-circle-outline" size={15} color={colors.onPrimary} />
                    <AppText
                      variant="label"
                      style={{ color: colors.onPrimary, fontSize: 12 }}
                    >
                      {t('ui.desk.completeWork')}
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ) : isTodaySchedule ? (
              <View
                style={[
                  styles.openChairBox,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.rowGapSm}>
                  <Ionicons name="checkmark-circle-outline" size={17} color={colors.textSecondary} />
                  <AppText variant="bodyBold" style={{ color: colors.text, fontSize: 12 }}>
                    {t('ui.desk.chairOpen')}
                  </AppText>
                </View>
                {upcoming[0] ? (
                  <View style={styles.nextCustomerStack}>
                    <View style={styles.rowBetween}>
                      <View>
                        <AppText variant="caption" style={{ fontSize: 9 }}>{t('ui.desk.nextCustomer')}</AppText>
                        <AppText variant="bodyBold" style={{ fontSize: 12 }}>{upcoming[0].customerName}</AppText>
                      </View>
                      <AppText variant="label" style={{ color: colors.primary }}>{upcoming[0].timeSlot}</AppText>
                    </View>
                    <Pressable
                      onPress={() => {
                        haptics.medium();
                        const name = seatBooking(upcoming[0]!.id);
                        showToast({ title: t('ui.toast.startedServiceFor', { name }), tone: 'success' });
                      }}
                      style={[styles.seatNextBtn, styles.rowGapSm, { backgroundColor: colors.primary }]}
                    >
                      <Ionicons name="play" size={13} color={colors.onPrimary} />
                      <AppText variant="label" style={{ color: colors.onPrimary, fontSize: 11 }}>
                        {t('ui.desk.startNext')}
                      </AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : upcoming.length === 0 ? (
              <View
                style={[
                  styles.openChairBox,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                  },
                ]}
              >
                <AppText variant="caption">
                  {t('ui.schedule.noBookingsOnDay', {
                    day: activeScheduleDayLabel,
                  })}
                </AppText>
              </View>
            ) : null}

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
                        styles.upcomingCardBox,
                        {
                          backgroundColor: u.noShowFlagged
                            ? colors.warningLight
                            : colors.inputBackground,
                          borderColor: u.noShowFlagged
                            ? colors.warningBorder
                            : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={[styles.rowGapSm, styles.flex]}>
                          {!isTodaySchedule ? (
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: colors.primaryLight },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.primary, fontSize: 9 }}
                              >
                                {formatIsoDateShort(getBookingIsoDate(u))}
                              </AppText>
                            </View>
                          ) : null}
                          <AppText
                            variant="label"
                            style={{ color: colors.primary, fontSize: 11 }}
                          >
                            {u.timeSlot}
                          </AppText>
                          <AppText
                            variant="bodyBold"
                            style={{ fontSize: 12, flex: 1 }}
                            numberOfLines={1}
                          >
                            {u.customerName}
                          </AppText>
                          {u.noShowFlagged ? (
                            <View
                              style={[
                                styles.tinyTag,
                                {
                                  backgroundColor: colors.warning,
                                },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.onPrimary, fontSize: 8 }}
                              >
                                {t('ui.noshow.pendingBadge')}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                        <AppText
                          variant="bodyBold"
                          style={{ color: colors.success, fontSize: 11 }}
                        >
                          {formatCurrency(u.amount)}
                        </AppText>
                      </View>

                      <AppText
                        variant="caption"
                        style={{ color: colors.textSecondary, fontSize: 10 }}
                        numberOfLines={2}
                      >
                        {`${u.serviceNames.join(' + ')} (${u.duration}m)`}
                      </AppText>

                      {u.noShowFlagged ? (
                        <AppText
                          variant="caption"
                          style={{
                            color: colors.warning,
                            fontSize: 10,
                            lineHeight: 14,
                          }}
                        >
                          {t('ui.noshow.pendingHint')}
                        </AppText>
                      ) : null}

                      <View style={styles.rowBetween}>
                        <View style={styles.rowGapSm}>
                          {isTodaySchedule && !inChair ? (
                            <Pressable
                              onPress={() => {
                                haptics.medium();
                                const name = seatBooking(u.id);
                                showToast({
                                  title: t('ui.toast.startedServiceFor', {
                                    name,
                                  }),
                                  tone: 'success',
                                });
                              }}
                              style={[
                                styles.miniTypeBtn,
                                styles.rowGapSm,
                                {
                                  backgroundColor: colors.primary,
                                  borderColor: colors.primary,
                                },
                              ]}
                            >
                              <Ionicons name="play" size={11} color={colors.onPrimary} />
                              <AppText
                                variant="label"
                                style={{ color: colors.onPrimary, fontSize: 10 }}
                              >
                                {t('ui.desk.startService')}
                              </AppText>
                            </Pressable>
                          ) : null}

                          {isTodaySchedule ? (
                            <Pressable
                              onPress={() => {
                                haptics.selection();
                                const res = toggleBookingNoShowFlag(u.id);
                                showToast({
                                  title: res.flagged
                                    ? t('ui.noshow.markedToast', {
                                        name: res.customerName,
                                      })
                                    : t('ui.noshow.restoredToast', {
                                        name: res.customerName,
                                      }),
                                  tone: res.flagged ? 'warning' : 'success',
                                });
                              }}
                              style={[
                                styles.miniTypeBtn,
                                styles.rowGapSm,
                                {
                                  backgroundColor: u.noShowFlagged
                                    ? colors.surface
                                    : colors.warningLight,
                                  borderColor: colors.warningBorder,
                                },
                              ]}
                            >
                              <Ionicons
                                name={
                                  u.noShowFlagged
                                    ? 'refresh-outline'
                                    : 'alert-circle-outline'
                                }
                                size={12}
                                color={colors.warning}
                              />
                              <AppText
                                variant="label"
                                style={{ color: colors.warning, fontSize: 10 }}
                              >
                                {u.noShowFlagged
                                  ? t('ui.noshow.undoBtn')
                                  : t('ui.noshow.markBtn')}
                              </AppText>
                            </Pressable>
                          ) : null}
                        </View>

                        <View style={styles.rowGapSm}>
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
    (b) =>
      b.barberId === loggedBarber.id && getBookingIsoDate(b) === todayIso,
  );
  const barberPendingRequests = barberBookingsToday.filter(
    (b) =>
      b.requestedTarget === 'BARBER' &&
      (b.status === 'PENDING' || b.status === 'SUGGESTED'),
  );
  const barberInChair = barberBookingsToday.find(
    (b) => b.status === 'IN_CHAIR',
  );
  const barberUpcoming = bookings
    .filter(
      (b) =>
        b.barberId === loggedBarber.id &&
        b.status === 'APPROVED' &&
        matchesScheduleDayKey(b, scheduleDayKey),
    )
    .sort((a, b) => {
      const da = getBookingIsoDate(a);
      const db = getBookingIsoDate(b);
      if (da !== db) return da.localeCompare(db);
      return parseSlotToMins(a.timeSlot) - parseSlotToMins(b.timeSlot);
    });
  const barberCompleted = barberBookingsToday.filter(
    (b) => b.status === 'COMPLETED',
  );
  const barberEarnings = barberCompleted.reduce((sum, b) => sum + b.amount, 0);

  // Edit booking live availability & slot conflict evaluation
  const editingBooking = editingBookingId
    ? (bookings.find((b) => b.id === editingBookingId) ?? null)
    : null;
  const editSelectedServices = masterServices.filter((s) =>
    editBkServiceIds.includes(s.id),
  );
  const editTotalDuration =
    editSelectedServices.reduce((sum, s) => sum + s.duration, 0) ||
    (editingBooking?.duration ?? 30);
  const editTargetIsoDate = editingBooking
    ? getBookingIsoDate(editingBooking)
    : '2026-11-23';
  const editTargetBarber =
    staff.find((s) => s.id === editBkBarberId) ?? loggedBarber;
  const currentSlotEval = editingBooking
    ? evaluateSlotForBarber({
        slotStr: editBkTimeSlot,
        neededDuration: editTotalDuration,
        barberId: editBkBarberId,
        isoDate: editTargetIsoDate,
        excludeBookingId: editingBooking.id,
        bookings,
      })
    : null;
  const candidateSlotStrings = editingBooking
    ? Array.from(
        new Set([
          ...SALON_DAY_SLOTS,
          editingBooking.timeSlot,
          ...(editBkTimeSlot.trim() ? [editBkTimeSlot.trim()] : []),
        ]),
      ).sort((a, b) => parseSlotToMins(a) - parseSlotToMins(b))
    : SALON_DAY_SLOTS;
  const evaluatedDaySlots = editingBooking
    ? candidateSlotStrings.map((slotStr) => ({
        slotStr,
        ...evaluateSlotForBarber({
          slotStr,
          neededDuration: editTotalDuration,
          barberId: editBkBarberId,
          isoDate: editTargetIsoDate,
          excludeBookingId: editingBooking.id,
          bookings,
        }),
      }))
    : [];
  const origStartMins = editingBooking
    ? parseSlotToMins(editingBooking.timeSlot)
    : 540;
  const nextAvailableSlots = evaluatedDaySlots
    .filter((s) => s.available && s.startMins >= origStartMins)
    .slice(0, 6);
  const fallbackAvailableSlots =
    nextAvailableSlots.length > 0
      ? nextAvailableSlots
      : evaluatedDaySlots.filter((s) => s.available).slice(0, 6);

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
                {t('ui.desk.floorSummary', {
                  barbers: staff.filter((member) => member.role === 'BARBER' && member.assignedBranchId === deskBranch.id).length,
                  bookings: bookings.filter((booking) => booking.branchId === deskBranch.id && getBookingIsoDate(booking) === todayIso && booking.status !== 'CANCELLED').length,
                })}
              </AppText>
            </View>

            <Pressable
              onPress={() => openWalkInSheet('owner')}
              style={[
                styles.walkInHeaderBtn,
                {
                  backgroundColor: colors.primary,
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
            <AppText variant="heading2">
              {ownerCatalogSub === 'TEAM'
                ? t('ui.owner.teamTitle')
                : t('ui.owner.servicesTitle')}
            </AppText>
            <AppText variant="caption" style={{ fontSize: 11 }}>
              {ownerCatalogSub === 'TEAM'
                ? t('ui.owner.teamSub')
                : t('ui.owner.servicesSub')}
            </AppText>
          </View>

          {false ? <View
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
          </View> : null}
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
                <>
                  <OwnerDashboardCards
                    onOpenBranch={setAnalyticsBranchId}
                    onAssignBarbers={setAssignBarbersBranchId}
                  />
                  {false ? (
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
                        <AppText
                          variant="caption"
                          style={{ color: colors.primary, fontSize: 9 }}
                          numberOfLines={1}
                        >
                          {dashDateMeta.rangeLabel}
                        </AppText>
                      </View>
                      <Ionicons
                        name="calendar-outline"
                        size={15}
                        color={colors.primary}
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
                          {
                            backgroundColor: colors.inkBorder,
                            maxWidth: '68%',
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.inkAccent, fontSize: 10 }}
                          numberOfLines={1}
                        >
                          {`${dashBranchLabel} • ${dashDateMeta.rangeLabel}`}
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
                  ) : null}
                </>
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
                              <StatusDotLabel
                                label={
                                  branchOpenNow(br)
                                    ? t('ui.status.openToday')
                                    : t('ui.status.closedToday')
                                }
                                tone={branchOpenNow(br) ? 'success' : 'danger'}
                                size="xs"
                              />
                              <AppText
                                variant="caption"
                                style={{ color: colors.textMuted }}
                              >
                                •
                              </AppText>
                              <AudienceBadge audience={br.audience} />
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
                              const isOpen = !branchOpenNow(br);
                              const result = setBranchOpenStatus(br.id, isOpen);
                              if (!result.ok) {
                                showToast({ title: t('ui.owner.closeBlocked', { count: result.pendingCount }), tone: 'warning' });
                                return;
                              }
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
                                backgroundColor: branchOpenNow(br)
                                  ? colors.dangerLight
                                  : colors.successLight,
                                borderColor: branchOpenNow(br)
                                  ? colors.dangerBorder
                                  : colors.successBorder,
                              },
                            ]}
                          >
                            <AppText
                              variant="label"
                              style={{
                                color: branchOpenNow(br)
                                  ? colors.danger
                                  : colors.success,
                                fontSize: 10,
                              }}
                            >
                              {branchOpenNow(br)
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
                    {/* Fixed 3-Tier Catalog: Owner adds services into Standard, Special, or Packages (cannot create custom categories) */}
                    <Pressable
                      onPress={openAddServiceSheet}
                      style={[
                        styles.fullActionBtn,
                        styles.rowGapSm,
                        {
                          backgroundColor: colors.primary,
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      <Ionicons
                        name="add-circle-outline"
                        size={16}
                        color={colors.onPrimary}
                      />
                      <AppText
                        variant="label"
                        style={{ color: colors.onPrimary, fontSize: 12 }}
                      >
                        {t('ui.owner.addServiceBtn')}
                      </AppText>
                    </Pressable>

                    {/* Master Services Header + Fixed 3 Catalog Tabs (All / Special / Packages) */}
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
                        <StatusDotLabel
                          label={t('ui.catalog.fixedThreeHint')}
                          tone="muted"
                          size="xs"
                        />
                      </View>

                      {/* Fixed 3 Tabs: All / Special / Packages */}
                      <View style={styles.grid2}>
                        {(
                          [
                            {
                              id: 'ALL',
                              label: `${t('ui.catalog.tabAll')} (${masterServices.length})`,
                            },
                            {
                              id: 'cat-special',
                              label: `${t('ui.catalog.tabSpecial')} (${masterServices.filter((s) => s.categoryId === 'cat-special').length})`,
                            },
                            {
                              id: 'cat-package',
                              label: `${t('ui.catalog.tabPackages')} (${masterServices.filter((s) => s.categoryId === 'cat-package').length})`,
                            },
                          ] as const
                        ).map((tab) => {
                          const active = catalogFilterCatId === tab.id;
                          return (
                            <Pressable
                              key={tab.id}
                              onPress={() => {
                                haptics.selection();
                                setCatalogFilterCatId(tab.id);
                              }}
                              style={[
                                styles.choiceChip,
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
                                {tab.label}
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </View>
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
                              {st.role === 'BARBER' ? (
                                <AppText variant="caption" style={{ color: colors.primary, fontSize: 10 }}>
                                  {st.commissionType === 'PERCENT'
                                    ? t('ui.owner.percentageRule', { value: st.commissionValue })
                                    : t('ui.owner.fixedRule', { value: formatCurrency(st.commissionValue) })}
                                </AppText>
                              ) : null}
                            </View>

                            <StatusDotLabel
                              label={statusColors.label}
                              tone={
                                st.inviteStatus === 'PENDING'
                                  ? 'warning'
                                  : st.inviteStatus === 'NO_PHONE'
                                    ? 'muted'
                                    : 'success'
                              }
                              size="xs"
                            />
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
                      {(currentUser.name || t('ui.owner.defaultOwnerName'))
                        .split(' ')
                        .map((part) => part.charAt(0))
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                    </AppText>
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="heading3">{currentUser.name}</AppText>
                    <AppText variant="caption">
                      {t('ui.owner.ownerRoleSub', {
                        phone: currentUser.phone,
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
                          {currentUser.salonName ?? t('ui.owner.businessFallback')}
                        </AppText>
                      </View>
                    </View>
                  </View>
                  <Pressable
                    onPress={() => {
                      setProfileName(currentUser.name);
                      setProfilePhone(currentUser.phone);
                      setProfileBusinessName(currentUser.salonName ?? '');
                      setEditProfileOpen(true);
                    }}
                    style={[
                      styles.iconActionBtn,
                      { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
                    ]}
                  >
                    <Ionicons name="create-outline" size={15} color={colors.primary} />
                  </Pressable>
                </View>

                <View style={styles.profileManageGrid}>
                  {[
                    {
                      key: 'branches',
                      icon: 'storefront-outline' as const,
                      title: t('ui.owner.manageBranches'),
                      subtitle: t('ui.owner.manageBranchesSub'),
                      onPress: () => switchOwnerTab('branches'),
                    },
                    {
                      key: 'services',
                      icon: 'cut-outline' as const,
                      title: t('ui.owner.manageServices'),
                      subtitle: t('ui.owner.manageServicesSub'),
                      onPress: () => {
                        setOwnerCatalogSub('CATALOG');
                        switchOwnerTab('catalog');
                      },
                    },
                    {
                      key: 'profile',
                      icon: 'person-outline' as const,
                      title: t('ui.owner.updateProfile'),
                      subtitle: t('ui.owner.updateProfileSub'),
                      onPress: () => {
                        setProfileName(currentUser.name);
                        setProfilePhone(currentUser.phone);
                        setProfileBusinessName(currentUser.salonName ?? '');
                        setEditProfileOpen(true);
                      },
                    },
                  ].map((item) => (
                    <Pressable
                      key={item.key}
                      onPress={item.onPress}
                      style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <View style={[styles.qaIconBox, { backgroundColor: colors.primaryLight }]}>
                        <Ionicons name={item.icon} size={16} color={colors.primary} />
                      </View>
                      <View style={styles.flex}>
                        <AppText variant="bodyBold" style={{ fontSize: 12 }}>{item.title}</AppText>
                        <AppText variant="caption" style={{ fontSize: 10 }}>{item.subtitle}</AppText>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                    </Pressable>
                  ))}
                  <Pressable onPress={() => setBarberBranchPickerOpen(true)} style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <View style={[styles.qaIconBox, { backgroundColor: colors.primaryLight }]}><Ionicons name="cut-outline" size={16} color={colors.primary} /></View>
                    <View style={styles.flex}><AppText variant="bodyBold" style={{ fontSize: 12 }}>{t('ui.owner.workAsBarber')}</AppText><AppText variant="caption" style={{ fontSize: 10 }}>{t('ui.owner.workAsBarberSub')}</AppText></View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </Pressable>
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
              {currentUser.accountRole === 'OWNER' ? (
                <Pressable onPress={() => switchRole('owner')} style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.primaryBorder }]}>
                  <Ionicons name="arrow-back-circle-outline" size={20} color={colors.primary} />
                  <AppText variant="bodyBold" style={{ color: colors.primary, flex: 1 }}>{t('ui.owner.backToOwner')}</AppText>
                  <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                </Pressable>
              ) : null}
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
                    <View style={styles.grid2}>
                      <Pressable
                        onPress={() => openEditBookingSheet(barberInChair.id)}
                        style={[
                          styles.fullActionBtn,
                          styles.rowGapSm,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.successBorder,
                            borderWidth: 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="create-outline"
                          size={14}
                          color={colors.success}
                        />
                        <AppText
                          variant="label"
                          style={{ color: colors.success, fontSize: 11 }}
                        >
                          {t('ui.desk.editServicesBtn')}
                        </AppText>
                      </Pressable>
                      <Pressable
                        onPress={() => openCompleteWorkSheet(barberInChair.id)}
                        style={[
                          styles.fullActionBtn,
                          styles.flex,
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

              {/* My Bookings (Today + Upcoming Days Selector) */}
              <View style={styles.subStack}>
                <View
                  style={[
                    styles.cardBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      gap: 10,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={[styles.rowGapSm, styles.flex]}>
                      <Ionicons
                        name="calendar-outline"
                        size={16}
                        color={colors.primary}
                      />
                      <AppText variant="bodyBold" style={{ fontSize: 12 }}>
                        {t('ui.schedule.dateBarTitle')}
                      </AppText>
                    </View>
                    {!isTodaySchedule ? (
                      <Pressable
                        onPress={() => {
                          haptics.selection();
                          setScheduleDayKey('2026-11-23');
                        }}
                        style={[
                          styles.tinyTag,
                          {
                            backgroundColor: colors.primaryLight,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                          },
                        ]}
                      >
                        <AppText
                          variant="label"
                          style={{ color: colors.primary, fontSize: 10 }}
                        >
                          {t('ui.schedule.todayTab')}
                        </AppText>
                      </Pressable>
                    ) : null}
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                  >
                    {scheduleDayTabs.map((tab) => {
                      const active = scheduleDayKey === tab.key;
                      const tabCount = bookings.filter(
                        (b) =>
                          b.barberId === loggedBarber.id &&
                          b.status === 'APPROVED' &&
                          matchesScheduleDayKey(b, tab.key),
                      ).length;
                      return (
                        <Pressable
                          key={tab.key}
                          onPress={() => {
                            haptics.selection();
                            setScheduleDayKey(tab.key);
                          }}
                          style={[
                            styles.filterPill,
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
                            {`${tab.label} (${tabCount})`}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                {/* Barber Incoming Booking Requests (Accept / Suggest Time / Reject) */}
                {barberPendingRequests.length > 0 ? (
                  <View style={styles.subStack}>
                    <View style={styles.rowBetween}>
                      <AppText variant="label" style={{ color: colors.warning }}>
                        {t('ui.approval.pendingRequestsHeader', {
                          count: barberPendingRequests.length,
                        })}
                      </AppText>
                      <StatusDotLabel
                        label={t('ui.approval.approvalRequiredTag')}
                        tone="warning"
                        size="xs"
                      />
                    </View>

                    {barberPendingRequests.map((req) => {
                      const impact = evaluateStaffRequestImpact({
                        request: req,
                        targetBarberId: loggedBarber.id,
                        bookings,
                      });
                      const isSuggested = req.status === 'SUGGESTED';

                      return (
                        <View
                          key={req.id}
                          style={[
                            styles.cardBox,
                            {
                              backgroundColor: colors.surface,
                              borderColor: isSuggested
                                ? colors.infoBorder
                                : impact.state === 'CONFLICT'
                                  ? colors.dangerBorder
                                  : colors.warningBorder,
                              borderWidth: 1.5,
                            },
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <View style={[styles.rowGapSm, styles.flex]}>
                              <AppText
                                variant="label"
                                style={{ color: colors.primary, fontSize: 12 }}
                              >
                                {req.timeSlot}
                              </AppText>
                              <AppText
                                variant="bodyBold"
                                style={{ fontSize: 13 }}
                                numberOfLines={1}
                              >
                                {req.customerName}
                              </AppText>
                            </View>
                            <StatusDotLabel
                              label={
                                isSuggested
                                  ? t('ui.approval.awaitingCustomerTag')
                                  : t('ui.approval.statusPending')
                              }
                              tone={isSuggested ? 'info' : 'warning'}
                              size="xs"
                            />
                          </View>

                          <AppText variant="caption">
                            {`${req.serviceNames.join(' + ')} • ${req.duration}m • ${formatCurrency(req.amount)}`}
                          </AppText>

                          {isSuggested && req.suggestedTimeSlot ? (
                            <AppText
                              variant="caption"
                              style={{ color: colors.info, fontSize: 11 }}
                            >
                              {t('ui.approval.suggestedWaitingCustomer', {
                                slot: req.suggestedTimeSlot,
                              })}
                            </AppText>
                          ) : impact.state === 'FREE' ? (
                            <StatusDotLabel
                              label={t('ui.approval.slotFreeReady', {
                                barber: loggedBarber.name,
                              })}
                              tone="success"
                              size="xs"
                            />
                          ) : impact.state === 'TIGHT_GAP' ? (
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
                                name="alert-circle-outline"
                                size={15}
                                color={colors.warning}
                              />
                              <AppText
                                variant="caption"
                                style={{
                                  color: colors.warning,
                                  flex: 1,
                                  fontSize: 11,
                                }}
                              >
                                {t('ui.approval.tightGapStaffWarn', {
                                  customer: impact.affectedCustomerName ?? '',
                                  slot: impact.affectedTimeSlot ?? '',
                                  mins: impact.shiftMinutes ?? 10,
                                })}
                              </AppText>
                            </View>
                          ) : (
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
                                name="warning-outline"
                                size={15}
                                color={colors.danger}
                              />
                              <AppText
                                variant="caption"
                                style={{
                                  color: colors.danger,
                                  flex: 1,
                                  fontSize: 11,
                                }}
                              >
                                {t('ui.approval.conflictStaffWarn', {
                                  customer: impact.affectedCustomerName ?? '',
                                  slot: impact.affectedTimeSlot ?? '',
                                })}
                              </AppText>
                            </View>
                          )}

                          {!isSuggested ? (
                            <View style={styles.approvalBtnRow}>
                              <Pressable
                                onPress={() => {
                                  haptics.success();
                                  const res = approveBookingRequest(
                                    req.id,
                                    loggedBarber.id,
                                  );
                                  showToast({
                                    title: res.shiftedCustomerName
                                      ? t('ui.approval.approvedWithShiftToast', {
                                          customer: res.customerName,
                                          shifted: res.shiftedCustomerName,
                                          newSlot: res.shiftedToSlot ?? '',
                                        })
                                      : t('ui.approval.approvedToast', {
                                          customer: res.customerName,
                                        }),
                                    tone: 'success',
                                  });
                                }}
                                style={[
                                  styles.approvalActionBtn,
                                  { backgroundColor: colors.success },
                                ]}
                              >
                                <Ionicons
                                  name="checkmark"
                                  size={14}
                                  color={colors.onPrimary}
                                />
                                <AppText
                                  variant="label"
                                  style={{
                                    color: colors.onPrimary,
                                    fontSize: 11,
                                  }}
                                >
                                  {t('ui.approval.acceptBtn')}
                                </AppText>
                              </Pressable>

                              <Pressable
                                onPress={() =>
                                  openSuggestTimeSheet(req, loggedBarber.id)
                                }
                                style={[
                                  styles.approvalActionBtn,
                                  {
                                    backgroundColor: colors.primaryLight,
                                    borderColor: colors.primaryBorder,
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="time-outline"
                                  size={14}
                                  color={colors.primary}
                                />
                                <AppText
                                  variant="label"
                                  style={{ color: colors.primary, fontSize: 11 }}
                                >
                                  {t('ui.approval.suggestBtn')}
                                </AppText>
                              </Pressable>

                              <Pressable
                                onPress={() => {
                                  haptics.medium();
                                  rejectBookingRequest(req.id);
                                  showToast({
                                    title: t('ui.approval.rejectedToast', {
                                      customer: req.customerName,
                                    }),
                                    tone: 'warning',
                                  });
                                }}
                                style={[
                                  styles.approvalRejectBtn,
                                  {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.dangerBorder,
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name="close"
                                  size={14}
                                  color={colors.danger}
                                />
                                <AppText
                                  variant="label"
                                  style={{ color: colors.danger, fontSize: 11 }}
                                >
                                  {t('ui.approval.rejectBtn')}
                                </AppText>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                <AppText variant="label" style={{ color: colors.textMuted }}>
                  {isTodaySchedule
                    ? t('ui.barber.myBookingsToday', {
                        count: barberUpcoming.length,
                      })
                    : t('ui.schedule.upcomingDayBannerTitle', {
                        day: activeScheduleDayLabel,
                        count: barberUpcoming.length,
                      })}
                </AppText>

                {isTodaySchedule &&
                barberUpcoming.some((b) => Boolean(b.noShowFlagged)) ? (
                  <View
                    style={[
                      styles.cardBox,
                      {
                        backgroundColor: colors.warningLight,
                        borderColor: colors.warningBorder,
                      },
                    ]}
                  >
                    <View style={styles.rowGapSm}>
                      <Ionicons
                        name="time-outline"
                        size={18}
                        color={colors.warning}
                      />
                      <AppText
                        variant="bodyBold"
                        style={{ color: colors.warning, fontSize: 12, flex: 1 }}
                      >
                        {t('ui.noshow.eodBannerTitle', {
                          count: barberUpcoming.filter((b) =>
                            Boolean(b.noShowFlagged),
                          ).length,
                        })}
                      </AppText>
                    </View>
                    <AppText
                      variant="caption"
                      style={{
                        color: colors.warning,
                        fontSize: 11,
                        lineHeight: 16,
                      }}
                    >
                      {t('ui.noshow.eodBannerSub')}
                    </AppText>
                    <Pressable
                      onPress={() => {
                        haptics.medium();
                        const count = confirmEndOfDayNoShows(
                          barberBranch?.id ?? 'ALL',
                        );
                        showToast({
                          title: t('ui.noshow.eodConfirmedToast', { count }),
                          tone: 'warning',
                        });
                      }}
                      style={[
                        styles.fullActionBtn,
                        { backgroundColor: colors.warning },
                      ]}
                    >
                      <AppText
                        variant="label"
                        style={{ color: colors.onPrimary, fontSize: 11 }}
                      >
                        {t('ui.noshow.confirmEodBtn')}
                      </AppText>
                    </Pressable>
                  </View>
                ) : null}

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
                      {isTodaySchedule
                        ? t('ui.barber.noRemaining')
                        : t('ui.schedule.noBookingsOnDay', {
                            day: activeScheduleDayLabel,
                          })}
                    </AppText>
                  </View>
                ) : (
                  barberUpcoming.map((u) => (
                    <View
                      key={u.id}
                      style={[
                        styles.cardBox,
                        {
                          backgroundColor: u.noShowFlagged
                            ? colors.warningLight
                            : colors.surface,
                          borderColor: u.noShowFlagged
                            ? colors.warningBorder
                            : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={[styles.rowGapSm, styles.flex]}>
                          {!isTodaySchedule ? (
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: colors.primaryLight },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.primary, fontSize: 9 }}
                              >
                                {formatIsoDateShort(getBookingIsoDate(u))}
                              </AppText>
                            </View>
                          ) : null}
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
                          {u.noShowFlagged ? (
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: colors.warning },
                              ]}
                            >
                              <AppText
                                variant="label"
                                style={{ color: colors.onPrimary, fontSize: 8 }}
                              >
                                {t('ui.noshow.pendingBadge')}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                        <AppText
                          variant="bodyBold"
                          style={{ color: colors.success, fontSize: 12 }}
                        >
                          {formatCurrency(u.amount)}
                        </AppText>
                      </View>

                      <AppText variant="caption" numberOfLines={2}>
                        {`${u.serviceNames.join(' + ')} (${u.duration}m)`}
                      </AppText>

                      {u.noShowFlagged ? (
                        <AppText
                          variant="caption"
                          style={{
                            color: colors.warning,
                            fontSize: 10,
                            lineHeight: 14,
                          }}
                        >
                          {t('ui.noshow.pendingHint')}
                        </AppText>
                      ) : null}

                      <View style={styles.rowBetween}>
                        <View style={styles.rowGapSm}>
                          {isTodaySchedule && !barberInChair ? (
                            <Pressable
                              onPress={() => {
                                haptics.medium();
                                const name = seatBooking(u.id);
                                showToast({
                                  title: t('ui.toast.startedServiceFor', {
                                    name,
                                  }),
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
                          ) : null}

                          {isTodaySchedule ? (
                            <Pressable
                              onPress={() => {
                                haptics.selection();
                                const res = toggleBookingNoShowFlag(u.id);
                                showToast({
                                  title: res.flagged
                                    ? t('ui.noshow.markedToast', {
                                        name: res.customerName,
                                      })
                                    : t('ui.noshow.restoredToast', {
                                        name: res.customerName,
                                      }),
                                  tone: res.flagged ? 'warning' : 'success',
                                });
                              }}
                              style={[
                                styles.miniTypeBtn,
                                styles.rowGapSm,
                                {
                                  backgroundColor: u.noShowFlagged
                                    ? colors.surface
                                    : colors.warningLight,
                                  borderColor: colors.warningBorder,
                                },
                              ]}
                            >
                              <Ionicons
                                name={
                                  u.noShowFlagged
                                    ? 'refresh-outline'
                                    : 'alert-circle-outline'
                                }
                                size={12}
                                color={colors.warning}
                              />
                              <AppText
                                variant="label"
                                style={{ color: colors.warning, fontSize: 10 }}
                              >
                                {u.noShowFlagged
                                  ? t('ui.noshow.undoBtn')
                                  : t('ui.noshow.markBtn')}
                              </AppText>
                            </Pressable>
                          ) : (
                            <View style={styles.rowGapSm}>
                              <Ionicons
                                name="calendar-outline"
                                size={13}
                                color={colors.textMuted}
                              />
                              <AppText
                                variant="caption"
                                style={{ color: colors.textMuted, fontSize: 10 }}
                              >
                                {formatIsoDateShort(getBookingIsoDate(u))}
                              </AppText>
                            </View>
                          )}
                        </View>

                        <View style={styles.rowGapSm}>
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
                key: 'catalog',
                label: t('ui.owner.tab.team'),
                icon: 'people-outline',
                activeIcon: 'people',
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
                  if (tab.key === 'catalog') setOwnerCatalogSub('TEAM');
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

      <OwnerBranchAnalyticsModal
        branchId={analyticsBranchId}
        onClose={() => setAnalyticsBranchId(null)}
        onAssignBarbers={(id) => {
          setAnalyticsBranchId(null);
          setAssignBarbersBranchId(id);
        }}
        onOpenExpenses={(id) => {
          setAnalyticsBranchId(null);
          setExpensesBranchId(id);
        }}
      />
      <OwnerExpensesModal visible={Boolean(expensesBranchId)} initialBranchId={expensesBranchId} onClose={() => {
        setAnalyticsBranchId(expensesBranchId);
        setExpensesBranchId(null);
      }} />
      <BottomSheet visible={barberBranchPickerOpen} onClose={() => setBarberBranchPickerOpen(false)} title={t('ui.owner.selectBarberBranch')}>
        {branches.map((branch) => <Pressable key={branch.id} onPress={() => { setBarberBranchPickerOpen(false); enableOwnerBarber(branch.id); }} style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.qaIconBox, { backgroundColor: colors.primaryLight }]}><Ionicons name="storefront-outline" size={16} color={colors.primary} /></View>
          <View style={styles.flex}><AppText variant="bodyBold">{branch.name}</AppText><AppText variant="caption">{branch.area}</AppText></View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>)}
      </BottomSheet>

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

      <BottomSheet
        visible={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title={t('ui.owner.updateProfile')}
        subtitle={t('ui.owner.updateProfileSub')}
        footer={
          <Pressable
            onPress={() => {
              updateCurrentUser({
                name: profileName,
                phone: profilePhone,
                salonName: profileBusinessName,
              });
              haptics.success();
              setEditProfileOpen(false);
              showToast({ title: t('ui.owner.profileUpdated'), tone: 'success' });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText variant="label" style={{ color: colors.onPrimary }}>
              {t('common.save')}
            </AppText>
          </Pressable>
        }
      >
        <View style={styles.profileFormStack}>
          <AppText variant="label">{t('ui.owner.profileName')}</AppText>
          <TextInput
            value={profileName}
            onChangeText={setProfileName}
            placeholder={t('ui.owner.profileName')}
            placeholderTextColor={colors.placeholder}
            style={[styles.formInput, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]}
          />
          <AppText variant="label">{t('ui.owner.profilePhone')}</AppText>
          <TextInput
            value={profilePhone}
            onChangeText={setProfilePhone}
            keyboardType="phone-pad"
            placeholder={t('ui.owner.profilePhone')}
            placeholderTextColor={colors.placeholder}
            style={[styles.formInput, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]}
          />
          <AppText variant="label">{t('ui.owner.businessName')}</AppText>
          <TextInput
            value={profileBusinessName}
            onChangeText={setProfileBusinessName}
            placeholder={t('ui.owner.businessName')}
            placeholderTextColor={colors.placeholder}
            style={[styles.formInput, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]}
          />
        </View>
      </BottomSheet>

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
      {/* BOTTOM SHEET 2: OWNER DASHBOARD DATE RANGE & CALENDAR PICKER        */}
      {/* =================================================================== */}
      <OwnerDateFilterSheet
        visible={dateSheetOpen}
        onClose={() => setDateSheetOpen(false)}
        selectedDateKey={ownerDashDateKey}
        onSelectDateKey={(key) => {
          setOwnerDashDate(key);
          setDateSheetOpen(false);
        }}
        bookings={bookings}
      />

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
                commissionType: stCommissionType,
                commissionValue: Number(stCommissionValue) || 0,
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
              setStCommissionType('PERCENT');
              setStCommissionValue('40');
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

        {stRole === 'BARBER' ? (
          <View style={[styles.compensationBox, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
            <View>
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>{t('ui.owner.paymentSetup')}</AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>{t('ui.owner.paymentSetupSub')}</AppText>
            </View>
            <View style={styles.grid2}>
              {(['PERCENT', 'FIXED'] as CommissionType[]).map((type) => {
                const active = stCommissionType === type;
                return (
                  <Pressable
                    key={type}
                    onPress={() => setStCommissionType(type)}
                    style={[styles.choiceChip, { backgroundColor: active ? colors.primaryLight : colors.surface, borderColor: active ? colors.primary : colors.border }]}
                  >
                    <AppText variant="label" style={{ color: active ? colors.primary : colors.textSecondary, fontSize: 11 }}>
                      {type === 'PERCENT' ? t('ui.owner.percentage') : t('ui.owner.fixedAmount')}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={stCommissionValue}
              onChangeText={setStCommissionValue}
              keyboardType="numeric"
              placeholder={stCommissionType === 'PERCENT' ? t('ui.owner.percentagePlaceholder') : t('ui.owner.fixedPlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[styles.formInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
            />
          </View>
        ) : null}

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
      {/* BOTTOM SHEET 5B: SUGGEST ANOTHER TIME FOR BOOKING REQUEST           */}
      {/* =================================================================== */}
      <BottomSheet
        visible={Boolean(suggestSheetBookingId)}
        onClose={() => setSuggestSheetBookingId(null)}
        title={t('ui.approval.suggestSheetTitle')}
        subtitle={t('ui.approval.suggestSheetSub')}
        footer={
          <Pressable
            onPress={() => {
              if (!suggestSheetBookingId || !suggestSlot) return;
              haptics.success();
              suggestBookingTime(
                suggestSheetBookingId,
                suggestSlot,
                suggestBarberId || undefined,
                suggestNote,
              );
              setSuggestSheetBookingId(null);
              showToast({
                title: t('ui.approval.suggestedSentToast', {
                  slot: suggestSlot,
                }),
                tone: 'success',
              });
            }}
            style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.approval.sendSuggestionBtn')}
            </AppText>
          </Pressable>
        }
      >
        {(() => {
          const req = suggestSheetBookingId
            ? bookings.find((b) => b.id === suggestSheetBookingId)
            : null;
          if (!req) return null;
          const slotCandidates = generateDaySlotMinutes(9 * 60, 21 * 60, 30);
          return (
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
                <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                  {req.customerName}
                </AppText>
                <AppText variant="caption">
                  {`${req.serviceNames.join(' + ')} (${req.duration}m) • ${t('ui.approval.requestedAt', { slot: req.timeSlot })}`}
                </AppText>
              </View>

              <View style={{ gap: 6 }}>
                <AppText variant="label" style={{ color: colors.textSecondary }}>
                  {t('ui.approval.pickSuggestedSlotLabel')}
                </AppText>
                <View style={styles.wrapRow}>
                  {slotCandidates.map((m) => {
                    const slotLabel = formatMinutesToTimeSlot(m);
                    const fit = checkBarberIntervalFit({
                      startMinutes: m,
                      durationMinutes: req.duration,
                      barberId: suggestBarberId || req.barberId,
                      branchId: req.branchId,
                      bookings,
                      ignoreBookingId: req.id,
                    });
                    const active = suggestSlot === slotLabel;
                    return (
                      <Pressable
                        key={slotLabel}
                        onPress={() => {
                          haptics.selection();
                          setSuggestSlot(slotLabel);
                        }}
                        style={[
                          styles.filterPill,
                          {
                            backgroundColor: active
                              ? colors.primary
                              : fit.state === 'FREE'
                                ? colors.surface
                                : fit.state === 'TIGHT_GAP'
                                  ? colors.warningLight
                                  : colors.surfaceMuted,
                            borderColor: active
                              ? colors.primary
                              : fit.state === 'CONFLICT'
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
                              : fit.state === 'CONFLICT'
                                ? colors.danger
                                : colors.text,
                            fontSize: 11,
                          }}
                        >
                          {slotLabel}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <AppText variant="label" style={{ color: colors.textSecondary }}>
                  {t('ui.approval.optionalNoteLabel')}
                </AppText>
                <TextInput
                  value={suggestNote}
                  onChangeText={setSuggestNote}
                  placeholder={t('ui.approval.optionalNotePlaceholder')}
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
            </View>
          );
        })()}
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
              if (editStRole === 'BARBER') {
                updateStaffCommission(
                  editingStaffId,
                  editStCommissionType,
                  Number(editStCommissionValue) || 0,
                );
              }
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

        {editStRole === 'BARBER' ? (
          <View style={[styles.compensationBox, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
            <View>
              <AppText variant="bodyBold" style={{ fontSize: 12 }}>{t('ui.owner.paymentSetup')}</AppText>
              <AppText variant="caption" style={{ fontSize: 10 }}>{t('ui.owner.paymentSetupSub')}</AppText>
            </View>
            <View style={styles.grid2}>
              {(['PERCENT', 'FIXED'] as CommissionType[]).map((type) => {
                const active = editStCommissionType === type;
                return (
                  <Pressable
                    key={type}
                    onPress={() => setEditStCommissionType(type)}
                    style={[styles.choiceChip, { backgroundColor: active ? colors.primaryLight : colors.surface, borderColor: active ? colors.primary : colors.border }]}
                  >
                    <AppText variant="label" style={{ color: active ? colors.primary : colors.textSecondary, fontSize: 11 }}>
                      {type === 'PERCENT' ? t('ui.owner.percentage') : t('ui.owner.fixedAmount')}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={editStCommissionValue}
              onChangeText={setEditStCommissionValue}
              keyboardType="numeric"
              placeholder={editStCommissionType === 'PERCENT' ? t('ui.owner.percentagePlaceholder') : t('ui.owner.fixedPlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[styles.formInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
            />
          </View>
        ) : null}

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
      {/* BOTTOM SHEET 5E: EDIT QUEUE / WALK-IN BOOKING (MULTI-SERVICE)       */}
      {/* =================================================================== */}
      <BottomSheet
        visible={Boolean(editingBookingId)}
        onClose={() => setEditingBookingId(null)}
        title={t('ui.sheet.editBookingTitle')}
        subtitle={t('ui.sheet.editBookingSub')}
        footer={
          <Pressable
            onPress={() => {
              if (!editingBookingId || !editingBooking) return;
              if (editBkServiceIds.length === 0) {
                showToast({
                  title: t('ui.multiSrv.minOneWarning'),
                  tone: 'warning',
                });
                return;
              }
              if (currentSlotEval && !currentSlotEval.available) {
                haptics.medium();
                showToast({
                  title: t('ui.editBk.errResolveConflict'),
                  tone: 'warning',
                });
                return;
              }
              const name = editingBooking.isWalkIn
                ? editBkName.trim() || 'Guest'
                : editingBooking.customerName;
              const targetBarberId =
                role === 'barber' ? editingBooking.barberId : editBkBarberId;
              haptics.medium();
              updateQueueBooking(editingBookingId, {
                customerName: name,
                barberId: targetBarberId,
                serviceIds: editBkServiceIds,
                timeSlot: editBkTimeSlot,
              });
              setEditingBookingId(null);
              showToast({
                title: t('ui.toast.updatedBooking', { name }),
                tone: 'success',
              });
            }}
            style={[
              styles.fullActionBtn,
              {
                backgroundColor:
                  currentSlotEval && !currentSlotEval.available
                    ? colors.warning
                    : colors.primary,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{ color: colors.onPrimary, fontSize: 12 }}
            >
              {t('ui.editBk.confirmSlotAndSaveBtn', {
                slot: editBkTimeSlot || editingBooking?.timeSlot || '',
              })}
            </AppText>
          </Pressable>
        }
      >
        {/* 1. Customer Name: Locked for customer-placed bookings, Editable only for Walk-In bookings */}
        <View style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.auth.fullNameLabel')}
            </AppText>
            {editingBooking ? (
              <View
                style={[
                  styles.tinyTag,
                  styles.rowGapSm,
                  {
                    backgroundColor: editingBooking.isWalkIn
                      ? colors.warningLight
                      : colors.primaryLight,
                  },
                ]}
              >
                <Ionicons
                  name={
                    editingBooking.isWalkIn
                      ? 'create-outline'
                      : 'lock-closed-outline'
                  }
                  size={11}
                  color={
                    editingBooking.isWalkIn ? colors.warning : colors.primary
                  }
                />
                <AppText
                  variant="label"
                  style={{
                    color: editingBooking.isWalkIn
                      ? colors.warning
                      : colors.primary,
                    fontSize: 9,
                  }}
                >
                  {editingBooking.isWalkIn
                    ? t('ui.desk.walkInTag')
                    : t('ui.editBk.customerLockedBadge')}
                </AppText>
              </View>
            ) : null}
          </View>

          {editingBooking && !editingBooking.isWalkIn ? (
            <View
              style={[
                styles.cardBox,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  gap: 4,
                  paddingVertical: 10,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <View style={styles.rowGapSm}>
                  <Ionicons
                    name="person-circle-outline"
                    size={18}
                    color={colors.primary}
                  />
                  <AppText variant="bodyBold" style={{ fontSize: 13 }}>
                    {editingBooking.customerName}
                  </AppText>
                </View>
                <Ionicons
                  name="lock-closed"
                  size={14}
                  color={colors.textMuted}
                />
              </View>
              <AppText
                variant="caption"
                style={{ color: colors.textMuted, fontSize: 11 }}
              >
                {t('ui.editBk.customerLockedHint')}
              </AppText>
            </View>
          ) : (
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
          )}
        </View>

        {/* 2. Barber Assignment: Hidden for Barber Role (Barber can only edit their own bookings) */}
        {role !== 'barber' ? (
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.sheet.assignBarberLabel')}
            </AppText>
            <View style={styles.wrapRow}>
              {staff
                .filter(
                  (s) =>
                    s.role === 'BARBER' &&
                    (!editingBooking ||
                      s.assignedBranchId === editingBooking.branchId),
                )
                .map((bar) => {
                  const active = editBkBarberId === bar.id;
                  return (
                    <Pressable
                      key={bar.id}
                      onPress={() => {
                        haptics.selection();
                        setEditBkBarberId(bar.id);
                      }}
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
        ) : null}

        {/* 3. Rich Multi-Service Picker with Search, Category Filter & Selected Chips */}
        <MultiServiceSelector
          services={masterServices}
          categories={categories}
          selectedServiceIds={editBkServiceIds}
          onToggleService={toggleEditBookingService}
        />

        {/* 4. Live Time-Slot Availability Check & Next Available Slots Suggestion */}
        {editingBooking && currentSlotEval ? (
          <View
            style={[
              styles.cardBox,
              {
                backgroundColor: colors.surface,
                borderColor: currentSlotEval.available
                  ? colors.successBorder
                  : colors.dangerBorder,
                borderWidth: 1.5,
                gap: 10,
              },
            ]}
          >
            {/* Availability Status Banner */}
            <View
              style={[
                styles.cardBox,
                {
                  backgroundColor: currentSlotEval.available
                    ? colors.successLight
                    : colors.dangerLight,
                  borderColor: currentSlotEval.available
                    ? colors.successBorder
                    : colors.dangerBorder,
                  gap: 4,
                  paddingVertical: 10,
                },
              ]}
            >
              <View style={styles.rowGapSm}>
                <Ionicons
                  name={
                    currentSlotEval.available
                      ? 'checkmark-circle'
                      : 'warning'
                  }
                  size={18}
                  color={
                    currentSlotEval.available ? colors.success : colors.danger
                  }
                />
                <AppText
                  variant="bodyBold"
                  style={{
                    color: currentSlotEval.available
                      ? colors.success
                      : colors.danger,
                    fontSize: 12,
                    flex: 1,
                  }}
                >
                  {currentSlotEval.available
                    ? t('ui.editBk.slotAvailableTitle', {
                        slot: editBkTimeSlot,
                        endTime: currentSlotEval.endTimeStr,
                        mins: editTotalDuration,
                      })
                    : t('ui.editBk.slotConflictTitle', {
                        slot: editBkTimeSlot,
                        mins: editTotalDuration,
                      })}
                </AppText>
              </View>
              <AppText
                variant="caption"
                style={{
                  color: currentSlotEval.available
                    ? colors.success
                    : colors.danger,
                  fontSize: 11,
                  lineHeight: 16,
                }}
              >
                {currentSlotEval.available
                  ? t('ui.editBk.slotAvailableSub', {
                      barber: editTargetBarber.name,
                      mins: editTotalDuration,
                    })
                  : t('ui.editBk.slotConflictSub', {
                      slot: editBkTimeSlot,
                      endTime: currentSlotEval.endTimeStr,
                      customer:
                        currentSlotEval.conflictBooking?.customerName ?? '',
                      conflictSlot: currentSlotEval.conflictBooking
                        ? `${currentSlotEval.conflictBooking.timeSlot} – ${minsToSlotStr(
                            parseSlotToMins(
                              currentSlotEval.conflictBooking.timeSlot,
                            ) +
                              Math.max(
                                currentSlotEval.conflictBooking.duration || 30,
                                15,
                              ),
                          )}`
                        : '',
                    })}
              </AppText>
            </View>

            {/* Next Available Slots for Selected Services (Highlighted when conflict or rescheduling) */}
            <View style={{ gap: 6 }}>
              <AppText
                variant="label"
                style={{
                  color: currentSlotEval.available
                    ? colors.textSecondary
                    : colors.primary,
                  fontSize: 10,
                }}
              >
                {t('ui.editBk.nextAvailableSlotsLabel', {
                  mins: editTotalDuration,
                })}
              </AppText>
              {fallbackAvailableSlots.length === 0 ? (
                <AppText
                  variant="caption"
                  style={{ color: colors.danger, fontSize: 11 }}
                >
                  {t('ui.editBk.errResolveConflict')}
                </AppText>
              ) : (
                <View style={styles.wrapRow}>
                  {fallbackAvailableSlots.map((slotItem) => {
                    const isSelected = editBkTimeSlot === slotItem.slotStr;
                    return (
                      <Pressable
                        key={`next-${slotItem.slotStr}`}
                        onPress={() => {
                          haptics.selection();
                          setEditBkTimeSlot(slotItem.slotStr);
                        }}
                        style={[
                          styles.filterPill,
                          styles.rowGapSm,
                          {
                            backgroundColor: isSelected
                              ? colors.success
                              : colors.successLight,
                            borderColor: isSelected
                              ? colors.success
                              : colors.successBorder,
                            paddingVertical: 7,
                            paddingHorizontal: 11,
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            isSelected
                              ? 'checkmark-circle'
                              : 'time-outline'
                          }
                          size={13}
                          color={
                            isSelected ? colors.onPrimary : colors.success
                          }
                        />
                        <AppText
                          variant="label"
                          style={{
                            color: isSelected
                              ? colors.onPrimary
                              : colors.success,
                            fontSize: 11,
                          }}
                        >
                          {`${slotItem.slotStr} – ${slotItem.endTimeStr}`}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Full Day Schedule Slots (Shows both Free and Occupied slots for transparency) */}
            <View style={{ gap: 6 }}>
              <AppText
                variant="label"
                style={{ color: colors.textMuted, fontSize: 10 }}
              >
                {`${t('ui.editBk.allDaySlotsLabel')} (${formatIsoDateShort(editTargetIsoDate)} • ${editTotalDuration}m)`}
              </AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
              >
                {evaluatedDaySlots.map((slotItem) => {
                  const isSelected = editBkTimeSlot === slotItem.slotStr;
                  const isAvailable = slotItem.available;
                  return (
                    <Pressable
                      key={`all-${slotItem.slotStr}`}
                      onPress={() => {
                        haptics.selection();
                        setEditBkTimeSlot(slotItem.slotStr);
                      }}
                      style={[
                        styles.filterPill,
                        styles.rowGapSm,
                        {
                          backgroundColor: isSelected
                            ? isAvailable
                              ? colors.primary
                              : colors.danger
                            : isAvailable
                              ? colors.inputBackground
                              : colors.dangerLight,
                          borderColor: isSelected
                            ? isAvailable
                              ? colors.primary
                              : colors.danger
                            : isAvailable
                              ? colors.border
                              : colors.dangerBorder,
                          opacity: isAvailable || isSelected ? 1 : 0.78,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          isAvailable
                            ? isSelected
                              ? 'checkmark-circle'
                              : 'ellipse-outline'
                            : 'close-circle-outline'
                        }
                        size={12}
                        color={
                          isSelected
                            ? colors.onPrimary
                            : isAvailable
                              ? colors.primary
                              : colors.danger
                        }
                      />
                      <AppText
                        variant="label"
                        style={{
                          color: isSelected
                            ? colors.onPrimary
                            : isAvailable
                              ? colors.text
                              : colors.danger,
                          fontSize: 11,
                        }}
                      >
                        {slotItem.slotStr}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        ) : null}
      </BottomSheet>

      {/* =================================================================== */}
      {/* BOTTOM SHEET 6: CREATE NEW BRANCH (with Exact Map Location Picker)  */}
      {/* =================================================================== */}
      <BottomSheet
        visible={newBranchOpen && !nbMapPickerOpen}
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
                area: nbArea.trim() || nbLocation?.label || 'Colombo',
                lat: nbLocation?.lat,
                lng: nbLocation?.lng,
                description: nbDesc.trim(),
                audience: nbAud,
              });
              setNbName('');
              setNbArea('');
              setNbLocation(null);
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
        <Pressable
          onPress={() => {
            haptics.light();
            setNbMapPickerOpen(true);
          }}
          style={[
            styles.locationPickBtn,
            {
              backgroundColor: colors.primaryLight,
              borderColor: colors.primaryBorder,
            },
          ]}
        >
          <Ionicons name="map-outline" size={16} color={colors.primary} />
          <View style={styles.flex}>
            <AppText
              variant="bodyBold"
              style={{ color: colors.primary, fontSize: 12 }}
              numberOfLines={1}
            >
              {nbLocation
                ? nbLocation.label
                : t('ui.location.pinBranchExactBtn')}
            </AppText>
            {nbLocation ? (
              <AppText variant="caption" style={{ fontSize: 10 }}>
                {`${nbLocation.lat.toFixed(5)}, ${nbLocation.lng.toFixed(5)}`}
              </AppText>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </Pressable>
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

      {/* CREATE NEW BRANCH EXACT MAP LOCATION PICKER */}
      <LocationMapPicker
        visible={nbMapPickerOpen}
        initialLocation={nbLocation}
        title={t('ui.location.salonExactLocationLabel')}
        subtitle={t('ui.location.salonExactHint')}
        onClose={() => setNbMapPickerOpen(false)}
        onConfirm={(loc) => {
          setNbLocation(loc);
          if (!nbArea.trim()) {
            setNbArea(loc.label);
          }
          setNbMapPickerOpen(false);
        }}
      />

      {/* =================================================================== */}
      {/* BOTTOM SHEET 7: ADD WALK-IN CUSTOMER (MULTI-SERVICE)                */}
      {/* =================================================================== */}
      <BottomSheet
        visible={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title={t('ui.sheet.addWalkInCustomer')}
        subtitle={t('ui.sheet.walkInReg')}
        footer={
          <Pressable
            onPress={() => {
              if (wiServiceIds.length === 0) {
                showToast({
                  title: t('ui.multiSrv.minOneWarning'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              const addedName = addWalkInBooking({
                branchId: wiBranchId,
                barberId: wiBarberId,
                serviceIds: wiServiceIds,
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

        <MultiServiceSelector
          services={wiServices.length > 0 ? wiServices : masterServices}
          categories={categories}
          selectedServiceIds={wiServiceIds}
          onToggleService={toggleWalkInService}
        />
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
  const dateMeta = getDateFilterMeta(dateKey, t);
  const dateLabel = dateMeta.titleLabel;

  const filteredCompleted = bookings.filter((b) => {
    if (b.status !== 'COMPLETED') return false;
    const matchBranch = branchId === 'ALL' || b.branchId === branchId;
    const matchBarber = barberId === 'ALL' || b.barberId === barberId;
    const matchDate = bookingMatchesDateFilter(b, dateKey, t);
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
                  borderColor: colors.primaryBorder,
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
                <AppText
                  variant="caption"
                  style={{ color: colors.primary, fontSize: 9 }}
                  numberOfLines={1}
                >
                  {dateMeta.rangeLabel}
                </AppText>
              </View>
              <Ionicons
                name="calendar-outline"
                size={14}
                color={colors.primary}
              />
            </Pressable>
          </View>

          {/* Well-Spaced Filtered Revenue Card with Explicit Date / From-To Range */}
          <View
            style={[
              styles.filteredRevenueCard,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
              },
            ]}
          >
            <View style={[styles.flex, { gap: 4 }]}>
              <AppText
                variant="label"
                style={{ color: colors.primary, fontSize: 11 }}
              >
                {t('ui.owner.filteredRevenueLabel')}
              </AppText>
              <AppText
                variant="caption"
                style={{ color: colors.textSecondary, fontSize: 11 }}
                numberOfLines={1}
              >
                {`${branchLabel} • ${barberLabel}`}
              </AppText>
              <View style={styles.rowGapSm}>
                <View
                  style={[
                    styles.dateRangeBadgePill,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.primaryBorder,
                    },
                  ]}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={11}
                    color={colors.primary}
                  />
                  <AppText
                    variant="label"
                    style={{ color: colors.primary, fontSize: 10 }}
                    numberOfLines={1}
                  >
                    {dateMeta.isRange
                      ? `${dateLabel}: ${dateMeta.rangeLabel}`
                      : dateMeta.combinedLabel}
                  </AppText>
                </View>
              </View>
            </View>

            <View style={styles.filteredRevenueRight}>
              <AppText
                variant="heading2"
                style={{ color: colors.primary, fontSize: 18 }}
              >
                {formatCurrency(filteredRevenue)}
              </AppText>
              <View
                style={[
                  styles.tinyTag,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.primaryBorder,
                    borderWidth: 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.primary, fontSize: 9 }}
                >
                  {t('ui.owner.completedBadge', {
                    count: filteredCompleted.length,
                  })}
                </AppText>
              </View>
            </View>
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

        {/* Filter Sheet 3: Date Range & Interactive Calendar Picker */}
        <OwnerDateFilterSheet
          visible={dateSheetOpen}
          onClose={() => setDateSheetOpen(false)}
          selectedDateKey={dateKey}
          onSelectDateKey={(key) => {
            onChangeDate(key);
            setDateSheetOpen(false);
          }}
          bookings={bookings}
        />
      </View>
    </Modal>
  );
}

function OwnerDateFilterSheet({
  visible,
  onClose,
  selectedDateKey,
  onSelectDateKey,
  bookings,
}: {
  visible: boolean;
  onClose: () => void;
  selectedDateKey: DateFilterKey;
  onSelectDateKey: (key: DateFilterKey) => void;
  bookings: SalonBooking[];
}) {
  const t = useT();
  const { colors } = useTheme();

  // Calendar month state (default Nov 2026: year 2026, month 10 in 0-indexed)
  const [calYear, setCalYear] = useState(2026);
  const [calMonth, setCalMonth] = useState(10); // 10 = November, 9 = October
  const [calMode, setCalMode] = useState<'SINGLE' | 'RANGE'>('SINGLE');
  const [pendingKey, setPendingKey] = useState<DateFilterKey>(selectedDateKey);
  const [rangeStartIso, setRangeStartIso] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setPendingKey(selectedDateKey);
      setRangeStartIso(null);
    }
  }, [visible, selectedDateKey]);

  const activeKey = visible ? pendingKey : selectedDateKey;
  const activeMeta = getDateFilterMeta(activeKey, t);

  const completedIsoSet = new Set(
    bookings
      .filter((b) => b.status === 'COMPLETED')
      .map((b) => getBookingIsoDate(b)),
  );

  // Compute calendar grid for calYear / calMonth
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  // Monday-first offset (0 = Mon ... 6 = Sun)
  const firstDayDow = (new Date(calYear, calMonth, 1).getDay() + 6) % 7;

  const calendarCells: (string | null)[] = [];
  for (let i = 0; i < firstDayDow; i += 1) {
    calendarCells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const mm = String(calMonth + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    calendarCells.push(`${calYear}-${mm}-${dd}`);
  }

  const goPrevMonth = () => {
    haptics.selection();
    if (calMonth === 0) {
      setCalYear((y) => y - 1);
      setCalMonth(11);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    haptics.selection();
    if (calMonth === 11) {
      setCalYear((y) => y + 1);
      setCalMonth(0);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const handleDayPress = (iso: string) => {
    haptics.selection();
    if (calMode === 'SINGLE') {
      setRangeStartIso(null);
      setPendingKey(iso);
      return;
    }
    // Custom Range mode (From -> To)
    if (!rangeStartIso) {
      setRangeStartIso(iso);
      setPendingKey(`RANGE:${iso}:${iso}`);
    } else {
      const s = rangeStartIso <= iso ? rangeStartIso : iso;
      const e = rangeStartIso <= iso ? iso : rangeStartIso;
      setRangeStartIso(null);
      setPendingKey(`RANGE:${s}:${e}`);
    }
  };

  const presets: {
    key: DateFilterKey;
    title: string;
    rangeSub: string;
  }[] = [
    {
      key: 'TODAY',
      title: t('ui.owner.date.today'),
      rangeSub: 'Nov 23, 2026',
    },
    {
      key: 'YESTERDAY',
      title: t('ui.owner.date.yesterday'),
      rangeSub: 'Nov 22, 2026',
    },
    {
      key: 'WEEK',
      title: t('ui.owner.date.week'),
      rangeSub: 'Nov 17 – Nov 23, 2026',
    },
    {
      key: 'MONTH',
      title: t('ui.owner.date.month'),
      rangeSub: 'Oct 25 – Nov 23, 2026',
    },
  ];

  const weekDays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={t('ui.sheet.filterByDate')}
      footer={
        <Pressable
          onPress={() => {
            haptics.medium();
            onSelectDateKey(activeKey);
          }}
          style={[styles.fullActionBtn, { backgroundColor: colors.primary }]}
        >
          <AppText
            variant="label"
            style={{ color: colors.onPrimary, fontSize: 12 }}
          >
            {`${t('ui.date.applyCustomDateBtn')} (${activeMeta.rangeLabel})`}
          </AppText>
        </Pressable>
      }
    >
      {/* Active Selected Period Summary Banner */}
      <View
        style={[
          styles.selectedPeriodBanner,
          {
            backgroundColor: colors.primaryLight,
            borderColor: colors.primaryBorder,
          },
        ]}
      >
        <View style={[styles.rowGapSm, styles.flex]}>
          <View
            style={[
              styles.qaIconBox,
              { backgroundColor: colors.primary, width: 32, height: 32 },
            ]}
          >
            <Ionicons
              name="calendar-outline"
              size={16}
              color={colors.onPrimary}
            />
          </View>
          <View style={styles.flex}>
            <AppText
              variant="label"
              style={{ color: colors.primary, fontSize: 9 }}
            >
              {t('ui.date.selectedPeriodLabel')}
            </AppText>
            <AppText
              variant="bodyBold"
              style={{ color: colors.text, fontSize: 13 }}
            >
              {activeMeta.isRange
                ? `${activeMeta.titleLabel} • ${activeMeta.rangeLabel}`
                : activeMeta.combinedLabel}
            </AppText>
          </View>
        </View>
      </View>

      {/* Quick Presets with Explicit Date / From-To Subtitles */}
      <View style={{ gap: 6 }}>
        <AppText variant="label" style={{ color: colors.textSecondary }}>
          {t('ui.date.quickPresetsLabel')}
        </AppText>
        <View style={styles.presetGrid2}>
          {presets.map((p) => {
            const active = activeKey === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => {
                  haptics.selection();
                  setRangeStartIso(null);
                  setPendingKey(p.key);
                  onSelectDateKey(p.key);
                }}
                style={[
                  styles.presetDateCard,
                  {
                    backgroundColor: active
                      ? colors.primaryLight
                      : colors.inputBackground,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <AppText
                    variant="bodyBold"
                    style={{
                      color: active ? colors.primary : colors.text,
                      fontSize: 12,
                    }}
                  >
                    {p.title}
                  </AppText>
                  {active ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={15}
                      color={colors.primary}
                    />
                  ) : null}
                </View>
                <AppText
                  variant="caption"
                  style={{
                    color: active ? colors.primary : colors.textSecondary,
                    fontSize: 10,
                  }}
                >
                  {p.rangeSub}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Interactive Calendar Section */}
      <View
        style={[
          styles.calendarCardBox,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.rowBetween}>
          <AppText variant="bodyBold" style={{ fontSize: 12 }}>
            {t('ui.date.calendarPickLabel')}
          </AppText>
        </View>

        {/* Calendar Selection Mode Toggle: Single Date vs Custom Range (From - To) */}
        <View
          style={[
            styles.subTabBar,
            { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
          ]}
        >
          {(
            [
              { key: 'SINGLE', label: t('ui.date.calendarModeSingle') },
              { key: 'RANGE', label: t('ui.date.calendarModeRange') },
            ] as const
          ).map((m) => {
            const active = calMode === m.key;
            return (
              <Pressable
                key={m.key}
                onPress={() => {
                  haptics.selection();
                  setCalMode(m.key);
                  setRangeStartIso(null);
                }}
                style={[
                  styles.subTabBtn,
                  active && { backgroundColor: colors.primaryLight },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: active ? colors.primary : colors.textSecondary,
                    fontSize: 10,
                  }}
                >
                  {m.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {calMode === 'RANGE' && rangeStartIso ? (
          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
                paddingVertical: 6,
              },
            ]}
          >
            <Ionicons
              name="information-circle-outline"
              size={14}
              color={colors.primary}
            />
            <AppText
              variant="caption"
              style={{ color: colors.primary, fontSize: 10, flex: 1 }}
            >
              {`${formatIsoDateReadable(rangeStartIso)} → ${t('ui.date.tapEndDayHint')}`}
            </AppText>
          </View>
        ) : null}

        {/* Month Navigation Header */}
        <View style={styles.rowBetween}>
          <Pressable
            onPress={goPrevMonth}
            style={[
              styles.iconActionBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="chevron-back" size={15} color={colors.text} />
          </Pressable>
          <AppText variant="bodyBold" style={{ fontSize: 13 }}>
            {`${MONTH_FULL_NAMES[calMonth] ?? 'November'} ${calYear}`}
          </AppText>
          <Pressable
            onPress={goNextMonth}
            style={[
              styles.iconActionBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="chevron-forward" size={15} color={colors.text} />
          </Pressable>
        </View>

        {/* Weekday Headers */}
        <View style={styles.calendarWeekHeader}>
          {weekDays.map((wd) => (
            <View key={wd} style={styles.calendarDayCell}>
              <AppText
                variant="label"
                style={{ color: colors.textMuted, fontSize: 10 }}
              >
                {wd}
              </AppText>
            </View>
          ))}
        </View>

        {/* Calendar Days Grid */}
        <View style={styles.calendarGrid}>
          {calendarCells.map((iso, idx) => {
            if (!iso) {
              return <View key={`empty-${idx}`} style={styles.calendarDayCell} />;
            }
            const dayNum = parseInt(iso.split('-')[2] ?? '1', 10);
            const isStartOrEnd =
              iso === activeMeta.startIso || iso === activeMeta.endIso;
            const isInRange =
              iso >= activeMeta.startIso && iso <= activeMeta.endIso;
            const hasBookings = completedIsoSet.has(iso);

            return (
              <Pressable
                key={iso}
                onPress={() => handleDayPress(iso)}
                style={[
                  styles.calendarDayCell,
                  styles.calendarDayBtn,
                  {
                    backgroundColor: isStartOrEnd
                      ? colors.primary
                      : isInRange
                        ? colors.primaryLight
                        : colors.surface,
                    borderColor: isStartOrEnd
                      ? colors.primary
                      : isInRange
                        ? colors.primaryBorder
                        : colors.border,
                  },
                ]}
              >
                <AppText
                  variant="bodyBold"
                  style={{
                    color: isStartOrEnd
                      ? colors.onPrimary
                      : isInRange
                        ? colors.primary
                        : colors.text,
                    fontSize: 11,
                  }}
                >
                  {String(dayNum)}
                </AppText>
                {hasBookings ? (
                  <View
                    style={[
                      styles.calendarBookingDot,
                      {
                        backgroundColor: isStartOrEnd
                          ? colors.onPrimary
                          : colors.success,
                      },
                    ]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {/* Legend for booking dots */}
        <View style={styles.rowGapSm}>
          <View
            style={[
              styles.calendarBookingDot,
              { backgroundColor: colors.success },
            ]}
          />
          <AppText variant="caption" style={{ fontSize: 10 }}>
            {t('ui.date.hasBookingsDotLegend')}
          </AppText>
        </View>
      </View>
    </BottomSheet>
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
  const setBranchOpenStatus = useMockAppStore((s) => s.setBranchOpenStatus);
  const toggleBranchService = useMockAppStore((s) => s.toggleBranchService);
  const updateBranchDetails = useMockAppStore((s) => s.updateBranchDetails);
  const removeBranch = useMockAppStore((s) => s.removeBranch);

  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [editMapOpen, setEditMapOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editLat, setEditLat] = useState(DEFAULT_SRI_LANKA_LOCATION.lat);
  const [editLng, setEditLng] = useState(DEFAULT_SRI_LANKA_LOCATION.lng);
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
    setEditLat(branch.lat);
    setEditLng(branch.lng);
    setEditDesc(branch.description);
    setEditHours(branch.openHours);
    setEditIsOpen(branchOpenNow(branch));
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
                  <StatusDotLabel
                    label={
                      branchOpenNow(branch)
                        ? t('ui.status.openToday')
                        : t('ui.status.closedToday')
                    }
                    tone={branchOpenNow(branch) ? 'success' : 'danger'}
                    onDark
                    size="xs"
                  />
                  <AppText
                    variant="caption"
                    style={{ color: colors.onGlassMuted }}
                  >
                    •
                  </AppText>
                  <AudienceBadge audience={branch.audience} inverse />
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
                  const isOpen = !branchOpenNow(branch);
                  const result = setBranchOpenStatus(branch.id, isOpen);
                  if (!result.ok) {
                    showToast({ title: t('ui.owner.closeBlocked', { count: result.pendingCount }), tone: 'warning' });
                    return;
                  }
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
                    backgroundColor: branchOpenNow(branch)
                      ? colors.dangerLight
                      : colors.successLight,
                    borderColor: branchOpenNow(branch)
                      ? colors.dangerBorder
                      : colors.successBorder,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: branchOpenNow(branch) ? colors.danger : colors.success,
                    fontSize: 10,
                  }}
                >
                  {branchOpenNow(branch)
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
          visible={editSheetOpen && !editMapOpen}
          onClose={() => setEditSheetOpen(false)}
          title={t('ui.branchEdit.sheetTitle')}
          subtitle={t('ui.branchEdit.sheetSub')}
          footer={
            <Pressable
              onPress={() => {
                if (editIsOpen !== branchOpenNow(branch)) {
                  const result = setBranchOpenStatus(branch.id, editIsOpen);
                  if (!result.ok) {
                    showToast({ title: t('ui.owner.closeBlocked', { count: result.pendingCount }), tone: 'warning' });
                    return;
                  }
                }
                haptics.success();
                updateBranchDetails(branch.id, {
                  name: editName.trim() || branch.name,
                  area: editArea.trim() || branch.area,
                  lat: editLat,
                  lng: editLng,
                  description: editDesc.trim() || branch.description,
                  openHours: editHours.trim() || branch.openHours,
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

          {/* 3. Location / Address + Exact Map Pin */}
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
            <Pressable
              onPress={() => {
                haptics.light();
                setEditMapOpen(true);
              }}
              style={[
                styles.locationPickBtn,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Ionicons name="map-outline" size={16} color={colors.primary} />
              <View style={styles.flex}>
                <AppText
                  variant="bodyBold"
                  style={{ color: colors.primary, fontSize: 12 }}
                >
                  {t('ui.location.pinBranchExactBtn')}
                </AppText>
                <AppText variant="caption" style={{ fontSize: 10 }}>
                  {`${editLat.toFixed(5)}, ${editLng.toFixed(5)}`}
                </AppText>
              </View>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.primary}
              />
            </Pressable>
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

        {/* INLINE MAP PICKER INSIDE BRANCH DETAIL MODAL (avoids sibling <Modal> conflict) */}
        <LocationMapPicker
          visible={editMapOpen}
          inModal
          initialLocation={{
            lat: editLat,
            lng: editLng,
            label: editArea || branch.area,
          }}
          title={t('ui.location.salonExactLocationLabel')}
          subtitle={t('ui.location.salonExactHint')}
          onClose={() => setEditMapOpen(false)}
          onConfirm={(loc) => {
            setEditLat(loc.lat);
            setEditLng(loc.lng);
            setEditArea(loc.label);
            setEditMapOpen(false);
          }}
        />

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

function MultiServiceSelector({
  services,
  categories,
  selectedServiceIds,
  onToggleService,
}: {
  services: MasterService[];
  categories: ServiceCategory[];
  selectedServiceIds: string[];
  onToggleService: (serviceId: string) => void;
}) {
  const t = useT();
  const { colors } = useTheme();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCatId, setFilterCatId] = useState<string>('ALL');

  const selectedServices = services.filter((s) =>
    selectedServiceIds.includes(s.id),
  );
  const totalAmount = selectedServices.reduce((sum, s) => sum + s.price, 0);
  const totalDuration = selectedServices.reduce(
    (sum, s) => sum + s.duration,
    0,
  );

  const q = searchQuery.trim().toLowerCase();
  const filteredServices = services.filter((s) => {
    const matchCat = filterCatId === 'ALL' || s.categoryId === filterCatId;
    const matchSearch = !q || s.name.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  return (
    <View style={{ gap: spacing.sm + 2 }}>
      {/* 1. Selected Services Summary & Live Total Box */}
      <View
        style={[
          styles.multiSrvSummaryCard,
          {
            backgroundColor: colors.primaryLight,
            borderColor: colors.primaryBorder,
          },
        ]}
      >
        <View style={styles.rowBetween}>
          <View style={styles.rowGapSm}>
            <Ionicons
              name="checkmark-done-circle"
              size={16}
              color={colors.primary}
            />
            <AppText
              variant="bodyBold"
              style={{ color: colors.primary, fontSize: 12 }}
            >
              {t('ui.multiSrv.selectedHeader', {
                count: selectedServices.length,
              })}
            </AppText>
          </View>
          <View
            style={[
              styles.pill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.primaryBorder,
                borderWidth: 1,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{ color: colors.primary, fontSize: 11 }}
            >
              {`${totalDuration}m • ${formatCurrency(totalAmount)}`}
            </AppText>
          </View>
        </View>

        {selectedServices.length > 0 ? (
          <View style={styles.wrapRow}>
            {selectedServices.map((srv) => (
              <Pressable
                key={srv.id}
                onPress={() => onToggleService(srv.id)}
                style={[
                  styles.selectedSrvChip,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{ color: colors.text, fontSize: 11 }}
                  numberOfLines={1}
                >
                  {srv.name}
                </AppText>
                <Ionicons
                  name="close-circle"
                  size={14}
                  color={colors.primary}
                />
              </Pressable>
            ))}
          </View>
        ) : (
          <AppText
            variant="caption"
            style={{ color: colors.warning, fontSize: 11 }}
          >
            {t('ui.multiSrv.minOneWarning')}
          </AppText>
        )}
      </View>

      {/* 2. Search Input & Category Filter Tabs for Fast Selection */}
      <View style={{ gap: 8 }}>
        <View style={styles.rowBetween}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectServiceLabel')}
          </AppText>
          <AppText variant="caption" style={{ fontSize: 10 }}>
            {t('ui.multiSrv.tapToToggleHint')}
          </AppText>
        </View>

        <View
          style={[
            styles.multiSrvSearchBox,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons
            name="search-outline"
            size={15}
            color={colors.textMuted}
          />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('ui.multiSrv.searchPlaceholder')}
            placeholderTextColor={colors.placeholder}
            style={[
              styles.flex,
              { color: colors.text, fontSize: 12, paddingVertical: 4 },
            ]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              style={{ padding: 2 }}
            >
              <Ionicons
                name="close-circle"
                size={16}
                color={colors.textMuted}
              />
            </Pressable>
          ) : null}
        </View>

        {/* Category Filter Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalPills}
        >
          <Pressable
            onPress={() => {
              haptics.selection();
              setFilterCatId('ALL');
            }}
            style={[
              styles.filterPill,
              {
                backgroundColor:
                  filterCatId === 'ALL' ? colors.primary : colors.surface,
                borderColor:
                  filterCatId === 'ALL' ? colors.primary : colors.border,
              },
            ]}
          >
            <AppText
              variant="label"
              style={{
                color:
                  filterCatId === 'ALL'
                    ? colors.onPrimary
                    : colors.textSecondary,
                fontSize: 11,
              }}
            >
              {t('ui.owner.catFilterAll', { count: services.length })}
            </AppText>
          </Pressable>

          {categories.map((cat) => {
            const active = filterCatId === cat.id;
            const catCount = services.filter(
              (s) => s.categoryId === cat.id,
            ).length;
            if (catCount === 0) return null;
            return (
              <Pressable
                key={cat.id}
                onPress={() => {
                  haptics.selection();
                  setFilterCatId(cat.id);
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
                    fontSize: 11,
                  }}
                >
                  {`${cat.name} (${catCount})`}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* 3. Multi-Select Service Cards List */}
      <View style={styles.subStack}>
        {filteredServices.length === 0 ? (
          <View
            style={[
              styles.emptyBox,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                padding: spacing.md,
              },
            ]}
          >
            <AppText variant="caption">{t('ui.multiSrv.noMatch')}</AppText>
          </View>
        ) : (
          filteredServices.map((srv) => {
            const active = selectedServiceIds.includes(srv.id);
            const cat = categories.find((c) => c.id === srv.categoryId);
            return (
              <Pressable
                key={srv.id}
                onPress={() => onToggleService(srv.id)}
                style={[
                  styles.sheetOptionCard,
                  {
                    backgroundColor: active
                      ? colors.primaryLight
                      : colors.inputBackground,
                    borderColor: active ? colors.primary : colors.border,
                    paddingVertical: spacing.sm + 2,
                  },
                ]}
              >
                <View style={[styles.rowGapSm, styles.flex]}>
                  <View
                    style={[
                      styles.checkboxSquare,
                      {
                        backgroundColor: active
                          ? colors.primary
                          : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    {active ? (
                      <Ionicons
                        name="checkmark"
                        size={13}
                        color={colors.onPrimary}
                      />
                    ) : null}
                  </View>
                  <ServiceThumbBox
                    tone={srv.tone}
                    label={srv.imgLabel}
                    size={36}
                  />
                  <View style={styles.flex}>
                    <AppText
                      variant="bodyBold"
                      style={{
                        fontSize: 12,
                        color: active ? colors.primary : colors.text,
                      }}
                      numberOfLines={1}
                    >
                      {srv.name}
                    </AppText>
                    <AppText variant="caption" style={{ fontSize: 10 }}>
                      {`${cat ? `${cat.name} • ` : ''}${srv.duration}m`}
                    </AppText>
                  </View>
                </View>

                <AppText
                  variant="bodyBold"
                  style={{
                    color: active ? colors.primary : colors.success,
                    fontSize: 12,
                  }}
                >
                  {formatCurrency(srv.price)}
                </AppText>
              </Pressable>
            );
          })
        )}
      </View>
    </View>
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
  floorStatusCard: {
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  floorStatusMetric: {
    flex: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 3,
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextCustomerStack: {
    width: '100%',
    gap: spacing.sm,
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
  profileManageGrid: {
    gap: spacing.sm,
  },
  profileManageCard: {
    minHeight: 68,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  profileFormStack: {
    gap: spacing.sm,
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
  compensationBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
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
  filteredRevenueCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  filteredRevenueRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
  },
  dateRangeBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  selectedPeriodBanner: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  presetGrid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  presetDateCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.md,
    borderWidth: 1.5,
    padding: spacing.sm + 2,
    gap: 2,
  },
  calendarCardBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  calendarWeekHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 6,
  },
  calendarDayCell: {
    width: '14.28%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarDayBtn: {
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    gap: 2,
  },
  calendarBookingDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  upcomingCardBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm + 4,
    gap: 6,
  },
  multiSrvSummaryCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  selectedSrvChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    maxWidth: '100%',
  },
  multiSrvSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  approvalBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 4,
  },
  approvalActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  approvalRejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  locationPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
