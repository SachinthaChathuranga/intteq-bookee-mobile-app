import { create, type StateCreator } from 'zustand';
import type { TranslationKey } from '../i18n/en';
import { getStaffAdvances, getStaffPayBalances, planStaffPayments, roundMoney, staffWorkdayKey, summarizeStaffWorkdays, validateBonusTiers, type BonusTier, type StaffWorkday } from '../features/salon/payroll';
import { useBonusSettingsStore } from '../features/salon/bonusSettingsStore';
import { createSalonLocations, isPublishedBranch, isSameSalon, validateSalonLocations, type SalonLocationDraft } from '../features/salon/onboarding';
import { canRecordExpenseOn, summarizePettyCash } from '../features/salon/pettyCash';
import { ANY_WALK_IN_BARBER, bookingServiceIds, canAccessCashier, canAssignStaffBooking, canCustomerChangeBookingTime, canDeclineRequest, canManageBranch, canPayStaffAtBranch, canReviewRequest, canTakeBookings, canTakeWalkInServices, countBranchBookingsBlockingClose, coversBooking, findWalkInCustomer, getNextWalkInForChair, getManagedBranchIds, getStaffWorkspaceMember, getWalkInReservation, hasCurrentStaffBookings, hasIncompatibleStaffBooking, hasStaffBookingsOutsideBranch, isBookingInChairToday, isOwnedBranch, isWaitingGeneralWalkIn, scheduledStart, staffWorkspaceRoles } from '../features/salon/staffScheduling';
import { getBranchBookingWindows, isValidBranchHours, type BranchHoursDay } from '../utils/branchHours';
import { normalizeDigits } from '../utils/format';
import { getDialablePhone, normalizeSlMobile } from '../utils/phone';
import { DEMO_PROFILE_CODE, normalizeProfileContact, type ProfileContactField } from '../utils/profileContact';
import {
  DEMO_ACCOUNT_PASSWORD,
  DEMO_PASSWORD_MAX_LENGTH,
  DEMO_PASSWORD_MIN_LENGTH,
  createDemoUserId,
  issueDemoSession,
  makeDemoPasswordVerifier,
  readDemoDirectory,
  readRememberedDemoSession,
  saveDemoDirectory,
  saveDemoPassword,
  saveRememberedDemoSession,
  verifyDemoPassword,
  type DemoPasswordVerifier,
  type DemoSession,
} from './demoAuthStorage';
import { demoProviderIdentities, type DemoProvider, type DemoProviderIdentity } from './demoIdentityProviders';
import { getBookingIsoDate, isIsoDate, shiftIsoDate } from '../utils/reportDates';
import {
  checkBarberIntervalFit,
  evaluateTodayCustomerSlots,
  formatMinutesToTimeSlot,
  getLocalTodayIso,
  parseTimeSlotToMinutes,
  readTimedSlot,
  SCHEDULE_ACTIVE_STATUSES,
  slotFitsWorkingHours,
} from '../utils/bookingSlots';
import {
  DEFAULT_SRI_LANKA_LOCATION,
  type GeoLocation,
} from '../utils/location';

export type AppRole = 'customer' | 'owner' | 'receptionist' | 'barber' | 'manager' | 'superAdmin';
export type AuthStage = 'splash' | 'auth' | 'otp' | 'signedIn';
export type SignupAccountRole = 'CUSTOMER' | 'OWNER';
export type IdentifierKind = 'PHONE' | 'EMAIL' | 'USERNAME';

export type CustomerTab = 'explore' | 'bookings' | 'profile';
export type AudienceType = 'MENS' | 'LADIES' | 'BOTH';
export type AudienceFilter = 'ALL' | AudienceType;
export type CustomerBookingTab = 'UPCOMING' | 'PAST';
export type OwnerTab = 'dashboard' | 'desk' | 'branches' | 'catalog' | 'profile';
export type DateFilterKey = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH' | string;
export type StaffMemberRole = 'BARBER' | 'RECEPTIONIST' | 'MANAGER';
export type InviteStatus = 'ACCEPTED' | 'PENDING' | 'NO_PHONE';
export type BookingStatus =
  | 'PENDING'
  | 'SUGGESTED'
  | 'APPROVED'
  | 'IN_CHAIR'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'NO_SHOW';
export type BookingRequestTarget = 'BARBER' | 'RECEPTIONIST';
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';
export type CommissionType = 'PERCENT' | 'FIXED' | 'DAILY' | 'PER_SERVICE_PERCENT';
export type PayoutType = 'ADVANCE' | 'PARTIAL' | 'DAILY';
export type ServiceTone = 'primary' | 'danger' | 'warning' | 'success' | 'purple';
export type FixedCategoryId = 'cat-standard' | 'cat-special' | 'cat-package';
export type ServiceIconName =
  | 'cut-outline'
  | 'sparkles-outline'
  | 'layers-outline'
  | 'water-outline'
  | 'color-wand-outline';

export const FIXED_SERVICE_CATEGORIES: ServiceCategory[] = [
  { id: 'cat-standard', name: 'Standard' },
  { id: 'cat-special', name: 'Special' },
  { id: 'cat-package', name: 'Packages' },
];

export interface RegisteredUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  accountRole: SignupAccountRole;
  isRegistered: boolean;
  isSuperAdmin?: boolean;
  favoriteBranchIds?: string[];
  favoriteStaffIds?: string[];
  avatarUrl?: string;
  salonName?: string;
  lat?: number;
  lng?: number;
  locationLabel?: string;
  demoProviders?: Partial<Record<DemoProvider, string>>;
}

interface PendingDemoProvider {
  provider: DemoProvider;
  identity: DemoProviderIdentity;
  rememberMe: boolean;
  linkUserId?: string;
}

export interface PendingAuthDraft {
  identifier: string;
  nextIdentifier?: string;
  name: string;
  email: string;
  phone: string;
  accountRole: SignupAccountRole;
  salonName?: string;
  location?: GeoLocation;
  salonLocations?: SalonLocationDraft[];
  passwordVerifier: DemoPasswordVerifier;
}

type AuthResult = { ok: true } | { ok: false; errorKey: TranslationKey };

export interface ServiceCategory {
  id: FixedCategoryId;
  name: string;
}

export interface MasterService {
  id: string;
  ownerId: string;
  archived?: boolean;
  categoryId: FixedCategoryId;
  name: string;
  price: number;
  duration: number;
  tone: ServiceTone;
  imgLabel: string;
  icon?: ServiceIconName;
}

export interface StaffMember {
  id: string;
  ownerId?: string;
  managedBranchIds?: string[];
  bonusRate?: number;
  bonusEnabled?: boolean;
  userId?: string;
  onShift?: boolean;
  liveStatus?: 'AVAILABLE' | 'SERVING' | 'PAUSED' | 'ON_SHIFT' | 'OFF_SHIFT' | 'UNAVAILABLE';
  acceptsAppointments?: boolean;
  rating?: number | null;
  name: string;
  phone: string;
  email?: string;
  username?: string;
  role: StaffMemberRole;
  specialty: string;
  hasSmartphone: boolean;
  inviteStatus: InviteStatus;
  invitedAt?: number;
  assignedBranchId: string | null;
  isFavorite: boolean;
  commissionType: CommissionType;
  commissionValue: number;
  avatarUrl?: string;
  canPerformServices?: boolean;
  assignedServiceIds?: string[];
}

interface AuditActor { id: string; name: string; at: number }

export interface BarberPayoutRecord {
  id: string;
  barberId: string;
  staffName?: string;
  branchId: string;
  amount: number;
  type: PayoutType;
  date: string;
  paidOn?: string;
  voidedBy?: AuditActor;
  paidBy?: { id: string; name: string; role: 'owner' | 'manager' };
  advanceAllocations?: { advanceId: string; amount: number }[];
  settlement?: {
    base: number;
    bonus: number;
    bonusRate: number;
    income: number;
    completed: number;
    rule: { type: CommissionType; value: number };
  };
}
export type ExpenseCategory = 'TEA' | 'UTILITIES' | 'CLEANING' | 'PRODUCTS' | 'OTHER';
export interface DailyExpense {
  id: string;
  branchId: string;
  date: string;
  category: ExpenseCategory;
  amount: number;
  note: string;
  createdBy?: { id: string; name: string; role: AppRole };
  voidedBy?: AuditActor;
}

interface CashierVerification {
  countedCash: number;
  nextDayCash: number;
  expectedCash: number;
  openingCash: number;
  closedBy: AuditActor;
  previousAdjustment?: number;
  createdNextOpening?: boolean;
}

export interface GalleryItem {
  id?: string;
  title: string;
  tone: ServiceTone;
  coverIndex?: number;
  imageUri?: string;
}

export interface SalonBranch {
  id: string;
  archived?: boolean;
  ownerId?: string;
  businessId?: string;
  publicationStatus?: 'PENDING' | 'PUBLISHED' | 'REJECTED';
  onHold?: boolean;
  publicPhone?: string;
  groupName: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  audience: AudienceType;
  isOpenToday: boolean;
  manualStatusDate?: string;
  manualStatus?: boolean;
  onlineBookingsPaused?: boolean;
  cashierClosed?: boolean;
  openHours: string;
  timeZone?: string;
  workingHours?: BranchHoursDay[];
  rating: number;
  barberCount?: number;
  serviceCount?: number;
  isFavorite: boolean;
  description: string;
  coverIndex?: number;
  coverUri?: string;
  gallery: GalleryItem[];
  assignedServiceIds: string[];
}

export interface SalonBooking {
  id: string;
  queueEntryId?: string;
  startsAt?: string;
  timeZone?: string;
  branchName?: string;
  canChange?: boolean;
  historicalBarberName?: string;
  historicalBarberArchived?: boolean;
  branchId: string;
  barberId: string;
  customerName: string;
  customerId?: string;
  customerPhone?: string;
  dateKey: DateFilterKey;
  isoDate?: string; // 'YYYY-MM-DD'
  timeSlot: string;
  serviceNames: string[];
  serviceIds?: string[];
  amount: number;
  duration: number;
  status: BookingStatus;
  joinedAt?: number;
  queueStatus?: 'WAITING' | 'CALLED';
  manualPosition?: number;
  startedAt?: number;
  completedAt?: number;
  requestedTarget?: BookingRequestTarget;
  requestedBarberId?: string; // 'ANY' or staffId
  hasTightGap?: boolean;
  suggestedTimeSlot?: string;
  suggestedBarberId?: string;
  suggestedNote?: string;
  shiftedByMinutes?: number;
  rejectionReason?: string;
  noShowFlagged?: boolean;
  paymentMethod: PaymentMethod | null;
  priceAdjustment?: { originalAmount: number; reason: string; changedBy: AuditActor };
  isWalkIn: boolean;
}

export interface BookingFlowState {
  branchId: string;
  step: 1 | 2 | 3;
  barberId: string; // 'ANY' or staffId
  activeCatId: string;
  selectedServiceIds: string[];
  timeSlot: string;
  reschedulingBookingId?: string | null;
}

export { normalizeDigits } from '../utils/format';

export function detectIdentifierKind(raw: string): IdentifierKind {
  const trimmed = raw.trim();
  if (trimmed.includes('@') && trimmed.indexOf('@') > 0) {
    return 'EMAIL';
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 9 && /^[\d\s+\-()]+$/.test(trimmed)) {
    return 'PHONE';
  }
  return 'USERNAME';
}

export function findMatchingRegisteredUser(
  users: RegisteredUser[],
  rawIdentifier: string,
): RegisteredUser | null {
  return findUserByIdentifier(users, rawIdentifier, false);
}

function findUserByIdentifier(users: RegisteredUser[], rawIdentifier: string, allowProvisional: boolean) {
  const identifier = rawIdentifier.trim();
  if (!identifier) return null;
  const kind = detectIdentifierKind(identifier);
  const lower = identifier.toLowerCase().replace(/^@/, '');
  const phone = normalizeSlMobile(identifier) || normalizeDigits(identifier);
  return users.find((user) => {
    if (!user.isRegistered && !allowProvisional) return false;
    if (kind === 'PHONE') return (normalizeSlMobile(user.phone) || normalizeDigits(user.phone)) === phone;
    if (kind === 'EMAIL') return user.email.toLowerCase() === lower;
    return user.username.toLowerCase() === lower;
  }) ?? null;
}

export interface MockAppState {
  authStage: AuthStage;
  currentUser: RegisteredUser;
  registeredUsers: RegisteredUser[];
  pendingAuthDraft: PendingAuthDraft | null;
  pendingDemoProvider: PendingDemoProvider | null;
  demoSession: DemoSession | null;
  profileContactChallenge: { userId: string; field: ProfileContactField; value: string; expiresAt: number; attempts: number } | null;
  userLocation: GeoLocation & { isLive: boolean };

  role: AppRole;
  isLoading: boolean;
  customerTab: CustomerTab;
  custAudience: AudienceFilter;
  custSearch: string;
  custBookingTab: CustomerBookingTab;

  ownerTab: OwnerTab;
// 'ALL' or branchId
  ownerDeskBranchId: string;

  managerBranchId: string | null;
  selectManagerBranch: (branchId: string) => void;
  loggedInBarberId: string;

  categories: ServiceCategory[];
  masterServices: MasterService[];
  staff: StaffMember[];
  formerStaff: Record<string, StaffMember>;
  branches: SalonBranch[];
  bookings: SalonBooking[];
  barberPayouts: BarberPayoutRecord[];
  staffWorkdays: Record<string, StaffWorkday>;
  dailyExpenses: DailyExpense[];
  openingPettyCash: Record<string, number>;
  closingPettyCashAdjustments: Record<string, number>;
  cashierVerifications: Record<string, CashierVerification>;
  cashierReopenHistory: { branchId: string; date: string; close: CashierVerification; reopenedBy: AuditActor }[];

  bookingFlow: BookingFlowState;
  bookingOverlayOpen: boolean;
  portfolioOverlayOpen: boolean;
  ownerBranchDetailId: string | null;

  // Location Actions
  setUserLocation: (loc: GeoLocation, isLive?: boolean) => void;

  // Auth & Role Actions
  finishSplash: () => void;
  signInWithPassword: (input: { identifier: string; password: string; rememberMe: boolean }) => Promise<AuthResult>;
  continueWithDemoProvider: (provider: DemoProvider, identityId: string, rememberMe: boolean) => Promise<AuthResult>;
  linkDemoProvider: (password: string) => Promise<AuthResult>;
  clearDemoProvider: () => void;
  cancelSignupVerification: () => void;
  startSignUp: (input: {
    name: string;
    phone?: string;
    email?: string;
    password: string;
    confirmPassword: string;
    accountRole: SignupAccountRole;
    location?: GeoLocation;
    salonName?: string;
    salonLocations?: SalonLocationDraft[];
  }) => Promise<AuthResult>;
  verifyOtpAndEnter: (code: string) => Promise<AuthResult>;
  renewDemoSession: () => void;
  quickDemoLogin: (role: AppRole) => void;
  signOutToAuth: () => void;
  updateCurrentUser: (patch: Pick<RegisteredUser, 'name' | 'avatarUrl'>) => boolean;
  requestProfileContactChange: (field: ProfileContactField, input: string) => 'invalid' | 'duplicate' | 'saved' | 'verify';
  verifyProfileContactChange: (code: string) => 'saved' | 'invalid' | 'expired' | 'duplicate';
  cancelProfileContactChange: () => void;
  reviewSalon: (branchId: string, action: 'accept' | 'hold' | 'resume' | 'reject') => boolean;
  renameSalon: (branchId: string, name: string) => boolean;
  createSalonAsAdmin: (input: {
    name: string;
    ownerName: string;
    phone: string;
    locations: SalonLocationDraft[];
  }) => boolean;

  // Pending Staff Invitation Actions for the Logged-In User
  acceptMyStaffInvite: (staffId: string) => boolean;
  declineMyStaffInvite: (staffId: string) => void;

  // UI Actions
  triggerSkeleton: (durationMs?: number) => void;
  switchRole: (role: AppRole) => void;
  switchCustomerTab: (tab: CustomerTab) => void;
  setCustAudience: (aud: AudienceFilter) => void;
  setCustSearch: (q: string) => void;
  setCustBookingTab: (tab: CustomerBookingTab) => void;

  toggleSalonFav: (branchId: string) => boolean;
  toggleBarberFav: (barberId: string) => boolean;
  cancelBooking: (bookingId: string) => boolean;
  openRescheduleBookingFlow: (bookingId: string) => boolean;

  openFullScreenSalonBooking: (branchId: string, preselectedBarberId?: string) => void;
  closeFullScreenSalonBooking: () => void;
  openFullScreenSalonPortfolio: () => void;
  closeFullScreenSalonPortfolio: () => void;
  goToBookingStep: (step: 1 | 2 | 3) => void;
  setBookingBarber: (barberId: string) => void;
  setBookingCategory: (catId: string) => void;
  toggleBookingService: (serviceId: string) => void;
  setBookingTimeSlot: (timeSlot: string) => void;
  confirmCustomerAppointment: (startAt?: string) => {
    slot: string;
    isReschedule: boolean;
    routedTo: BookingRequestTarget;
  } | null;

  // Booking Request Approval Workflow
  approveBookingRequest: (
    bookingId: string,
    assignedBarberId?: string,
  ) => {
    ok: boolean;
    customerName: string;
    shiftedCustomerName?: string;
    shiftMinutes?: number;
    shiftedToSlot?: string;
  };
  suggestBookingTime: (
    bookingId: string,
    newTimeSlot: string,
    assignedBarberId?: string,
    note?: string,
  ) => boolean;
  acceptSuggestedTime: (bookingId: string) => boolean;
  rejectBookingRequest: (bookingId: string, reason?: string) => boolean;

  switchOwnerTab: (tab: OwnerTab) => void;
  setOwnerDeskBranch: (branchId: string) => void;
  openOwnerBranchDetail: (branchId: string) => void;
  closeOwnerBranchDetail: () => void;

  setBranchAudience: (branchId: string, audience: AudienceType) => void;
  setBranchOpenStatus: (branchId: string, open: boolean) => { ok: boolean; pendingCount: number };
  setOnlineBookingsPaused: (branchId: string, paused: boolean) => void;
  toggleBranchService: (branchId: string, serviceId: string) => boolean;
  toggleBranchBarber: (branchId: string, barberId: string) => boolean;
  updateBranchDetails: (
    branchId: string,
    patch: Partial<
      Pick<
        SalonBranch,
        | 'name'
        | 'area'
        | 'lat'
        | 'lng'
        | 'description'
        | 'workingHours'
        | 'publicPhone'
        | 'audience'
        | 'coverIndex'
        | 'coverUri'
        | 'gallery'
      >
    >,
  ) => boolean;
  createBranch: (input: {
    name: string;
    area: string;
    lat?: number;
    lng?: number;
    description: string;
    audience: AudienceType;
    salonBranchId?: string;
  }) => boolean;
  removeBranch: (branchId: string) => 'archived' | 'activeBookings' | 'unavailable';

  addMasterService: (input: {
    name: string;
    categoryId: FixedCategoryId;
    price: number;
    duration: number;
  }) => boolean;
  updateMasterService: (
    serviceId: string,
    patch: {
      name: string;
      categoryId: FixedCategoryId;
      price: number;
      duration: number;
    },
  ) => boolean;
  removeMasterService: (serviceId: string) => boolean;

  addStaffMemberByIdentifier: (input: {
    managedBranchIds?: string[];
    assignedBranchId?: string | null;
    bonusEnabled?: boolean;
    assignedServiceIds?: string[];
    identifier: string;
    customName: string;
    role: StaffMemberRole;
    specialty: string;
    hasSmartphone: boolean;
    commissionType: CommissionType;
    commissionValue: number;
    canPerformServices?: boolean;
  }) => {
    ok: boolean;
    errorKey?: string;
    resolvedName?: string;
    wasRegistered?: boolean;
  };
  updateStaffMember: (
    staffId: string,
    patch: {
      name: string;
      role: StaffMemberRole;
      specialty: string;
      phone: string;
      hasSmartphone: boolean;
      commissionType: CommissionType;
      commissionValue: number;
      managedBranchIds?: string[];
      bonusEnabled?: boolean;
      assignedServiceIds?: string[];
    },
  ) => boolean;
  addDailyExpense: (input: Omit<DailyExpense, 'id' | 'createdBy' | 'voidedBy'>) => boolean;
  voidExpense: (expenseId: string, branchId?: string) => boolean;
  voidPayout: (payoutId: string, branchId?: string) => boolean;
  reopenCashier: (branchId: string, date: string) => boolean;
  cancelExpiredBookings: (branchId: string, date: string) => number;
  updatePettyCash: (branchId: string, date: string, amounts: { opening?: number; closing?: number }) => boolean;
  verifyCashier: (branchId: string, date: string, amounts: Pick<CashierVerification, 'countedCash' | 'nextDayCash'>) => boolean;
  enableOwnerBarber: (branchId: string, openChair?: boolean) => boolean;
  removeStaffMember: (staffId: string) => 'removed' | 'activeBookings' | 'unavailable';
  simulateAcceptInvite: (staffId: string) => boolean;
  resendStaffInvite: (staffId: string) => boolean;
  assignStaffBranch: (staffId: string, branchId: string | null) => boolean;
  assignManagerBranches: (staffId: string, branchIds: string[], workingBranchId?: string | null, canPerformServices?: boolean) => boolean;
  setStaffServices: (staffId: string, serviceIds: string[]) => boolean;
  ensureOwnerStaff: () => void;
  openMyBarberQueue: (staffId: string) => void;
  settleStaffDays: (staffId: string, dates: string[], expectedAmount: number, branchId?: string, quoted?: { key: string; cashDue: number }[]) => number | null;
  recordWorkdays: () => void;
  saveOwnerBonusTiers: (tiers: BonusTier[]) => boolean;
  recordStaffAdvance: (staffId: string, amount: number, branchId?: string) => boolean;

  seatBooking: (bookingId: string, walkInBarberId?: string, force?: boolean) => string;
  seatNextWalkIn: (barberId: string) => string;
  toggleBookingNoShowFlag: (bookingId: string) => {
    customerName: string;
    flagged: boolean;
  };
  confirmBookingNoShow: (bookingId: string) => boolean;
  confirmEndOfDayNoShows: (branchId?: string) => number;
  addWalkInBooking: (input: {
    branchId: string;
    barberId: string;
    serviceId?: string;
    serviceIds?: string[];
    customerName: string;
    customerPhone?: string;
  }) => string;
  updateQueueBooking: (
    bookingId: string,
    patch: {
      customerName: string;
      barberId: string;
      serviceId?: string;
      serviceIds?: string[];
      timeSlot?: string;
    },
  ) => boolean;
  removeQueueBooking: (bookingId: string) => boolean;
  completeBookingWork: (input: {
    bookingId: string;
    amount: number;
    paymentMethod?: PaymentMethod;
    adjustmentReason?: string;
  }) => boolean;
}

let loadingTimer: ReturnType<typeof setTimeout> | null = null;
let walkInSequence = 0;
let staffSequence = 0;
let serviceSequence = 0;
let appointmentSequence = 0;
let authAttempt = 0;

const INITIAL_USERS: RegisteredUser[] = [
  {
    id: 'usr-cust-1',
    favoriteBranchIds: ['br-1', 'br-3'],
    favoriteStaffIds: ['st-1', 'st-2'],
    name: 'Nimal Perera',
    username: 'nimal',
    email: 'nimal@gmail.com',
    phone: '077 000 0100',
    accountRole: 'CUSTOMER',
    isRegistered: true,
    lat: 6.8935,
    lng: 79.8558,
    locationLabel: 'Bambalapitiya, Colombo 04',
  },
  {
    id: 'usr-owner-1',
    name: 'Kasun Jayasuriya',
    username: 'kasun',
    email: 'kasun@gmail.com',
    phone: '077 000 0200',
    accountRole: 'OWNER',
    isRegistered: true,
    salonName: 'Velvet Blade',
    lat: 6.9062,
    lng: 79.8528,
    locationLabel: 'Colombo 03 (Kollupitiya)',
  },
  {
    id: 'usr-barber-1',
    name: 'Amal Perera',
    username: 'amal',
    email: 'amal@gmail.com',
    phone: '077 000 0300',
    accountRole: 'CUSTOMER',
    isRegistered: true,
  },
  {
    id: 'usr-rec-1',
    name: 'Samanthi De Silva',
    username: 'samanthi',
    email: 'samanthi@gmail.com',
    phone: '077 000 0400',
    accountRole: 'CUSTOMER',
    isRegistered: true,
  },
  {
    id: 'usr-manager-1',
    name: 'Dinuka Fernando',
    username: 'dinuka',
    email: 'dinuka@example.com',
    phone: '077 000 0500',
    accountRole: 'CUSTOMER',
    isRegistered: true,
  },
  {
    id: 'usr-super-admin-1',
    name: 'Anjali Perera',
    username: 'anjali_admin',
    email: '',
    phone: '077 000 0600',
    accountRole: 'CUSTOMER',
    isRegistered: true,
    isSuperAdmin: true,
  },
  {
    id: 'usr-barber-3',
    name: 'Nethmi Fernando',
    username: 'nethmi',
    email: 'nethmi@gmail.com',
    phone: '076 888 9900',
    accountRole: 'CUSTOMER',
    isRegistered: true,
  },
  {
    id: 'usr-cust-2',
    name: 'Ruwan Dias',
    username: 'ruwan',
    email: 'ruwan@gmail.com',
    phone: '077 123 4567',
    accountRole: 'CUSTOMER',
    isRegistered: true,
  },
];

function updateProfile(state: MockAppState, patch: Partial<Pick<RegisteredUser, 'name' | 'avatarUrl' | 'phone' | 'email' | 'favoriteBranchIds' | 'favoriteStaffIds'>>) {
  const currentUser = { ...state.currentUser, ...patch };
  return {
    currentUser,
    registeredUsers: state.registeredUsers.map((user) => user.id === currentUser.id ? currentUser : user),
    staff: state.staff.map((member) => member.userId === currentUser.id ? { ...member, name: currentUser.name, avatarUrl: currentUser.avatarUrl,
      phone: currentUser.phone, email: currentUser.email } : member),
  };
}

function profileContactInUse(state: MockAppState, field: ProfileContactField, value: string, walkInUserId?: string) {
  return state.registeredUsers.some((user) => user.id !== state.currentUser.id && user.id !== walkInUserId &&
    normalizeProfileContact(field, user[field]) === value);
}

function claimableWalkInUser(state: MockAppState, field: ProfileContactField, value: string) {
  const user = state.currentUser;
  if (field !== 'phone' || user.phone || user.accountRole !== 'CUSTOMER' || user.isSuperAdmin) return undefined;
  return state.registeredUsers.find((candidate) => !candidate.isRegistered && candidate.accountRole === 'CUSTOMER' &&
    !candidate.email && normalizeSlMobile(candidate.phone) === value &&
    !state.staff.some((member) => member.userId === candidate.id));
}

function auditActor(state: MockAppState): AuditActor {
  const { id, name } = state.currentUser;
  return { id, name, at: Date.now() };
}

function drawerClosed(state: MockAppState, branchId: string, date: string) {
  return Boolean(state.cashierVerifications[`${branchId}:${date}`]);
}

function canCorrectMoney(state: MockAppState, branchId: string, date: string) {
  return state.authStage === 'signedIn' && state.role === 'owner' && !drawerClosed(state, branchId, date) &&
    state.branches.some((branch) => branch.id === branchId && isOwnedBranch(branch, state.currentUser.id));
}

function canUseBranch(state: MockAppState, branchId: string) {
  const branch = state.branches.find((item) => item.id === branchId);
  if (state.authStage !== 'signedIn' || !branch || branch.archived) return false;
  return state.role === 'owner' ? isOwnedBranch(branch, state.currentUser.id)
    : canManageBranch(state.role, getStaffWorkspaceMember(state), branchId);
}

function getDeskBookingWindows(branch: SalonBranch, now: Date) {
  return getBranchBookingWindows({ ...branch, onlineBookingsPaused: false }, now);
}

function enableAssignedStaffServices(branches: SalonBranch[], member: StaffMember, ids = member.assignedServiceIds ?? []) {
  if (!member.assignedBranchId || member.inviteStatus === 'PENDING' || !canTakeBookings(member) || !ids.length) return branches;
  return branches.map((branch) => branch.id === member.assignedBranchId
    ? { ...branch, assignedServiceIds: [...new Set([...branch.assignedServiceIds, ...ids])] } : branch);
}

function saveWorkday(
  workdays: MockAppState['staffWorkdays'], member: StaffMember, branch: SalonBranch, date: string,
): MockAppState['staffWorkdays'] {
  const key = staffWorkdayKey(member.id, branch.id, date);
  if (workdays[key]) return workdays;
  const prior = Object.values(workdays).find((day) => day.staffId === member.id && day.date === date);
  const tiers = useBonusSettingsStore.getState().tiersByOwner[member.ownerId ?? branch.ownerId ?? ''] ?? [];
  return { ...workdays, [key]: {
    staffId: member.id, branchId: branch.id, date, attended: true,
    rule: prior?.rule ?? { type: member.commissionType, value: member.commissionValue },
    bonusEnabled: prior ? prior.bonusEnabled : member.bonusEnabled,
    bonusRate: prior ? prior.bonusRate : member.bonusRate,
    tiers: prior?.tiers ?? tiers,
  } };
}

function captureWorkdays(state: MockAppState, members: StaffMember[]) {
  const today = getLocalTodayIso();
  const byId = new Map(members.map((member) => [member.id, member]));
  const byBranch = new Map(state.branches.map((branch) => [branch.id, branch]));
  let workdays = state.staffWorkdays;
  for (const booking of state.bookings) {
    const member = byId.get(booking.barberId);
    const branch = byBranch.get(booking.branchId);
    const date = getBookingIsoDate(booking);
    if (member && branch && booking.status === 'COMPLETED' && date <= today) {
      workdays = saveWorkday(workdays, member, branch, date);
    }
  }
  for (const member of members) {
    const branch = byBranch.get(member.assignedBranchId ?? '');
    if (branch && !branch.archived && member.role !== 'BARBER' && member.inviteStatus !== 'PENDING') {
      workdays = saveWorkday(workdays, member, branch, today);
    }
  }
  return workdays;
}

function canChangeCustomerBooking(state: MockAppState, booking: SalonBooking) {
  return state.authStage === 'signedIn' && state.role === 'customer' &&
    booking.customerId === state.currentUser.id &&
    (booking.status === 'PENDING' || booking.status === 'SUGGESTED' || booking.status === 'APPROVED');
}

function canceledBooking(booking: SalonBooking): SalonBooking {
  return { ...booking, status: 'CANCELLED', suggestedTimeSlot: undefined,
    suggestedBarberId: undefined, suggestedNote: undefined, noShowFlagged: false };
}

function canManageServices(state: MockAppState, input: Pick<MasterService, 'name' | 'categoryId' | 'price' | 'duration'>) {
  return state.authStage === 'signedIn' && state.role === 'owner' && !!input.name.trim() &&
    FIXED_SERVICE_CATEGORIES.some((category) => category.id === input.categoryId) &&
    Number.isSafeInteger(Math.round(input.price * 100)) && input.price >= 0 &&
    Number.isSafeInteger(input.duration) && input.duration > 0;
}

function serviceHasActiveBookings(state: MockAppState, service: MasterService, branchIds: string[]) {
  const today = getLocalTodayIso();
  return state.bookings.some((booking) => branchIds.includes(booking.branchId) &&
    SCHEDULE_ACTIVE_STATUSES.has(booking.status) && (booking.status === 'IN_CHAIR' || getBookingIsoDate(booking) >= today) &&
    (booking.serviceIds?.length ? booking.serviceIds.includes(service.id) : booking.serviceNames.includes(service.name)));
}

function resolveSignupAccount(users: RegisteredUser[], phone: string, email: string, role: SignupAccountRole, demoProvider: boolean): {
  user?: RegisteredUser | null;
  errorKey?: TranslationKey;
} {
  const byPhone = findUserByIdentifier(users, phone, true);
  const byEmail = email ? findUserByIdentifier(users, email, true) : null;
  if (byEmail && byEmail.id !== byPhone?.id &&
    (byPhone || (byEmail.phone && normalizeSlMobile(byEmail.phone) !== phone))) {
    return { errorKey: 'ui.auth.emailInUse' };
  }
  const user = byPhone ?? byEmail;
  if (user?.isSuperAdmin || (user?.isRegistered && (demoProvider || user.accountRole === 'OWNER' || role === 'CUSTOMER' || !byPhone))) {
    return { errorKey: 'ui.auth.contactInUse' };
  }
  if (user?.accountRole === 'OWNER' && role !== 'OWNER') return { errorKey: 'ui.auth.useOwnerSignup' };
  return { user };
}

function accountWorkspace(state: MockAppState, user: RegisteredUser) {
  const member = state.staff.find((item) => item.userId === user.id && item.inviteStatus === 'ACCEPTED');
  const role: AppRole = user.isSuperAdmin ? 'superAdmin'
    : user.accountRole === 'OWNER' ? 'owner'
    : member ? staffWorkspaceRoles[member.role] : 'customer';
  const ownerBranch = state.branches.find((branch) => !branch.archived && branch.ownerId === user.id);
  return {
    currentUser: user,
    authStage: 'signedIn' as const,
    pendingAuthDraft: null,
    pendingDemoProvider: null,
    role,
    loggedInBarberId: member?.role === 'BARBER' ? member.id : '',
    managerBranchId: null,
    ownerDeskBranchId: ownerBranch?.id ?? '',
    customerTab: 'explore' as const,
    ownerTab: 'dashboard' as const,
    bookingOverlayOpen: false,
    portfolioOverlayOpen: false,
    ownerBranchDetailId: null,
    userLocation: {
      lat: user.lat ?? DEFAULT_SRI_LANKA_LOCATION.lat,
      lng: user.lng ?? DEFAULT_SRI_LANKA_LOCATION.lng,
      label: user.locationLabel ?? DEFAULT_SRI_LANKA_LOCATION.label,
      isLive: false,
    },
  };
}

type ReadAppState = () => MockAppState;
type UpdateAppState = (state: Partial<MockAppState>) => void;

async function matchesDemoPassword(user: RegisteredUser, password: string) {
  if (!password || password.length > DEMO_PASSWORD_MAX_LENGTH) return false;
  const verified = await verifyDemoPassword(user.id, password);
  return verified ?? (INITIAL_USERS.some((account) => account.id === user.id) && password === DEMO_ACCOUNT_PASSWORD);
}

async function openDemoSession(get: ReadAppState, set: UpdateAppState, user: RegisteredUser, rememberMe: boolean,
  attempt: number, update: Partial<MockAppState> = {}): Promise<AuthResult> {
  if (attempt !== authAttempt) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
  const demoSession = issueDemoSession(user.id, rememberMe);
  await saveRememberedDemoSession(demoSession);
  if (attempt !== authAttempt) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
  get().triggerSkeleton(320);
  set({ ...update, ...accountWorkspace({ ...get(), ...update }, user), demoSession });
  return { ok: true };
}

async function completeDemoSignup(get: ReadAppState, set: UpdateAppState, draft: PendingAuthDraft, attempt: number): Promise<AuthResult> {
  const state = get();
  const provider = state.pendingDemoProvider;
  const account = resolveSignupAccount(state.registeredUsers, draft.phone, draft.email, draft.accountRole, Boolean(provider));
  if (account.errorKey) return { ok: false, errorKey: account.errorKey };

  const existing = account.user;
  const ownerSignup = draft.accountRole === 'OWNER' && (existing?.accountRole !== 'OWNER' || !state.branches.some((branch) => branch.ownerId === existing.id));
  const salonName = draft.salonName?.trim() ?? '';
  const locations = ownerSignup ? validateSalonLocations(salonName, draft.salonLocations ?? []) : null;
  if (ownerSignup && (!salonName || !locations)) return { ok: false, errorKey: 'ui.salon.completeLocations' };
  const user: RegisteredUser = {
    ...existing,
    id: existing?.id ?? createDemoUserId(),
    name: draft.name,
    username: existing?.username ?? '',
    email: draft.email || existing?.email || '',
    phone: draft.phone,
    accountRole: draft.accountRole,
    isRegistered: true,
    salonName: draft.salonName ?? existing?.salonName,
    lat: draft.location?.lat ?? existing?.lat,
    lng: draft.location?.lng ?? existing?.lng,
    locationLabel: draft.location?.label ?? existing?.locationLabel,
  };
  if (provider) user.demoProviders = { ...user.demoProviders, [provider.provider]: provider.identity.id };
  const registeredUsers = existing
    ? state.registeredUsers.map((item) => item.id === existing.id ? user : item)
    : [...state.registeredUsers, user];
  const newBranches = locations ? createSalonLocations(user.id, salonName, locations, 'PENDING') : [];
  const staff = state.staff.map((member) => {
    const phoneMatch = Boolean(draft.phone) && normalizeSlMobile(member.phone) === draft.phone;
    const emailMatch = Boolean(draft.email) && member.email?.toLowerCase() === draft.email;
    return member.userId === user.id || (!member.userId && (phoneMatch || emailMatch))
      ? { ...member, userId: user.id, name: user.name, email: user.email || member.email, phone: user.phone || member.phone }
      : member;
  });
  const update = { registeredUsers, staff, branches: [...newBranches, ...state.branches] };
  await saveDemoPassword(user.id, draft.passwordVerifier);
  if (attempt !== authAttempt) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
  await saveDemoDirectory({ ...state, ...update });
  return openDemoSession(get, set, user, provider?.rememberMe ?? false, attempt, update);
}

const createInteractiveState: StateCreator<MockAppState> = (set, get) => ({
  authStage: 'splash',
  currentUser: INITIAL_USERS[0]!,
  registeredUsers: INITIAL_USERS,
  pendingAuthDraft: null,
  pendingDemoProvider: null,
  demoSession: null,
  profileContactChallenge: null,
  userLocation: {
    lat: INITIAL_USERS[0]!.lat ?? DEFAULT_SRI_LANKA_LOCATION.lat,
    lng: INITIAL_USERS[0]!.lng ?? DEFAULT_SRI_LANKA_LOCATION.lng,
    label: INITIAL_USERS[0]!.locationLabel ?? DEFAULT_SRI_LANKA_LOCATION.label,
    isLive: false,
  },

  role: 'customer',
  isLoading: false,
  customerTab: 'explore',
  custAudience: 'ALL',
  custSearch: '',
  custBookingTab: 'UPCOMING',

  ownerTab: 'dashboard',
  ownerDeskBranchId: 'br-1',

  managerBranchId: null,
  selectManagerBranch: (branchId) => {
    const state = get();
    if (state.role === 'manager' && canUseBranch(state, branchId)) set({ managerBranchId: branchId });
  },
  loggedInBarberId: 'st-1',

  categories: FIXED_SERVICE_CATEGORIES,

  masterServices: [
    {
      id: 'srv-1',
      ownerId: 'usr-owner-1',
      categoryId: 'cat-standard',
      name: 'Skin Fade & Precision Cut',
      price: 1500,
      duration: 30,
      tone: 'primary',
      imgLabel: 'Haircut',
      icon: 'cut-outline',
    },
    {
      id: 'srv-2',
      ownerId: 'usr-owner-1',
      categoryId: 'cat-standard',
      name: 'Ladies Layer Cut & Blow Dry',
      price: 2800,
      duration: 45,
      tone: 'danger',
      imgLabel: 'Styling',
      icon: 'color-wand-outline',
    },
    {
      id: 'srv-3',
      ownerId: 'usr-owner-1',
      categoryId: 'cat-standard',
      name: 'Royal Hot Towel Beard Sculpt',
      price: 850,
      duration: 20,
      tone: 'warning',
      imgLabel: 'Beard',
      icon: 'cut-outline',
    },
    {
      id: 'srv-4',
      ownerId: 'usr-owner-1',
      categoryId: 'cat-special',
      name: 'Ayurvedic Head & Neck Massage',
      price: 1600,
      duration: 25,
      tone: 'success',
      imgLabel: 'Spa',
      icon: 'sparkles-outline',
    },
    {
      id: 'srv-5',
      ownerId: 'usr-owner-1',
      categoryId: 'cat-package',
      name: 'Executive Grooming Package (Hair + Beard + Massage)',
      price: 3500,
      duration: 65,
      tone: 'purple',
      imgLabel: 'Package',
      icon: 'layers-outline',
    },
  ],

  formerStaff: {},
  staff: [
    {
      id: 'st-1',
      ownerId: 'usr-owner-1',
      userId: 'usr-barber-1',
      name: 'Amal Perera',
      phone: '077 000 0300',
      email: 'amal@gmail.com',
      username: 'amal',
      role: 'BARBER',
      specialty: 'Master Fade & Beard Artist',
      hasSmartphone: true,
      inviteStatus: 'ACCEPTED',
      assignedBranchId: 'br-1',
      isFavorite: true,
      commissionType: 'DAILY',
      commissionValue: 1500,
    },
    {
      id: 'st-2',
      ownerId: 'usr-owner-1',
      name: 'Saman Kumara',
      phone: '071 222 3344',
      role: 'BARBER',
      specialty: 'Classic Cut & Head Massage',
      hasSmartphone: false,
      inviteStatus: 'NO_PHONE',
      assignedBranchId: 'br-1',
      isFavorite: true,
      commissionType: 'FIXED',
      commissionValue: 600,
    },
    {
      id: 'st-3',
      ownerId: 'usr-owner-1',
      userId: 'usr-barber-3',
      name: 'Nethmi Fernando',
      phone: '076 888 9900',
      email: 'nethmi@gmail.com',
      username: 'nethmi',
      role: 'BARBER',
      specialty: 'Ladies Hair & Bridal Styling',
      hasSmartphone: true,
      inviteStatus: 'ACCEPTED',
      assignedBranchId: 'br-3',
      isFavorite: false,
      commissionType: 'PERCENT',
      commissionValue: 45,
    },
    {
      id: 'st-4',
      ownerId: 'usr-owner-1',
      name: 'Tharindu Silva',
      phone: '',
      role: 'BARBER',
      specialty: 'Scissor Cut & Beard Care',
      hasSmartphone: false,
      inviteStatus: 'NO_PHONE',
      assignedBranchId: 'br-2',
      isFavorite: false,
      commissionType: 'FIXED',
      commissionValue: 650,
    },
    {
      id: 'st-5',
      ownerId: 'usr-owner-1',
      userId: 'usr-rec-1',
      name: 'Samanthi De Silva',
      phone: '077 000 0400',
      email: 'samanthi@gmail.com',
      username: 'samanthi',
      role: 'RECEPTIONIST',
      specialty: 'Front Desk & Bookings',
      hasSmartphone: true,
      inviteStatus: 'ACCEPTED',
      assignedBranchId: 'br-1',
      isFavorite: false,
      commissionType: 'FIXED',
      commissionValue: 0,
    },
    {
      id: 'st-6',
      ownerId: 'usr-owner-1',
      userId: 'usr-manager-1',
      name: 'Dinuka Fernando',
      phone: '077 000 0500',
      email: 'dinuka@example.com',
      username: 'dinuka',
      role: 'MANAGER',
      specialty: '',
      hasSmartphone: true,
      inviteStatus: 'ACCEPTED',
      assignedBranchId: 'br-1',
      managedBranchIds: ['br-1', 'br-2'],
      isFavorite: false,
      commissionType: 'DAILY',
      commissionValue: 1800,
      bonusRate: 0,
    },
  ],

  branches: [
    {
      id: 'br-1',
      ownerId: 'usr-owner-1',
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Colombo 03',
      area: 'No. 42, Galle Road, Colombo 03',
      lat: 6.9062,
      lng: 79.8528,
      audience: 'BOTH',
      isOpenToday: true,
      openHours: 'Mon – Sun • 9:00 AM – 8:30 PM',
      rating: 4.9,
      isFavorite: true,
      description:
        'Flagship unisex grooming studio in Colombo 03 featuring private styling suites, hot-towel beard rituals, and relaxing Ayurvedic head spa treatments.',
      gallery: [
        { title: 'Main Styling Lounge', tone: 'primary' },
        { title: 'VIP Beard Station', tone: 'warning' },
        { title: 'Head Massage Suite', tone: 'success' },
      ],
      assignedServiceIds: ['srv-1', 'srv-2', 'srv-3', 'srv-4', 'srv-5'],
    },
    {
      id: 'br-2',
      ownerId: 'usr-owner-1',
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Kandy',
      area: 'No. 118, Peradeniya Road, Kandy',
      lat: 7.2833,
      lng: 80.6272,
      audience: 'MENS',
      isOpenToday: true,
      openHours: 'Tue – Sun • 9:30 AM – 8:00 PM',
      rating: 4.8,
      isFavorite: false,
      description:
        'Dedicated men’s barbershop in Kandy specializing in precision skin fades, classic scissor work, and traditional hot-towel shaves.',
      gallery: [
        { title: 'Kandy Barbershop Floor', tone: 'primary' },
        { title: 'Classic Chair Zone', tone: 'warning' },
      ],
      assignedServiceIds: ['srv-1', 'srv-3', 'srv-4', 'srv-5'],
    },
    {
      id: 'br-3',
      ownerId: 'usr-owner-1',
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Negombo',
      area: 'No. 19, Lewis Place, Negombo',
      lat: 7.2328,
      lng: 79.8414,
      audience: 'LADIES',
      isOpenToday: false,
      openHours: 'Wed – Mon • 9:00 AM – 7:30 PM',
      rating: 4.9,
      isFavorite: true,
      description:
        'Exclusive ladies’ hair & wellness sanctuary in Negombo offering precision cuts, blow-dry styling, keratin treatments, and rejuvenating head massages.',
      gallery: [
        { title: 'Ladies Styling Studio', tone: 'danger' },
        { title: 'Bridal & Spa Room', tone: 'purple' },
      ],
      assignedServiceIds: ['srv-2', 'srv-4'],
    },
  ],

  bookings: [
    {
      id: 'bk-101',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Kavindu Silva',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '3:30 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'IN_CHAIR',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-102',
      branchId: 'br-1',
      barberId: 'st-1',
      customerId: 'usr-cust-1',
      customerName: 'Nimal Perera',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '4:30 PM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 30,
      status: 'APPROVED',
      requestedTarget: 'BARBER',
      requestedBarberId: 'st-1',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-102b',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Channa Wickramasinghe',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '5:30 PM',
      serviceNames: ['Royal Hot Towel Beard Sculpt'],
      amount: 850,
      duration: 20,
      status: 'APPROVED',
      requestedTarget: 'BARBER',
      requestedBarberId: 'st-1',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-req-1',
      branchId: 'br-1',
      barberId: 'st-1',
      customerId: 'usr-cust-2',
      customerName: 'Ruwan Dias',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '5:00 PM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 35,
      status: 'PENDING',
      requestedTarget: 'BARBER',
      requestedBarberId: 'st-1',
      hasTightGap: true,
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-req-2',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Tharaka Senanayake',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '6:00 PM',
      serviceNames: ['Ayurvedic Head & Neck Massage'],
      amount: 1600,
      duration: 25,
      status: 'PENDING',
      requestedTarget: 'RECEPTIONIST',
      requestedBarberId: 'ANY',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-103',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Roshan Mendis',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '5:00 PM',
      serviceNames: ['Ayurvedic Head & Neck Massage'],
      amount: 1600,
      duration: 25,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: true,
    },
    {
      id: 'bk-104',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Dinesh Jayawardena',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '11:30 AM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 30,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      isWalkIn: false,
    },
    {
      id: 'bk-105',
      branchId: 'br-2',
      barberId: 'st-4',
      customerName: 'Charith Bandara',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: '1:00 PM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'COMPLETED',
      paymentMethod: 'CARD',
      isWalkIn: false,
    },
    {
      id: 'bk-106',
      branchId: 'br-1',
      barberId: 'st-1',
      customerId: 'usr-cust-1',
      customerName: 'Nimal Perera',
      dateKey: 'WEEK',
      isoDate: shiftIsoDate(getLocalTodayIso(), -4),
      timeSlot: '2:00 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'COMPLETED',
      paymentMethod: 'TRANSFER',
      isWalkIn: false,
    },
    {
      id: 'bk-107',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Kasun Perera',
      dateKey: 'YESTERDAY',
      isoDate: shiftIsoDate(getLocalTodayIso(), -1),
      timeSlot: '10:30 AM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      isWalkIn: false,
    },
    {
      id: 'bk-108',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Chathura Silva',
      dateKey: 'YESTERDAY',
      isoDate: shiftIsoDate(getLocalTodayIso(), -1),
      timeSlot: '3:00 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Ayurvedic Head & Neck Massage'],
      amount: 3100,
      duration: 55,
      status: 'COMPLETED',
      paymentMethod: 'CARD',
      isWalkIn: true,
    },
    {
      id: 'bk-109',
      branchId: 'br-2',
      barberId: 'st-4',
      customerName: 'Malith Jayasinghe',
      dateKey: 'YESTERDAY',
      isoDate: shiftIsoDate(getLocalTodayIso(), -1),
      timeSlot: '5:15 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      isWalkIn: false,
    },
    {
      id: 'bk-110',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Harsha Gunasekara',
      dateKey: 'WEEK',
      isoDate: shiftIsoDate(getLocalTodayIso(), -3),
      timeSlot: '4:15 PM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 30,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      isWalkIn: false,
    },
    {
      id: 'bk-111',
      branchId: 'br-3',
      barberId: 'st-3',
      customerName: 'Dilani Rajapaksha',
      dateKey: 'WEEK',
      isoDate: shiftIsoDate(getLocalTodayIso(), -5),
      timeSlot: '11:00 AM',
      serviceNames: ['Ladies Layer Cut & Blow Dry'],
      amount: 2800,
      duration: 45,
      status: 'COMPLETED',
      paymentMethod: 'CARD',
      isWalkIn: false,
    },
    {
      id: 'bk-112',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Supun Weerasinghe',
      dateKey: 'MONTH',
      isoDate: shiftIsoDate(getLocalTodayIso(), -11),
      timeSlot: '2:30 PM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      isWalkIn: false,
    },
    {
      id: 'bk-113',
      branchId: 'br-2',
      barberId: 'st-4',
      customerName: 'Asanka Lakmal',
      dateKey: 'MONTH',
      isoDate: shiftIsoDate(getLocalTodayIso(), -18),
      timeSlot: '6:00 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'COMPLETED',
      paymentMethod: 'TRANSFER',
      isWalkIn: false,
    },
    {
      id: 'bk-114',
      branchId: 'br-3',
      barberId: 'st-3',
      customerName: 'Hashini Perera',
      dateKey: 'MONTH',
      isoDate: shiftIsoDate(getLocalTodayIso(), -26),
      timeSlot: '1:30 PM',
      serviceNames: ['Ladies Layer Cut & Blow Dry', 'Ayurvedic Head & Neck Massage'],
      amount: 4400,
      duration: 70,
      status: 'COMPLETED',
      paymentMethod: 'CARD',
      isWalkIn: false,
    },
    // Past & Other Sample Bookings
    {
      id: 'bk-201',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Nuwan Kulasekara',
      dateKey: shiftIsoDate(getLocalTodayIso(), -2),
      isoDate: shiftIsoDate(getLocalTodayIso(), -2),
      timeSlot: '10:00 AM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-202',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Janith Liyanage',
      dateKey: shiftIsoDate(getLocalTodayIso(), -2),
      isoDate: shiftIsoDate(getLocalTodayIso(), -2),
      timeSlot: '11:30 AM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-203',
      branchId: 'br-2',
      barberId: 'st-4',
      customerName: 'Pradeep Ekanayake',
      dateKey: shiftIsoDate(getLocalTodayIso(), -2),
      isoDate: shiftIsoDate(getLocalTodayIso(), -2),
      timeSlot: '2:00 PM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 30,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-204',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Gayan Samarasinghe',
      dateKey: shiftIsoDate(getLocalTodayIso(), -3),
      isoDate: shiftIsoDate(getLocalTodayIso(), -3),
      timeSlot: '3:00 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Ayurvedic Head & Neck Massage'],
      amount: 3100,
      duration: 55,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-205',
      branchId: 'br-3',
      barberId: 'st-3',
      customerName: 'Sachini Rathnayake',
      dateKey: shiftIsoDate(getLocalTodayIso(), -3),
      isoDate: shiftIsoDate(getLocalTodayIso(), -3),
      timeSlot: '10:30 AM',
      serviceNames: ['Ladies Layer Cut & Blow Dry'],
      amount: 2800,
      duration: 45,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-206',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Lahiru Thirimanne',
      dateKey: shiftIsoDate(getLocalTodayIso(), -4),
      isoDate: shiftIsoDate(getLocalTodayIso(), -4),
      timeSlot: '4:00 PM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'NO_SHOW',
      paymentMethod: null,
      isWalkIn: false,
    },
  ],

  barberPayouts: [
    {
      id: 'pay-1',
      barberId: 'st-1',
      branchId: 'br-1',
      amount: 600,
      type: 'PARTIAL',
      date: getLocalTodayIso(),
    },
  ],
  dailyExpenses: [],
  openingPettyCash: {},
  closingPettyCashAdjustments: {},
  staffWorkdays: {},
  cashierVerifications: {},
  cashierReopenHistory: [],

  bookingFlow: {
    branchId: 'br-1',
    step: 1,
    barberId: 'ANY',
    activeCatId: 'ALL',
    selectedServiceIds: [],
    timeSlot: '',
  },
  bookingOverlayOpen: false,
  portfolioOverlayOpen: false,
  ownerBranchDetailId: null,

  setUserLocation: (loc, isLive = false) =>
    set((s) => ({
      userLocation: { ...loc, isLive },
      currentUser: {
        ...s.currentUser,
        lat: loc.lat,
        lng: loc.lng,
        locationLabel: loc.label,
      },
    })),

  finishSplash: () => set({ authStage: 'auth' }),

  signInWithPassword: async ({ identifier, password, rememberMe }) => {
    const contact = normalizeSlMobile(identifier) || normalizeProfileContact('email', identifier);
    if (!contact) return { ok: false, errorKey: 'ui.auth.errEnterIdentifier' };
    if (get().authStage !== 'auth') return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    const user = findUserByIdentifier(get().registeredUsers, contact, true);
    if (!user?.isRegistered) return { ok: false, errorKey: 'ui.auth.accountNotFound' };
    const attempt = ++authAttempt;

    try {
      if (!await matchesDemoPassword(user, password)) return { ok: false, errorKey: 'ui.auth.invalidCredentials' };
      return await openDemoSession(get, set, user, rememberMe, attempt);
    } catch {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
  },

  continueWithDemoProvider: async (provider, identityId, rememberMe) => {
    const state = get();
    const identity = demoProviderIdentities[provider]?.find((item) => item.id === identityId);
    if (state.authStage !== 'auth' || !identity) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    const attempt = ++authAttempt;
    const linked = state.registeredUsers.find((user) => user.isRegistered && user.demoProviders?.[provider] === identity.id);

    try {
      if (linked) return await openDemoSession(get, set, linked, rememberMe, attempt);
      const existing = findUserByIdentifier(state.registeredUsers, identity.email, false);
      set({ pendingDemoProvider: { provider, identity, rememberMe, linkUserId: existing?.id } });
      return { ok: true };
    } catch {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
  },

  linkDemoProvider: async (password) => {
    const state = get();
    const pending = state.pendingDemoProvider;
    const user = state.registeredUsers.find((item) => item.id === pending?.linkUserId && item.isRegistered);
    if (state.authStage !== 'auth' || !pending || !user || user.email.toLowerCase() !== pending.identity.email ||
      (user.demoProviders?.[pending.provider] && user.demoProviders[pending.provider] !== pending.identity.id)) {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
    const attempt = ++authAttempt;

    try {
      if (!await matchesDemoPassword(user, password)) return { ok: false, errorKey: 'ui.auth.invalidCredentials' };
      if (attempt !== authAttempt) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
      const linked = { ...user, demoProviders: { ...user.demoProviders, [pending.provider]: pending.identity.id } };
      const registeredUsers = get().registeredUsers.map((item) => item.id === user.id ? linked : item);
      await saveDemoDirectory({ ...get(), registeredUsers });
      return await openDemoSession(get, set, linked, pending.rememberMe, attempt, { registeredUsers });
    } catch {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
  },

  clearDemoProvider: () => {
    if (get().authStage !== 'auth') return;
    authAttempt++;
    set({ pendingDemoProvider: null });
  },

  cancelSignupVerification: () => {
    if (get().authStage !== 'otp') return;
    authAttempt++;
    set({ authStage: 'auth', pendingAuthDraft: null });
  },

  startSignUp: async ({ name, phone = '', email = '', password, confirmPassword, accountRole, location, salonName, salonLocations = [] }) => {
    const state = get();
    const provider = state.pendingDemoProvider;
    if (state.authStage !== 'auth' || provider?.linkUserId) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    const cleanName = name.trim();
    const cleanPhone = normalizeSlMobile(phone);
    const cleanEmail = provider?.identity.email ?? normalizeProfileContact('email', email);

    if (!cleanName) return { ok: false, errorKey: 'ui.auth.errFillRequired' };
    if ((accountRole === 'OWNER' || phone.trim()) && !cleanPhone) return { ok: false, errorKey: 'ui.auth.errInvalidPhone' };
    if (email.trim() && !cleanEmail) return { ok: false, errorKey: 'ui.auth.errInvalidEmail' };
    if (!cleanPhone && !cleanEmail) return { ok: false, errorKey: 'ui.auth.errEnterIdentifier' };
    if (password.length < DEMO_PASSWORD_MIN_LENGTH || password.length > DEMO_PASSWORD_MAX_LENGTH || !password.trim()) {
      return { ok: false, errorKey: 'ui.auth.passwordLength' };
    }
    if (password !== confirmPassword) return { ok: false, errorKey: 'ui.auth.passwordMismatch' };
    const account = resolveSignupAccount(state.registeredUsers, cleanPhone, cleanEmail, accountRole, Boolean(provider));
    if (account.errorKey) return { ok: false, errorKey: account.errorKey };

    const existingSalon = account.user?.accountRole === 'OWNER'
      ? state.branches.find((branch) => branch.ownerId === account.user?.id) : undefined;
    const creatingSalon = accountRole === 'OWNER' && !existingSalon;
    if (creatingSalon && !salonName?.trim()) return { ok: false, errorKey: 'ui.auth.errEnterSalonName' };
    const locations = creatingSalon ? validateSalonLocations(salonName ?? '', salonLocations) : undefined;
    if (locations === null) return { ok: false, errorKey: 'ui.salon.completeLocations' };
    const resolvedLoc = existingSalon
      ? { label: existingSalon.area, lat: existingSalon.lat, lng: existingSalon.lng }
      : locations?.[0]?.location ?? location;
    if (!resolvedLoc?.label.trim() || !Number.isFinite(resolvedLoc.lat) || !Number.isFinite(resolvedLoc.lng) ||
      Math.abs(resolvedLoc.lat) > 90 || Math.abs(resolvedLoc.lng) > 180) {
      return { ok: false, errorKey: 'ui.auth.errPickCustomerLocation' };
    }

    const attempt = ++authAttempt;
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (attempt !== authAttempt) return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
      const passwordVerifier = makeDemoPasswordVerifier(password);
      const [identifier = '', nextIdentifier] = [cleanPhone, provider ? '' : cleanEmail].filter(Boolean);
      const draft: PendingAuthDraft = {
        identifier, nextIdentifier, name: cleanName, phone: cleanPhone, email: cleanEmail, accountRole,
        salonName: existingSalon ? account.user?.salonName ?? existingSalon.groupName : salonName?.trim() || undefined,
        location: resolvedLoc, salonLocations: locations, passwordVerifier,
      };
      if (!identifier) return await completeDemoSignup(get, set, draft, attempt);
      set({ pendingAuthDraft: draft, authStage: 'otp' });
      return { ok: true };
    } catch {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
  },

  verifyOtpAndEnter: async (code) => {
    const state = get();
    const draft = state.pendingAuthDraft;
    if (code.trim() !== DEMO_PROFILE_CODE || state.authStage !== 'otp' || !draft) {
      return { ok: false, errorKey: 'ui.auth.errInvalidOtp' };
    }
    if (draft.nextIdentifier) {
      set({ pendingAuthDraft: { ...draft, identifier: draft.nextIdentifier, nextIdentifier: undefined } });
      return { ok: true };
    }

    try {
      return await completeDemoSignup(get, set, draft, ++authAttempt);
    } catch {
      return { ok: false, errorKey: 'ui.auth.sessionUnavailable' };
    }
  },

  renewDemoSession: () => {
    const { authStage, demoSession } = get();
    if (authStage !== 'signedIn' || !demoSession || demoSession.expiresAt > Date.now()) return;
    if (!demoSession.refreshId) {
      get().signOutToAuth();
      return;
    }
    const renewed = issueDemoSession(demoSession.userId, true);
    set({ demoSession: renewed });
    void saveRememberedDemoSession(renewed).catch(() => {});
  },

  quickDemoLogin: (role) => {
    authAttempt++;
    const s = get();
    let user = s.registeredUsers[0]!;
    let loggedInBarberId = s.loggedInBarberId;

    if (role === 'superAdmin') {
      const admin = s.registeredUsers.find((u) => u.isSuperAdmin);
      if (!admin) return;
      user = admin;
    } else if (role === 'owner') {
      user = s.registeredUsers.find((u) => u.id === 'usr-owner-1') ?? user;
    } else if (role === 'barber') {
      user = s.registeredUsers.find((u) => u.id === 'usr-barber-1') ?? user;
      loggedInBarberId = 'st-1';
    } else if (role === 'receptionist') {
      user = s.registeredUsers.find((u) => u.id === 'usr-rec-1') ?? user;
    } else if (role === 'manager') {
      user = s.registeredUsers.find((u) => u.id === 'usr-manager-1') ?? user;
    } else {
      user = s.registeredUsers.find((u) => u.id === 'usr-cust-1') ?? user;
    }

    if (s.demoSession?.refreshId) void saveRememberedDemoSession(null).catch(() => {});
    get().triggerSkeleton(300);
    set({
      currentUser: user,
      demoSession: null,
      pendingAuthDraft: null,
      pendingDemoProvider: null,
      role,
      loggedInBarberId,
      managerBranchId: null,
      authStage: 'signedIn',
      customerTab: 'explore',
      ownerTab: 'dashboard',
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
    });
  },

  signOutToAuth: () => {
    authAttempt++;
    void saveRememberedDemoSession(null).catch(() => {});
    set({
      authStage: 'auth',
      demoSession: null,
      pendingAuthDraft: null,
      pendingDemoProvider: null,
      profileContactChallenge: null,
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
    });
  },

  updateCurrentUser: (patch) => {
    const state = get();
    if (state.authStage !== 'signedIn' || !patch.name.trim()) return false;
    set(updateProfile(state, {
      name: patch.name.trim(),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
    }));
    return true;
  },

  requestProfileContactChange: (field, input) => {
    if (field !== 'phone' && field !== 'email') return 'invalid';
    const state = get();
    const value = normalizeProfileContact(field, input);
    if (state.authStage !== 'signedIn' || !value || value === normalizeProfileContact(field, state.currentUser[field])) return 'invalid';
    const walkInUser = claimableWalkInUser(state, field, value);
    if (profileContactInUse(state, field, value, walkInUser?.id)) return 'duplicate';
    if (state.currentUser.isSuperAdmin) {
      set({ ...updateProfile(state, { [field]: value }), profileContactChallenge: null });
      return 'saved';
    }
    set({ profileContactChallenge: { userId: state.currentUser.id, field, value, expiresAt: Date.now() + 300_000, attempts: 0 } });
    return 'verify';
  },

  verifyProfileContactChange: (code) => {
    const state = get();
    const challenge = state.profileContactChallenge;
    if (!challenge || state.authStage !== 'signedIn' || challenge.userId !== state.currentUser.id ||
      challenge.expiresAt <= Date.now() || challenge.attempts >= 5) {
      set({ profileContactChallenge: null });
      return 'expired';
    }
    if (code.trim() !== DEMO_PROFILE_CODE) {
      set({ profileContactChallenge: { ...challenge, attempts: challenge.attempts + 1 } });
      return 'invalid';
    }
    const { field, value } = challenge;
    const walkInUser = claimableWalkInUser(state, field, value);
    if (profileContactInUse(state, field, value, walkInUser?.id)) {
      set({ profileContactChallenge: null });
      return 'duplicate';
    }
    const updated = updateProfile(state, { [field]: value });
    const bookings = walkInUser ? state.bookings.map((booking) => booking.isWalkIn && booking.customerId === walkInUser.id
      ? { ...booking, customerId: updated.currentUser.id } : booking) : state.bookings;
    const registeredUsers = walkInUser ? updated.registeredUsers.filter((user) => user.id !== walkInUser.id) : updated.registeredUsers;
    set({ ...updated, bookings, registeredUsers, profileContactChallenge: null });
    return 'saved';
  },

  cancelProfileContactChange: () => set({ profileContactChallenge: null }),

  acceptMyStaffInvite: (staffId) => {
    const s = get();
    const target = s.staff.find((st) => st.id === staffId);
    if (s.authStage !== 'signedIn' || !target || target.inviteStatus !== 'PENDING' || target.userId !== s.currentUser.id) return false;
    const branchId = target.assignedBranchId;
    const member = { ...target, userId: s.currentUser.id, phone: s.currentUser.phone || target.phone };
    if (hasStaffBookingsOutsideBranch(member, branchId, s.bookings, s.staff, getLocalTodayIso())) return false;

    const nextRole = staffWorkspaceRoles[target.role];
    get().triggerSkeleton(280);
    set((state) => ({
      staff: state.staff.map((st) =>
        st.id === staffId
          ? {
              ...st,
              inviteStatus: 'ACCEPTED',
              userId: state.currentUser.id,
              assignedBranchId: branchId,
            }
          : st,
      ),
      role: nextRole,
      loggedInBarberId: target.role === 'BARBER' ? target.id : state.loggedInBarberId,
      managerBranchId: null,
    }));
    return true;
  },

  declineMyStaffInvite: (staffId) =>
    set((s) => s.authStage === 'signedIn' ? {
      staff: s.staff.filter((st) => st.id !== staffId || st.userId !== s.currentUser.id || st.inviteStatus !== 'PENDING'),
    } : s),

  triggerSkeleton: (durationMs = 260) => {
    if (loadingTimer) clearTimeout(loadingTimer);
    set({ isLoading: true });
    loadingTimer = setTimeout(() => {
      set({ isLoading: false });
      loadingTimer = null;
    }, durationMs);
  },

  switchRole: (role) => {
    const state = get();
    if (state.authStage !== 'signedIn' ||
      (role === 'superAdmin' && !state.currentUser.isSuperAdmin) ||
      (role === 'owner' && state.currentUser.accountRole !== 'OWNER') ||
      ((role === 'barber' || role === 'receptionist' || role === 'manager') &&
        !getStaffWorkspaceMember({ ...state, role }))) return;
    get().triggerSkeleton(260);
    set({
      role,
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
    });
  },

  reviewSalon: (branchId, action) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'superAdmin' || !state.currentUser.isSuperAdmin) return false;
    const branch = state.branches.find((item) => item.id === branchId && !item.archived);
    if (!branch) return false;
    const pending = branch.publicationStatus === 'PENDING';
    const rejected = branch.publicationStatus === 'REJECTED';
    if (rejected || ((action === 'accept' || action === 'reject') && !pending) ||
      (action === 'hold' && branch.onHold) || (action === 'resume' && !branch.onHold)) return false;
    set({ branches: state.branches.map((item) => {
      if (!isSameSalon(item, branch)) return item;
      if (action === 'accept') return { ...item, publicationStatus: 'PUBLISHED', onHold: false };
      if (action === 'reject') return { ...item, publicationStatus: 'REJECTED', onHold: false };
      return { ...item, onHold: action === 'hold' };
    }) });
    return true;
  },

  renameSalon: (branchId, input) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'superAdmin' || !state.currentUser.isSuperAdmin) return false;
    const name = input.trim();
    const branch = state.branches.find((item) => item.id === branchId);
    if (!name || !branch) return false;
    set({
      branches: state.branches.map((item) => {
        if (!isSameSalon(item, branch)) return item;
        const prefix = item.groupName + ' — ';
        const branchName = item.name === item.groupName ? name
          : item.name.startsWith(prefix) ? name + ' — ' + item.name.slice(prefix.length) : item.name;
        return { ...item, groupName: name, name: branchName };
      }),
      registeredUsers: state.registeredUsers.map((user) => user.id === branch.ownerId && user.salonName === branch.groupName
        ? { ...user, salonName: name } : user),
    });
    return true;
  },

  createSalonAsAdmin: ({ name, ownerName, phone, locations }) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'superAdmin' || !state.currentUser.isSuperAdmin) return false;
    const salonName = name.trim();
    const ownerPhone = normalizeSlMobile(phone);
    const validLocations = validateSalonLocations(salonName, locations);
    if (!salonName || !ownerName.trim() || !ownerPhone || !validLocations) return false;

    const existing = state.registeredUsers.find((user) => normalizeSlMobile(user.phone) === ownerPhone);
    if (existing?.isSuperAdmin) return false;
    const firstLocation = validLocations[0]!.location;
    const owner: RegisteredUser = {
      id: `usr-owner-${ownerPhone}`,
      email: '',
      username: `owner_${ownerPhone}`,
      name: ownerName.trim(),
      phone: ownerPhone,
      isRegistered: false,
      lat: firstLocation.lat,
      lng: firstLocation.lng,
      locationLabel: firstLocation.label,
      ...existing,
      accountRole: 'OWNER',
      salonName: existing?.salonName ?? salonName,
    };
    set({
      registeredUsers: existing ? state.registeredUsers.map((user) => user.id === owner.id ? owner : user)
        : [...state.registeredUsers, owner],
      branches: [...state.branches, ...createSalonLocations(owner.id, salonName, validLocations, 'PUBLISHED')],
    });
    return true;
  },

  switchCustomerTab: (customerTab) => {
    get().triggerSkeleton(200);
    set({ customerTab, });
  },

  setCustAudience: (custAudience) => {
    get().triggerSkeleton(180);
    set({ custAudience });
  },

  setCustSearch: (custSearch) => set({ custSearch }),

  setCustBookingTab: (custBookingTab) => {
    get().triggerSkeleton(180);
    set({ custBookingTab });
  },

  toggleSalonFav: (branchId) => {
    const state = get();
    if (state.authStage !== 'signedIn' || !state.branches.some((branch) => branch.id === branchId && isPublishedBranch(branch))) return false;
    const ids = state.currentUser.favoriteBranchIds ?? [];
    const added = !ids.includes(branchId);
    set(updateProfile(state, { favoriteBranchIds: added ? [...ids, branchId] : ids.filter((id) => id !== branchId) }));
    return added;
  },

  toggleBarberFav: (barberId) => {
    const state = get();
    if (state.authStage !== 'signedIn' || !state.staff.some((member) => member.id === barberId && canTakeBookings(member))) return false;
    const ids = state.currentUser.favoriteStaffIds ?? [];
    const added = !ids.includes(barberId);
    set(updateProfile(state, { favoriteStaffIds: added ? [...ids, barberId] : ids.filter((id) => id !== barberId) }));
    return added;
  },

  cancelBooking: (bookingId) => {
    const state = get();
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || !canChangeCustomerBooking(state, booking) || !canCustomerChangeBookingTime(booking)) return false;
    set({ bookings: state.bookings.map((item) => item.id === bookingId ? canceledBooking(item) : item) });
    return true;
  },

  openRescheduleBookingFlow: (bookingId) => {
    const state = get();
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || booking.isWalkIn || !canChangeCustomerBooking(state, booking) || !canCustomerChangeBookingTime(booking)) return false;
    const branch = state.branches.find((item) => item.id === booking.branchId && isPublishedBranch(item));
    if (!branch || drawerClosed(state, branch.id, getLocalTodayIso())) return false;
    const services = state.masterServices.filter((service) => branch.assignedServiceIds.includes(service.id));
    const serviceIds = bookingServiceIds(booking, services);
    if (!serviceIds.length) return false;
    set({
      bookingFlow: {
        branchId: branch.id,
        step: 3,
        barberId: booking.requestedBarberId || booking.barberId || 'ANY',
        activeCatId: 'ALL',
        selectedServiceIds: serviceIds,
        timeSlot: '',
        reschedulingBookingId: booking.id,
      },
      bookingOverlayOpen: true,
      portfolioOverlayOpen: false,
    });
    return true;
  },

  openFullScreenSalonBooking: (branchId, preselectedBarberId = 'ANY') => {
    const s = get();
    const br = s.branches.find((b) => b.id === branchId && isPublishedBranch(b));
    if (!br) return;
    set({
      bookingFlow: {
        branchId: br.id,
        step: 1,
        barberId: preselectedBarberId,
        activeCatId: 'ALL',
        selectedServiceIds: [],
        timeSlot: '',
        reschedulingBookingId: null,
      },
      bookingOverlayOpen: true,
      portfolioOverlayOpen: false,
    });
  },

  closeFullScreenSalonBooking: () => set({ bookingOverlayOpen: false, portfolioOverlayOpen: false }),
  openFullScreenSalonPortfolio: () => {
    const state = get();
    if (state.branches.some((branch) => branch.id === state.bookingFlow.branchId && isPublishedBranch(branch))) {
      set({ portfolioOverlayOpen: true });
    }
  },
  closeFullScreenSalonPortfolio: () => set({ portfolioOverlayOpen: false }),

  goToBookingStep: (step) =>
    set((s) => ({
      bookingFlow: { ...s.bookingFlow, step },
    })),

  setBookingBarber: (barberId) =>
    set((s) => ({
      bookingFlow: {
        ...s.bookingFlow,
        barberId,
        selectedServiceIds: s.bookingFlow.selectedServiceIds.filter((id) => {
          const services = s.staff.find((member) => member.id === barberId)?.assignedServiceIds;
          return !services || services.includes(id);
        }),
      },
    })),

  setBookingCategory: (activeCatId) =>
    set((s) => ({
      bookingFlow: { ...s.bookingFlow, activeCatId },
    })),

  toggleBookingService: (serviceId) =>
    set((s) => {
      const exists = s.bookingFlow.selectedServiceIds.includes(serviceId);
      const selectedServiceIds = exists
        ? s.bookingFlow.selectedServiceIds.filter((id) => id !== serviceId)
        : [...s.bookingFlow.selectedServiceIds, serviceId];
      return {
        bookingFlow: { ...s.bookingFlow, selectedServiceIds },
      };
    }),

  setBookingTimeSlot: (timeSlot) =>
    set((s) => ({
      bookingFlow: { ...s.bookingFlow, timeSlot },
    })),

  confirmCustomerAppointment: () => {
    const s = get();
    const br = s.branches.find((b) => b.id === s.bookingFlow.branchId && isPublishedBranch(b));
    if (s.authStage !== 'signedIn' || s.role !== 'customer' || !br) return null;
    const branchBarbers = s.staff.filter(
      (st) => canTakeBookings(st) && st.assignedBranchId === br.id,
    );
    const chosenBarberId = s.bookingFlow.barberId;
    const ids = s.bookingFlow.selectedServiceIds;
    const picked = s.masterServices.filter((service) => ids.includes(service.id) &&
      br.assignedServiceIds.includes(service.id) && !service.archived && service.ownerId === br.ownerId);
    const slot = s.bookingFlow.timeSlot;
    const now = new Date();
    const todayIso = getLocalTodayIso(now);
    if (drawerClosed(s, br.id, todayIso)) return null;
    const reschedulingId = s.bookingFlow.reschedulingBookingId;
    const previous = reschedulingId ? s.bookings.find((booking) => booking.id === reschedulingId) : undefined;
    if ((reschedulingId && (!previous || previous.isWalkIn || previous.branchId !== br.id ||
      !canChangeCustomerBooking(s, previous) || !canCustomerChangeBookingTime(previous, now))) || !picked.length || picked.length !== ids.length) return null;
    const previousIds = previous ? bookingServiceIds(previous, picked) : [];
    const keepOriginalServices = previous && previousIds.length === ids.length && previousIds.every((id) => ids.includes(id));
    const amount = keepOriginalServices ? previous.amount : picked.reduce((sum, service) => sum + service.price, 0);
    const duration = keepOriginalServices ? previous.duration : picked.reduce((sum, service) => sum + service.duration, 0);
    const eligible = branchBarbers.filter((member) => canTakeWalkInServices(member, picked.map((service) => service.id)));
    const fit = evaluateTodayCustomerSlots({
      branchId: br.id, barberId: chosenBarberId, durationMinutes: duration, barbers: eligible,
      bookings: s.bookings, ignoreBookingId: reschedulingId, windows: getBranchBookingWindows(br, now), now,
    }).find((item) => item.slot === slot);
    if (!fit || fit.state === 'CONFLICT' || !fit.recommendedBarberId) return null;
    const barberId = fit.recommendedBarberId;
    const chosenBarber = chosenBarberId === 'ANY' ? undefined : eligible.find((member) => member.id === barberId);
    const routedTo: BookingRequestTarget = chosenBarber?.hasSmartphone && chosenBarber.inviteStatus === 'ACCEPTED'
      ? 'BARBER' : 'RECEPTIONIST';

    if (reschedulingId) {
      set((state) => ({
        bookings: state.bookings.map((b) =>
          b.id === reschedulingId
            ? {
                ...b,
                branchId: br.id,
                barberId,
                requestedBarberId: chosenBarberId,
                requestedTarget: routedTo,
                hasTightGap: fit.state === 'TIGHT_GAP',
                isoDate: todayIso,
                dateKey: 'TODAY',
                timeSlot: slot,
                status: 'PENDING',
                suggestedTimeSlot: undefined,
                suggestedBarberId: undefined,
                suggestedNote: undefined,
                serviceIds: ids,
                serviceNames: keepOriginalServices ? b.serviceNames : picked.map((service) => service.name),
                amount,
                duration,
              }
            : b,
        ),
        bookingOverlayOpen: false,
        portfolioOverlayOpen: false,
        customerTab: 'bookings',
        custBookingTab: 'UPCOMING',
      }));
      return { slot, isReschedule: true, routedTo };
    }

    const newBooking: SalonBooking = {
      id: `bk-${Date.now()}-appointment-${++appointmentSequence}`,
      branchId: br.id,
      barberId,
      requestedBarberId: chosenBarberId,
      requestedTarget: routedTo,
      hasTightGap: fit.state === 'TIGHT_GAP',
      customerId: s.currentUser.id,
      customerName: s.currentUser.name,
      dateKey: 'TODAY',
      isoDate: todayIso,
      timeSlot: slot,
      serviceIds: picked.map((service) => service.id),
      serviceNames: picked.map((srv) => srv.name),
      amount,
      duration,
      status: 'PENDING',
      paymentMethod: null,
      isWalkIn: false,
    };

    set((state) => ({
      bookings: [newBooking, ...state.bookings],
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      customerTab: 'bookings',
      custBookingTab: 'UPCOMING',
    }));
    return { slot, isReschedule: false, routedTo };
  },

  approveBookingRequest: (bookingId, assignedBarberId) => {
    const s = get();
    const target = s.bookings.find((b) => b.id === bookingId);
    const member = getStaffWorkspaceMember(s);
    const br = s.branches.find((branch) => branch.id === target?.branchId);
    const now = new Date();
    const today = getLocalTodayIso(now);
    if (!target || !br || !canUseBranch(s, br.id) || drawerClosed(s, br.id, today) || getBookingIsoDate(target) !== today || target.status !== 'PENDING' || !canReviewRequest(target, s.role, member)) {
      return { ok: false, customerName: '' };
    }

    const finalBarberId = assignedBarberId || (s.role === 'barber' ? member?.id : target.barberId);
    if (!finalBarberId || !canAssignStaffBooking(s.role, member, target.branchId, finalBarberId)) {
      return { ok: false, customerName: target.customerName };
    }
    const windows = getDeskBookingWindows(br, now);
    if (!slotFitsWorkingHours(target.timeSlot, target.duration, windows, now)) return { ok: false, customerName: target.customerName };
    const fit = checkBarberIntervalFit({
      startMinutes: parseTimeSlotToMinutes(target.timeSlot),
      durationMinutes: target.duration,
      barberId: finalBarberId,
      branchId: target.branchId,
      bookings: s.bookings,
      ignoreBookingId: target.id,
      todayIso: today,
      windows,
    });

    const candidate = s.staff.find((item) => item.id === finalBarberId);
    if (!candidate || !canTakeBookings(candidate) || candidate.assignedBranchId !== target.branchId ||
      !coversBooking(candidate, target, s.masterServices) || fit.state === 'CONFLICT') {
      return { ok: false, customerName: target.customerName };
    }

    let shiftedCustomerName: string | undefined;
    let shiftMinutes: number | undefined;
    let shiftedToSlot: string | undefined;
    const affectedId =
      fit.state === 'TIGHT_GAP' && fit.affectedBooking && fit.shiftMinutes > 0
        ? fit.affectedBooking.id
        : null;

    if (affectedId && fit.affectedBooking) {
      shiftMinutes = fit.shiftMinutes;
      shiftedCustomerName = fit.affectedBooking.customerName;
      shiftedToSlot = formatMinutesToTimeSlot(
        parseTimeSlotToMinutes(fit.affectedBooking.timeSlot) + fit.shiftMinutes,
      );
    }

    set((state) => ({
      bookings: state.bookings.map((b) => {
        if (b.id === bookingId) {
          return {
            ...b,
            barberId: finalBarberId,
            status: 'APPROVED',
            hasTightGap: false,
            suggestedTimeSlot: undefined,
            suggestedBarberId: undefined,
            suggestedNote: undefined,
          };
        }
        if (affectedId && b.id === affectedId && shiftedToSlot && shiftMinutes) {
          return {
            ...b,
            timeSlot: shiftedToSlot,
            shiftedByMinutes: shiftMinutes,
          };
        }
        return b;
      }),
    }));

    return {
      ok: true,
      customerName: target.customerName,
      shiftedCustomerName,
      shiftMinutes,
      shiftedToSlot,
    };
  },

  suggestBookingTime: (bookingId, newTimeSlot, assignedBarberId, note) => {
    const state = get();
    const target = state.bookings.find((b) => b.id === bookingId && b.status === 'PENDING');
    const member = getStaffWorkspaceMember(state);
    const barberId = assignedBarberId || (state.role === 'barber' ? member?.id : target?.barberId);
    const barber = state.staff.find((item) => item.id === barberId);
    const branch = state.branches.find((item) => item.id === target?.branchId);
    const now = new Date();
    const today = getLocalTodayIso(now);
    if (!target || !branch || !canUseBranch(state, branch.id) || drawerClosed(state, branch.id, today) || getBookingIsoDate(target) !== today || !barber || !canTakeBookings(barber) || barber.assignedBranchId !== target.branchId ||
      !canReviewRequest(target, state.role, member) || !canAssignStaffBooking(state.role, member, target.branchId, barber.id) ||
      !coversBooking(barber, target, state.masterServices)) return false;
    const windows = getDeskBookingWindows(branch, now);
    if (!slotFitsWorkingHours(newTimeSlot, target.duration, windows, now)) return false;
    const fit = checkBarberIntervalFit({
      startMinutes: parseTimeSlotToMinutes(newTimeSlot),
      durationMinutes: target.duration,
      barberId: barber.id,
      branchId: target.branchId,
      bookings: state.bookings,
      ignoreBookingId: target.id,
      todayIso: today,
      windows,
    });
    if (fit.state === 'CONFLICT' || fit.overlapMinutes > 0) return false;
    set((s) => {
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: 'SUGGESTED',
                suggestedTimeSlot: newTimeSlot,
                suggestedBarberId: barber.id,
                suggestedNote: note?.trim() || undefined,
              }
            : b,
        ),
      };
    });
    return true;
  },

  acceptSuggestedTime: (bookingId) => {
    const state = get();
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || booking.status !== 'SUGGESTED' || !booking.suggestedTimeSlot || !canChangeCustomerBooking(state, booking)) return false;
    const branch = state.branches.find((item) => item.id === booking.branchId && !item.archived);
    const barberId = booking.suggestedBarberId ?? booking.barberId;
    const barber = state.staff.find((member) => member.id === barberId && member.assignedBranchId === branch?.id);
    const now = new Date();
    const today = getLocalTodayIso(now);
    if (!branch || !barber || !canTakeBookings(barber) || !coversBooking(barber, booking, state.masterServices) ||
      getBookingIsoDate(booking) !== today || drawerClosed(state, branch.id, today)) return false;
    const windows = getDeskBookingWindows(branch, now);
    if (!slotFitsWorkingHours(booking.suggestedTimeSlot, booking.duration, windows, now)) return false;
    const fit = checkBarberIntervalFit({
      startMinutes: parseTimeSlotToMinutes(booking.suggestedTimeSlot), durationMinutes: booking.duration,
      barberId, branchId: branch.id, bookings: state.bookings, ignoreBookingId: bookingId, todayIso: today, windows,
    });
    if (fit.state === 'CONFLICT' || fit.overlapMinutes > 0) return false;
    set({ bookings: state.bookings.map((item) => item.id === bookingId ? {
      ...item,
      barberId,
      timeSlot: booking.suggestedTimeSlot!,
      status: 'APPROVED',
      hasTightGap: false,
      suggestedTimeSlot: undefined,
      suggestedBarberId: undefined,
      suggestedNote: undefined,
    } : item) });
    return true;
  },

  rejectBookingRequest: (bookingId, reason) => {
    const state = get();
    const target = state.bookings.find((item) => item.id === bookingId);
    if (!target || !canUseBranch(state, target.branchId) || target.status !== 'PENDING' ||
      !canDeclineRequest(target, state.role, getStaffWorkspaceMember(state))) return false;
    set({
      bookings: state.bookings.map((item) => item.id === bookingId ? {
        ...item, status: 'REJECTED', rejectionReason: reason?.trim() || undefined, suggestedTimeSlot: undefined,
      } : item),
    });
    return true;
  },

  switchOwnerTab: (ownerTab) => {
    get().triggerSkeleton(220);
    set({ ownerTab, ownerBranchDetailId: null });
  },

  setOwnerDeskBranch: (ownerDeskBranchId) => {
    get().triggerSkeleton(200);
    set({ ownerDeskBranchId });
  },

  openOwnerBranchDetail: (branchId) => {
    const state = get();
    if (state.role === 'owner' && canUseBranch(state, branchId)) {
      set({ ownerBranchDetailId: branchId });
    }
  },
  closeOwnerBranchDetail: () => set({ ownerBranchDetailId: null }),

  setBranchAudience: (branchId, audience) =>
    set((state) => state.role === 'owner' && canUseBranch(state, branchId)
      ? { branches: state.branches.map((branch) => branch.id === branchId ? { ...branch, audience } : branch) } : state),

  setBranchOpenStatus: (branchId, open) => {
    const state = get();
    const branch = state.branches.find((item) => item.id === branchId && isOwnedBranch(item, state.currentUser.id));
    if (state.role !== 'owner' || !branch || !canUseBranch(state, branchId)) return { ok: false, pendingCount: 0 };
    const today = getLocalTodayIso();
    const pendingCount = open ? 0 : countBranchBookingsBlockingClose(state.bookings, branchId, today);
    if (pendingCount > 0) return { ok: false, pendingCount };
    set((current) => ({
      branches: current.branches.map((item) => item.id === branchId
        ? { ...item, isOpenToday: open, manualStatus: open, manualStatusDate: today }
        : item),
    }));
    return { ok: true, pendingCount: 0 };
  },
  setOnlineBookingsPaused: (branchId, onlineBookingsPaused) => set((state) => {
    if (state.role !== 'owner' || !canUseBranch(state, branchId)) return state;
    return {
      branches: state.branches.map((branch) => branch.id === branchId
        ? { ...branch, onlineBookingsPaused } : branch),
    };
  }),

  toggleBranchService: (branchId, serviceId) => {
    const state = get();
    const branch = state.branches.find((item) => item.id === branchId);
    const service = state.masterServices.find((item) => item.id === serviceId && !item.archived && item.ownerId === state.currentUser.id);
    if (!branch || !service || state.role !== 'owner' || !canUseBranch(state, branchId)) return false;
    const assigned = branch.assignedServiceIds.includes(serviceId);
    if (assigned && serviceHasActiveBookings(state, service, [branchId])) return false;
    const assignedServiceIds = assigned ? branch.assignedServiceIds.filter((id) => id !== serviceId) : [...branch.assignedServiceIds, serviceId];
    set({ branches: state.branches.map((item) => item.id === branchId ? { ...item, assignedServiceIds } : item) });
    return true;
  },

  toggleBranchBarber: (branchId, barberId) => {
    const member = get().staff.find((item) => item.id === barberId);
    if (member?.role === 'MANAGER') {
      const branches = getManagedBranchIds(member);
      if (!branches.includes(branchId)) return false;
      return get().assignManagerBranches(barberId, branches, branchId, member.assignedBranchId !== branchId || !canTakeBookings(member));
    }
    return get().assignStaffBranch(barberId, member?.assignedBranchId === branchId ? null : branchId);
  },

  updateBranchDetails: (branchId, patch) => {
    const state = get();
    if (state.role !== 'owner' || !canUseBranch(state, branchId) ||
      (patch.workingHours && !isValidBranchHours(patch.workingHours))) return false;
    const phone = patch.publicPhone?.trim();
    const publicPhone = phone ? getDialablePhone(phone) : undefined;
    if (phone && !publicPhone) return false;
    const updated = patch.publicPhone === undefined ? patch : { ...patch, publicPhone };
    set({ branches: state.branches.map((branch) => branch.id === branchId ? { ...branch, ...updated } : branch) });
    return true;
  },

  createBranch: ({ name, area, lat, lng, description, audience, salonBranchId }) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || !name.trim() || !area.trim()) return false;
    const owned = state.branches.filter((branch) => isOwnedBranch(branch, state.currentUser.id));
    const salon = salonBranchId ? owned.find((branch) => branch.id === salonBranchId) : owned[0];
    if ((salonBranchId && !salon) || (!salonBranchId && salon && owned.some((branch) => !isSameSalon(salon, branch)))) return false;
    const valid = validateSalonLocations(state.currentUser.salonName || name, [{
      name, location: { label: area, lat: lat ?? DEFAULT_SRI_LANKA_LOCATION.lat, lng: lng ?? DEFAULT_SRI_LANKA_LOCATION.lng },
    }]);
    if (!valid) return false;
    const created = createSalonLocations(state.currentUser.id, state.currentUser.salonName || name, valid, salon?.publicationStatus ?? 'PENDING')[0]!;
    set({ branches: [...state.branches, {
      ...created,
      businessId: salon ? salon.businessId : created.businessId,
      publicationStatus: salon ? salon.publicationStatus : created.publicationStatus,
      onHold: salon?.onHold,
      groupName: salon?.groupName ?? created.groupName,
      audience,
      description,
    }] });
    return true;
  },

  removeBranch: (branchId) => {
    const state = get();
    if (state.role !== 'owner' || !canUseBranch(state, branchId)) return 'unavailable';
    if (countBranchBookingsBlockingClose(state.bookings, branchId, getLocalTodayIso()) > 0) return 'activeBookings';
    const fallback = state.branches.find((branch) => branch.id !== branchId && !branch.archived &&
      isOwnedBranch(branch, state.currentUser.id));
    set({
      branches: state.branches.map((branch) => branch.id === branchId ? { ...branch, archived: true } : branch),
      staffWorkdays: captureWorkdays(state, state.staff.filter((member) => member.assignedBranchId === branchId)),
      staff: state.staff.map((member) => {
        const managed = getManagedBranchIds(member);
        const managedBranchIds = managed.filter((id) => id !== branchId);
        return member.assignedBranchId === branchId || managed.includes(branchId) ? {
          ...member,
          assignedBranchId: member.assignedBranchId === branchId ? managedBranchIds[0] ?? null : member.assignedBranchId,
          managedBranchIds: member.role === 'MANAGER' ? managedBranchIds : undefined,
        } : member;
      }),
      ownerBranchDetailId: state.ownerBranchDetailId === branchId ? null : state.ownerBranchDetailId,
      ownerDeskBranchId: state.ownerDeskBranchId === branchId ? fallback?.id ?? '' : state.ownerDeskBranchId,
    });
    return 'archived';
  },

  addMasterService: ({ name, categoryId, price, duration }) => {
    const state = get();
    if (!canManageServices(state, { name, categoryId, price, duration })) return false;
    set({ masterServices: [{
      id: `srv-${Date.now()}-${++serviceSequence}`,
      ownerId: state.currentUser.id,
      categoryId,
      name: name.trim(),
      price: roundMoney(price),
      duration,
      tone: categoryId === 'cat-package' ? 'purple' : categoryId === 'cat-special' ? 'warning' : 'primary',
      imgLabel: name.trim().split(' ')[0]!,
      icon: categoryId === 'cat-package' ? 'layers-outline' : categoryId === 'cat-special' ? 'sparkles-outline' : 'cut-outline',
    }, ...state.masterServices] });
    return true;
  },

  updateMasterService: (serviceId, { name, categoryId, price, duration }) => {
    const state = get();
    const previous = state.masterServices.find((service) => service.id === serviceId && service.ownerId === state.currentUser.id && !service.archived);
    if (!previous || !canManageServices(state, { name, categoryId, price, duration })) return false;
    const bookings = name.trim() === previous.name ? state.bookings : state.bookings.map((booking) => {
      if (booking.serviceIds?.length || !booking.serviceNames.includes(previous.name)) return booking;
      const branch = state.branches.find((item) => item.id === booking.branchId && item.ownerId === previous.ownerId);
      if (!branch) return booking;
      const services = state.masterServices.filter((item) => !item.archived && item.ownerId === previous.ownerId && branch.assignedServiceIds.includes(item.id));
      const serviceIds = bookingServiceIds(booking, services);
      return serviceIds.includes(serviceId) ? { ...booking, serviceIds } : booking;
    });
    set({ bookings, masterServices: state.masterServices.map((service) => service.id !== serviceId ? service : {
      ...service,
      name: name.trim(),
      categoryId,
      price: roundMoney(price),
      duration,
      tone: categoryId === 'cat-package' ? 'purple' : categoryId === 'cat-special' ? 'warning' : 'primary',
      icon: categoryId === 'cat-package' ? 'layers-outline' : categoryId === 'cat-special' ? 'sparkles-outline' : 'cut-outline',
      imgLabel: name.trim().split(' ')[0]!,
    }) });
    return true;
  },

  removeMasterService: (serviceId) => {
    const state = get();
    const ownerId = state.currentUser.id;
    const service = state.masterServices.find((item) => item.id === serviceId && item.ownerId === ownerId && !item.archived);
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || !service) return false;
    if (serviceHasActiveBookings(state, service, state.branches.filter((branch) => branch.ownerId === ownerId).map((branch) => branch.id))) return false;
    set({
      masterServices: state.masterServices.map((item) => item.id === serviceId ? { ...item, archived: true } : item),
      branches: state.branches.map((branch) => branch.ownerId === ownerId
        ? { ...branch, assignedServiceIds: branch.assignedServiceIds.filter((id) => id !== serviceId) } : branch),
      staff: state.staff.map((member) => member.ownerId === ownerId && member.assignedServiceIds
        ? { ...member, assignedServiceIds: member.assignedServiceIds.filter((id) => id !== serviceId) } : member),
    });
    return true;
  },

  addStaffMemberByIdentifier: ({
    identifier,
    customName,
    role,
    specialty,
    hasSmartphone,
    commissionType,
    commissionValue,
    canPerformServices,
    managedBranchIds,
    assignedBranchId,
    bonusEnabled = false,
    assignedServiceIds,
  }) => {
    const trimmed = identifier.trim();
    if (!trimmed) {
      return { ok: false, errorKey: 'ui.staff.errEnterIdentifier' };
    }

    const s = get();
    if (s.authStage !== 'signedIn' || s.role !== 'owner' || !Number.isFinite(commissionValue) || commissionValue < 0 ||
      ((commissionType === 'PERCENT' || commissionType === 'PER_SERVICE_PERCENT') && commissionValue > 100)) return { ok: false };
    const ownedBranches = s.branches.filter((branch) => !branch.archived && isOwnedBranch(branch, s.currentUser.id));
    const managerBranches = role === 'MANAGER'
      ? [...new Set(managedBranchIds)].filter((id) => ownedBranches.some((branch) => branch.id === id))
      : undefined;
    if (role !== 'MANAGER' && assignedBranchId && !ownedBranches.some((branch) => branch.id === assignedBranchId)) {
      return { ok: false, errorKey: 'ui.team.invalidBranch' };
    }
    const matchedUser = findMatchingRegisteredUser(s.registeredUsers, trimmed);
    const kind = detectIdentifierKind(trimmed);

    // Rule: If the user is NOT registered in the app, they CANNOT be added by username alone!
    // Must provide a Phone Number or Email address.
    if (!matchedUser && kind === 'USERNAME') {
      return { ok: false, errorKey: 'ui.staff.errUnregisteredUsername' };
    }

    const resolvedName = matchedUser
      ? matchedUser.name
      : customName.trim() ||
        (kind === 'EMAIL'
          ? (trimmed.split('@')[0] ?? 'New Staff')
          : `Staff (${trimmed})`);

    const phone = matchedUser
      ? matchedUser.phone
      : kind === 'PHONE'
        ? trimmed
        : '';
    const email = matchedUser
      ? matchedUser.email
      : kind === 'EMAIL'
        ? trimmed.toLowerCase()
        : '';
    const username = matchedUser ? matchedUser.username : '';

    const phoneKey = normalizeSlMobile(phone);
    const emailKey = email?.trim().toLowerCase();
    if (s.staff.some((member) => member.ownerId === s.currentUser.id && (
      (matchedUser && member.userId === matchedUser.id) ||
      (phoneKey && normalizeSlMobile(member.phone) === phoneKey) ||
      (emailKey && member.email?.trim().toLowerCase() === emailKey)))) {
      return { ok: false, errorKey: 'ui.audit.duplicateInvite' };
    }

    const provisional = !matchedUser && kind !== 'USERNAME' ? findUserByIdentifier(s.registeredUsers, trimmed, true) : null;
    let userId = matchedUser?.id ?? provisional?.id;
    let updatedUsers = [...s.registeredUsers];

    // If unregistered, create a provisional user record (`isRegistered: false`) so when they
    // later sign up and verify OTP with this phone or email, their pending salon request is waiting!
    if (!userId) {
      const provisionalId = `usr-prov-${Date.now()}-${++staffSequence}`;
      userId = provisionalId;
      updatedUsers.push({
        id: provisionalId,
        name: resolvedName,
        username:
          kind === 'EMAIL'
            ? (trimmed.split('@')[0] ?? 'staff').toLowerCase()
            : `user_${normalizeDigits(trimmed).slice(-4)}`,
        email,
        phone,
        accountRole: 'CUSTOMER',
        isRegistered: false,
      });
    }

    const newStaff: StaffMember = {
      id: `st-${Date.now()}-${++staffSequence}`,
      ownerId: s.currentUser.id,
      managedBranchIds: managerBranches,
      bonusEnabled,
      assignedServiceIds: assignedServiceIds === undefined ? undefined
        : s.masterServices.filter((service) => service.ownerId === s.currentUser.id && !service.archived && assignedServiceIds.includes(service.id)).map((service) => service.id),
      userId,
      name: resolvedName,
      phone,
      email,
      username,
      role,
      specialty:
        specialty || (role === 'BARBER' ? 'Stylist & Barber' : ''),
      hasSmartphone,
      inviteStatus: hasSmartphone ? 'PENDING' : 'NO_PHONE',
      invitedAt: hasSmartphone ? Date.now() : undefined,
      assignedBranchId: managerBranches ? managerBranches[0] ?? null
        : assignedBranchId === undefined ? ownedBranches[0]?.id ?? null : assignedBranchId,
      isFavorite: false,
      commissionType,
      canPerformServices,
      avatarUrl: matchedUser?.avatarUrl,
      commissionValue: Math.max(0, commissionValue),
    };

    if (newStaff.assignedBranchId && hasStaffBookingsOutsideBranch(newStaff, newStaff.assignedBranchId, s.bookings, s.staff, getLocalTodayIso())) {
      return { ok: false, errorKey: 'ui.payroll.moveBlocked' };
    }

    set({
      registeredUsers: updatedUsers,
      staff: [newStaff, ...s.staff],
      branches: enableAssignedStaffServices(s.branches, newStaff),
    });

    return {
      ok: true,
      resolvedName,
      wasRegistered: Boolean(matchedUser),
    };
  },

  updateStaffMember: (staffId, patch) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || !member || member.ownerId !== state.currentUser.id ||
      !Number.isFinite(patch.commissionValue) || patch.commissionValue < 0 ||
      ((patch.commissionType === 'PERCENT' || patch.commissionType === 'PER_SERVICE_PERCENT') && patch.commissionValue > 100)) return false;
    const owned = state.branches.filter((branch) => !branch.archived && isOwnedBranch(branch, state.currentUser.id));
    const isManager = patch.role === 'MANAGER';
    const previousBranches = member.role === 'MANAGER' ? getManagedBranchIds(member)
      : member.assignedBranchId ? [member.assignedBranchId] : [];
    const managedBranchIds = isManager
      ? [...new Set(patch.managedBranchIds ?? previousBranches)].filter((id) => owned.some((branch) => branch.id === id))
      : undefined;
    const hasSmartphone = isManager || patch.hasSmartphone;
    const updated: StaffMember = {
      ...member,
      name: patch.name.trim() || member.name,
      role: patch.role,
      specialty: patch.specialty.trim() || member.specialty,
      phone: patch.phone.trim(),
      commissionType: patch.commissionType,
      commissionValue: Math.max(0, patch.commissionValue),
      bonusEnabled: patch.bonusEnabled ?? member.bonusEnabled,
      managedBranchIds,
      assignedBranchId: managedBranchIds ? managedBranchIds[0] ?? null : member.assignedBranchId,
      assignedServiceIds: patch.assignedServiceIds === undefined ? member.assignedServiceIds
        : state.masterServices.filter((service) => service.ownerId === state.currentUser.id && !service.archived && patch.assignedServiceIds?.includes(service.id)).map((service) => service.id),
      canPerformServices: patch.role !== 'BARBER' ? member.canPerformServices : undefined,
      hasSmartphone,
      inviteStatus: hasSmartphone
        ? member.inviteStatus === 'NO_PHONE' ? 'PENDING' : member.inviteStatus
        : 'NO_PHONE',
    };
    const addedServices = updated.assignedServiceIds?.filter((id) => !member.assignedServiceIds?.includes(id)) ?? [];
    if (updated.role !== 'BARBER' && addedServices.length) updated.canPerformServices = true;
    const today = getLocalTodayIso();
    if ((member.assignedBranchId !== updated.assignedBranchId &&
      hasStaffBookingsOutsideBranch(updated, updated.assignedBranchId, state.bookings, state.staff, today)) ||
      hasIncompatibleStaffBooking(updated, state.bookings, state.masterServices, today)) return false;
    const workdays = captureWorkdays(state, [member]);
    const rate = { type: updated.commissionType, value: updated.commissionValue };
    const revised = Object.entries(workdays).filter(([, day]) => day.staffId === staffId && day.date === today)
      .map(([key, day]) => [key, { ...day, rule: rate, bonusEnabled: updated.bonusEnabled }] as const);
    set({ staffWorkdays: { ...workdays, ...Object.fromEntries(revised) },
      staff: state.staff.map((item) => item.id === staffId ? updated : item),
      branches: enableAssignedStaffServices(state.branches, updated, member.assignedBranchId !== updated.assignedBranchId || !canTakeBookings(member)
        ? updated.assignedServiceIds : addedServices) });
    return true;
  },

  addDailyExpense: (input) => {
    const state = get();
    const branch = state.branches.find((item) => item.id === input.branchId);
    const allowed = state.role === 'manager' && branch
      ? canAccessCashier(state.role, getStaffWorkspaceMember(state), branch, state.currentUser.id) : canUseBranch(state, input.branchId);
    if (state.authStage !== 'signedIn' || drawerClosed(state, input.branchId, input.date) || !allowed ||
      !canRecordExpenseOn(state.role, input.date, getLocalTodayIso()) ||
      !Number.isSafeInteger(Math.round(input.amount * 100)) || roundMoney(input.amount) <= 0) return false;
    const { id, name } = state.currentUser;
    set({ dailyExpenses: [{
      ...input,
      id: `expense-${Date.now()}-${state.dailyExpenses.length}`,
      amount: roundMoney(input.amount),
      createdBy: { id, name, role: state.role },
    }, ...state.dailyExpenses] });
    return true;
  },
  updatePettyCash: (branchId, date, { opening, closing }) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || !isIsoDate(date) || drawerClosed(state, branchId, date) || date > getLocalTodayIso() ||
      !state.branches.some((branch) => branch.id === branchId && isOwnedBranch(branch, state.currentUser.id)) ||
      (opening !== undefined && (!Number.isFinite(opening) || opening < 0)) ||
      (closing !== undefined && !Number.isFinite(closing))) return false;
    const key = `${branchId}:${date}`;
    const openingPettyCash = opening === undefined
      ? state.openingPettyCash
      : { ...state.openingPettyCash, [key]: roundMoney(opening) };
    if (closing === undefined) {
      set({ openingPettyCash });
      return true;
    }

    const cash = summarizePettyCash(branchId, date, state.bookings, state.dailyExpenses,
      openingPettyCash, state.closingPettyCashAdjustments, state.barberPayouts);
    set({
      openingPettyCash,
      closingPettyCashAdjustments: {
        ...state.closingPettyCashAdjustments,
        [key]: roundMoney(closing - cash.closing + cash.adjustment),
      },
    });
    return true;
  },
  verifyCashier: (branchId, date, { countedCash, nextDayCash }) => {
    const state = get();
    const today = getLocalTodayIso();
    if (state.authStage !== 'signedIn' || !isIsoDate(date) || date > today ||
      drawerClosed(state, branchId, date) || (state.role === 'manager' && date !== today) ||
      !state.branches.some((branch) => branch.id === branchId &&
        canAccessCashier(state.role, getStaffWorkspaceMember(state), branch, state.currentUser.id)) ||
      ![countedCash, nextDayCash].every((amount) => amount >= 0 && Number.isSafeInteger(Math.round(amount * 100))) ||
      nextDayCash > countedCash || state.bookings.some((booking) => booking.branchId === branchId &&
        getBookingIsoDate(booking) === date && SCHEDULE_ACTIVE_STATUSES.has(booking.status))) return false;

    const key = `${branchId}:${date}`;
    const nextDate = shiftIsoDate(date, 1);
    const nextKey = `${branchId}:${nextDate}`;
    const cash = summarizePettyCash(branchId, date, state.bookings, state.dailyExpenses,
      state.openingPettyCash, state.closingPettyCashAdjustments, state.barberPayouts);
    const createdNextOpening = state.openingPettyCash[nextKey] === undefined && !drawerClosed(state, branchId, nextDate);
    set({
      openingPettyCash: {
        ...state.openingPettyCash, [key]: cash.opening,
        ...(createdNextOpening ? { [nextKey]: roundMoney(nextDayCash) } : {}),
      },
      closingPettyCashAdjustments: {
        ...state.closingPettyCashAdjustments,
        [key]: roundMoney(countedCash - cash.closing + cash.adjustment),
      },
      cashierVerifications: {
        ...state.cashierVerifications,
        [key]: { countedCash: roundMoney(countedCash), nextDayCash: roundMoney(nextDayCash),
          expectedCash: roundMoney(cash.closing - cash.adjustment), openingCash: cash.opening,
          previousAdjustment: state.closingPettyCashAdjustments[key], createdNextOpening, closedBy: auditActor(state) },
      },
    });
    return true;
  },

  reopenCashier: (branchId, date) => {
    const state = get();
    const key = `${branchId}:${date}`;
    const close = state.cashierVerifications[key];
    if (!close || state.authStage !== 'signedIn' || state.role !== 'owner' ||
      !state.branches.some((branch) => branch.id === branchId && isOwnedBranch(branch, state.currentUser.id))) return false;
    const nextDate = shiftIsoDate(date, 1);
    const nextKey = `${branchId}:${nextDate}`;
    const cashierVerifications = { ...state.cashierVerifications };
    const closingPettyCashAdjustments = { ...state.closingPettyCashAdjustments };
    const openingPettyCash = { ...state.openingPettyCash };
    delete cashierVerifications[key];
    if (close.previousAdjustment === undefined) delete closingPettyCashAdjustments[key];
    else closingPettyCashAdjustments[key] = close.previousAdjustment;
    const nextDayStarted = drawerClosed(state, branchId, nextDate) ||
      state.bookings.some((item) => item.branchId === branchId && item.status === 'COMPLETED' && getBookingIsoDate(item) === nextDate) ||
      state.dailyExpenses.some((item) => item.branchId === branchId && !item.voidedBy && item.date === nextDate) ||
      state.barberPayouts.some((item) => item.branchId === branchId && !item.voidedBy && (item.paidOn ?? item.date) === nextDate);
    if (close.createdNextOpening && !nextDayStarted && openingPettyCash[nextKey] === close.nextDayCash) delete openingPettyCash[nextKey];
    set({ cashierVerifications, closingPettyCashAdjustments, openingPettyCash,
      cashierReopenHistory: [...state.cashierReopenHistory, { branchId, date, close, reopenedBy: auditActor(state) }],
    });
    return true;
  },

  cancelExpiredBookings: (branchId, date) => {
    const state = get();
    if (!isIsoDate(date) || date >= getLocalTodayIso() || !canCorrectMoney(state, branchId, date)) return 0;
    const expired = state.bookings.filter((booking) => booking.branchId === branchId && getBookingIsoDate(booking) === date &&
      SCHEDULE_ACTIVE_STATUSES.has(booking.status));
    if (!expired.length) return 0;
    set({ bookings: state.bookings.map((booking) => expired.includes(booking) ? canceledBooking(booking) : booking) });
    return expired.length;
  },

  voidExpense: (expenseId) => {
    const state = get();
    const expense = state.dailyExpenses.find((item) => item.id === expenseId);
    if (!expense || expense.voidedBy || !canCorrectMoney(state, expense.branchId, expense.date)) return false;
    set({ dailyExpenses: state.dailyExpenses.map((item) => item.id === expenseId ? { ...item, voidedBy: auditActor(state) } : item) });
    return true;
  },

  voidPayout: (payoutId) => {
    const state = get();
    const payout = state.barberPayouts.find((item) => item.id === payoutId);
    if (!payout || payout.voidedBy || !canCorrectMoney(state, payout.branchId, payout.paidOn ?? payout.date) ||
      (payout.type === 'ADVANCE' && state.barberPayouts.some((item) => !item.voidedBy &&
        item.advanceAllocations?.some((allocation) => allocation.advanceId === payoutId)))) return false;
    set({ barberPayouts: state.barberPayouts.map((item) => item.id === payoutId ? { ...item, voidedBy: auditActor(state) } : item) });
    return true;
  },

  ensureOwnerStaff: () => {
    const { currentUser, staff } = get();
    if (currentUser.accountRole !== 'OWNER' || staff.some((member) => member.userId === currentUser.id)) return;
    set({ staff: [{
      id: `st-owner-${currentUser.id}`,
      ownerId: currentUser.id,
      userId: currentUser.id,
      name: currentUser.name,
      phone: currentUser.phone,
      avatarUrl: currentUser.avatarUrl,
      role: 'BARBER',
      specialty: '',
      hasSmartphone: true,
      inviteStatus: 'ACCEPTED',
      assignedBranchId: null,
      isFavorite: false,
      commissionType: 'DAILY',
      commissionValue: 0,
    }, ...staff] });
  },
  enableOwnerBarber: (branchId, openChair = true) => {
    get().ensureOwnerStaff();
    const member = get().staff.find((item) => item.userId === get().currentUser.id);
    if (!member || !get().assignStaffBranch(member.id, branchId)) return false;
    if (openChair) get().openMyBarberQueue(member.id);
    return true;
  },
  openMyBarberQueue: (staffId) => {
    const { staff, currentUser } = get();
    const member = staff.find((item) => item.id === staffId && item.inviteStatus === 'ACCEPTED' &&
      (item.userId === currentUser.id || (normalizeDigits(item.phone).length >= 9 && normalizeDigits(item.phone) === normalizeDigits(currentUser.phone))));
    if (member && canTakeBookings(member) && member.assignedBranchId) set({ loggedInBarberId: member.id, role: 'barber' });
  },
  recordWorkdays: () => {
    const state = get();
    if (state.authStage !== 'signedIn') return;
    const member = getStaffWorkspaceMember(state);
    const members = state.role === 'owner' ? state.staff.filter((item) => item.ownerId === state.currentUser.id) : member ? [member] : [];
    const workdays = captureWorkdays(state, members);
    if (workdays !== state.staffWorkdays) set({ staffWorkdays: workdays });
  },
  saveOwnerBonusTiers: (tiers) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || validateBonusTiers(tiers).some(Boolean)) return false;
    state.recordWorkdays();
    if (!useBonusSettingsStore.getState().setTiers(state.currentUser.id, tiers)) return false;
    const today = getLocalTodayIso();
    const ownStaff = new Set(state.staff.filter((member) => member.ownerId === state.currentUser.id).map((member) => member.id));
    const workdays = get().staffWorkdays;
    const revised = Object.entries(workdays).filter(([, day]) => ownStaff.has(day.staffId) && day.date === today)
      .map(([key, day]) => [key, { ...day, tiers }] as const);
    set({ staffWorkdays: { ...workdays, ...Object.fromEntries(revised) } });
    return true;
  },
  settleStaffDays: (staffId, dates, expectedAmount, branchId) => {
    const state = get();
    const { role, currentUser } = state;
    const member = state.staff.find((item) => item.id === staffId) ?? (role === 'owner' ? state.formerStaff[staffId] : undefined);
    if (state.authStage !== 'signedIn' || !member || (role !== 'owner' && role !== 'manager') ||
      (role === 'owner' && member.ownerId && member.ownerId !== currentUser.id)) return null;
    const actor = getStaffWorkspaceMember(state);
    const scopedBranch = state.branches.find((branch) => branch.id === branchId);
    if (role === 'manager' && (!scopedBranch || !canPayStaffAtBranch(role, actor, currentUser.id, member, scopedBranch))) return null;
    const today = getLocalTodayIso();
    const ownerId = role === 'owner' ? currentUser.id : scopedBranch?.ownerId ?? actor?.ownerId;
    const tiers = (ownerId && useBonusSettingsStore.getState().tiersByOwner[ownerId]) || [];
    const staffWorkdays = captureWorkdays(state, [member]);
    const days = summarizeStaffWorkdays(member, state.bookings, state.barberPayouts, tiers, today, staffWorkdays);
    const balances = getStaffPayBalances(days, getStaffAdvances(staffId, state.barberPayouts, today))
      .filter((day) => {
        const branch = state.branches.find((item) => item.id === day.branchIds[0]);
        return branch && canPayStaffAtBranch(role, actor, currentUser.id, member, branch) &&
          (!branchId || branch.id === branchId);
      });
    const plan = planStaffPayments(balances, dates);
    const total = roundMoney(plan.reduce((sum, day) => sum + day.cashDue, 0));
    if (!plan.length || total !== expectedAmount || plan.some((day) => drawerClosed(state, day.branchIds[0]!, today))) return null;
    const payments: BarberPayoutRecord[] = plan.map((day, index) => ({
      id: `pay-${state.barberPayouts.length + index}-${Date.now()}`,
      barberId: staffId,
      staffName: member.name,
      branchId: day.branchIds[0]!,
      date: day.date,
      paidOn: today,
      paidBy: { id: currentUser.id, name: currentUser.name, role },
      type: 'DAILY',
      amount: day.cashDue,
      advanceAllocations: day.advanceAllocations,
      settlement: {
        base: day.base,
        bonus: day.bonus,
        bonusRate: day.bonusRate,
        income: day.income,
        completed: day.completed,
        rule: day.rule,
      },
    }));
    set({ staffWorkdays, barberPayouts: [...payments, ...state.barberPayouts] });
    return total;
  },
  recordStaffAdvance: (staffId, amount, branchId) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    const { role, currentUser } = state;
    if (state.authStage !== 'signedIn' || !member || (role !== 'owner' && role !== 'manager') ||
      !Number.isSafeInteger(Math.round(amount * 100)) || roundMoney(amount) <= 0) return false;
    const branch = state.branches.find((item) => item.id === member.assignedBranchId);
    if (!branch || branch.archived || drawerClosed(state, branch.id, getLocalTodayIso()) || (branchId && branch.id !== branchId) ||
      (role === 'manager' && !branchId) ||
      !canPayStaffAtBranch(role, getStaffWorkspaceMember(state), currentUser.id, member, branch)) return false;
    const today = getLocalTodayIso();
    set({ barberPayouts: [{
      id: `advance-${state.barberPayouts.length}-${Date.now()}`,
      barberId: member.id,
      staffName: member.name,
      branchId: branch.id,
      date: today,
      paidOn: today,
      paidBy: { id: currentUser.id, name: currentUser.name, role },
      amount: roundMoney(amount),
      type: 'ADVANCE',
    }, ...state.barberPayouts] });
    return true;
  },

  removeStaffMember: (staffId) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    const ownerId = state.currentUser.id;
    const memberOwnerId = member?.ownerId ?? state.branches.find((branch) => branch.id === member?.assignedBranchId)?.ownerId;
    if (state.authStage !== 'signedIn' || state.role !== 'owner' || !member ||
      memberOwnerId !== ownerId || member.userId === ownerId) return 'unavailable';
    if (hasCurrentStaffBookings(staffId, state.bookings, getLocalTodayIso())) return 'activeBookings';

    set({
      staffWorkdays: captureWorkdays(state, [member]),
      staff: state.staff.filter((item) => item.id !== staffId),
      formerStaff: {
        ...state.formerStaff,
        [staffId]: {
          ...member,
          ownerId,
          phone: '',
          email: undefined,
          username: undefined,
          userId: undefined,
          assignedBranchId: null,
          managedBranchIds: undefined,
          isFavorite: false,
        },
      },
    });
    return 'removed';
  },

  resendStaffInvite: (staffId) => {
    const state = get();
    if (state.authStage !== 'signedIn' || state.role !== 'owner' ||
      !state.staff.some((member) => member.id === staffId && member.ownerId === state.currentUser.id && member.inviteStatus === 'PENDING')) return false;
    set({ staff: state.staff.map((member) => member.id === staffId ? { ...member, invitedAt: Date.now() } : member) });
    return true;
  },

  simulateAcceptInvite: (staffId) => {
    const s = get();
    const target = s.staff.find((st) => st.id === staffId);
    if (s.role !== 'owner' || !target || target.ownerId !== s.currentUser.id || target.inviteStatus !== 'PENDING' || hasStaffBookingsOutsideBranch(target, target.assignedBranchId, s.bookings, s.staff, getLocalTodayIso())) {
      return false;
    }
    const accepted = { ...target, inviteStatus: 'ACCEPTED' as const };
    set({ staff: s.staff.map((st) => st.id === staffId ? accepted : st), branches: enableAssignedStaffServices(s.branches, accepted) });
    return true;
  },

  assignStaffBranch: (staffId, branchId) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    if (state.role !== 'owner' || !member || member.role === 'MANAGER' ||
      (member.ownerId && member.ownerId !== state.currentUser.id) ||
      (branchId && !state.branches.some((branch) => branch.id === branchId && !branch.archived && isOwnedBranch(branch, state.currentUser.id)))) return false;
    if (member.assignedBranchId === branchId) return true;
    if (hasStaffBookingsOutsideBranch(member, branchId, state.bookings, state.staff, getLocalTodayIso())) return false;
    const updated = { ...member, assignedBranchId: branchId };
    set({ staffWorkdays: captureWorkdays(state, [member]), staff: state.staff.map((item) => item.id === staffId ? updated : item),
      branches: enableAssignedStaffServices(state.branches, updated) });
    return true;
  },
  assignManagerBranches: (staffId, branchIds, workingBranchId, canPerformServices) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    const uniqueIds = [...new Set(branchIds)];
    if (state.role !== 'owner' || !member || member.role !== 'MANAGER' ||
      (member.ownerId && member.ownerId !== state.currentUser.id) ||
      uniqueIds.some((id) => !state.branches.some((branch) => branch.id === id && !branch.archived && isOwnedBranch(branch, state.currentUser.id)))) return false;
    if (workingBranchId && !uniqueIds.includes(workingBranchId)) return false;
    const primary = workingBranchId ?? (member.assignedBranchId && uniqueIds.includes(member.assignedBranchId)
      ? member.assignedBranchId : uniqueIds[0] ?? null);
    if (member.assignedBranchId !== primary &&
      hasStaffBookingsOutsideBranch(member, primary, state.bookings, state.staff, getLocalTodayIso())) return false;
    const managedBranchIds = primary ? [primary, ...uniqueIds.filter((id) => id !== primary)] : [];
    const updated = { ...member, assignedBranchId: primary, managedBranchIds, canPerformServices: canPerformServices ?? member.canPerformServices };
    set({ staffWorkdays: captureWorkdays(state, [member]), staff: state.staff.map((item) => item.id === staffId ? updated : item),
      branches: primary !== member.assignedBranchId || !canTakeBookings(member)
        ? enableAssignedStaffServices(state.branches, updated) : state.branches });
    return true;
  },
  setStaffServices: (staffId, serviceIds) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    if (state.role !== 'owner' || !member || (member.ownerId && member.ownerId !== state.currentUser.id)) return false;
    const ids = [...new Set(serviceIds)];
    if (!ids.every((id) => state.masterServices.some((service) => service.id === id && !service.archived &&
      service.ownerId === state.currentUser.id))) return false;
    const added = ids.filter((id) => !member.assignedServiceIds?.includes(id));
    const updated = { ...member, assignedServiceIds: ids,
      canPerformServices: member.role !== 'BARBER' && added.length > 0 ? true : member.canPerformServices };
    if (hasIncompatibleStaffBooking(updated, state.bookings, state.masterServices, getLocalTodayIso())) return false;
    set({ staff: state.staff.map((item) => item.id === staffId ? updated : item),
      branches: enableAssignedStaffServices(state.branches, updated, canTakeBookings(member) ? added : ids) });
    return true;
  },

  seatBooking: (bookingId, walkInBarberId, force = false) => {
    let customerName = '';
    const today = getLocalTodayIso();
    set((s) => {
      const booking = s.bookings.find((item) => item.id === bookingId);
      if (!booking || !canUseBranch(s, booking.branchId) || getBookingIsoDate(booking) !== today || booking.status !== 'APPROVED') return s;
      const general = isWaitingGeneralWalkIn(booking);
      const barberId = general ? walkInBarberId : booking.barberId;
      if (!barberId || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), booking.branchId, barberId)) return s;
      if (s.bookings.some((item) => item.barberId === barberId && isBookingInChairToday(item, today))) return s;
      if (general && !s.staff.some((member) => member.id === barberId && member.assignedBranchId === booking.branchId &&
        canTakeBookings(member) && coversBooking(member, booking, s.masterServices))) return s;
      if (!force && booking.isWalkIn && getWalkInReservation(s.bookings.filter((item) => item.branchId === booking.branchId &&
        getBookingIsoDate(item) === today), barberId, booking.duration, new Date())) return s;

      customerName = booking.customerName;
      return {
        bookings: s.bookings.map((item) => item.id === bookingId
          ? { ...item, barberId, status: 'IN_CHAIR', startedAt: Date.now(), noShowFlagged: false }
          : item),
      };
    });
    return customerName;
  },

  seatNextWalkIn: (barberId) => {
    const s = get();
    const barber = s.staff.find((member) => member.id === barberId);
    if (!barber?.assignedBranchId || !canTakeBookings(barber)) return '';
    const today = getLocalTodayIso();
    const { next, blockedBy } = getNextWalkInForChair(s.bookings.filter((booking) => getBookingIsoDate(booking) === today),
      barber, s.masterServices);
    return next && !blockedBy ? s.seatBooking(next.id, barberId) : '';
  },

  toggleBookingNoShowFlag: (bookingId) => {
    let customerName = '';
    let flagged = false;
    set((s) => ({
      bookings: s.bookings.map((b) => {
        if (b.id !== bookingId || !canUseBranch(s, b.branchId) || b.status !== 'APPROVED' || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), b.branchId, b.barberId)) return b;
        customerName = b.customerName;
        flagged = !b.noShowFlagged;
        return { ...b, noShowFlagged: flagged };
      }),
    }));
    return { customerName, flagged };
  },

  confirmBookingNoShow: (bookingId) => {
    const s = get();
    const booking = s.bookings.find((item) => item.id === bookingId);
    const now = new Date();
    if (!booking || booking.isWalkIn || booking.status !== 'APPROVED' || !booking.noShowFlagged ||
      getBookingIsoDate(booking) !== getLocalTodayIso(now) || scheduledStart(booking, now) > +now ||
      !canUseBranch(s, booking.branchId) || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), booking.branchId, booking.barberId)) return false;
    set({ bookings: s.bookings.map((item) => item.id === bookingId ? { ...item, status: 'NO_SHOW', noShowFlagged: false } : item) });
    return true;
  },

  confirmEndOfDayNoShows: (branchId) => {
    let confirmedCount = 0;
    set((s) => {
      const member = getStaffWorkspaceMember(s);
      return { bookings: s.bookings.map((b) => {
        const matchBranch = !branchId || branchId === 'ALL' || b.branchId === branchId;
        if (matchBranch && canUseBranch(s, b.branchId) && getBookingIsoDate(b) === getLocalTodayIso() &&
          b.status === 'APPROVED' && b.noShowFlagged &&
          canAssignStaffBooking(s.role, member, b.branchId, b.barberId)) {
          confirmedCount += 1;
          return { ...b, status: 'NO_SHOW', noShowFlagged: false };
        }
        return b;
      }) };
    });
    return confirmedCount;
  },

  addWalkInBooking: ({ branchId, barberId, serviceId, serviceIds, customerName, customerPhone }) => {
    const s = get();
    if (!canUseBranch(s, branchId) || drawerClosed(s, branchId, getLocalTodayIso()) ||
      !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), branchId, barberId)) return '';
    const phone = normalizeSlMobile(customerPhone ?? '');
    if (customerPhone?.trim() && !phone) return '';
    const matched = findWalkInCustomer(s.registeredUsers, phone);
    const name = matched?.isRegistered ? matched.name : customerName.trim();
    if (phone && !name) return '';

    const pickedIds = serviceIds?.length ? serviceIds : serviceId ? [serviceId] : [];
    const pickedServices = s.masterServices.filter((service) => pickedIds.includes(service.id));
    const branch = s.branches.find((item) => item.id === branchId);
    const general = barberId === ANY_WALK_IN_BARBER;
    if (!branch || !pickedServices.length || pickedServices.length !== pickedIds.length ||
      !pickedIds.every((id) => branch.assignedServiceIds.includes(id))) return '';
    if (!s.staff.some((member) => member.assignedBranchId === branchId && (general || member.id === barberId) &&
      canTakeWalkInServices(member, pickedIds))) return '';

    const joinedAt = Date.now();
    const id = `bk-${joinedAt}-walkin-${++walkInSequence}`;
    const customer: RegisteredUser | undefined = phone && !matched ? {
      id: `usr-${id}`,
      name,
      username: '',
      email: '',
      phone,
      accountRole: 'CUSTOMER',
      isRegistered: false,
    } : matched;

    const newBooking: SalonBooking = {
      id,
      branchId,
      barberId,
      customerName: name || 'Walk-In Guest',
      customerId: customer?.id,
      customerPhone: phone || undefined,
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      timeSlot: 'Walk-In',
      serviceIds: pickedServices.map((service) => service.id),
      serviceNames: pickedServices.map((service) => service.name),
      amount: pickedServices.reduce((sum, service) => sum + service.price, 0),
      duration: pickedServices.reduce((sum, service) => sum + service.duration, 0),
      status: 'APPROVED',
      joinedAt,
      noShowFlagged: false,
      paymentMethod: null,
      isWalkIn: true,
    };

    set((state) => ({
      bookings: [...state.bookings, newBooking],
      registeredUsers: customer && !matched ? [...state.registeredUsers, customer] : state.registeredUsers,
    }));

    return newBooking.customerName;
  },

  updateQueueBooking: (
    bookingId,
    { customerName, barberId, serviceId, serviceIds, timeSlot },
  ) => {
    const s = get();
    const booking = s.bookings.find((item) => item.id === bookingId);
    const member = getStaffWorkspaceMember(s);
    const now = new Date();
    const today = getLocalTodayIso(now);
    if (!booking || !canUseBranch(s, booking.branchId) || getBookingIsoDate(booking) !== today || drawerClosed(s, booking.branchId, today) ||
      (booking.status !== 'APPROVED' && booking.status !== 'IN_CHAIR') ||
      !canAssignStaffBooking(s.role, member, booking.branchId, booking.barberId)) return false;

    const nextBarberId = barberId || booking.barberId;
    const keepGeneral = nextBarberId === ANY_WALK_IN_BARBER && isWaitingGeneralWalkIn(booking);
    const candidates = s.staff.filter((item) => item.assignedBranchId === booking.branchId &&
      (keepGeneral || item.id === nextBarberId) && canTakeBookings(item));
    if (!canAssignStaffBooking(s.role, member, booking.branchId, nextBarberId)) return false;
    const pickedIds = serviceIds?.length ? serviceIds : serviceId ? [serviceId] : [];
    const branch = s.branches.find((item) => item.id === booking.branchId);
    if (!branch) return false;
    const pickedServices = s.masterServices.filter((service) => pickedIds.includes(service.id) && !service.archived &&
      service.ownerId === branch.ownerId && branch.assignedServiceIds.includes(service.id));
    if (pickedServices.length !== pickedIds.length) return false;
    const originalIds = bookingServiceIds(booking, pickedServices);
    const keepServices = !pickedIds.length || (originalIds.length === pickedIds.length && originalIds.every((id) => pickedIds.includes(id)));

    const updatedBooking = {
      ...booking,
      customerName: booking.isWalkIn ? customerName.trim() || booking.customerName : booking.customerName,
      barberId: nextBarberId,
      startedAt: booking.status === 'IN_CHAIR' && nextBarberId !== booking.barberId ? Date.now() : booking.startedAt,
      timeSlot: booking.joinedAt !== undefined ? booking.timeSlot : timeSlot?.trim() || booking.timeSlot,
      ...(!keepServices ? {
        serviceIds: pickedServices.map((service) => service.id),
        serviceNames: pickedServices.map((service) => service.name),
        amount: pickedServices.reduce((sum, service) => sum + service.price, 0),
        duration: pickedServices.reduce((sum, service) => sum + service.duration, 0),
      } : {}),
    };
    if (!candidates.some((candidate) => coversBooking(candidate, updatedBooking, s.masterServices))) return false;
    if (booking.status === 'IN_CHAIR' && nextBarberId !== booking.barberId &&
      s.bookings.some((item) => item.barberId === nextBarberId && isBookingInChairToday(item, today))) return false;
    if (booking.status === 'APPROVED' && booking.joinedAt === undefined && !booking.isWalkIn &&
      (nextBarberId !== booking.barberId || updatedBooking.timeSlot !== booking.timeSlot || updatedBooking.duration !== booking.duration)) {
      const startMinutes = readTimedSlot(updatedBooking.timeSlot);
      if (startMinutes === undefined) return false;
      const fit = checkBarberIntervalFit({
        startMinutes, durationMinutes: updatedBooking.duration, barberId: nextBarberId, branchId: branch.id,
        bookings: s.bookings, ignoreBookingId: booking.id, todayIso: today, windows: getDeskBookingWindows(branch, now), allowShift: false,
      });
      if (fit.state === 'CONFLICT' || fit.overlapMinutes > 0) return false;
    }

    set({ bookings: s.bookings.map((item) => item.id === bookingId ? updatedBooking : item) });
    return true;
  },

  removeQueueBooking: (bookingId) => {
    const state = get();
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || !canUseBranch(state, booking.branchId) || booking.status !== 'APPROVED' ||
      state.role === 'barber' || !canAssignStaffBooking(state.role, getStaffWorkspaceMember(state), booking.branchId, booking.barberId)) return false;
    set({ bookings: state.bookings.map((item) => item.id === bookingId ? canceledBooking(item) : item) });
    return true;
  },

  completeBookingWork: ({ bookingId, amount, paymentMethod = 'CASH', adjustmentReason }) => {
    const s = get();
    const target = s.bookings.find((b) => b.id === bookingId);
    if (!target || !canUseBranch(s, target.branchId) || isWaitingGeneralWalkIn(target) ||
      (target.status !== 'APPROVED' && target.status !== 'IN_CHAIR') ||
      !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), target.branchId, target.barberId)) return false;
    const br = s.branches.find((b) => b.id === target.branchId);
    const date = getBookingIsoDate(target);
    if (!br || date !== getLocalTodayIso() || drawerClosed(s, target.branchId, date) || amount < 0 ||
      !Number.isSafeInteger(Math.round(amount * 100))) return false;
    const member = s.staff.find((item) => item.id === target.barberId);
    if (!member) return false;
    const finalAmount = roundMoney(amount);
    const reason = adjustmentReason?.trim();
    const changed = finalAmount !== roundMoney(target.amount);
    if (changed && (!reason || (finalAmount === 0 && s.role !== 'owner' && s.role !== 'manager'))) return false;
    const priceAdjustment = changed && reason ? { originalAmount: target.amount, reason, changedBy: auditActor(s) } : undefined;
    const completedAt = Date.now();
    set({
      staffWorkdays: saveWorkday(captureWorkdays(s, [member]), member, br, date),
      bookings: s.bookings.map((booking) => booking.id === bookingId
        ? { ...booking, amount: finalAmount, status: 'COMPLETED', paymentMethod, completedAt, priceAdjustment } : booking),
    });
    return true;
  },
});

export const createInteractiveStore = () => create<MockAppState>(createInteractiveState);
export const useMockAppStore = createInteractiveStore();

let demoDirectoryReady = false;
let demoBootstrap: Promise<void> | undefined;

export function restoreDemoAuth() {
  demoBootstrap ??= (async () => {
    const [directory, saved] = await Promise.all([
      readDemoDirectory().catch(() => null),
      readRememberedDemoSession().catch(() => null),
    ]);
    if (directory) useMockAppStore.setState(directory);
    demoDirectoryReady = true;
    if (!saved) return;
    const state = useMockAppStore.getState();
    const user = state.registeredUsers.find((item) => item.id === saved.userId && item.isRegistered);
    if (!user) {
      await saveRememberedDemoSession(null).catch(() => {});
      return;
    }
    const demoSession = issueDemoSession(user.id, true);
    await saveRememberedDemoSession(demoSession).catch(() => {});
    useMockAppStore.setState({ ...accountWorkspace(state, user), demoSession });
  })();
  return demoBootstrap;
}

useMockAppStore.subscribe((state, previous) => {
  if (demoDirectoryReady && (state.registeredUsers !== previous.registeredUsers || state.branches !== previous.branches ||
    state.staff !== previous.staff || state.formerStaff !== previous.formerStaff || state.masterServices !== previous.masterServices)) {
    void saveDemoDirectory(state).catch(() => {});
  }
});
