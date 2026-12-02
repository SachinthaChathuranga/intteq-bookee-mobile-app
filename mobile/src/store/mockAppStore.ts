import { create } from 'zustand';
import { amountDue, defaultBonusTiers, roundMoney, summarizeStaffDay } from '../features/salon/payroll';
import { useBonusSettingsStore } from '../features/salon/bonusSettingsStore';
import { summarizePettyCash } from '../features/salon/pettyCash';
import { canAssignStaffBooking, canDeclineRequest, canManageBranch, canReviewRequest, canTakeBookings, coversBooking, getStaffWorkspaceMember, planStaffTransfer } from '../features/salon/staffScheduling';
import { branchOpenNow } from '../utils/branchHours';
import { normalizeDigits } from '../utils/format';
import { getBookingIsoDate } from '../utils/reportDates';
import {
  checkBarberIntervalFit,
  formatMinutesToTimeSlot,
  getLocalTodayIso,
  parseTimeSlotToMinutes,
  SCHEDULE_ACTIVE_STATUSES,
} from '../utils/bookingSlots';
import {
  DEFAULT_SRI_LANKA_LOCATION,
  type GeoLocation,
} from '../utils/location';

export type AppRole = 'customer' | 'owner' | 'receptionist' | 'barber';
export type AuthStage = 'splash' | 'auth' | 'otp' | 'signedIn';
export type SignupAccountRole = 'CUSTOMER' | 'OWNER';
export type IdentifierKind = 'PHONE' | 'EMAIL' | 'USERNAME';

export type CustomerTab = 'explore' | 'bookings' | 'profile';
export type AudienceType = 'MENS' | 'LADIES' | 'BOTH';
export type AudienceFilter = 'ALL' | AudienceType;
export type CustomerBookingTab = 'UPCOMING' | 'PAST';
export type OwnerTab = 'dashboard' | 'desk' | 'branches' | 'catalog' | 'profile';
export type OwnerCatalogSub = 'CATALOG' | 'TEAM';
export type DateFilterKey = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH' | string;
export type StaffMemberRole = 'BARBER' | 'RECEPTIONIST';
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
export type CommissionType = 'PERCENT' | 'FIXED' | 'DAILY';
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
  avatarUrl?: string;
  salonName?: string;
  lat?: number;
  lng?: number;
  locationLabel?: string;
}

export interface PendingAuthDraft {
  mode: 'SIGNIN' | 'SIGNUP';
  identifier: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  accountRole: SignupAccountRole;
  salonName?: string;
  location?: GeoLocation;
  salonLocation?: GeoLocation;
}

export interface ServiceCategory {
  id: FixedCategoryId;
  name: string;
}

export interface MasterService {
  id: string;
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
  userId?: string;
  name: string;
  phone: string;
  email?: string;
  username?: string;
  role: StaffMemberRole;
  specialty: string;
  hasSmartphone: boolean;
  inviteStatus: InviteStatus;
  assignedBranchId: string | null;
  isFavorite: boolean;
  commissionType: CommissionType;
  commissionValue: number;
  avatarUrl?: string;
  canPerformServices?: boolean;
  assignedServiceIds?: string[];
}

export interface BarberPayoutRecord {
  id: string;
  barberId: string;
  branchId: string;
  amount: number;
  type: PayoutType;
  date: string;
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
}

export interface GalleryItem {
  title: string;
  tone: ServiceTone;
  coverIndex?: number;
}

export interface SalonBranch {
  id: string;
  ownerId?: string;
  groupName: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  audience: AudienceType;
  isOpenToday: boolean;
  manualStatusDate?: string;
  manualStatus?: boolean;
  openHours: string;
  rating: number;
  isFavorite: boolean;
  description: string;
  coverIndex?: number;
  gallery: GalleryItem[];
  assignedServiceIds: string[];
}

export interface SalonBooking {
  id: string;
  branchId: string;
  barberId: string;
  customerName: string;
  dateKey: DateFilterKey;
  isoDate?: string; // 'YYYY-MM-DD'
  dateLabel: string;
  timeSlot: string;
  serviceNames: string[];
  serviceIds?: string[];
  amount: number;
  duration: number;
  status: BookingStatus;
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
  isWalkIn: boolean;
}

export interface ActivityLog {
  id: string;
  text: string;
  branch: string;
  time: string;
  icon: 'checkmark-circle' | 'person-add' | 'storefront';
  tone: 'success' | 'primary' | 'warning';
}

export interface BookingFlowState {
  branchId: string;
  step: 1 | 2 | 3;
  barberId: string; // 'ANY' or staffId
  activeCatId: string;
  selectedServiceIds: string[];
  dateLabel: string;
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
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return null;
  const kind = detectIdentifierKind(trimmed);
  const lower = trimmed.toLowerCase().replace(/^@/, '');
  const normPhone = normalizeDigits(trimmed);

  for (const u of users) {
    if (!u.isRegistered) continue;
    if (kind === 'EMAIL' && u.email && u.email.toLowerCase() === lower) {
      return u;
    }
    if (kind === 'PHONE' && normPhone && normalizeDigits(u.phone) === normPhone) {
      return u;
    }
    if (
      u.username.toLowerCase() === lower ||
      (u.email && u.email.toLowerCase() === lower) ||
      (normPhone.length >= 9 && normalizeDigits(u.phone) === normPhone)
    ) {
      return u;
    }
  }
  return null;
}

interface MockAppState {
  authStage: AuthStage;
  currentUser: RegisteredUser;
  registeredUsers: RegisteredUser[];
  pendingAuthDraft: PendingAuthDraft | null;
  userLocation: GeoLocation & { isLive: boolean };

  role: AppRole;
  isLoading: boolean;
  customerTab: CustomerTab;
  custAudience: AudienceFilter;
  custSearch: string;
  custBookingTab: CustomerBookingTab;
  showFavoritesScreen: boolean;

  ownerTab: OwnerTab;
  ownerCatalogSub: OwnerCatalogSub;
  ownerDashBranchId: string; // 'ALL' or branchId
  ownerDashDateKey: DateFilterKey;
  ownerDeskBranchId: string;

  receptionistBranchId: string;
  loggedInBarberId: string;

  categories: ServiceCategory[];
  masterServices: MasterService[];
  staff: StaffMember[];
  branches: SalonBranch[];
  bookings: SalonBooking[];
  recentActivities: ActivityLog[];
  barberPayouts: BarberPayoutRecord[];
  dailyExpenses: DailyExpense[];
  openingPettyCash: Record<string, number>;
  closingPettyCashAdjustments: Record<string, number>;

  bookingFlow: BookingFlowState;
  bookingOverlayOpen: boolean;
  portfolioOverlayOpen: boolean;
  ownerBranchDetailId: string | null;

  // Location Actions
  setUserLocation: (loc: GeoLocation, isLive?: boolean) => void;

  // Auth & Role Actions
  finishSplash: () => void;
  startSignInWithIdentifier: (identifier: string) => { ok: boolean; errorKey?: string };
  startSignUp: (input: {
    name: string;
    phone: string;
    username?: string;
    accountRole: SignupAccountRole;
    location?: GeoLocation;
    salonName?: string;
    salonLocation?: GeoLocation;
  }) => { ok: boolean; errorKey?: string };
  verifyOtpAndEnter: (code: string) => { ok: boolean; errorKey?: string };
  signInWithGoogle: (input: {
    email: string;
    name: string;
    accountRole?: SignupAccountRole;
  }) => void;
  quickDemoLogin: (role: AppRole) => void;
  signOutToAuth: () => void;
  updateCurrentUser: (patch: Pick<RegisteredUser, 'name' | 'phone' | 'salonName'>) => void;

  // Pending Staff Invitation Actions for the Logged-In User
  acceptMyStaffInvite: (staffId: string) => void;
  declineMyStaffInvite: (staffId: string) => void;

  // UI Actions
  triggerSkeleton: (durationMs?: number) => void;
  switchRole: (role: AppRole) => void;
  switchCustomerTab: (tab: CustomerTab) => void;
  setCustAudience: (aud: AudienceFilter) => void;
  setCustSearch: (q: string) => void;
  setCustBookingTab: (tab: CustomerBookingTab) => void;
  setShowFavoritesScreen: (open: boolean) => void;

  toggleSalonFav: (branchId: string) => boolean;
  toggleBarberFav: (barberId: string) => boolean;
  cancelBooking: (bookingId: string) => void;
  rescheduleBooking: (bookingId: string) => string;
  openRescheduleBookingFlow: (bookingId: string) => void;

  openFullScreenSalonBooking: (branchId: string, preselectedBarberId?: string) => void;
  closeFullScreenSalonBooking: () => void;
  openFullScreenSalonPortfolio: () => void;
  closeFullScreenSalonPortfolio: () => void;
  goToBookingStep: (step: 1 | 2 | 3) => void;
  setBookingBarber: (barberId: string) => void;
  setBookingCategory: (catId: string) => void;
  toggleBookingService: (serviceId: string) => void;
  setBookingDate: (dateLabel: string) => void;
  setBookingTimeSlot: (timeSlot: string) => void;
  confirmCustomerAppointment: (options?: {
    recommendedBarberId?: string | null;
    hasTightGap?: boolean;
  }) => {
    slot: string;
    isReschedule: boolean;
    routedTo: BookingRequestTarget;
  };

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
  acceptSuggestedTime: (bookingId: string) => void;
  rejectBookingRequest: (bookingId: string, reason?: string) => void;

  switchOwnerTab: (tab: OwnerTab) => void;
  setOwnerCatalogSub: (sub: OwnerCatalogSub) => void;
  setOwnerDashBranch: (branchId: string) => void;
  setOwnerDashDate: (key: DateFilterKey) => void;
  setOwnerDeskBranch: (branchId: string) => void;
  openOwnerBranchDetail: (branchId: string) => void;
  closeOwnerBranchDetail: () => void;

  setBranchAudience: (branchId: string, audience: AudienceType) => void;
  toggleBranchOpenToday: (branchId: string) => boolean;
  setBranchOpenStatus: (branchId: string, open: boolean) => { ok: boolean; pendingCount: number };
  toggleBranchService: (branchId: string, serviceId: string) => void;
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
        | 'openHours'
        | 'isOpenToday'
        | 'audience'
        | 'coverIndex'
        | 'gallery'
      >
    >,
  ) => void;
  createBranch: (input: {
    name: string;
    area: string;
    lat?: number;
    lng?: number;
    description: string;
    audience: AudienceType;
  }) => void;
  removeBranch: (branchId: string) => void;

  addMasterService: (input: {
    name: string;
    categoryId: FixedCategoryId;
    price: number;
    duration: number;
  }) => void;
  updateMasterService: (
    serviceId: string,
    patch: {
      name: string;
      categoryId: FixedCategoryId;
      price: number;
      duration: number;
    },
  ) => void;
  removeMasterService: (serviceId: string) => void;

  addStaffMemberByIdentifier: (input: {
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
      canPerformServices?: boolean;
    },
  ) => void;
  updateStaffCommission: (
    staffId: string,
    commissionType: CommissionType,
    commissionValue: number,
  ) => void;
  recordBarberPayout: (input: Omit<BarberPayoutRecord, 'id'>) => void;
  addDailyExpense: (input: Omit<DailyExpense, 'id'>) => boolean;
  updatePettyCash: (branchId: string, date: string, amounts: { opening?: number; closing?: number }) => void;
  enableOwnerBarber: (branchId: string) => void;
  removeStaffMember: (staffId: string) => void;
  simulateAcceptInvite: (staffId: string) => void;
  assignStaffBranch: (staffId: string, branchId: string | null) => boolean;
  setStaffServices: (staffId: string, serviceIds: string[]) => boolean;
  ensureOwnerStaff: () => void;
  openMyBarberQueue: (staffId: string) => void;
  settleStaffDay: (staffId: string, date: string, includeBonus: boolean) => number | null;

  seatBooking: (bookingId: string) => string;
  toggleBookingNoShowFlag: (bookingId: string) => {
    customerName: string;
    flagged: boolean;
  };
  confirmEndOfDayNoShows: (branchId?: string) => number;
  addWalkInBooking: (input: {
    branchId: string;
    barberId: string;
    serviceId?: string;
    serviceIds?: string[];
    customerName: string;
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
  ) => void;
  removeQueueBooking: (bookingId: string) => void;
  completeBookingWork: (input: {
    bookingId: string;
    amount: number;
    paymentMethod: PaymentMethod;
  }) => void;
}

let loadingTimer: ReturnType<typeof setTimeout> | null = null;

const INITIAL_USERS: RegisteredUser[] = [
  {
    id: 'usr-cust-1',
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

export const useMockAppStore = create<MockAppState>((set, get) => ({
  authStage: 'splash',
  currentUser: INITIAL_USERS[0]!,
  registeredUsers: INITIAL_USERS,
  pendingAuthDraft: null,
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
  showFavoritesScreen: false,

  ownerTab: 'dashboard',
  ownerCatalogSub: 'CATALOG',
  ownerDashBranchId: 'ALL',
  ownerDashDateKey: 'TODAY',
  ownerDeskBranchId: 'br-1',

  receptionistBranchId: 'br-1',
  loggedInBarberId: 'st-1',

  categories: FIXED_SERVICE_CATEGORIES,

  masterServices: [
    {
      id: 'srv-1',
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
      categoryId: 'cat-package',
      name: 'Executive Grooming Package (Hair + Beard + Massage)',
      price: 3500,
      duration: 65,
      tone: 'purple',
      imgLabel: 'Package',
      icon: 'layers-outline',
    },
  ],

  staff: [
    {
      id: 'st-1',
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
      dateLabel: 'Today',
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
      customerName: 'Nimal Perera',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      dateLabel: 'Today',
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
      dateLabel: 'Today',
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
      customerName: 'Ruwan Dias',
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      dateLabel: 'Today',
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
      dateLabel: 'Today',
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
      dateLabel: 'Today',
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
      dateLabel: 'Today',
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
      dateLabel: 'Today',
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
      customerName: 'Nimal Perera',
      dateKey: 'WEEK',
      isoDate: '2026-11-19',
      dateLabel: 'Nov 19, 2026',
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
      isoDate: '2026-11-22',
      dateLabel: 'Nov 22, 2026',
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
      isoDate: '2026-11-22',
      dateLabel: 'Nov 22, 2026',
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
      isoDate: '2026-11-22',
      dateLabel: 'Nov 22, 2026',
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
      isoDate: '2026-11-20',
      dateLabel: 'Nov 20, 2026',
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
      isoDate: '2026-11-18',
      dateLabel: 'Nov 18, 2026',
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
      isoDate: '2026-11-12',
      dateLabel: 'Nov 12, 2026',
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
      isoDate: '2026-11-05',
      dateLabel: 'Nov 05, 2026',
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
      isoDate: '2026-10-28',
      dateLabel: 'Oct 28, 2026',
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
      dateKey: '2026-11-24',
      isoDate: '2026-11-24',
      dateLabel: 'Tomorrow, Nov 24',
      timeSlot: '10:00 AM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-202',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Janith Liyanage',
      dateKey: '2026-11-24',
      isoDate: '2026-11-24',
      dateLabel: 'Tomorrow, Nov 24',
      timeSlot: '11:30 AM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-203',
      branchId: 'br-2',
      barberId: 'st-4',
      customerName: 'Pradeep Ekanayake',
      dateKey: '2026-11-24',
      isoDate: '2026-11-24',
      dateLabel: 'Tomorrow, Nov 24',
      timeSlot: '2:00 PM',
      serviceNames: ['Skin Fade & Precision Cut'],
      amount: 1500,
      duration: 30,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-204',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Gayan Samarasinghe',
      dateKey: '2026-11-25',
      isoDate: '2026-11-25',
      dateLabel: 'Wed, Nov 25',
      timeSlot: '3:00 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Ayurvedic Head & Neck Massage'],
      amount: 3100,
      duration: 55,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-205',
      branchId: 'br-3',
      barberId: 'st-3',
      customerName: 'Sachini Rathnayake',
      dateKey: '2026-11-25',
      isoDate: '2026-11-25',
      dateLabel: 'Wed, Nov 25',
      timeSlot: '10:30 AM',
      serviceNames: ['Ladies Layer Cut & Blow Dry'],
      amount: 2800,
      duration: 45,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-206',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Lahiru Thirimanne',
      dateKey: '2026-11-26',
      isoDate: '2026-11-26',
      dateLabel: 'Thu, Nov 26',
      timeSlot: '4:00 PM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'APPROVED',
      paymentMethod: null,
      isWalkIn: false,
    },
  ],

  recentActivities: [
    {
      id: 'act-1',
      text: 'Completed Skin Fade (Rs. 1,500 • Cash) for Dinesh Jayawardena',
      branch: 'Colombo 03',
      time: '18m ago',
      icon: 'checkmark-circle',
      tone: 'success',
    },
    {
      id: 'act-2',
      text: 'Walk-in added for Saman Kumara (Desk Managed) at 5:00 PM',
      branch: 'Colombo 03',
      time: '42m ago',
      icon: 'person-add',
      tone: 'primary',
    },
    {
      id: 'act-3',
      text: 'Branch status set to Closed Today',
      branch: 'Negombo',
      time: '2h ago',
      icon: 'storefront',
      tone: 'warning',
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

  bookingFlow: {
    branchId: 'br-1',
    step: 1,
    barberId: 'ANY',
    activeCatId: 'ALL',
    selectedServiceIds: [],
    dateLabel: 'Today',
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

  startSignInWithIdentifier: (identifier) => {
    const trimmed = identifier.trim();
    if (!trimmed) {
      return { ok: false, errorKey: 'ui.auth.errEnterIdentifier' };
    }
    const s = get();
    const matched = findMatchingRegisteredUser(s.registeredUsers, trimmed);
    const kind = detectIdentifierKind(trimmed);

    const draft: PendingAuthDraft = matched
      ? {
          mode: 'SIGNIN',
          identifier: trimmed,
          name: matched.name,
          username: matched.username,
          email: matched.email,
          phone: matched.phone,
          accountRole: matched.accountRole,
          salonName: matched.salonName,
        }
      : {
          mode: 'SIGNIN',
          identifier: trimmed,
          name:
            kind === 'EMAIL'
              ? (trimmed.split('@')[0] ?? 'User')
              : kind === 'USERNAME'
                ? trimmed.replace(/^@/, '')
                : 'BarberQ User',
          username:
            kind === 'USERNAME'
              ? trimmed.replace(/^@/, '').toLowerCase()
              : kind === 'EMAIL'
                ? (trimmed.split('@')[0] ?? 'user').toLowerCase()
                : `user_${normalizeDigits(trimmed).slice(-4)}`,
          email: kind === 'EMAIL' ? trimmed.toLowerCase() : '',
          phone: kind === 'PHONE' ? trimmed : '',
          accountRole: 'CUSTOMER',
        };

    set({ pendingAuthDraft: draft, authStage: 'otp' });
    return { ok: true };
  },

  startSignUp: ({
    name,
    phone,
    username,
    accountRole,
    location,
    salonName,
    salonLocation,
  }) => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const cleanUser = (username ?? '').trim().replace(/^@/, '').toLowerCase();

    if (!cleanName || !cleanPhone) {
      return { ok: false, errorKey: 'ui.auth.errFillRequired' };
    }
    if (normalizeDigits(cleanPhone).length < 9) {
      return { ok: false, errorKey: 'ui.auth.errInvalidPhone' };
    }
    if (accountRole === 'OWNER' && !salonName?.trim()) {
      return { ok: false, errorKey: 'ui.auth.errEnterSalonName' };
    }
    if (accountRole === 'OWNER' && !salonLocation) {
      return { ok: false, errorKey: 'ui.auth.errPickSalonLocation' };
    }

    const resolvedLoc = location ?? salonLocation ?? DEFAULT_SRI_LANKA_LOCATION;
    const draft: PendingAuthDraft = {
      mode: 'SIGNUP',
      identifier: cleanPhone,
      name: cleanName,
      username: cleanUser || cleanName.toLowerCase().replace(/\s+/g, '_'),
      email: '',
      phone: cleanPhone,
      accountRole,
      salonName: salonName?.trim() || undefined,
      location: resolvedLoc,
      salonLocation: salonLocation ?? undefined,
    };

    set({ pendingAuthDraft: draft, authStage: 'otp' });
    return { ok: true };
  },

  verifyOtpAndEnter: (code) => {
    const clean = code.replace(/\D/g, '');
    if (clean.length < 4) {
      return { ok: false, errorKey: 'ui.auth.errInvalidOtp' };
    }

    const s = get();
    const draft = s.pendingAuthDraft;
    if (!draft) {
      return { ok: false, errorKey: 'ui.auth.errInvalidOtp' };
    }

    const normPhone = normalizeDigits(draft.phone || draft.identifier);
    const lowerEmail = (draft.email || draft.identifier).trim().toLowerCase();
    const lowerUser = draft.username.trim().toLowerCase();

    // Check if an existing or provisional user matches phone, email, or username
    const existingUser = s.registeredUsers.find((u) => {
      if (normPhone.length >= 9 && normalizeDigits(u.phone) === normPhone) return true;
      if (lowerEmail.includes('@') && u.email && u.email.toLowerCase() === lowerEmail) return true;
      if (u.isRegistered && lowerUser && u.username.toLowerCase() === lowerUser) return true;
      return false;
    });

    let finalUser: RegisteredUser;
    let updatedUsers = [...s.registeredUsers];

    if (existingUser) {
      finalUser = {
        ...existingUser,
        name: draft.mode === 'SIGNUP' ? draft.name : existingUser.name || draft.name,
        username:
          draft.mode === 'SIGNUP'
            ? draft.username
            : existingUser.username || draft.username,
        email: existingUser.email || draft.email,
        phone: existingUser.phone || draft.phone,
        accountRole:
          draft.mode === 'SIGNUP' ? draft.accountRole : existingUser.accountRole,
        isRegistered: true,
        salonName: draft.salonName ?? existingUser.salonName,
        lat: draft.location?.lat ?? existingUser.lat ?? DEFAULT_SRI_LANKA_LOCATION.lat,
        lng: draft.location?.lng ?? existingUser.lng ?? DEFAULT_SRI_LANKA_LOCATION.lng,
        locationLabel:
          draft.location?.label ??
          existingUser.locationLabel ??
          DEFAULT_SRI_LANKA_LOCATION.label,
      };
      updatedUsers = updatedUsers.map((u) => (u.id === finalUser.id ? finalUser : u));
    } else {
      finalUser = {
        id: `usr-${Date.now()}`,
        name: draft.name,
        username: draft.username,
        email: draft.email,
        phone: draft.phone,
        accountRole: draft.accountRole,
        isRegistered: true,
        salonName: draft.salonName,
        lat: draft.location?.lat ?? DEFAULT_SRI_LANKA_LOCATION.lat,
        lng: draft.location?.lng ?? DEFAULT_SRI_LANKA_LOCATION.lng,
        locationLabel: draft.location?.label ?? DEFAULT_SRI_LANKA_LOCATION.label,
      };
      updatedUsers.push(finalUser);
    }

    // If a new Salon Owner registered with salonName + exact map location, add their branch immediately
    let updatedBranches = s.branches;
    let newBranchId: string | null = null;
    if (draft.mode === 'SIGNUP' && draft.accountRole === 'OWNER' && draft.salonName) {
      const sLoc = draft.salonLocation ?? draft.location ?? DEFAULT_SRI_LANKA_LOCATION;
      newBranchId = `br-${Date.now()}`;
      updatedBranches = [
        {
          id: newBranchId,
          ownerId: finalUser.id,
          groupName: draft.salonName,
          name: draft.salonName,
          area: sLoc.label,
          lat: sLoc.lat,
          lng: sLoc.lng,
          audience: 'BOTH',
          isOpenToday: true,
          openHours: 'Mon – Sun • 9:00 AM – 8:30 PM',
          rating: 5.0,
          isFavorite: false,
          description: `${draft.salonName} — modern grooming studio with scheduled appointments and expert stylists.`,
          gallery: [
            { title: 'Main Styling Lounge', tone: 'primary' },
            { title: 'VIP Station', tone: 'success' },
          ],
          assignedServiceIds: ['srv-1', 'srv-3', 'srv-4', 'srv-5'],
        },
        ...s.branches,
      ];
    }

    // Link any staff invite that was created for this user's phone or email before they registered!
    const updatedStaff = s.staff.map((st) => {
      const phoneMatch =
        normPhone.length >= 9 && normalizeDigits(st.phone) === normPhone;
      const emailMatch =
        lowerEmail.includes('@') &&
        st.email &&
        st.email.toLowerCase() === lowerEmail;
      const userMatch =
        st.userId === finalUser.id ||
        (st.username && st.username.toLowerCase() === finalUser.username.toLowerCase());

      if (phoneMatch || emailMatch || userMatch) {
        return {
          ...st,
          userId: finalUser.id,
          name: finalUser.name || st.name,
          username: finalUser.username || st.username,
          email: finalUser.email || st.email,
          phone: finalUser.phone || st.phone,
        };
      }
      return st;
    });

    const myAcceptedStaff = updatedStaff.find(
      (st) => st.userId === finalUser.id && st.inviteStatus === 'ACCEPTED',
    );

    let targetRole: AppRole = 'customer';
    let loggedInBarberId = s.loggedInBarberId;
    let receptionistBranchId = s.receptionistBranchId;

    if (finalUser.accountRole === 'OWNER') {
      targetRole = 'owner';
    } else if (myAcceptedStaff) {
      if (myAcceptedStaff.role === 'BARBER') {
        targetRole = 'barber';
        loggedInBarberId = myAcceptedStaff.id;
      } else {
        targetRole = 'receptionist';
        receptionistBranchId = myAcceptedStaff.assignedBranchId ?? 'br-1';
      }
    }

    const nextUserLocation = {
      lat: finalUser.lat ?? s.userLocation.lat,
      lng: finalUser.lng ?? s.userLocation.lng,
      label: finalUser.locationLabel ?? s.userLocation.label,
      isLive: false,
    };

    get().triggerSkeleton(320);
    set({
      registeredUsers: updatedUsers,
      branches: updatedBranches,
      ownerDeskBranchId: newBranchId ?? s.ownerDeskBranchId,
      staff: updatedStaff,
      currentUser: finalUser,
      userLocation: nextUserLocation,
      pendingAuthDraft: null,
      authStage: 'signedIn',
      role: targetRole,
      loggedInBarberId,
      receptionistBranchId,
      customerTab: 'explore',
      ownerTab: 'dashboard',
    });

    return { ok: true };
  },

  signInWithGoogle: ({ email, name, accountRole = 'CUSTOMER' }) => {
    const s = get();
    const lowerEmail = email.trim().toLowerCase();
    let existing = s.registeredUsers.find(
      (u) => u.email && u.email.toLowerCase() === lowerEmail,
    );

    let finalUser: RegisteredUser;
    let updatedUsers = [...s.registeredUsers];

    if (existing) {
      finalUser = {
        ...existing,
        name: existing.name || name,
        isRegistered: true,
      };
      updatedUsers = updatedUsers.map((u) => (u.id === finalUser.id ? finalUser : u));
    } else {
      finalUser = {
        id: `usr-${Date.now()}`,
        name,
        username: (lowerEmail.split('@')[0] ?? 'user').replace(/[^a-z0-9_]/g, '_'),
        email: lowerEmail,
        phone: '',
        accountRole,
        isRegistered: true,
      };
      updatedUsers.push(finalUser);
    }

    // Link any staff invite matching this Google email
    const updatedStaff = s.staff.map((st) => {
      if (st.email && st.email.toLowerCase() === lowerEmail) {
        return {
          ...st,
          userId: finalUser.id,
          name: finalUser.name || st.name,
          username: finalUser.username || st.username,
        };
      }
      return st;
    });

    const myAcceptedStaff = updatedStaff.find(
      (st) => st.userId === finalUser.id && st.inviteStatus === 'ACCEPTED',
    );

    let targetRole: AppRole = 'customer';
    let loggedInBarberId = s.loggedInBarberId;
    if (finalUser.accountRole === 'OWNER') {
      targetRole = 'owner';
    } else if (myAcceptedStaff) {
      targetRole = myAcceptedStaff.role === 'BARBER' ? 'barber' : 'receptionist';
      if (myAcceptedStaff.role === 'BARBER') loggedInBarberId = myAcceptedStaff.id;
    }

    get().triggerSkeleton(320);
    set({
      registeredUsers: updatedUsers,
      staff: updatedStaff,
      currentUser: finalUser,
      authStage: 'signedIn',
      role: targetRole,
      loggedInBarberId,
      customerTab: 'explore',
      ownerTab: 'dashboard',
    });
  },

  quickDemoLogin: (role) => {
    const s = get();
    let user = s.registeredUsers[0]!;
    let loggedInBarberId = s.loggedInBarberId;
    let receptionistBranchId = s.receptionistBranchId;

    if (role === 'owner') {
      user = s.registeredUsers.find((u) => u.id === 'usr-owner-1') ?? user;
    } else if (role === 'barber') {
      user = s.registeredUsers.find((u) => u.id === 'usr-barber-1') ?? user;
      loggedInBarberId = 'st-1';
    } else if (role === 'receptionist') {
      user = s.registeredUsers.find((u) => u.id === 'usr-rec-1') ?? user;
      receptionistBranchId = 'br-1';
    } else {
      user = s.registeredUsers.find((u) => u.id === 'usr-cust-1') ?? user;
    }

    get().triggerSkeleton(300);
    set({
      currentUser: user,
      role,
      loggedInBarberId,
      receptionistBranchId,
      authStage: 'signedIn',
      customerTab: 'explore',
      ownerTab: 'dashboard',
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
      showFavoritesScreen: false,
    });
  },

  signOutToAuth: () =>
    set({
      authStage: 'auth',
      pendingAuthDraft: null,
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
      showFavoritesScreen: false,
    }),

  updateCurrentUser: (patch) =>
    set((s) => {
      const currentUser = {
        ...s.currentUser,
        name: patch.name.trim() || s.currentUser.name,
        phone: patch.phone.trim() || s.currentUser.phone,
        salonName: patch.salonName?.trim() || s.currentUser.salonName,
      };
      return {
        currentUser,
        registeredUsers: s.registeredUsers.map((user) =>
          user.id === currentUser.id ? currentUser : user,
        ),
      };
    }),

  acceptMyStaffInvite: (staffId) => {
    const s = get();
    const target = s.staff.find((st) => st.id === staffId);
    if (!target) return;

    const nextRole: AppRole = target.role === 'BARBER' ? 'barber' : 'receptionist';
    get().triggerSkeleton(280);
    set((state) => ({
      staff: state.staff.map((st) =>
        st.id === staffId
          ? {
              ...st,
              inviteStatus: 'ACCEPTED',
              userId: state.currentUser.id,
              assignedBranchId: st.assignedBranchId ?? 'br-1',
            }
          : st,
      ),
      role: nextRole,
      loggedInBarberId: target.role === 'BARBER' ? target.id : state.loggedInBarberId,
      receptionistBranchId:
        target.role === 'RECEPTIONIST'
          ? (target.assignedBranchId ?? 'br-1')
          : state.receptionistBranchId,
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: `${target.name} accepted the salon invitation and joined as ${target.role.toLowerCase()}`,
          branch: 'Velvet Blade',
          time: 'Just now',
          icon: 'checkmark-circle',
          tone: 'success',
        },
        ...state.recentActivities,
      ],
    }));
  },

  declineMyStaffInvite: (staffId) =>
    set((s) => ({
      staff: s.staff.filter((st) => st.id !== staffId),
    })),

  triggerSkeleton: (durationMs = 260) => {
    if (loadingTimer) clearTimeout(loadingTimer);
    set({ isLoading: true });
    loadingTimer = setTimeout(() => {
      set({ isLoading: false });
      loadingTimer = null;
    }, durationMs);
  },

  switchRole: (role) => {
    get().triggerSkeleton(260);
    set({
      role,
      bookingOverlayOpen: false,
      portfolioOverlayOpen: false,
      ownerBranchDetailId: null,
      showFavoritesScreen: false,
    });
  },

  switchCustomerTab: (customerTab) => {
    get().triggerSkeleton(200);
    set({ customerTab, showFavoritesScreen: false });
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

  setShowFavoritesScreen: (showFavoritesScreen) => {
    get().triggerSkeleton(180);
    set({ showFavoritesScreen });
  },

  toggleSalonFav: (branchId) => {
    let nextState = false;
    set((s) => ({
      branches: s.branches.map((b) => {
        if (b.id !== branchId) return b;
        nextState = !b.isFavorite;
        return { ...b, isFavorite: nextState };
      }),
    }));
    return nextState;
  },

  toggleBarberFav: (barberId) => {
    let nextState = false;
    set((s) => ({
      staff: s.staff.map((st) => {
        if (st.id !== barberId) return st;
        nextState = !st.isFavorite;
        return { ...st, isFavorite: nextState };
      }),
    }));
    return nextState;
  },

  cancelBooking: (bookingId) =>
    set((s) => {
      const target = s.bookings.find((b) => b.id === bookingId);
      const br = s.branches.find((x) => x.id === target?.branchId);
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: 'CANCELLED',
                suggestedTimeSlot: undefined,
                suggestedBarberId: undefined,
                suggestedNote: undefined,
                noShowFlagged: false,
              }
            : b,
        ),
        recentActivities: target
          ? [
              {
                id: `act-${Date.now()}`,
                text: `${target.customerName} cancelled booking (${target.timeSlot})`,
                branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
                time: 'Just now',
                icon: 'storefront',
                tone: 'warning',
              },
              ...s.recentActivities,
            ]
          : s.recentActivities,
      };
    }),

  rescheduleBooking: (bookingId) => {
    let newSlot = '5:30 PM';
    set((s) => ({
      bookings: s.bookings.map((b) => {
        if (b.id !== bookingId) return b;
        newSlot = b.timeSlot === '4:30 PM' ? '5:30 PM' : '4:30 PM';
        return { ...b, timeSlot: newSlot };
      }),
    }));
    return newSlot;
  },

  openRescheduleBookingFlow: (bookingId) => {
    const s = get();
    const bk = s.bookings.find((b) => b.id === bookingId);
    if (!bk) return;
    const br = s.branches.find((b) => b.id === bk.branchId) ?? s.branches[0]!;
    const branchServices = s.masterServices.filter((srv) =>
      br.assignedServiceIds.includes(srv.id),
    );
    const matchedSrvIds = branchServices
      .filter((srv) => bk.serviceNames.includes(srv.name))
      .map((srv) => srv.id);

    set({
      bookingFlow: {
        branchId: br.id,
        step: 3,
        barberId: bk.requestedBarberId || bk.barberId || 'ANY',
        activeCatId: 'ALL',
        selectedServiceIds:
          matchedSrvIds.length > 0
            ? matchedSrvIds
            : branchServices[0]
              ? [branchServices[0].id]
              : [],
        dateLabel: 'Today',
        timeSlot: bk.timeSlot || '',
        reschedulingBookingId: bk.id,
      },
      bookingOverlayOpen: true,
      portfolioOverlayOpen: false,
    });
  },

  openFullScreenSalonBooking: (branchId, preselectedBarberId = 'ANY') => {
    const s = get();
    const br = s.branches.find((b) => b.id === branchId);
    if (!br) return;
    set({
      bookingFlow: {
        branchId: br.id,
        step: 1,
        barberId: preselectedBarberId,
        activeCatId: 'ALL',
        selectedServiceIds: [],
        dateLabel: 'Today',
        timeSlot: '',
        reschedulingBookingId: null,
      },
      bookingOverlayOpen: true,
      portfolioOverlayOpen: false,
    });
  },

  closeFullScreenSalonBooking: () => set({ bookingOverlayOpen: false, portfolioOverlayOpen: false }),
  openFullScreenSalonPortfolio: () => set({ portfolioOverlayOpen: true }),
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

  setBookingDate: (dateLabel) =>
    set((s) => ({
      bookingFlow: { ...s.bookingFlow, dateLabel },
    })),

  setBookingTimeSlot: (timeSlot) =>
    set((s) => ({
      bookingFlow: { ...s.bookingFlow, timeSlot },
    })),

  confirmCustomerAppointment: (options) => {
    const s = get();
    const br = s.branches.find((b) => b.id === s.bookingFlow.branchId) ?? s.branches[0]!;
    const branchBarbers = s.staff.filter(
      (st) => canTakeBookings(st) && st.assignedBranchId === br.id,
    );
    const chosenBarberId = s.bookingFlow.barberId;
    const chosenBarber =
      chosenBarberId === 'ANY'
        ? null
        : s.staff.find((st) => st.id === chosenBarberId) ?? null;

    // Route to specific smartphone-enabled Barber, otherwise to Receptionist / Desk
    const routedTo: BookingRequestTarget =
      chosenBarber &&
      chosenBarber.hasSmartphone &&
      chosenBarber.inviteStatus === 'ACCEPTED'
        ? 'BARBER'
        : 'RECEPTIONIST';

    const barberId =
      chosenBarberId === 'ANY'
        ? (options?.recommendedBarberId ?? branchBarbers[0]?.id ?? 'st-1')
        : chosenBarberId;

    const picked = s.masterServices.filter((srv) =>
      s.bookingFlow.selectedServiceIds.includes(srv.id),
    );
    const amount = picked.reduce((sum, srv) => sum + srv.price, 0);
    const duration = picked.reduce((sum, srv) => sum + srv.duration, 0);
    const slot = s.bookingFlow.timeSlot;
    const todayIso = getLocalTodayIso();
    const reschedulingId = s.bookingFlow.reschedulingBookingId;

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
                hasTightGap: Boolean(options?.hasTightGap),
                isoDate: todayIso,
                dateKey: 'TODAY',
                dateLabel: 'Today',
                timeSlot: slot,
                status: 'PENDING',
                suggestedTimeSlot: undefined,
                suggestedBarberId: undefined,
                suggestedNote: undefined,
                serviceIds: picked.length > 0 ? picked.map((service) => service.id) : b.serviceIds,
                serviceNames:
                  picked.length > 0 ? picked.map((srv) => srv.name) : b.serviceNames,
                amount: amount > 0 ? amount : b.amount,
                duration: duration > 0 ? duration : b.duration,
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
      id: `bk-${Date.now()}`,
      branchId: br.id,
      barberId,
      requestedBarberId: chosenBarberId,
      requestedTarget: routedTo,
      hasTightGap: Boolean(options?.hasTightGap),
      customerName: s.currentUser.name || 'Nimal Perera',
      dateKey: 'TODAY',
      isoDate: todayIso,
      dateLabel: 'Today',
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
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: `New booking request from ${newBooking.customerName} (${slot}) → ${routedTo === 'BARBER' ? (chosenBarber?.name ?? 'Barber') : 'Receptionist'}`,
          branch: br.name.replace('Velvet Blade — ', ''),
          time: 'Just now',
          icon: 'person-add',
          tone: 'primary',
        },
        ...state.recentActivities,
      ],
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
    if (!target || target.status !== 'PENDING' || !canReviewRequest(target, s.role, member)) {
      return { ok: false, customerName: '' };
    }

    const finalBarberId = assignedBarberId || (s.role === 'barber' ? member?.id : target.barberId);
    if (!finalBarberId || !canAssignStaffBooking(s.role, member, target.branchId, finalBarberId)) {
      return { ok: false, customerName: target.customerName };
    }
    const fit = checkBarberIntervalFit({
      startMinutes: parseTimeSlotToMinutes(target.timeSlot),
      durationMinutes: target.duration,
      barberId: finalBarberId,
      branchId: target.branchId,
      bookings: s.bookings,
      ignoreBookingId: target.id,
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

    const br = s.branches.find((b) => b.id === target.branchId);
    const bar = s.staff.find((st) => st.id === finalBarberId);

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
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: shiftedCustomerName
            ? `Approved ${target.customerName} (${target.timeSlot} • ${bar?.name ?? 'Barber'}) and shifted ${shiftedCustomerName} to ${shiftedToSlot}`
            : `Approved ${target.customerName} (${target.timeSlot} • ${bar?.name ?? 'Barber'})`,
          branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
          time: 'Just now',
          icon: 'checkmark-circle',
          tone: 'success',
        },
        ...state.recentActivities,
      ],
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
    if (!target || !barber || !canTakeBookings(barber) || barber.assignedBranchId !== target.branchId ||
      !canReviewRequest(target, state.role, member) || !canAssignStaffBooking(state.role, member, target.branchId, barber.id) ||
      !coversBooking(barber, target, state.masterServices)) return false;
    const fit = checkBarberIntervalFit({
      startMinutes: parseTimeSlotToMinutes(newTimeSlot),
      durationMinutes: target.duration,
      barberId: barber.id,
      branchId: target.branchId,
      bookings: state.bookings,
      ignoreBookingId: target.id,
    });
    if (fit.state === 'CONFLICT' || fit.overlapMinutes > 0) return false;
    set((s) => {
      const br = s.branches.find((b) => b.id === target.branchId);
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
        recentActivities: target
          ? [
              {
                id: `act-${Date.now()}`,
                text: `Suggested ${newTimeSlot} for ${target.customerName}`,
                branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
                time: 'Just now',
                icon: 'storefront',
                tone: 'warning',
              },
              ...s.recentActivities,
            ]
          : s.recentActivities,
      };
    });
    return true;
  },

  acceptSuggestedTime: (bookingId) =>
    set((s) => {
      const target = s.bookings.find((b) => b.id === bookingId);
      if (!target || target.status !== 'SUGGESTED' || !target.suggestedTimeSlot) return {};
      const br = s.branches.find((b) => b.id === target.branchId);
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                timeSlot: b.suggestedTimeSlot ?? b.timeSlot,
                barberId: b.suggestedBarberId ?? b.barberId,
                status: 'APPROVED',
                hasTightGap: false,
                suggestedTimeSlot: undefined,
                suggestedBarberId: undefined,
                suggestedNote: undefined,
              }
            : b,
        ),
        recentActivities: [
          {
            id: `act-${Date.now()}`,
            text: `${target.customerName} accepted suggested slot (${target.suggestedTimeSlot})`,
            branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
            time: 'Just now',
            icon: 'checkmark-circle',
            tone: 'success',
          },
          ...s.recentActivities,
        ],
      };
    }),

  rejectBookingRequest: (bookingId, reason) =>
    set((s) => {
      const target = s.bookings.find((b) => b.id === bookingId);
      if (!target || target.status !== 'PENDING' || !canDeclineRequest(target, s.role, getStaffWorkspaceMember(s))) return s;
      const br = s.branches.find((b) => b.id === target.branchId);
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: 'REJECTED',
                rejectionReason: reason?.trim() || undefined,
                suggestedTimeSlot: undefined,
              }
            : b,
        ),
        recentActivities: target
          ? [
              {
                id: `act-${Date.now()}`,
                text: `Declined booking request from ${target.customerName} (${target.timeSlot})`,
                branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
                time: 'Just now',
                icon: 'storefront',
                tone: 'warning',
              },
              ...s.recentActivities,
            ]
          : s.recentActivities,
      };
    }),

  switchOwnerTab: (ownerTab) => {
    get().triggerSkeleton(220);
    set({ ownerTab, ownerBranchDetailId: null });
  },

  setOwnerCatalogSub: (ownerCatalogSub) => {
    get().triggerSkeleton(180);
    set({ ownerCatalogSub });
  },

  setOwnerDashBranch: (ownerDashBranchId) => {
    get().triggerSkeleton(200);
    set({ ownerDashBranchId });
  },

  setOwnerDashDate: (ownerDashDateKey) => {
    get().triggerSkeleton(200);
    set({ ownerDashDateKey });
  },

  setOwnerDeskBranch: (ownerDeskBranchId) => {
    get().triggerSkeleton(200);
    set({ ownerDeskBranchId });
  },

  openOwnerBranchDetail: (branchId) => set({ ownerBranchDetailId: branchId }),
  closeOwnerBranchDetail: () => set({ ownerBranchDetailId: null }),

  setBranchAudience: (branchId, audience) =>
    set((s) => ({
      branches: s.branches.map((b) => (b.id === branchId ? { ...b, audience } : b)),
    })),

  toggleBranchOpenToday: (branchId) => {
    const branch = get().branches.find((item) => item.id === branchId);
    if (!branch) return false;
    const next = !branchOpenNow(branch);
    get().setBranchOpenStatus(branchId, next);
    return branchOpenNow(get().branches.find((item) => item.id === branchId)!);
  },
  setBranchOpenStatus: (branchId, open) => {
    const state = get();
    const branch = state.branches.find((item) => item.id === branchId);
    if (!branch) return { ok: false, pendingCount: 0 };
    const today = getLocalTodayIso();
    const pendingCount = open ? 0 : state.bookings.filter((booking) =>
      booking.branchId === branchId &&
      ['PENDING', 'SUGGESTED', 'APPROVED', 'IN_CHAIR'].includes(booking.status) &&
      getBookingIsoDate(booking) >= today,
    ).length;
    if (pendingCount > 0) return { ok: false, pendingCount };
    set((current) => ({
      branches: current.branches.map((item) => item.id === branchId
        ? { ...item, isOpenToday: open, manualStatus: open, manualStatusDate: today }
        : item),
    }));
    return { ok: true, pendingCount: 0 };
  },

  toggleBranchService: (branchId, serviceId) =>
    set((s) => ({
      branches: s.branches.map((b) => {
        if (b.id !== branchId) return b;
        const exists = b.assignedServiceIds.includes(serviceId);
        return {
          ...b,
          assignedServiceIds: exists
            ? b.assignedServiceIds.filter((id) => id !== serviceId)
            : [...b.assignedServiceIds, serviceId],
        };
      }),
    })),

  toggleBranchBarber: (branchId, barberId) => {
    const member = get().staff.find((item) => item.id === barberId);
    return get().assignStaffBranch(barberId, member?.assignedBranchId === branchId ? null : branchId);
  },

  updateBranchDetails: (branchId, patch) =>
    set((s) => ({
      branches: s.branches.map((b) => (b.id === branchId ? { ...b, ...patch } : b)),
    })),

  createBranch: ({ name, area, lat, lng, description, audience }) =>
    set((s) => ({
      branches: [
        ...s.branches,
        {
          id: `br-${Date.now()}`,
          ownerId: s.currentUser.id,
          groupName: s.currentUser.salonName || 'Velvet Blade',
          name,
          area: area || 'Colombo',
          lat: lat ?? DEFAULT_SRI_LANKA_LOCATION.lat,
          lng: lng ?? DEFAULT_SRI_LANKA_LOCATION.lng,
          audience,
          isOpenToday: true,
          openHours: 'Mon – Sun • 9:00 AM – 8:00 PM',
          rating: 5.0,
          isFavorite: false,
          description:
            description || 'Modern salon branch with scheduled appointments and expert stylists.',
          gallery: [
            { title: 'Main Floor', tone: 'primary' },
            { title: 'Styling Lounge', tone: 'success' },
          ],
          assignedServiceIds: [],
        },
      ],
    })),

  removeBranch: (branchId) =>
    set((s) => {
      const remaining = s.branches.filter((b) => b.id !== branchId);
      const fallbackBranchId = remaining[0]?.id ?? 'br-1';
      return {
        branches: remaining,
        staff: s.staff.map((st) =>
          st.assignedBranchId === branchId ? { ...st, assignedBranchId: null } : st,
        ),
        bookings: s.bookings.filter((bk) => bk.branchId !== branchId),
        ownerBranchDetailId:
          s.ownerBranchDetailId === branchId ? null : s.ownerBranchDetailId,
        ownerDeskBranchId:
          s.ownerDeskBranchId === branchId ? fallbackBranchId : s.ownerDeskBranchId,
        ownerDashBranchId:
          s.ownerDashBranchId === branchId ? 'ALL' : s.ownerDashBranchId,
      };
    }),

  addMasterService: ({ name, categoryId, price, duration }) =>
    set((s) => ({
      masterServices: [
        {
          id: `srv-${Date.now()}`,
          categoryId,
          name,
          price,
          duration: duration || 30,
          tone:
            categoryId === 'cat-package'
              ? 'purple'
              : categoryId === 'cat-special'
                ? 'warning'
                : 'primary',
          imgLabel: name.split(' ')[0] ?? 'Service',
          icon:
            categoryId === 'cat-package'
              ? 'layers-outline'
              : categoryId === 'cat-special'
                ? 'sparkles-outline'
                : 'cut-outline',
        },
        ...s.masterServices,
      ],
    })),

  updateMasterService: (serviceId, { name, categoryId, price, duration }) =>
    set((s) => ({
      masterServices: s.masterServices.map((srv) =>
        srv.id === serviceId
          ? {
              ...srv,
              name: name.trim() || srv.name,
              categoryId: categoryId || srv.categoryId,
              price: price || srv.price,
              duration: duration || srv.duration,
              icon:
                categoryId === 'cat-package'
                  ? 'layers-outline'
                  : categoryId === 'cat-special'
                    ? 'sparkles-outline'
                    : 'cut-outline',
              imgLabel: (name.trim() || srv.name).split(' ')[0] ?? srv.imgLabel,
            }
          : srv,
      ),
    })),

  removeMasterService: (serviceId) =>
    set((s) => ({
      masterServices: s.masterServices.filter((srv) => srv.id !== serviceId),
      branches: s.branches.map((br) => ({
        ...br,
        assignedServiceIds: br.assignedServiceIds.filter((id) => id !== serviceId),
      })),
    })),

  addStaffMemberByIdentifier: ({
    identifier,
    customName,
    role,
    specialty,
    hasSmartphone,
    commissionType,
    commissionValue,
    canPerformServices,
  }) => {
    const trimmed = identifier.trim();
    if (!trimmed) {
      return { ok: false, errorKey: 'ui.staff.errEnterIdentifier' };
    }

    const s = get();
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

    let userId = matchedUser?.id;
    let updatedUsers = [...s.registeredUsers];

    // If unregistered, create a provisional user record (`isRegistered: false`) so when they
    // later sign up and verify OTP with this phone or email, their pending salon request is waiting!
    if (!matchedUser) {
      const provisionalId = `usr-prov-${Date.now()}`;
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
      id: `st-${Date.now()}`,
      userId,
      name: resolvedName,
      phone,
      email,
      username,
      role,
      specialty:
        specialty || (role === 'RECEPTIONIST' ? 'Front Desk' : 'Stylist & Barber'),
      hasSmartphone,
      inviteStatus: hasSmartphone ? 'PENDING' : 'NO_PHONE',
      assignedBranchId: 'br-1',
      isFavorite: false,
      commissionType,
      canPerformServices,
      avatarUrl: matchedUser?.avatarUrl,
      commissionValue: Math.max(0, commissionValue),
    };

    set({
      registeredUsers: updatedUsers,
      staff: [newStaff, ...s.staff],
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: hasSmartphone
            ? `Sent ${role.toLowerCase()} invite request to ${resolvedName} (${trimmed})`
            : `Added desk-managed ${role.toLowerCase()} ${resolvedName}`,
          branch: 'Team Pool',
          time: 'Just now',
          icon: 'person-add',
          tone: 'primary',
        },
        ...s.recentActivities,
      ],
    });

    return {
      ok: true,
      resolvedName,
      wasRegistered: Boolean(matchedUser),
    };
  },

  updateStaffMember: (staffId, { name, role, specialty, phone, hasSmartphone, canPerformServices }) =>
    set((s) => ({
      staff: s.staff.map((st) =>
        st.id === staffId
          ? {
              ...st,
              name: name.trim() || st.name,
              role,
              specialty: specialty.trim() || st.specialty,
              phone: phone.trim(),
              hasSmartphone,
              canPerformServices,
              inviteStatus: !hasSmartphone
                ? 'NO_PHONE'
                : st.inviteStatus === 'NO_PHONE'
                  ? 'PENDING'
                  : st.inviteStatus,
            }
          : st,
      ),
    })),

  updateStaffCommission: (staffId, commissionType, commissionValue) =>
    set((s) => ({
      staff: s.staff.map((st) =>
        st.id === staffId
          ? {
              ...st,
              commissionType,
              commissionValue: Math.max(0, commissionValue),
            }
          : st,
      ),
    })),

  recordBarberPayout: (input) =>
    set((s) => ({
      barberPayouts: [
        { ...input, id: `pay-${Date.now()}` },
        ...s.barberPayouts,
      ],
    })),
  addDailyExpense: (input) => {
    const state = get();
    if (!canManageBranch(state.role, getStaffWorkspaceMember(state), input.branchId) ||
      !state.branches.some((branch) => branch.id === input.branchId) ||
      !Number.isFinite(input.amount) || input.amount <= 0) return false;
    set({ dailyExpenses: [{ ...input, id: `expense-${Date.now()}` }, ...state.dailyExpenses] });
    return true;
  },
  updatePettyCash: (branchId, date, { opening, closing }) =>
    set((state) => {
      if (state.role !== 'owner' || !state.branches.some((branch) => branch.id === branchId)) return state;
      const key = `${branchId}:${date}`;
      const openingPettyCash = opening === undefined
        ? state.openingPettyCash
        : { ...state.openingPettyCash, [key]: roundMoney(opening) };
      if (closing === undefined) return { openingPettyCash };

      const cash = summarizePettyCash(branchId, date, state.bookings, state.dailyExpenses,
        openingPettyCash, state.closingPettyCashAdjustments);
      return {
        openingPettyCash,
        closingPettyCashAdjustments: {
          ...state.closingPettyCashAdjustments,
          [key]: roundMoney(closing - cash.opening - cash.cashIncome + cash.expenseTotal),
        },
      };
    }),
  ensureOwnerStaff: () => {
    const { currentUser, staff } = get();
    if (currentUser.accountRole !== 'OWNER' || staff.some((member) => member.userId === currentUser.id)) return;
    set({ staff: [{
      id: `st-owner-${currentUser.id}`,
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
  enableOwnerBarber: (branchId) => {
    get().ensureOwnerStaff();
    const member = get().staff.find((item) => item.userId === get().currentUser.id);
    if (member && get().assignStaffBranch(member.id, branchId)) get().openMyBarberQueue(member.id);
  },
  openMyBarberQueue: (staffId) => {
    const { staff, currentUser } = get();
    const member = staff.find((item) => item.id === staffId && item.inviteStatus === 'ACCEPTED' &&
      (item.userId === currentUser.id || (normalizeDigits(item.phone).length >= 9 && normalizeDigits(item.phone) === normalizeDigits(currentUser.phone))));
    if (member && canTakeBookings(member) && member.assignedBranchId) set({ loggedInBarberId: member.id, role: 'barber' });
  },
  settleStaffDay: (staffId, date, includeBonus) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    const today = getLocalTodayIso();
    if (state.role !== 'owner' || !member || date > today) return null;
    const tiers = useBonusSettingsStore.getState().tiersByOwner[state.currentUser.id] ?? defaultBonusTiers;
    const day = summarizeStaffDay(member, date, state.bookings, state.barberPayouts, tiers, today);
    const amount = amountDue(day, includeBonus);
    const branchId = day.branchIds[0];
    const alreadyCovered = day.base > 0 && day.paid >= day.base && !includeBonus;
    if (day.paidOff || !branchId || day.pending || (!amount && !alreadyCovered)) return null;
    state.recordBarberPayout({
      barberId: staffId, branchId, date, amount, type: 'DAILY',
      settlement: {
        base: day.base,
        bonus: includeBonus || day.hasSettlement ? day.bonus : 0,
        bonusRate: includeBonus || day.hasSettlement ? day.bonusRate : 0,
        income: day.income,
        completed: day.completed,
        rule: day.rule,
      },
    });
    return amount;
  },

  removeStaffMember: (staffId) =>
    set((s) => ({
      staff: s.staff.filter((st) => st.id !== staffId),
    })),

  simulateAcceptInvite: (staffId) =>
    set((s) => {
      const target = s.staff.find((st) => st.id === staffId);
      return {
        staff: s.staff.map((st) =>
          st.id === staffId ? { ...st, inviteStatus: 'ACCEPTED' } : st,
        ),
        recentActivities: target
          ? [
              {
                id: `act-${Date.now()}`,
                text: `${target.name} accepted the team invitation`,
                branch: 'Team Pool',
                time: 'Just now',
                icon: 'checkmark-circle',
                tone: 'success',
              },
              ...s.recentActivities,
            ]
          : s.recentActivities,
      };
    }),

  assignStaffBranch: (staffId, branchId) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    if (!member || (branchId && !state.branches.some((branch) => branch.id === branchId))) return false;
    if (member.assignedBranchId === branchId) return true;
    const bookings = planStaffTransfer(member, branchId, state.bookings, state.staff, state.masterServices, getLocalTodayIso());
    if (!bookings) return false;
    set({ bookings, staff: state.staff.map((item) => item.id === staffId ? { ...item, assignedBranchId: branchId } : item) });
    return true;
  },
  setStaffServices: (staffId, serviceIds) => {
    const state = get();
    const member = state.staff.find((item) => item.id === staffId);
    if (!member) return false;
    const updated = { ...member, assignedServiceIds: serviceIds };
    const today = getLocalTodayIso();
    const hasIncompatibleBooking = state.bookings.some((booking) =>
      (booking.barberId === staffId || booking.suggestedBarberId === staffId) &&
      SCHEDULE_ACTIVE_STATUSES.has(booking.status) && getBookingIsoDate(booking) >= today &&
      !coversBooking(updated, booking, state.masterServices));
    if (hasIncompatibleBooking) return false;
    set({ staff: state.staff.map((item) => item.id === staffId ? updated : item) });
    return true;
  },

  seatBooking: (bookingId) => {
    let customerName = '';
    set((s) => ({
      bookings: s.bookings.map((b) => {
        if (b.id !== bookingId) return b;
        // Strict rule: cannot start/seat an unapproved request
        if (b.status !== 'APPROVED' || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), b.branchId, b.barberId)) return b;
        customerName = b.customerName;
        return { ...b, status: 'IN_CHAIR', noShowFlagged: false };
      }),
    }));
    return customerName;
  },

  toggleBookingNoShowFlag: (bookingId) => {
    let customerName = '';
    let flagged = false;
    set((s) => ({
      bookings: s.bookings.map((b) => {
        if (b.id !== bookingId || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), b.branchId, b.barberId)) return b;
        customerName = b.customerName;
        flagged = !b.noShowFlagged;
        return { ...b, noShowFlagged: flagged };
      }),
    }));
    return { customerName, flagged };
  },

  confirmEndOfDayNoShows: (branchId) => {
    let confirmedCount = 0;
    set((s) => {
      const member = getStaffWorkspaceMember(s);
      return { bookings: s.bookings.map((b) => {
        const matchBranch = !branchId || branchId === 'ALL' || b.branchId === branchId;
        if (matchBranch && b.status === 'APPROVED' && b.noShowFlagged &&
          canAssignStaffBooking(s.role, member, b.branchId, b.barberId)) {
          confirmedCount += 1;
          return { ...b, status: 'NO_SHOW', noShowFlagged: false };
        }
        return b;
      }) };
    });
    return confirmedCount;
  },

  addWalkInBooking: ({ branchId, barberId, serviceId, serviceIds, customerName }) => {
    const s = get();
    if (!canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), branchId, barberId)) return '';
    const name = customerName.trim() || 'Walk-In Guest';
    const pickedIds =
      serviceIds && serviceIds.length > 0
        ? serviceIds
        : serviceId
          ? [serviceId]
          : [];
    const pickedServices = s.masterServices.filter((x) =>
      pickedIds.includes(x.id),
    );
    const totalAmount =
      pickedServices.length > 0
        ? pickedServices.reduce((sum, x) => sum + x.price, 0)
        : 1500;
    const totalDuration =
      pickedServices.length > 0
        ? pickedServices.reduce((sum, x) => sum + x.duration, 0)
        : 30;
    const br = s.branches.find((x) => x.id === branchId);
    const bar = s.staff.find((x) => x.id === barberId);
    if (!br || !bar || bar.assignedBranchId !== branchId || !canTakeBookings(bar) ||
      pickedServices.some((service) => !br.assignedServiceIds.includes(service.id)) ||
      pickedServices.some((service) => bar.assignedServiceIds && !bar.assignedServiceIds.includes(service.id))) return '';

    const newBooking: SalonBooking = {
      id: `bk-${Date.now()}`,
      branchId,
      barberId,
      customerName: name,
      dateKey: 'TODAY',
      isoDate: getLocalTodayIso(),
      dateLabel: 'Today',
      timeSlot: 'Walk-In',
      serviceIds: pickedServices.length ? pickedServices.map((service) => service.id) : undefined,
      serviceNames:
        pickedServices.length > 0
          ? pickedServices.map((x) => x.name)
          : ['Salon Service'],
      amount: totalAmount,
      duration: totalDuration,
      status: 'APPROVED',
      noShowFlagged: false,
      paymentMethod: null,
      isWalkIn: true,
    };

    set((state) => ({
      bookings: [...state.bookings, newBooking],
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: `Walk-in "${name}" added for ${bar ? bar.name : 'Barber'}`,
          branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
          time: 'Just now',
          icon: 'person-add',
          tone: 'primary',
        },
        ...state.recentActivities,
      ],
    }));

    return name;
  },

  updateQueueBooking: (
    bookingId,
    { customerName, barberId, serviceId, serviceIds, timeSlot },
  ) =>
    set((s) => {
      const booking = s.bookings.find((item) => item.id === bookingId);
      const member = getStaffWorkspaceMember(s);
      if (!booking || !canAssignStaffBooking(s.role, member, booking.branchId, booking.barberId) ||
        !canAssignStaffBooking(s.role, member, booking.branchId, barberId || booking.barberId)) return s;
      const pickedIds =
        serviceIds && serviceIds.length > 0
          ? serviceIds
          : serviceId
            ? [serviceId]
            : [];
      const pickedServices = s.masterServices.filter((x) =>
        pickedIds.includes(x.id),
      );
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                customerName: customerName.trim() || b.customerName,
                barberId: barberId || b.barberId,
                timeSlot: timeSlot?.trim() || b.timeSlot,
                serviceIds: pickedServices.length ? pickedServices.map((service) => service.id) : b.serviceIds,
                serviceNames:
                  pickedServices.length > 0
                    ? pickedServices.map((x) => x.name)
                    : b.serviceNames,
                amount:
                  pickedServices.length > 0
                    ? pickedServices.reduce((sum, x) => sum + x.price, 0)
                    : b.amount,
                duration:
                  pickedServices.length > 0
                    ? pickedServices.reduce((sum, x) => sum + x.duration, 0)
                    : b.duration,
              }
            : b,
        ),
      };
    }),

  removeQueueBooking: (bookingId) =>
    set((s) => {
      const booking = s.bookings.find((item) => item.id === bookingId);
      if (!booking || !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), booking.branchId, booking.barberId)) return s;
      return { bookings: s.bookings.filter((b) => b.id !== bookingId) };
    }),

  completeBookingWork: ({ bookingId, amount, paymentMethod }) =>
    set((s) => {
      const target = s.bookings.find((b) => b.id === bookingId);
      // Strict rule: booking MUST be approved (or seated) before it can be completed
      if (!target || (target.status !== 'APPROVED' && target.status !== 'IN_CHAIR') ||
        !canAssignStaffBooking(s.role, getStaffWorkspaceMember(s), target.branchId, target.barberId)) {
        return {};
      }
      const br = s.branches.find((b) => b.id === target.branchId);
      const finalAmount = amount || target.amount || 1500;
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? { ...b, amount: finalAmount, status: 'COMPLETED', paymentMethod }
            : b,
        ),
        recentActivities: [
          {
            id: `act-${Date.now()}`,
            text: `Completed ${target.serviceNames[0] ?? 'Service'} (Rs. ${finalAmount.toLocaleString()} • ${paymentMethod}) for ${target.customerName}`,
            branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
            time: 'Just now',
            icon: 'checkmark-circle',
            tone: 'success',
          },
          ...s.recentActivities,
        ],
      };
    }),
}));
