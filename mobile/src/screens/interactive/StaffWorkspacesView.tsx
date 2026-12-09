import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { isPercentagePay } from '../../features/salon/payroll';
import { ANY_WALK_IN_BARBER, canDeclineRequest, canManageBranch, canTakeBookings, canTakeWalkInServices, coversBooking, findWalkInCustomer, getBranchBookingRequests, getManagedBranchIds, getStaffWorkspaceBranch, getStaffWorkspaceMember, hasCurrentStaffBookings, isOwnedBranch, isWaitingGeneralWalkIn } from '../../features/salon/staffScheduling';
import { useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { getSalonStatus, isSameSalon } from '../../features/salon/onboarding';
import { useStaffHistoryName } from '../../features/salon/useStaffHistoryName';
import { StaffIdentity, WorkspacePage } from './OwnerBarberDetailModal';
import {
  Linking,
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
import { ModalToastViewport } from '../../ui/Toast';
import { AppText } from '../../components/AppText';
import { SUPPORTED_LANGUAGES, useT, type Language } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import {
  detectIdentifierKind,
  findMatchingRegisteredUser,
  normalizeDigits,
  useMockAppStore,
  type AudienceType,
  type CommissionType,
  type DateFilterKey,
  type FixedCategoryId,
  type GalleryItem,
  type MasterService,
  type PaymentMethod,
  type SalonBooking,
  type SalonBranch,
  type ServiceCategory,
  type StaffMember,
  type StaffMemberRole,
} from '../../store/mockAppStore';
import { useSettingsStore, type ThemePreference } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  Avatar,
  Button,
  BottomSheet,
  Card,
  IconButton,
  Input,
  LocationMapPicker,
  SALON_COVERS,
  SegmentedControl,
  ServiceIconTile,
  SkeletonCard,
  StatusDotLabel,
  getShadow,
  haptics,
  radius,
  spacing,
  useToast,
} from '../../ui';
import { ChairDeskSkeleton, DashboardSkeleton } from '../../ui/InteractiveSkeletons';
import { ShimmerOverlay } from '../../ui/motion';
import {
  evaluateStaffRequestImpact,
  formatMinutesToTimeSlot,
  generateDaySlotMinutes,
  getLocalTodayIso,
  orderStaffByBookingLoad,
  checkBarberIntervalFit,
} from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { getDialablePhone, normalizeSlMobile } from '../../utils/phone';
import { branchOpenNow, formatBranchHours, getBranchBookingWindows, getEditableBranchHours, isValidBranchHours, type BranchHoursDay } from '../../utils/branchHours';
import { parseCashAmount } from '../../features/salon/pettyCash';
import { useMinuteClock } from '../../hooks/useMinuteClock';
import { BranchPhotoPicker } from './BranchPhotoPicker';
import { FloorBookingRequestAlert } from './FloorBookingRequestAlert';
import { BranchHoursEditor } from './BranchHoursEditor';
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
import { OwnerDashboardCards } from './OwnerDashboardCards';

interface BranchPickerConfig {
  visible: boolean;
  title: string;
  includeAll: boolean;
  includeUnassign: boolean;
  selectedId: string | null;
  allowedBranchIds?: string[];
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

function isValidPay(type: CommissionType, value: string) {
  const amount = Number(value);
  return Boolean(value.trim()) && Number.isFinite(amount) && amount >= 0 && (!isPercentagePay(type) || amount <= 100);
}

const PAY_TYPES = {
  DAILY: { AMOUNT: 'DAILY', PERCENTAGE: 'PERCENT' },
  SERVICE: { AMOUNT: 'FIXED', PERCENTAGE: 'PER_SERVICE_PERCENT' },
} as const;

const PAY_RULE_LABELS = {
  DAILY: 'ui.payroll.dailyRule',
  FIXED: 'ui.owner.fixedRule',
  PERCENT: 'ui.owner.percentageRule',
  PER_SERVICE_PERCENT: 'ui.payroll.servicePercentageRule',
} as const satisfies Record<CommissionType, TranslationKey>;

function StaffBonusToggle({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  const t = useT();
  const { colors } = useTheme();
  return (
    <View style={[styles.switchBox, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
      <View style={styles.flex}>
        <AppText variant="bodyBold">{t('ui.payroll.staffBonusEnabled')}</AppText>
        <AppText variant="caption">{t('ui.payroll.staffBonusTierHint')}</AppText>
      </View>
      <Switch accessibilityLabel={t('ui.payroll.staffBonusEnabled')} value={value} onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.primary }} />
    </View>
  );
}

function StaffServicesField({ services, selected, onChange, optional = false }: {
  services: MasterService[];
  selected: string[];
  onChange: (ids: string[]) => void;
  optional?: boolean;
}) {
  const t = useT();
  const { colors } = useTheme();
  const allSelected = services.length > 0 && services.every((service) => selected.includes(service.id));
  return (
    <View style={styles.compensationField}>
      <AppText variant="bodyBold">{t(optional ? 'ui.team.optionalServices' : 'ui.payroll.staffServices')}</AppText>
      {services.length > 0 && <View style={styles.wrapRow}>
        <Button size="sm" fullWidth={false} style={styles.serviceSelectionButton} variant="subtle" disabled={allSelected}
          leftIcon="checkmark-done-outline" label={t('ui.payroll.selectAllServices')}
          onPress={() => onChange(services.map((service) => service.id))} />
        <Button size="sm" fullWidth={false} style={styles.serviceSelectionButton} variant="secondary" disabled={!selected.length}
          leftIcon="close-outline" label={t('ui.payroll.clearAllServices')} onPress={() => onChange([])} />
      </View>}
      {services.map((service) => {
        const checked = selected.includes(service.id);
        return (
          <Pressable key={service.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
            style={[styles.sheetOptionCard, { backgroundColor: checked ? colors.primaryLight : colors.surface, borderColor: colors.border }]}
            onPress={() => onChange(checked ? selected.filter((id) => id !== service.id) : [...selected, service.id])}>
            <AppText variant="bodyBold" style={styles.flex}>{service.name}</AppText>
            <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={colors.primary} />
          </Pressable>
        );
      })}
    </View>
  );
}

function ManagerBranchesField({ branches, selected, onChange }: {
  branches: SalonBranch[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  return (
    <View style={styles.compensationField}>
      <AppText variant="bodyBold">{t('ui.manager.assignedBranches')}</AppText>
      {branches.map((branch) => {
        const checked = selected.includes(branch.id);
        return (
          <Pressable key={branch.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
            onPress={() => onChange(checked ? selected.filter((id) => id !== branch.id) : [...selected, branch.id])}
            style={[styles.sheetOptionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <AppText variant="bodyBold" style={styles.flex}>{branch.name}</AppText>
            <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={colors.primary} />
          </Pressable>
        );
      })}
    </View>
  );
}

function PayRateFields({ type, value, onType, onValue }: {
  type: CommissionType;
  value: string;
  onType: (type: CommissionType) => void;
  onValue: (value: string) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const period = type === 'DAILY' || type === 'PERCENT' ? 'DAILY' : 'SERVICE';
  const percentage = isPercentagePay(type);
  const method = percentage ? 'PERCENTAGE' : 'AMOUNT';
  const unit = (
    <AppText variant="label" tone="secondary">
      {t(percentage ? 'common.percentSymbol' : 'common.currencySymbol')}
    </AppText>
  );
  return (
    <View style={[styles.compensationBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
      <AppText variant="bodyBold">{t('ui.owner.paymentSetup')}</AppText>
      <View style={styles.compensationField}>
        <AppText variant="label" tone="secondary">{t('ui.payroll.payPeriod')}</AppText>
        <SegmentedControl
          options={[
            { key: 'DAILY', label: t('ui.payroll.daily') },
            { key: 'SERVICE', label: t('ui.payroll.perService') },
          ]}
          value={period}
          onChange={(nextPeriod) => onType(PAY_TYPES[nextPeriod][method])}
        />
      </View>
      <View style={styles.compensationField}>
        <AppText variant="label" tone="secondary">{t('ui.payroll.payRateType')}</AppText>
        <SegmentedControl
          options={[
            { key: 'AMOUNT', label: t('ui.owner.fixedAmount') },
            { key: 'PERCENTAGE', label: t('ui.owner.percentage') },
          ]}
          value={method}
          onChange={(nextMethod) => {
            onType(PAY_TYPES[period][nextMethod]);
            onValue('');
          }}
        />
      </View>
      <Input
        value={value}
        onChangeText={onValue}
        keyboardType="decimal-pad"
        accessibilityLabel={t(percentage ? 'ui.owner.percentage' : 'ui.owner.fixedAmount')}
        leftIcon={percentage ? undefined : unit}
        rightIcon={percentage ? unit : undefined}
        helperText={percentage ? t(period === 'DAILY' ? 'ui.payroll.dailyPercentageHint' : 'ui.payroll.servicePercentageHint') : undefined}
      />
    </View>
  );
}

export function StaffWorkspacesView({ page, requestBranchId, detailStaffId }: {
  page?: 'services' | 'requests' | 'branches' | 'staff';
  requestBranchId?: string;
  detailStaffId?: string;
} = {}) {
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  const now = useMinuteClock();
  const isFocused = useIsFocused();
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();

  const role = useMockAppStore((s) => s.role);
  const isLoading = useMockAppStore((s) => s.isLoading);
  const triggerSkeleton = useMockAppStore((s) => s.triggerSkeleton);

  const homeTab = useMockAppStore((s) => s.ownerTab);
  const ownerTab = page === 'services' ? 'catalog' : page === 'branches' ? 'branches' : page ? null : homeTab;
  const switchOwnerTab = useMockAppStore((s) => s.switchOwnerTab);
  const ownerCatalogSub = page === 'services' ? 'CATALOG' : 'TEAM';
  const ownerDashBranchId = useMockAppStore((s) => s.ownerDashBranchId);
  const setOwnerDashBranch = useMockAppStore((s) => s.setOwnerDashBranch);
  const ownerDashDateKey = useMockAppStore((s) => s.ownerDashDateKey);
  const setOwnerDashDate = useMockAppStore((s) => s.setOwnerDashDate);
  const ownerDeskBranchId = useMockAppStore((s) => s.ownerDeskBranchId);
  const setOwnerDeskBranch = useMockAppStore((s) => s.setOwnerDeskBranch);

  const workspaceMember = useMockAppStore(getStaffWorkspaceMember);
  const staffBranch = useMockAppStore(getStaffWorkspaceBranch);
  const selectManagerBranch = useMockAppStore((state) => state.selectManagerBranch);

  const categories = useMockAppStore((s) => s.categories);
  const allServices = useMockAppStore((s) => s.masterServices);
  const staff = useMockAppStore((s) => s.staff);
  const staffHistoryName = useStaffHistoryName();
  const branches = useMockAppStore((s) => s.branches);
  const bookings = useMockAppStore((s) => s.bookings);
  const recentActivities = useMockAppStore((s) => s.recentActivities);

  const openOwnerBranchDetail = useMockAppStore((s) => s.openOwnerBranchDetail);
  const setBranchOpenStatus = useMockAppStore((s) => s.setBranchOpenStatus);
  const toggleBranchService = useMockAppStore((s) => s.toggleBranchService);
  const toggleBranchBarber = useMockAppStore((s) => s.toggleBranchBarber);
  const createBranch = useMockAppStore((s) => s.createBranch);
  const addMasterService = useMockAppStore((s) => s.addMasterService);
  const updateMasterService = useMockAppStore((s) => s.updateMasterService);
  const removeMasterService = useMockAppStore((s) => s.removeMasterService);
  const registeredUsers = useMockAppStore((s) => s.registeredUsers);
  const addStaffMemberByIdentifier = useMockAppStore((s) => s.addStaffMemberByIdentifier);
  const updateStaffMember = useMockAppStore((s) => s.updateStaffMember);
  const removeStaffMember = useMockAppStore((s) => s.removeStaffMember);
  const resendStaffInvite = useMockAppStore((s) => s.resendStaffInvite);
  const simulateAcceptInvite = useMockAppStore((s) => s.simulateAcceptInvite);
  const seatBooking = useMockAppStore((s) => s.seatBooking);
  const seatNextWalkIn = useMockAppStore((s) => s.seatNextWalkIn);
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
  const serviceOwner = role === 'owner' ? currentUser.id : staffBranch?.ownerId ?? workspaceMember?.ownerId;
  const masterServices = allServices.filter((service) => service.ownerId === serviceOwner && !service.archived);
  const bonusTiers = useOwnerBonusTiers(currentUser.id);
  const teamMembers = staff.filter((member) => !member.ownerId || member.ownerId === currentUser.id);
  const detailMember = role === 'owner' ? teamMembers.find((member) => member.id === detailStaffId) : undefined;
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
  const [barberBranchPickerOpen, setBarberBranchPickerOpen] = useState(false);

  const ensureOwnerStaff = useMockAppStore((state) => state.ensureOwnerStaff);
  const setStaffServices = useMockAppStore((state) => state.setStaffServices);
  const [staffServicesId, setStaffServicesId] = useState<string | null>(null);
  const [draftServices, setDraftServices] = useState<string[]>([]);
  const [expandedChairs, setExpandedChairs] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (role === 'owner' && ownerTab === 'catalog' && !page) ensureOwnerStaff();
  }, [role, ownerTab, page, ensureOwnerStaff]);

  const allOwnedBranches = branches.filter((branch) => isOwnedBranch(branch, currentUser.id));
  const ownedBranches = allOwnedBranches.filter((branch) => !branch.archived);
  const ownedBranchIds = new Set(allOwnedBranches.map((branch) => branch.id));
  const salons = allOwnedBranches.filter((branch, index) =>
    allOwnedBranches.findIndex((other) => isSameSalon(branch, other)) === index);
  const ownerActivities = recentActivities.filter((activity) => activity.ownerId === currentUser.id ||
    (activity.branchId !== undefined && ownedBranchIds.has(activity.branchId))).slice(0, 4);
  const onlyBranchId = ownedBranches.length === 1 ? ownedBranches[0]?.id : undefined;
  const [openedSingleBranch, setOpenedSingleBranch] = useState<string | undefined>();
  useEffect(() => {
    if (!page && isFocused && role === 'owner' && ownerTab === 'dashboard' && onlyBranchId && openedSingleBranch !== onlyBranchId) {
      setOpenedSingleBranch(onlyBranchId);
      navigation.push('BranchAnalytics', { branchId: onlyBranchId });
    }
    if (ownerTab !== 'dashboard' || !onlyBranchId) setOpenedSingleBranch(undefined);
  }, [page, isFocused, role, ownerTab, onlyBranchId, openedSingleBranch, navigation]);

  // Add Staff Sheet state (Identifier lookup: Phone, Email, or Username)
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [stIdentifier, setStIdentifier] = useState('');
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState<StaffMemberRole>('BARBER');
  const [stSpecialty, setStSpecialty] = useState('');
  const [stHasPhone, setStHasPhone] = useState(true);
  const [stCommissionType, setStCommissionType] = useState<CommissionType>('DAILY');
  const [stCommissionValue, setStCommissionValue] = useState('');
  const [stBonusEnabled, setStBonusEnabled] = useState(false);
  const [stServices, setStServices] = useState<string[]>([]);
  const [stBranchId, setStBranchId] = useState<string | null>(null);
  const [stManagerBranches, setStManagerBranches] = useState<string[]>([]);

  const matchedStaffUser = findMatchingRegisteredUser(registeredUsers, stIdentifier);
  const stIdKind = detectIdentifierKind(stIdentifier);

  // Create Branch Sheet state (with exact map location!)
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [nbName, setNbName] = useState('');
  const [nbSalonId, setNbSalonId] = useState<string>();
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
  const [editStBonusEnabled, setEditStBonusEnabled] = useState(false);
  const [editStServices, setEditStServices] = useState<string[]>();

  // Edit Queue / Walk-In Booking Sheet state (supports multiple services)
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [editBkName, setEditBkName] = useState('');
  const [editBkBarberId, setEditBkBarberId] = useState('');
  const [editBkServiceIds, setEditBkServiceIds] = useState<string[]>(['srv-1']);
  const [editBkTimeSlot, setEditBkTimeSlot] = useState('');

  const todayIso = getLocalTodayIso();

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

  const requestWindows = (branchId: string) => {
    const branch = branches.find((item) => item.id === branchId);
    return branch ? getBranchBookingWindows({ ...branch, onlineBookingsPaused: false }, now) : [];
  };
  const openSuggestTimeSheet = (req: SalonBooking, targetBarberId: string) => {
    haptics.light();
    const impact = evaluateStaffRequestImpact({
      request: req,
      targetBarberId,
      bookings,
      now,
      windows: requestWindows(req.branchId),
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
    setEditStBonusEnabled(st.bonusEnabled ?? (st.bonusRate === undefined ? st.commissionType === 'DAILY' : st.bonusRate > 0));
    setEditStServices(st.assignedServiceIds);
  };

  const openEditBookingSheet = (bookingId: string) => {
    const bk = bookings.find((b) => b.id === bookingId);
    if (!bk) return;
    haptics.light();
    const matchedIds = bk.serviceIds ?? masterServices
      .filter((service) => bk.serviceNames.includes(service.name))
      .map((service) => service.id);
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
  const [wiBranchId, setWiBranchId] = useState('');
  const [wiBarberId, setWiBarberId] = useState('');
  const [wiServiceIds, setWiServiceIds] = useState<string[]>([]);
  const [wiCustName, setWiCustName] = useState('');
  const [wiCustPhone, setWiCustPhone] = useState('');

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

  const openWalkInSheet = () => {
    const branchId = role === 'owner' ? deskBranch?.id : staffBranch?.id;
    const br = branches.find((b) => b.id === branchId);
    if (!br) return;
    const barbers = staff.filter((member) => member.assignedBranchId === br.id &&
      (role !== 'barber' || member.id === workspaceMember?.id));
    const firstService = masterServices.find((service) => br.assignedServiceIds.includes(service.id) &&
      barbers.some((member) => canTakeWalkInServices(member, [service.id])));

    haptics.light();
    setWiBranchId(br.id);
    setWiBarberId(role === 'barber' ? workspaceMember?.id ?? '' : ANY_WALK_IN_BARBER);
    setWiServiceIds(firstService ? [firstService.id] : []);
    setWiCustName('');
    setWiCustPhone('');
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
  const dashBranchObj = ownedBranches.find((branch) => branch.id === ownerDashBranchId);
  const dashBranchLabel = dashBranchObj
    ? dashBranchObj.name.replace('Velvet Blade — ', '')
    : t('ui.owner.allBranches');
  const dashDateMeta = getDateFilterMeta(ownerDashDateKey, t);
  const dashDateLabel = dashDateMeta.titleLabel;

  const matchingBookings = bookings.filter((b) => {
    const matchBranch = ownedBranchIds.has(b.branchId) && (!dashBranchObj || b.branchId === dashBranchObj.id);
    const matchDate = bookingMatchesDateFilter(b, ownerDashDateKey, t);
    return matchBranch && matchDate && b.status !== 'CANCELLED';
  });

  // Yesterday summary for the selected branch filter
  const yesterdayCompleted = bookings.filter((b) => {
    const matchBranch = ownedBranchIds.has(b.branchId) && (!dashBranchObj || b.branchId === dashBranchObj.id);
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
      canTakeBookings(s) && s.assignedBranchId !== null && ownedBranchIds.has(s.assignedBranchId) &&
      (!dashBranchObj || s.assignedBranchId === dashBranchObj.id),
  ).length;

  const renderRequests = (branchId: string) => {
    const branchBarbers = staff.filter((member) => canTakeBookings(member) && member.assignedBranchId === branchId &&
      (role !== 'barber' || member.id === workspaceMember?.id));
    const branchPendingRequests = getBranchBookingRequests(bookings, branchId, todayIso, role, workspaceMember);
    return branchPendingRequests.length > 0 ? (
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
              const candidates = branchBarbers.filter((member) => coversBooking(member, req, masterServices));
              const preferred = role === 'barber' ? workspaceMember?.id :
                requestBarberOverrides[req.id] ?? (req.requestedBarberId === 'ANY' ? 'ANY' : req.barberId);
              const ranked = orderStaffByBookingLoad(candidates, bookings, todayIso, req.id).map((member) => ({
                member,
                impact: evaluateStaffRequestImpact({ request: req, targetBarberId: member.id, bookings, now, windows: requestWindows(req.branchId) }),
              }));
              const choice = preferred === 'ANY'
                ? ranked.find((item) => item.impact.state === 'FREE') ?? ranked.find((item) => item.impact.state === 'TIGHT_GAP')
                : ranked.find((item) => item.member.id === preferred);
              const chosenBarber = choice?.member;
              const chosenBarberId = chosenBarber?.id ?? '';
              const impact = choice?.impact ?? { state: 'CONFLICT' as const };
              const isSuggested = req.status === 'SUGGESTED';

              return (
                <Card
                  key={req.id}
                  style={[styles.subStack, {
                    borderColor: isSuggested ? colors.infoBorder : impact.state === 'CONFLICT' ? colors.dangerBorder : colors.border,
                  }]}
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
                  {!isSuggested && role !== 'barber' && candidates.length > 0 ? (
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
                        {[{ id: 'ANY', name: t('ui.booking.anyBarber') }, ...candidates].map((bar) => {
                          const active = preferred === bar.id;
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
                        {!chosenBarber ? t('ui.payroll.requestUnavailable') : t('ui.approval.conflictStaffWarn', {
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
                        disabled={impact.state === 'CONFLICT'}
                        onPress={() => {
                          if (!chosenBarberId) return;
                          const res = approveBookingRequest(
                            req.id,
                            chosenBarberId,
                          );
                          if (!res.ok) {
                            showToast({ title: t('ui.payroll.requestUnavailable'), tone: 'warning' });
                            return;
                          }
                          haptics.success();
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
                          { backgroundColor: colors.primary, opacity: impact.state === 'CONFLICT' ? 0.45 : 1 },
                        ]}
                      >
                        <Ionicons
                          name="checkmark"
                          size={14}
                          color={colors.onPrimary}
                        />
                        <AppText
                          variant="label"
                          style={[styles.approvalLabel, { color: colors.onPrimary }]}
                        >
                          {t(role === 'barber' ? 'ui.approval.acceptForMe' : 'ui.approval.acceptBtn')}
                        </AppText>
                      </Pressable>

                      <Pressable
                        disabled={!candidates.length}
                        onPress={() => openSuggestTimeSheet(req, chosenBarberId || candidates[0]!.id)}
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
                          style={[styles.approvalLabel, { color: colors.primary }]}
                        >
                          {t('ui.approval.suggestBtn')}
                        </AppText>
                      </Pressable>

                      {canDeclineRequest(req, role, workspaceMember) && <Pressable
                        onPress={() => {
                          if (!rejectBookingRequest(req.id)) {
                            showToast({ title: t('ui.audit.bookingChanged'), tone: 'warning' });
                            return;
                          }
                          haptics.medium();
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
                          style={[styles.approvalLabel, { color: colors.danger }]}
                        >
                          {t('ui.approval.rejectBtn')}
                        </AppText>
                      </Pressable>}
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        ) : <AppText variant="caption">{t('ui.payroll.requestsEmpty')}</AppText>;
  };

  const renderRemoveQueueBookingButton = (booking: SalonBooking) => booking.status === 'APPROVED' && role !== 'barber' && (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('ui.delete.sheetTitle')}
      onPress={() => requestDeleteConfirm({
        entityTypeLabel: t('ui.delete.typeBooking'),
        itemName: booking.customerName,
        itemDetails: `${booking.timeSlot} • ${booking.serviceNames.join(' + ')} • ${formatCurrency(booking.amount)}`,
        warningText: t('ui.delete.warningBooking'),
        onConfirm: () => {
          if (!removeQueueBooking(booking.id)) {
            showToast({ title: t('ui.audit.bookingChanged'), tone: 'warning' });
            return;
          }
          showToast({ title: t('ui.toast.removedBooking', { name: booking.customerName }), tone: 'info' });
        },
      })}
      style={[styles.iconActionBtn, { backgroundColor: colors.dangerLight, borderColor: colors.dangerBorder }]}
    >
      <Ionicons name="trash-outline" size={14} color={colors.danger} />
    </Pressable>
  );

  const renderBranchChairCards = (branchId: string) => {
    const ownChairOnly = role === 'barber';
    const branchBarbers = staff.filter(
      (s) => canTakeBookings(s) && s.assignedBranchId === branchId &&
        (!ownChairOnly || s.id === workspaceMember?.id),
    ).sort((first, second) => Number(first.hasSmartphone) - Number(second.hasSmartphone));
    const branchBookings = bookings.filter((booking) =>
      booking.branchId === branchId && getBookingIsoDate(booking) === todayIso,
    );
    const generalQueue = branchBookings.filter((booking) => isWaitingGeneralWalkIn(booking) &&
      (!ownChairOnly || (workspaceMember && coversBooking(workspaceMember, booking, masterServices))));
    if (branchBarbers.length === 0 && generalQueue.length === 0) {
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

    const branchFlaggedNoShows = branchBookings.filter((booking) =>
      booking.status === 'APPROVED' && booking.noShowFlagged &&
      (!ownChairOnly || booking.barberId === workspaceMember?.id),
    );

    return (
      <View style={styles.subStack}>
        {/* End-of-Day Pending No-Show Banner (if any bookings in this branch are flagged today) */}
        {branchFlaggedNoShows.length > 0 ? (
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

        {generalQueue.length > 0 && (
          <Card padding="md" style={styles.subStack}>
            <AppText variant="bodyBold">{t('floor.generalQueue')}</AppText>
            {generalQueue.map((booking) => (
              <View key={booking.id} style={styles.rowBetween}>
                <View style={styles.flex}>
                  <AppText variant="label">{booking.customerName}</AppText>
                  <AppText variant="caption" tone="secondary">{booking.serviceNames.join(' + ')}</AppText>
                  {!booking.customerPhone && <AppText variant="caption" tone="muted">{t('ui.owner.noPhoneShort')}</AppText>}
                </View>
                {!ownChairOnly && <View style={styles.rowGapSm}>
                  <IconButton icon="pencil-outline" size="sm" accessibilityLabel={t('ui.sheet.editBookingTitle')}
                    onPress={() => openEditBookingSheet(booking.id)} />
                  {renderRemoveQueueBookingButton(booking)}
                </View>}
              </View>
            ))}
          </Card>
        )}

        {branchBarbers.map((barber) => {
          const inChair = bookings.find((b) =>
            b.branchId === branchId && b.barberId === barber.id && b.status === 'IN_CHAIR',
          );
          const upcoming = branchBookings
            .filter((b) => b.barberId === barber.id && b.status === 'APPROVED')
            .sort((a, b) => parseSlotToMins(a.timeSlot) - parseSlotToMins(b.timeSlot));
          const canStartNextWalkIn = !inChair && generalQueue.some((booking) =>
            !booking.noShowFlagged && coversBooking(barber, booking, masterServices));
          const chairKey = `${branchId}:${barber.id}`;
          const isExpanded = expandedChairs[chairKey] ?? ownChairOnly;

          return (
            <View
              key={barber.id}
              style={[
                styles.chairCard,
                {
                  backgroundColor: colors.card,
                  experimental_backgroundImage: gradients.card,
                  borderColor: inChair ? colors.primaryBorder : colors.border,
                },
                getShadow(colors, 'sm'),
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
                    <AppText variant="bodyBold" tone="primary">
                      {barber.name.charAt(0)}
                    </AppText>
                  </View>
                  <AppText variant="bodyBold" style={styles.flex}>{barber.name}</AppText>
                </View>
                <View
                  style={[
                    styles.tinyTag,
                    { backgroundColor: barber.hasSmartphone ? colors.infoLight : colors.warningLight },
                  ]}
                >
                  <AppText
                    variant="label"
                    tone={barber.hasSmartphone ? 'info' : 'warning'}
                    style={styles.chairAppLabel}
                  >
                    {t(barber.hasSmartphone ? 'ui.owner.appShort' : 'ui.owner.noPhoneDesk')}
                  </AppText>
                </View>
              </View>

              {role === 'manager' && barber.role === 'BARBER' && <Button variant="subtle"
                label={t('ui.payroll.salary')} size="sm" fullWidth={false} leftIcon="wallet-outline"
                onPress={() => navigation.push('StaffHistory', { staffId: barber.id, branchId })} />}
              {inChair ? (
                <View
                  style={[
                    styles.inChairBox,
                    {
                      backgroundColor: colors.primaryLight,
                      borderColor: colors.primaryBorder,
                    },
                  ]}
                >
                  <View style={[styles.rowBetween, styles.servingHeader]}>
                    <View style={[styles.rowGapSm, styles.flex]}>
                      <Ionicons name="time-outline" size={16} color={colors.primary} accessible={false} />
                      <AppText variant="label" tone="default" style={styles.flex}>
                        {t('ui.desk.servingNow', { slot: inChair.timeSlot })}
                      </AppText>
                    </View>
                    <AppText variant="bodyBold" style={styles.chairAmount}>
                      {formatCurrency(inChair.amount)}
                    </AppText>
                  </View>
                  <View style={styles.servingDetails}>
                    <View>
                      <View style={styles.rowGapSm}>
                        <AppText variant="bodyBold" style={styles.chairName}>
                          {inChair.customerName}
                        </AppText>
                        {inChair.isWalkIn ? (
                          <View
                            style={[
                              styles.tinyTag,
                              { backgroundColor: colors.surfaceMuted },
                            ]}
                          >
                            <AppText variant="label" style={{ fontSize: 9 }}>
                              {t(inChair.customerPhone ? 'ui.desk.walkInTag' : 'ui.desk.walkInNoPhone')}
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
                        accessibilityRole="button"
                        onPress={() => openEditBookingSheet(inChair.id)}
                        style={[
                          styles.chairAction,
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
                          style={[styles.chairActionLabel, { color: colors.text }]}
                        >
                          {t('ui.desk.editServicesBtn')}
                        </AppText>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openCompleteWorkSheet(inChair.id)}
                        style={({ pressed }) => [
                          styles.chairAction,
                          { backgroundColor: colors.primary, borderTopColor: colors.highlightBorder, borderTopWidth: 1, opacity: pressed ? 0.85 : 1, experimental_backgroundImage: gradients.brand },
                        ]}
                      >
                        <AppText variant="label" style={[styles.chairActionLabel, { color: colors.onPrimary }]}>
                          {t('ui.desk.completeWork')}
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                  <ShimmerOverlay gradient={gradients.servingSheen} enabled={isFocused} duration={1900} pause={2400} />
                </View>
            ) : (
              <View style={[styles.chairReady, { backgroundColor: colors.successLight }]}>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.success} accessible={false} />
                <AppText variant="label" tone="secondary" style={styles.chairReadyLabel}>{t('ui.desk.chairOpen')}</AppText>
              </View>
            )}

              {canStartNextWalkIn && (
                <Button
                  size="sm"
                  leftIcon="play-outline"
                  label={t('ui.desk.startNext')}
                  onPress={() => {
                    const name = seatNextWalkIn(barber.id);
                    if (name) showToast({ title: t('ui.toast.startedServiceFor', { name }), tone: 'success' });
                  }}
                />
              )}

              {upcoming.length > 0 ? (
                <View style={styles.subStack}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isExpanded }}
                    style={({ pressed }) => [
                      styles.upcomingToggle,
                      { backgroundColor: pressed || isExpanded ? colors.primaryLight : colors.surface, borderColor: isExpanded ? colors.primaryBorder : colors.border },
                    ]}
                    onPress={() => {
                      haptics.selection();
                      setExpandedChairs((items) => ({ ...items, [chairKey]: !isExpanded }));
                    }}
                  >
                    <View style={[styles.rowGapSm, styles.flex]}>
                      <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                      <AppText variant="label" tone="secondary" style={styles.flex}>
                        {t(ownChairOnly ? 'ui.barber.myBookingsToday' : 'ui.desk.upcomingCount', { count: upcoming.length })}
                      </AppText>
                    </View>
                    <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
                  </Pressable>
                  {isExpanded && upcoming.map((u, index) => (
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
                          {u.isWalkIn && (
                            <AppText variant="label" tone="warning" style={styles.chairAppLabel}>
                              {t(u.customerPhone ? 'ui.desk.walkInTag' : 'ui.desk.walkInNoPhone')}
                            </AppText>
                          )}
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
                          {!inChair && (
                            <Pressable
                              onPress={() => {
                                haptics.medium();
                                const name = seatBooking(u.id);
                                if (name) showToast({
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
                                {t(index === 0 && !canStartNextWalkIn ? 'ui.desk.startNext' : 'ui.desk.startService')}
                              </AppText>
                            </Pressable>
                          )}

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
                          {!ownChairOnly && renderRemoveQueueBookingButton(u)}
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
  const wiBranch = branches.find((b) => b.id === wiBranchId);
  const wiBarbers = staff.filter(
    (s) => canTakeBookings(s) && s.assignedBranchId === wiBranch?.id,
  ).sort((first, second) => Number(first.hasSmartphone) - Number(second.hasSmartphone));
  const wiEligibleBarbers = wiBarberId === ANY_WALK_IN_BARBER
    ? wiBarbers
    : wiBarbers.filter((member) => member.id === wiBarberId);
  const wiServices = masterServices.filter((s) =>
    wiBranch?.assignedServiceIds.includes(s.id) &&
    wiEligibleBarbers.some((member) => canTakeWalkInServices(member, [s.id])),
  );
  const wiPhone = normalizeSlMobile(wiCustPhone);
  const wiAccount = findWalkInCustomer(registeredUsers, wiPhone);
  const wiRegisteredName = wiAccount?.isRegistered ? wiAccount.name : '';

  const managerBranches = getManagedBranchIds(workspaceMember);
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
  const editTargetBarber = staff.find((s) => s.id === editBkBarberId);
  const editAllowedServices = editTargetBarber?.assignedServiceIds;
  const editBranch = branches.find((branch) => branch.id === editingBooking?.branchId);
  const editServiceOptions = masterServices.filter((service) =>
    (!editAllowedServices || editAllowedServices.includes(service.id)) &&
    (!editingBooking || !isWaitingGeneralWalkIn(editingBooking) || editBranch?.assignedServiceIds.includes(service.id)));
  const currentSlotEval = editingBooking && editingBooking.joinedAt === undefined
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
    ownedBranches.find((branch) => branch.id === ownerDeskBranchId) ?? ownedBranches[0];

  const deskPending = bookings.filter((booking) => booking.branchId === deskBranch?.id &&
    booking.status === 'PENDING' && getBookingIsoDate(booking) === todayIso).length;

  const renderBonusOptions = (enabled: boolean, onChange: (value: boolean) => void) => (
    <View style={styles.compensationField}>
      <StaffBonusToggle value={enabled} onChange={onChange} />
      {!bonusTiers.length && <Button label={t('ui.team.setupBonusRates')} variant="subtle" size="sm"
        leftIcon="sparkles-outline" rightIcon="chevron-forward" onPress={() => navigation.push('BonusSettings')} />}
    </View>
  );

  const renderStaffCard = (member: StaffMember, detailed = false) => {
    const isOwner = member.userId === currentUser.id && currentUser.accountRole === 'OWNER';
    const workingBranch = branches.find((branch) => branch.id === member.assignedBranchId);
    const manager = member.role === 'MANAGER';
    const managed = manager ? branches.filter((branch) => getManagedBranchIds(member).includes(branch.id)) : [];
    const serviceIds = member.assignedServiceIds ?? (canTakeBookings(member) ? workingBranch?.assignedServiceIds : undefined) ?? [];
    const roleLabel = t(isOwner ? 'ui.role.ownerShort' : member.role === 'MANAGER' ? 'ui.role.manager'
      : member.role === 'RECEPTIONIST' ? 'ui.role.receptionist' : 'ui.role.barber');
    const registration = member.inviteStatus === 'PENDING'
      ? { label: t('ui.owner.invitePending'), tone: 'warning' } as const
      : member.inviteStatus === 'NO_PHONE'
        ? { label: t('ui.owner.noPhoneDesk'), tone: 'muted' } as const
        : { label: t('ui.owner.appActive'), tone: 'success' } as const;
    const actions = [
      {
        icon: 'cut-outline', label: t('ui.payroll.servicesCount', { count: serviceIds.length }),
        onPress: () => {
          setDraftServices(serviceIds);
          setStaffServicesId(member.id);
        },
      },
      { icon: 'receipt-outline', label: t('ui.payroll.salary'), onPress: () => navigation.push('StaffHistory', { staffId: member.id }) },
      { icon: 'storefront-outline', label: t('ui.owner.assignBranch'), onPress: () => navigation.push('StaffBranches', { staffId: member.id }) },
    ] as const;
    const info = <>
      <View style={styles.teamIdentity}>
        <StaffIdentity member={isOwner ? { ...member, name: currentUser.name } : member} owner={isOwner} roleLabel={roleLabel} />
        <StatusDotLabel {...registration} size="xs" />
      </View>
      <View style={styles.rowGapSm}>
        <Ionicons name="location-outline" size={16} color={colors.textSecondary} />
        <AppText variant="caption" style={styles.flex} numberOfLines={2}>
          {manager && managed.length > 1
            ? t('ui.team.workingAtMore', { branch: workingBranch?.name ?? managed[0]?.name ?? t('ui.header.unassigned'), count: managed.length - 1 })
            : t('ui.team.workingAt', { branch: workingBranch?.name ?? t('ui.header.unassigned') })}
        </AppText>
        {!detailed && <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
      </View>
    </>;
    return (
      <Card key={member.id} padding="md" style={styles.subStack}>
        {detailed ? <View style={styles.subStack}>{info}</View> : (
          <Pressable accessibilityRole="button" accessibilityLabel={t('ui.team.openDetails', { name: member.name })}
            onPress={() => navigation.push('StaffDetails', { staffId: member.id })} style={styles.subStack}>
            {info}
          </Pressable>
        )}
        <View style={styles.teamActions}>
          {actions.map(({ icon, label, onPress }) => (
            <Pressable key={icon} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [
              styles.staffCardAction,
              { backgroundColor: pressed ? colors.primaryLight : colors.surfaceMuted, borderColor: colors.border },
            ]}>
              <Ionicons name={icon} size={17} color={colors.primary} />
              <AppText variant="label" tone="primary" style={styles.teamActionLabel}>{label}</AppText>
            </Pressable>
          ))}
        </View>
      </Card>
    );
  };

  const renderStaffDetails = (member: StaffMember) => {
    const managed = branches.filter((branch) => getManagedBranchIds(member).includes(branch.id));
    const isOwner = member.userId === currentUser.id && currentUser.accountRole === 'OWNER';
    const phone = isOwner ? currentUser.phone : member.phone;
    const dialablePhone = getDialablePhone(phone);
    const hasCurrentBookings = hasCurrentStaffBookings(member.id, bookings, todayIso);
    return <View style={styles.sectionStack}>
      {renderStaffCard(member, true)}
      <Card style={styles.subStack}>
        <AppText variant="heading3">{t('ui.team.details')}</AppText>
        {!!member.specialty && <AppText variant="body">{member.specialty}</AppText>}
        {!!phone && <View style={styles.rowBetween}>
          <AppText variant="caption" style={styles.flex}>{phone}</AppText>
          {dialablePhone && <IconButton icon="call-outline" size="lg" variant="surface"
            accessibilityLabel={t('ui.team.callMember', { name: member.name })} onPress={() => {
              void Linking.openURL(`tel:${dialablePhone}`).catch(() => {
                showToast({ title: t('ui.team.dialerUnavailable'), tone: 'warning' });
              });
            }} />}
        </View>}
        {!!member.email && <AppText variant="caption">{member.email}</AppText>}
        <AppText variant="caption" tone="secondary">{t(PAY_RULE_LABELS[member.commissionType], {
          value: isPercentagePay(member.commissionType) ? member.commissionValue : formatCurrency(member.commissionValue),
        })}</AppText>
        {!!managed.length && <>
          <AppText variant="bodyBold">{t('ui.manager.assignedBranches')}</AppText>
          {managed.map((branch) => <AppText variant="caption" key={branch.id}>{branch.name}</AppText>)}
        </>}
        <Button label={t('ui.sheet.editStaffTitle')} variant="secondary" leftIcon="create-outline"
          onPress={() => openEditStaffSheet(member.id)} />
        {member.inviteStatus === 'PENDING' && <Button label={t('ui.audit.resendInvite')} variant="secondary"
          onPress={() => {
            const sent = resendStaffInvite(member.id);
            showToast({ title: t(sent ? 'ui.audit.inviteRenewed' : 'ui.audit.changeUnavailable'), tone: sent ? 'success' : 'warning' });
          }} />}
        {member.inviteStatus === 'PENDING' && <Button label={t('ui.owner.simulateAccept')} variant="subtle" onPress={() => {
          const accepted = simulateAcceptInvite(member.id);
          showToast({
            title: accepted ? t('ui.toast.acceptedInvite', { name: member.name }) : t('ui.payroll.moveBlocked'),
            tone: accepted ? 'success' : 'warning',
          });
        }} />}
        {!isOwner && <Button label={t(member.inviteStatus === 'PENDING' ? 'ui.audit.revokeInvite' : 'ui.team.removeMember')} variant="danger" disabled={hasCurrentBookings} leftIcon="trash-outline" onPress={() =>
          requestDeleteConfirm({
            entityTypeLabel: t('ui.delete.typeStaff'),
            itemName: member.name,
            itemDetails: member.specialty,
            warningText: t('ui.delete.warningStaff'),
            onConfirm: () => {
              const result = removeStaffMember(member.id);
              if (result !== 'removed') {
                showToast({
                  title: t(result === 'activeBookings' ? 'ui.team.removeBlockedByBookings' : 'ui.team.removeUnavailable'),
                  tone: 'warning',
                });
                return;
              }
              showToast({ title: t('ui.toast.removedStaff', { name: member.name }), tone: 'info' });
              navigation.goBack();
            },
          })} />}
        {!isOwner && hasCurrentBookings && <AppText variant="caption" tone="warning">{t('ui.team.removeBlockedByBookings')}</AppText>}
      </Card>
    </View>;
  };

  const wrapsPage = (children: React.ReactNode) => page ? (
    <WorkspacePage
      title={page === 'staff' ? detailMember?.name ?? t('ui.team.details')
        : t(page === 'requests' ? 'ui.payroll.requests' : page === 'branches' ? 'ui.owner.salonBranches' : 'ui.owner.servicesTitle')}
      onBack={navigation.goBack}
      action={page === 'branches' ? <Button size="sm" fullWidth={false}
        label={t('ui.owner.addBranchBtn')} onPress={() => setNewBranchOpen(true)} /> : undefined}>
      {children}
    </WorkspacePage>
  ) : children;

  const floorBranch = ownerTab === 'desk' ? deskBranch : role !== 'owner' ? staffBranch : undefined;

  return wrapsPage(
    <View style={styles.flex}>
      {!page && isFocused && floorBranch && <FloorBookingRequestAlert key={floorBranch.id} branchId={floorBranch.id}
        blocked={walkInOpen || !!editingBookingId || !!completeBookingId || branchPicker.visible || deleteConfirm.visible}
        onOpen={() => navigation.push('Requests', { branchId: floorBranch.id })} />}

      {/* =================================================================== */}
      {/* DEDICATED FIXED TOP HEADERS FOR OWNER DESK, BRANCHES & CATALOG      */}
      {/* =================================================================== */}
      {role === 'owner' && ownerTab === 'desk' && deskBranch ? (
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
                  barbers: staff.filter((member) => canTakeBookings(member) && member.assignedBranchId === deskBranch.id).length,
                  bookings: bookings.filter((booking) => booking.branchId === deskBranch.id && getBookingIsoDate(booking) === todayIso && booking.status !== 'CANCELLED').length,
                })}
              </AppText>
            </View>

            <View style={styles.rowGapSm}>
              <Button size="sm" fullWidth={false} leftIcon="add" label={t('ui.desk.addWalkIn')} onPress={openWalkInSheet} />
              <Pressable accessibilityRole="button" accessibilityLabel={t('ui.payroll.requests')}
                onPress={() => navigation.push('Requests', { branchId: deskBranch.id })}
                style={[styles.deskBell, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}>
                <Ionicons name="notifications-outline" size={19} color={colors.primary} />
                {deskPending > 0 && <View style={[styles.deskBadge, { backgroundColor: colors.primary }]}>
                  <AppText variant="label" tone="onPrimary" style={{ fontSize: 10 }}>{deskPending}</AppText>
                </View>}
              </Pressable>
            </View>
          </View>

          <Pressable accessibilityRole="button" accessibilityLabel={t('ui.sheet.selectDeskBranch')}
            onPress={() => setBranchPicker({
              visible: true,
              title: t('ui.sheet.selectDeskBranch'),
              includeAll: false,
              includeUnassign: false,
              selectedId: deskBranch.id,
              onSelect: (id) => { if (id) setOwnerDeskBranch(id); },
            })}
            style={({ pressed }) => [styles.deskBranchSelect, { backgroundColor: pressed ? colors.primaryLight : colors.background, borderColor: pressed ? colors.primaryBorder : colors.border }]}>
            <View style={[styles.deskBranchIcon, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="storefront-outline" size={17} color={colors.primary} />
            </View>
            <AppText variant="bodyBold" style={styles.flex} numberOfLines={1}>{deskBranch.name}</AppText>
            <Ionicons name="chevron-down" size={15} color={colors.primary} />
          </Pressable>
        </View>
      ) : null}

      {!page && role === 'owner' && ownerTab === 'branches' ? (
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

      {!page && role === 'owner' && ownerTab === 'catalog' ? (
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
          <View style={styles.rowBetween}>
            <AppText variant="heading2" style={styles.flex}>{t('ui.owner.teamTitle')}</AppText>
            <Button label={t('ui.owner.addStaffBtn')} size="sm" fullWidth={false} leftIcon="person-add-outline"
              style={styles.teamAddButton} onPress={() => setAddStaffOpen(true)} />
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
        {page === 'requests' && requestBranchId && canManageBranch(role, workspaceMember, requestBranchId) &&
          (role !== 'owner' || ownedBranchIds.has(requestBranchId)) ? (
          <View style={styles.subStack}>
            <AppText variant="heading3">{branches.find((branch) => branch.id === requestBranchId)?.name}</AppText>
            {renderRequests(requestBranchId)}
          </View>
        ) : null}
        {page === 'staff' && detailMember && renderStaffDetails(detailMember)}
        {page !== 'requests' && role === 'owner' ? (
          <>
            {/* 2A. OWNER DASHBOARD TAB */}
            {ownerTab === 'dashboard' ? (
              isLoading ? (
                <DashboardSkeleton />
              ) : (
                <>
                  <OwnerDashboardCards
                    onOpenBranch={(branchId) => navigation.push('BranchAnalytics', { branchId })}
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
                        navigation.push('Services');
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
                  {ownerActivities.length > 0 && <View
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
                    {ownerActivities.map((act, idx) => {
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
                  </View>}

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
                                  name: staffHistoryName(c.barberId) ?? t('ui.owner.formerStaff'),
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
                  {deskBranch ? renderBranchChairCards(deskBranch.id) : <Card><AppText variant="caption">{t('owner.noBranches')}</AppText></Card>}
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
                  ownedBranches.map((br) => {
                    const barberCount = staff.filter(
                      (s) => canTakeBookings(s) && s.assignedBranchId === br.id,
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
                                  branchOpenNow(br, now)
                                    ? t('ui.status.openToday')
                                    : t('ui.status.closedToday')
                                }
                                tone={branchOpenNow(br, now) ? 'success' : 'danger'}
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
                            <BranchReviewStatus branch={br} />

                          </View>
                          <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />

                        </View>

                        <View>
                          <Pressable accessibilityRole="button"
                            onPress={() => {
                              haptics.light();
                              const isOpen = !branchOpenNow(br, now);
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
                              styles.staffCardAction,
                              styles.rowGapSm,
                              {
                                backgroundColor: branchOpenNow(br, now)
                                  ? colors.dangerLight
                                  : colors.successLight,
                                borderColor: branchOpenNow(br, now)
                                  ? colors.dangerBorder
                                  : colors.successBorder,
                              },
                            ]}
                          >
                            <Ionicons name={branchOpenNow(br, now) ? 'lock-closed-outline' : 'lock-open-outline'} size={16}
                              color={branchOpenNow(br, now) ? colors.danger : colors.success} />
                            <AppText
                              variant="label"
                              style={{
                                color: branchOpenNow(br, now)
                                  ? colors.danger
                                  : colors.success,
                                fontSize: 12,
                              }}
                            >
                              {branchOpenNow(br, now)
                                ? t('ui.status.setClosedToday')
                                : t('ui.status.setOpenToday')}
                            </AppText>
                          </Pressable>
                        </View>

                        <View style={styles.grid2}>
                          <Button variant="secondary" size="sm" fullWidth={false} style={styles.flex} leftIcon="cut-outline"
                            label={t('ui.owner.assignServicesBtn', { count: br.assignedServiceIds.length })}
                            onPress={() => setAssignServicesBranchId(br.id)} />
                          <Button variant="subtle" size="sm" fullWidth={false} style={styles.flex} leftIcon="people-outline"
                            label={t('ui.owner.assignBarbersBtn', { count: barberCount })}
                            onPress={() => setAssignBarbersBranchId(br.id)} />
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
                                        if (!removeMasterService(s.id)) {
                                          showToast({ title: t('ui.audit.serviceInUse'), tone: 'warning' });
                                          return;
                                        }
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

                    {teamMembers.sort((first, second) =>
                      Number(second.userId === currentUser.id) - Number(first.userId === currentUser.id))
                      .map((member) => renderStaffCard(member))}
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
                  <Avatar name={currentUser.name} uri={currentUser.avatarUrl} size="lg" />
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
                    accessibilityRole="button"
                    accessibilityLabel={t('ui.account.editProfile')}
                    onPress={() => navigation.push('EditProfile')}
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
                      onPress: () => navigation.push('Branches'),
                    },
                    {
                      key: 'bonus-settings',
                      icon: 'sparkles-outline' as const,
                      title: t('ui.payroll.bonusSettings'),
                      subtitle: t('ui.team.setupBonusRates'),
                      onPress: () => navigation.push('BonusSettings'),
                    },
                    {
                      key: 'services',
                      icon: 'cut-outline' as const,
                      title: t('ui.owner.manageServices'),
                      subtitle: t('ui.owner.manageServicesSub'),
                      onPress: () => navigation.push('Services'),
                    },
                    {
                      key: 'monthly-finances',
                      icon: 'stats-chart-outline' as const,
                      title: t('ui.owner.monthlyFinances'),
                      subtitle: t('ui.owner.monthlyFinancesSub'),
                      onPress: () => navigation.push('MonthlyFinances'),
                    },
                    {
                      key: 'profile',
                      icon: 'person-outline' as const,
                      title: t('ui.owner.updateProfile'),
                      subtitle: t('ui.owner.updateProfileSub'),
                      onPress: () => navigation.push('EditProfile'),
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
                  <Pressable accessibilityRole="button" onPress={() => switchRole('customer')} style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <View style={[styles.qaIconBox, { backgroundColor: colors.primaryLight }]}><Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} /></View>
                    <AppText variant="bodyBold" style={styles.flex}>{t('ui.header.switchToCustomer')}</AppText>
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

        {!page && (role === 'receptionist' || role === 'barber' || role === 'manager') && (
          isLoading ? (
            <ChairDeskSkeleton />
          ) : staffBranch ? (
            <View style={styles.sectionStack}>
              {role === 'manager' && <>
                {managerBranches.length > 1 && <Button variant="secondary" label={staffBranch.name}
                  leftIcon="storefront-outline" rightIcon="chevron-down"
                  onPress={() => setBranchPicker({
                    visible: true, title: t('ui.manager.assignedBranches'), includeAll: false, includeUnassign: false,
                    selectedId: staffBranch.id, allowedBranchIds: managerBranches,
                    onSelect: (id) => { if (id) selectManagerBranch(id); },
                  })} />}
                <Button variant="secondary" label={t('ui.manager.cashier')} leftIcon="cash-outline"
                  rightIcon="chevron-forward" onPress={() => {
                    const date = getLocalTodayIso();
                    navigation.push('BranchSummary', { branchId: staffBranch.id, startIso: date, endIso: date });
                  }} />
              </>}
              <Button label={t('ui.desk.addWalkIn')} leftIcon="person-add-outline" onPress={openWalkInSheet} />
              {renderBranchChairCards(staffBranch.id)}
            </View>
          ) : (
            <Card>
              <AppText variant="bodyBold">{t('barber.noBranchAssigned')}</AppText>
            </Card>
          )
        )}
      </ScrollView>

      {/* =================================================================== */}
      {/* BOTTOM NAVIGATION BARS PER ROLE                                     */}
      {/* =================================================================== */}
      {!page && role === 'owner' ? (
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
                  switchOwnerTab(tab.key);
                }}
                style={styles.navTabBtn}
              >
                <View style={[styles.navIconPill, active && { backgroundColor: colors.primaryLight }]}>
                  <Ionicons
                    name={active ? tab.activeIcon : tab.icon}
                    size={18}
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
                  numberOfLines={1}
                >
                  {tab.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {isFocused && <>
      {/* =================================================================== */}
      {/* FULL-SCREEN OVERLAY 3: OWNER BRANCH DETAIL & MANAGEMENT VIEW        */}
      {/* =================================================================== */}
      <FullScreenOwnerBranchDetailModal
        now={now}
        onOpenAssignServices={(id) => setAssignServicesBranchId(id)}
        onOpenAssignBarbers={(id) => setAssignBarbersBranchId(id)}
      />

      <BottomSheet visible={Boolean(staffServicesId)} title={t('ui.payroll.staffServices')} onClose={() => setStaffServicesId(null)}
        footer={<Button label={t('common.save')} onPress={() => {
          if (staffServicesId && !setStaffServices(staffServicesId, draftServices)) {
            showToast({ title: t('ui.payroll.activeServices'), tone: 'warning' });
            return;
          }
          setStaffServicesId(null);
        }} />}>
        <StaffServicesField services={masterServices} selected={draftServices} onChange={setDraftServices} />
      </BottomSheet>
      <BottomSheet visible={barberBranchPickerOpen} onClose={() => setBarberBranchPickerOpen(false)} title={t('ui.owner.selectBarberBranch')}>
        {branches.map((branch) => <Pressable key={branch.id} onPress={() => {
          if (enableOwnerBarber(branch.id)) {
            setBarberBranchPickerOpen(false);
          } else {
            showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
          }
        }} style={[styles.profileManageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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

        {(role === 'owner' ? ownedBranches : branches).filter((branch) => !branchPicker.allowedBranchIds || branchPicker.allowedBranchIds.includes(branch.id)).map((br) => {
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
                    if (!toggleBranchService(assignServicesBranch.id, s.id)) showToast({ title: t('ui.audit.serviceInUse'), tone: 'warning' });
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
              .filter((member) => member.role !== 'MANAGER' && canTakeBookings(member))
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
                      if (!toggleBranchBarber(assignBarbersBranch.id, b.id)) {
                        showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
                      }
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
              if (!isValidPay(stCommissionType, stCommissionValue)) {
                showToast({ title: t('ui.payroll.payInvalid'), tone: 'warning' });
                return;
              }
              const res = addStaffMemberByIdentifier({
                identifier: stIdentifier,
                customName: stName,
                role: stRole,
                specialty: stSpecialty.trim(),
                hasSmartphone: stRole === 'MANAGER' || stHasPhone,
                managedBranchIds: stManagerBranches,
                bonusEnabled: stBonusEnabled,
                assignedServiceIds: stServices,
                assignedBranchId: stBranchId,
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
              setStCommissionType('DAILY');
              setStCommissionValue('');
              setStBonusEnabled(false);
              setStServices([]);
              setStBranchId(null);
              setStManagerBranches([]);
              setStRole('BARBER');
              setStHasPhone(true);
              setAddStaffOpen(false);
              showToast({
                title: stRole === 'MANAGER' || stHasPhone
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
                { key: 'MANAGER', label: t('ui.role.manager') },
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

        <PayRateFields type={stCommissionType} value={stCommissionValue}
          onType={setStCommissionType} onValue={setStCommissionValue} />
        {renderBonusOptions(stBonusEnabled, setStBonusEnabled)}
        {stRole !== 'MANAGER' && ownedBranches.length > 0 && <View style={styles.compensationField}>
          <AppText variant="bodyBold">{t('ui.team.optionalBranch')}</AppText>
          <View style={styles.wrapRow}>
            <Button size="sm" fullWidth={false} variant={stBranchId === null ? 'subtle' : 'secondary'}
              label={t('ui.header.unassigned')} onPress={() => setStBranchId(null)} />
            {ownedBranches.map((branch) => <Button key={branch.id} size="sm" fullWidth={false}
              variant={stBranchId === branch.id ? 'subtle' : 'secondary'} label={branch.name}
              onPress={() => setStBranchId(branch.id)} />)}
          </View>
        </View>}
        <StaffServicesField services={masterServices} selected={stServices} onChange={setStServices} optional />
        {stRole === 'MANAGER' && <ManagerBranchesField branches={ownedBranches}
          selected={stManagerBranches} onChange={setStManagerBranches} />}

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

        {stRole !== 'MANAGER' && <View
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
        </View>}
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
              if (!suggestBookingTime(suggestSheetBookingId, suggestSlot, suggestBarberId || undefined, suggestNote)) {
                showToast({ title: t('ui.payroll.requestUnavailable'), tone: 'warning' });
                return;
              }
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
              const price = parseCashAmount(newSrvPrice);
              const duration = newSrvDur.trim() ? Number(newSrvDur) : 30;
              if (!name || price === null || price < 0 || !Number.isSafeInteger(duration) || duration <= 0) {
                showToast({
                  title: t('ui.toast.enterSrvNamePrice'),
                  tone: 'warning',
                });
                return;
              }
              haptics.medium();
              const service = { name, categoryId: newSrvCatId, price, duration };
              const saved = editingSrvId ? updateMasterService(editingSrvId, service) : addMasterService(service);
              if (!saved) {
                showToast({ title: t('ui.audit.changeUnavailable'), tone: 'warning' });
                return;
              }
              showToast({ title: t(editingSrvId ? 'ui.toast.updatedService' : 'ui.toast.savedMasterService', { name }), tone: 'success' });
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
              if (!isValidPay(editStCommissionType, editStCommissionValue)) {
                showToast({ title: t('ui.payroll.payInvalid'), tone: 'warning' });
                return;
              }
              const name = editStName.trim() || 'Team Member';
              haptics.medium();
              const updated = updateStaffMember(editingStaffId, {
                name,
                role: editStRole,
                specialty: editStSpecialty,
                phone: editStPhone,
                hasSmartphone: editStHasPhone,
                commissionType: editStCommissionType,
                commissionValue: Number(editStCommissionValue),
                bonusEnabled: editStBonusEnabled,
                assignedServiceIds: editStServices,
              });
              if (!updated) {
                showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
                return;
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

        {staff.find((item) => item.id === editingStaffId)?.userId !== currentUser.id && <View style={{ gap: 6 }}>
          <AppText variant="label" style={{ color: colors.textSecondary }}>
            {t('ui.sheet.selectStaffRole')}
          </AppText>
          <View style={styles.grid2}>
            {(
              [
                { key: 'BARBER', label: t('ui.role.barberStylist') },
                { key: 'RECEPTIONIST', label: t('ui.role.receptionist') },
                { key: 'MANAGER', label: t('ui.role.manager') },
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
        </View>}

        <PayRateFields type={editStCommissionType} value={editStCommissionValue}
          onType={setEditStCommissionType} onValue={setEditStCommissionValue} />
        {renderBonusOptions(editStBonusEnabled, setEditStBonusEnabled)}
        <StaffServicesField services={masterServices} selected={editStServices ?? (editStRole === 'BARBER' ? masterServices.map((service) => service.id) : [])}
          onChange={setEditStServices} />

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

        {editStRole !== 'MANAGER' && <View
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
        </View>}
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
              const saved = updateQueueBooking(editingBookingId, {
                customerName: name,
                barberId: targetBarberId,
                serviceIds: editBkServiceIds,
                timeSlot: editBkTimeSlot,
              });
              if (!saved) {
                showToast({ title: t('ui.payroll.requestUnavailable'), tone: 'warning' });
                return;
              }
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
              {editingBooking?.joinedAt !== undefined ? t('common.save') : t('ui.editBk.confirmSlotAndSaveBtn', {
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
              {editingBooking && isWaitingGeneralWalkIn(editingBooking) && <Button size="sm" fullWidth={false}
                variant={editBkBarberId === ANY_WALK_IN_BARBER ? 'subtle' : 'secondary'}
                label={t('floor.generalQueue')} onPress={() => setEditBkBarberId(ANY_WALK_IN_BARBER)} />}
              {staff
                .filter(
                  (s) =>
                    canTakeBookings(s) &&
                    (!editingBooking ||
                      s.assignedBranchId === editingBooking.branchId),
                )
                .sort((first, second) => Number(first.hasSmartphone) - Number(second.hasSmartphone))
                .map((bar) => {
                  const active = editBkBarberId === bar.id;
                  return (
                    <Pressable
                      key={bar.id}
                      onPress={() => {
                        haptics.selection();
                        setEditBkBarberId(bar.id);
                          const assigned = bar.assignedServiceIds;
                          if (assigned) {
                            setEditBkServiceIds((ids) => ids.filter((id) => assigned.includes(id)));
                          }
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
          services={editServiceOptions}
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
                      barber: editTargetBarber?.name ?? t('term.barber'),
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
              if (!createBranch({
                salonBranchId: salons.length > 1 ? nbSalonId : salons[0]?.id,
                name,
                area: nbArea.trim() || nbLocation?.label || 'Colombo',
                lat: nbLocation?.lat,
                lng: nbLocation?.lng,
                description: nbDesc.trim(),
                audience: nbAud,
              })) {
                showToast({ title: t(salons.length > 1 && !nbSalonId ? 'ui.audit.chooseSalon' : 'ui.audit.changeUnavailable'), tone: 'warning' });
                return;
              }
              setNbName('');
              setNbArea('');
              setNbLocation(null);
              setNbSalonId(undefined);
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
        {salons.length > 1 && <View style={styles.subStack}>
          <AppText variant="bodyBold">{t('ui.audit.chooseSalon')}</AppText>
          <View style={styles.wrapRow}>
            {salons.map((salon) => <Button key={salon.id} label={salon.groupName} fullWidth={false} size="sm"
              variant={nbSalonId === salon.id ? 'subtle' : 'secondary'} onPress={() => setNbSalonId(salon.id)} />)}
          </View>
        </View>}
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
        visible={walkInOpen && Boolean(wiBranch) && canManageBranch(role, workspaceMember, wiBranchId)}
        onClose={() => setWalkInOpen(false)}
        title={t('ui.sheet.addWalkInCustomer')}
        subtitle={role === 'barber' && workspaceMember
          ? t('ui.cust.barberLabel', { name: workspaceMember.name })
          : t('ui.sheet.walkInReg')}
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
              if (wiCustPhone.trim() && !wiPhone) {
                showToast({ title: t('ui.auth.errInvalidPhone'), tone: 'warning' });
                return;
              }
              const customerName = wiRegisteredName || wiCustName.trim();
              if (wiPhone && !customerName) {
                showToast({ title: t('ui.walkin.nameNeeded'), tone: 'warning' });
                return;
              }
              if (!wiEligibleBarbers.some((member) => canTakeWalkInServices(member, wiServiceIds))) {
                showToast({ title: t('ui.walkin.noMatchingBarber'), tone: 'warning' });
                return;
              }
              haptics.medium();
              const addedName = addWalkInBooking({
                branchId: wiBranchId,
                barberId: wiBarberId,
                serviceIds: wiServiceIds,
                customerName: customerName || t('ui.walkin.guest'),
                customerPhone: wiPhone,
              });
              if (!addedName) {
                showToast({ title: t('ui.payroll.requestUnavailable'), tone: 'warning' });
                return;
              }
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
        <Input
          label={t('ui.walkin.phoneOptional')}
          value={wiCustPhone}
          onChangeText={setWiCustPhone}
          keyboardType="phone-pad"
          leftIcon="call-outline"
        />
        <Input
          label={t('walkin.customerName')}
          value={wiRegisteredName || wiCustName}
          editable={!wiRegisteredName}
          onChangeText={setWiCustName}
          placeholder={t('ui.sheet.custNamePlaceholder')}
          autoCapitalize="words"
          helperText={wiRegisteredName ? t('ui.walkin.registeredName') : undefined}
        />

        {/* Hidden when Barber adds walk-in for themselves */}
        {role !== 'barber' ? (
          <View style={{ gap: 6 }}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {t('ui.sheet.assignBarberLabel')}
            </AppText>
            <View style={styles.wrapRow}>
              {[
                { id: ANY_WALK_IN_BARBER, name: t('ui.walkin.anyBarber') },
                ...wiBarbers,
              ].map((option) => {
                const active = wiBarberId === option.id;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      haptics.selection();
                      setWiBarberId(option.id);
                      const member = wiBarbers.find((barber) => barber.id === option.id);
                      if (member) setWiServiceIds((ids) => ids.filter((id) => canTakeWalkInServices(member, [id])));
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
                        fontSize: 12,
                      }}
                    >
                      {option.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            {wiBarberId === ANY_WALK_IN_BARBER && (
              <AppText variant="caption" tone="secondary">{t('walkin.anyBarberDesc')}</AppText>
            )}
          </View>
        ) : null}

        <MultiServiceSelector
          key={wiBarberId}
          services={wiServices}
          showSearch={wiServices.length > 10}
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
              const amount = parseCashAmount(cwAmount);
              if (amount === null || !completeBookingWork({
                bookingId: completingBooking.id,
                amount,
                paymentMethod: cwPayment,
              })) {
                showToast({ title: t('ui.audit.changeUnavailable'), tone: 'warning' });
                return;
              }
              haptics.success();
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
                keyboardType="decimal-pad"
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
      </>}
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

  const ownerId = useMockAppStore((s) => s.currentUser.id);
  const branches = useMockAppStore((s) => s.branches).filter((branch) => isOwnedBranch(branch, ownerId));
  const ownedBranchIds = new Set(branches.map((branch) => branch.id));
  const staff = useMockAppStore((s) => s.staff);
  const formerStaff = useMockAppStore((s) => s.formerStaff);
  const staffHistoryName = useStaffHistoryName();
  const bookings = useMockAppStore((s) => s.bookings);

  const [branchSheetOpen, setBranchSheetOpen] = useState(false);
  const [barberSheetOpen, setBarberSheetOpen] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);

  if (!visible) return null;

  const pastBarberIds = new Set(bookings.filter((booking) => booking.status === 'COMPLETED' &&
    ownedBranchIds.has(booking.branchId)).map((booking) => booking.barberId));
  const allBarbers = [
    ...staff.filter((member) => canTakeBookings(member) && (!member.ownerId || member.ownerId === ownerId)),
    ...Object.values(formerStaff).filter((member) => member.ownerId === ownerId && pastBarberIds.has(member.id)),
  ];
  const selectedBranchObj =
    branchId === 'ALL' ? null : branches.find((b) => b.id === branchId);
  const selectedBarberObj =
    barberId === 'ALL' ? null : allBarbers.find((b) => b.id === barberId);

  const branchLabel = selectedBranchObj
    ? selectedBranchObj.name.replace('Velvet Blade — ', '')
    : t('ui.owner.allBranches');
  const barberLabel = selectedBarberObj
    ? staffHistoryName(selectedBarberObj.id) ?? selectedBarberObj.name
    : t('ui.owner.allBarbers');
  const dateMeta = getDateFilterMeta(dateKey, t);
  const dateLabel = dateMeta.titleLabel;

  const filteredCompleted = bookings.filter((b) => {
    if (b.status !== 'COMPLETED' || !ownedBranchIds.has(b.branchId)) return false;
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
                        name: staffHistoryName(c.barberId) ?? t('ui.owner.formerStaff'),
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
                    {staffHistoryName(bar.id) ?? bar.name}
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
      <ModalToastViewport visible={visible} />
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

function BranchReviewStatus({ branch }: { branch: SalonBranch }) {
  const t = useT();
  const status = getSalonStatus(branch);
  if (status === 'PUBLISHED') return null;
  const key = status === 'PENDING' ? 'ui.salon.pendingApproval'
    : status === 'ON_HOLD' ? 'ui.salon.onHold' : 'ui.salon.rejected';
  return <StatusDotLabel label={t(key)} tone={status === 'REJECTED' ? 'danger' : 'warning'} size="xs" />;
}

const branchSectionTitles = {
  name: 'ui.branchEdit.titleLabel',
  phone: 'ui.branchEdit.publicPhone',
  location: 'ui.branchEdit.locationLabel',
  description: 'ui.branchEdit.descriptionLabel',
  hours: 'branch.workingHours',
  cover: 'ui.branchEdit.mainPhotoLabel',
  gallery: 'ui.branchEdit.galleryImagesLabel',
} as const satisfies Record<string, TranslationKey>;
type BranchEditSection = keyof typeof branchSectionTitles;

function FullScreenOwnerBranchDetailModal({
  now,
  onOpenAssignServices,
  onOpenAssignBarbers,
}: {
  now: Date;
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

  const [editSection, setEditSection] = useState<BranchEditSection | null>(null);
  const [editMapOpen, setEditMapOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPublicPhone, setEditPublicPhone] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editLat, setEditLat] = useState(DEFAULT_SRI_LANKA_LOCATION.lat);
  const [editLng, setEditLng] = useState(DEFAULT_SRI_LANKA_LOCATION.lng);
  const [editDesc, setEditDesc] = useState('');
  const [editHours, setEditHours] = useState<BranchHoursDay[]>([]);
  const [editCoverUri, setEditCoverUri] = useState<string>();
  const [photoTarget, setPhotoTarget] = useState<'cover' | 'newGallery' | number | null>(null);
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

  const open = branchOpenNow(branch, now);
  const openEditSection = (section: BranchEditSection) => {
    haptics.light();
    switch (section) {
      case 'name':
        setEditName(branch.name);
        break;
      case 'phone':
        setEditPublicPhone(branch.publicPhone ?? '');
        break;
      case 'location':
        setEditArea(branch.area);
        setEditLat(branch.lat);
        setEditLng(branch.lng);
        break;
      case 'description':
        setEditDesc(branch.description);
        break;
      case 'hours':
        setEditHours(getEditableBranchHours(branch));
        break;
      case 'cover':
        setEditCoverUri(branch.coverUri);
        break;
      case 'gallery':
        setEditGallery(branch.gallery.map((item, index) => ({
          ...item,
          coverIndex: item.coverIndex ?? (index + 2) % SALON_COVERS.length,
        })));
        break;
    }
    setEditSection(section);
  };
  const saveDisabled = (editSection === 'name' && !editName.trim()) ||
    (editSection === 'phone' && !!editPublicPhone.trim() && !getDialablePhone(editPublicPhone)) ||
    (editSection === 'location' && !editArea.trim()) ||
    (editSection === 'hours' && !isValidBranchHours(editHours)) ||
    (editSection === 'gallery' && editGallery.some((item) => !item.title.trim()));

  const saveSection = () => {
    if (!editSection || saveDisabled) return;
    const patches = {
      name: { name: editName.trim() },
      phone: { publicPhone: editPublicPhone },
      location: { area: editArea.trim(), lat: editLat, lng: editLng },
      description: { description: editDesc.trim() },
      hours: { workingHours: editHours },
      cover: { coverUri: editCoverUri },
      gallery: { gallery: editGallery.map((item) => ({ ...item, title: item.title.trim() })) },
    };
    if (updateBranchDetails(branch.id, patches[editSection])) {
      setEditSection(null);
      showToast({ title: t('ui.branchEdit.sectionSaved'), tone: 'success' });
    }
  };

  const editButton = (section: BranchEditSection, label = t('common.edit')) => (
    <Button label={label} variant="secondary" size="sm" fullWidth={false}
      leftIcon={section === 'cover' ? 'camera-outline' : 'pencil-outline'} onPress={() => openEditSection(section)} />
  );

  const onPhotoPicked = (imageUri: string) => {
    if (photoTarget === 'cover') {
      setEditCoverUri(imageUri);
    } else if (photoTarget === 'newGallery') {
      setEditGallery((previous) => [...previous, {
        title: t('ui.branchEdit.photoOption', { num: previous.length + 1 }),
        tone: 'primary',
        imageUri,
      }]);
    } else if (typeof photoTarget === 'number') {
      setEditGallery((previous) => previous.map((item, index) =>
        index === photoTarget ? { ...item, imageUri } : item));
    }
    setPhotoTarget(null);
  };

  const services = masterServices.filter((s) =>
    branch.assignedServiceIds.includes(s.id),
  );
  const barbers = staff.filter(
    (s) => canTakeBookings(s) && s.assignedBranchId === branch.id,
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
          {editButton('name', t('ui.branchEdit.editName'))}
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {getSalonStatus(branch) !== 'PUBLISHED' && (
            <Card>
              <BranchReviewStatus branch={branch} />
              {getSalonStatus(branch) === 'PENDING' && <AppText variant="caption">{t('ui.salon.signupReviewHint')}</AppText>}
            </Card>
          )}

          {/* Main Cover & Gallery */}
          <View style={styles.subStack}>
            <AppImage
              source={getBranchCover(branch.id, branch.coverIndex, branch.coverUri)}
              scrim="strong"
              borderRadius={radius.lg}
              style={styles.portfolioCover}
            >
              <View style={styles.rowBetween}>
                <View style={styles.rowGapSm}>
                  <StatusDotLabel
                    label={
                      open
                        ? t('ui.status.openToday')
                        : t('ui.status.closedToday')
                    }
                    tone={open ? 'success' : 'danger'}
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
                {editButton('cover')}
              </View>
              <AppText variant="heading2" style={{ color: colors.onInk }}>
                {branch.name}
              </AppText>
              <AppText variant="caption" style={{ color: colors.onGlassMuted }}>
                {branch.area}
              </AppText>
            </AppImage>

            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.branchEdit.galleryImagesLabel')}</AppText>
              {editButton('gallery')}
            </View>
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
                    backgroundColor: open
                      ? colors.dangerLight
                      : colors.successLight,
                    borderColor: open
                      ? colors.dangerBorder
                      : colors.successBorder,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: open ? colors.danger : colors.success,
                    fontSize: 10,
                  }}
                >
                  {open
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

          <Card style={styles.subStack}>
            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.branchEdit.descriptionLabel')}</AppText>
              {editButton('description')}
            </View>
            <AppText variant="bodySmall" tone="secondary">{branch.description || t('ui.branchEdit.noDescription')}</AppText>
          </Card>

          <Card style={styles.subStack}>
            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={styles.flex}>{t('branch.workingHours')}</AppText>
              {editButton('hours')}
            </View>
            <AppText variant="bodySmall" tone="secondary">{formatBranchHours(branch, t)}</AppText>
            {branch.manualStatusDate === getLocalTodayIso(now) && branch.manualStatus !== undefined &&
              <AppText variant="caption" tone="warning">{t('branch.hours.overrideToday')}</AppText>}
          </Card>

          <Card style={styles.subStack}>
            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.branchEdit.locationLabel')}</AppText>
              {editButton('location')}
            </View>
            <AppText variant="bodySmall" tone="secondary">{branch.area}</AppText>
          </Card>

          <Card style={styles.subStack}>
            <View style={styles.rowBetween}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.branchEdit.publicPhone')}</AppText>
              {editButton('phone')}
            </View>
            <AppText variant="bodySmall" tone="secondary">{branch.publicPhone ?? t('ui.branchEdit.noPublicPhone')}</AppText>
          </Card>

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
                          if (!toggleBranchService(branch.id, s.id)) showToast({ title: t('ui.audit.serviceInUse'), tone: 'warning' });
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
          <Button label={t('ui.audit.archiveBranch')} variant="danger" size="sm" leftIcon="trash-outline"
            onPress={() => setBranchDeleteConfirm({
              visible: true,
              entityTypeLabel: t('ui.delete.typeBranch'),
              itemName: branch.name,
              itemDetails: `${branch.area} • ${formatBranchHours(branch, t)}`,
              warningText: t('ui.delete.warningBranch'),
              onConfirm: () => {
                const result = removeBranch(branch.id);
                showToast({
                  title: t(result === 'archived' ? 'ui.audit.branchArchived' : result === 'activeBookings' ? 'ui.audit.branchInUse' : 'ui.audit.changeUnavailable'),
                  tone: result === 'archived' ? 'success' : 'warning',
                });
              },
            })} />
        </ScrollView>

        <BottomSheet
          visible={editSection !== null && !editMapOpen}
          onClose={() => photoTarget === null ? setEditSection(null) : setPhotoTarget(null)}
          title={photoTarget !== null ? t('ui.branchEdit.choosePhoto') : editSection ? t(branchSectionTitles[editSection]) : undefined}
          footer={photoTarget === null && <Button label={t('common.save')} leftIcon="checkmark-outline"
            disabled={saveDisabled} onPress={saveSection} />}
        >
          {photoTarget !== null ? <BranchPhotoPicker onPick={onPhotoPicked} /> : <>
            {editSection === 'name' && <Input accessibilityLabel={t('ui.branchEdit.titleLabel')} value={editName} onChangeText={setEditName} />}
            {editSection === 'phone' && <Input label={t('ui.branchEdit.publicPhone')} keyboardType="phone-pad"
              value={editPublicPhone} onChangeText={setEditPublicPhone} helperText={t('ui.branchEdit.publicPhoneHint')}
              error={editPublicPhone.trim() && !getDialablePhone(editPublicPhone) ? t('ui.account.invalidContact') : undefined} />}
            {editSection === 'description' && <Input accessibilityLabel={t('ui.branchEdit.descriptionLabel')}
              multiline numberOfLines={4} value={editDesc} onChangeText={setEditDesc} />}
            {editSection === 'location' && <View style={styles.subStack}>
              <Input accessibilityLabel={t('ui.branchEdit.locationLabel')} value={editArea} onChangeText={setEditArea} />
              <Button label={t('ui.location.pinBranchExactBtn')} variant="secondary" leftIcon="map-outline"
                rightIcon="chevron-forward" onPress={() => setEditMapOpen(true)} />
              <AppText variant="caption">{editLat.toFixed(5)}, {editLng.toFixed(5)}</AppText>
            </View>}
            {editSection === 'hours' && <BranchHoursEditor value={editHours} onChange={setEditHours} />}
            {editSection === 'cover' && (
              <View style={styles.subStack}>
                <AppImage source={getBranchCover(branch.id, branch.coverIndex, editCoverUri)}
                  borderRadius={radius.md} style={styles.portfolioCover} />
                <Button label={t('ui.branchEdit.choosePhoto')} variant="secondary" leftIcon="camera-outline"
                  onPress={() => setPhotoTarget('cover')} />
              </View>
            )}
            {editSection === 'gallery' && (
              <View style={styles.subStack}>
                <Button label={t('ui.branchEdit.addGalleryImageBtn')} variant="secondary" leftIcon="add-outline"
                  onPress={() => setPhotoTarget('newGallery')} />
                {editGallery.map((item, index) => (
                  <View key={index} style={[styles.galleryEditRow,
                    { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('ui.branchEdit.choosePhoto')}
                      onPress={() => setPhotoTarget(index)}>
                      <AppImage source={item.imageUri ?? SALON_COVERS[(item.coverIndex ?? index + 2) % SALON_COVERS.length]}
                        borderRadius={radius.sm} style={styles.galleryEditThumb} />
                    </Pressable>
                    <Input containerStyle={styles.flex} value={item.title}
                      accessibilityLabel={t('ui.branchEdit.galleryTitlePlaceholder')}
                      placeholder={t('ui.branchEdit.galleryTitlePlaceholder')}
                      onChangeText={(title) => setEditGallery((previous) => previous.map((entry, i) =>
                        i === index ? { ...entry, title } : entry))} />
                    <Pressable accessibilityRole="button" accessibilityLabel={t('ui.branchEdit.removeGalleryPhoto')}
                      onPress={() => setEditGallery((previous) => previous.filter((_, i) => i !== index))}
                      hitSlop={spacing.sm} style={{ padding: spacing.xs }}>
                      <Ionicons name="trash-outline" size={18} color={colors.danger} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </>}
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
      <ModalToastViewport visible />
    </Modal>
  );
}

function MultiServiceSelector({
  services,
  categories,
  selectedServiceIds,
  onToggleService,
  showSearch = true,
}: {
  services: MasterService[];
  categories: ServiceCategory[];
  selectedServiceIds: string[];
  onToggleService: (serviceId: string) => void;
  showSearch?: boolean;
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

  const q = showSearch ? searchQuery.trim().toLowerCase() : '';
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

        {showSearch && <View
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
        </View>}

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
    overflow: 'hidden',
  },
  servingHeader: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  servingDetails: { padding: spacing.md, gap: spacing.md },
  chairCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  chairAmount: { fontVariant: ['tabular-nums'] },
  chairName: { flexShrink: 1 },
  chairAppLabel: { fontSize: 10 },
  chairReady: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  chairReadyLabel: { flexShrink: 1, textAlign: 'center' },
  chairAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: 6,
  },
  chairActionLabel: { flexShrink: 1, textAlign: 'center' },
  upcomingToggle: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fullActionBtn: {
    minHeight: 44,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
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
  teamIdentity: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  teamAddButton: { maxWidth: '58%', flexShrink: 1 },
  serviceSelectionButton: { flexGrow: 1, flexBasis: '45%', minWidth: 120 },
  teamActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: spacing.sm },
  staffCardAction: { flexBasis: '28%', flexGrow: 1, minWidth: 74, minHeight: 62, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  teamActionLabel: { textAlign: 'center' },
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
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 13,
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
  navIconPill: { width: 52, height: 28, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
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
  compensationField: { gap: spacing.xs },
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
    width: 124,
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
  deskBranchSelect: { minHeight: 50, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  deskBranchIcon: { width: 34, height: 34, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  deskBell: { minWidth: 44, height: 44, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  deskBadge: { position: 'absolute', top: -4, right: -4, minWidth: 19, paddingHorizontal: 4, borderRadius: radius.full, alignItems: 'center' },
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
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: spacing.xs,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  approvalRejectBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  approvalLabel: { fontSize: 11, flexShrink: 1, textAlign: 'center' },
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
