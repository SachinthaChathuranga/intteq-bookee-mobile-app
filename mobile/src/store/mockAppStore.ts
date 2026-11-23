import { create } from 'zustand';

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
export type DateFilterKey = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH';
export type StaffMemberRole = 'BARBER' | 'RECEPTIONIST';
export type InviteStatus = 'ACCEPTED' | 'PENDING' | 'NO_PHONE';
export type BookingStatus = 'UPCOMING' | 'IN_CHAIR' | 'COMPLETED' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';
export type ServiceTone = 'primary' | 'danger' | 'warning' | 'success' | 'purple';

export interface RegisteredUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  accountRole: SignupAccountRole;
  isRegistered: boolean;
  salonName?: string;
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
}

export interface ServiceCategory {
  id: string;
  name: string;
}

export interface MasterService {
  id: string;
  categoryId: string;
  name: string;
  price: number;
  duration: number;
  tone: ServiceTone;
  imgLabel: string;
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
}

export interface GalleryItem {
  title: string;
  tone: ServiceTone;
  coverIndex?: number;
}

export interface SalonBranch {
  id: string;
  groupName: string;
  name: string;
  area: string;
  audience: AudienceType;
  isOpenToday: boolean;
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
  dateLabel: string;
  timeSlot: string;
  serviceNames: string[];
  amount: number;
  duration: number;
  status: BookingStatus;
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

export function normalizeDigits(val: string): string {
  const digits = val.replace(/\D/g, '');
  if (digits.startsWith('94') && digits.length === 11) {
    return '0' + digits.slice(2);
  }
  return digits;
}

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

  bookingFlow: BookingFlowState;
  bookingOverlayOpen: boolean;
  portfolioOverlayOpen: boolean;
  ownerBranchDetailId: string | null;

  // Auth & Role Actions
  finishSplash: () => void;
  startSignInWithIdentifier: (identifier: string) => { ok: boolean; errorKey?: string };
  startSignUp: (input: {
    name: string;
    username: string;
    contact: string;
    accountRole: SignupAccountRole;
    salonName?: string;
  }) => { ok: boolean; errorKey?: string };
  verifyOtpAndEnter: (code: string) => { ok: boolean; errorKey?: string };
  signInWithGoogle: (input: {
    email: string;
    name: string;
    accountRole?: SignupAccountRole;
  }) => void;
  quickDemoLogin: (role: AppRole) => void;
  signOutToAuth: () => void;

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
  confirmCustomerAppointment: () => { slot: string; isReschedule: boolean };

  switchOwnerTab: (tab: OwnerTab) => void;
  setOwnerCatalogSub: (sub: OwnerCatalogSub) => void;
  setOwnerDashBranch: (branchId: string) => void;
  setOwnerDashDate: (key: DateFilterKey) => void;
  setOwnerDeskBranch: (branchId: string) => void;
  openOwnerBranchDetail: (branchId: string) => void;
  closeOwnerBranchDetail: () => void;

  setBranchAudience: (branchId: string, audience: AudienceType) => void;
  toggleBranchOpenToday: (branchId: string) => boolean;
  toggleBranchService: (branchId: string, serviceId: string) => void;
  toggleBranchBarber: (branchId: string, barberId: string) => void;
  updateBranchDetails: (
    branchId: string,
    patch: Partial<
      Pick<
        SalonBranch,
        | 'name'
        | 'area'
        | 'description'
        | 'openHours'
        | 'isOpenToday'
        | 'audience'
        | 'coverIndex'
        | 'gallery'
      >
    >,
  ) => void;
  createBranch: (input: { name: string; area: string; description: string; audience: AudienceType }) => void;
  removeBranch: (branchId: string) => void;

  addCategory: (name: string) => void;
  updateCategory: (categoryId: string, name: string) => void;
  removeCategory: (categoryId: string) => void;

  addMasterService: (input: { name: string; categoryId: string; price: number; duration: number }) => void;
  updateMasterService: (
    serviceId: string,
    patch: { name: string; categoryId: string; price: number; duration: number },
  ) => void;
  removeMasterService: (serviceId: string) => void;

  addStaffMemberByIdentifier: (input: {
    identifier: string;
    customName: string;
    role: StaffMemberRole;
    specialty: string;
    hasSmartphone: boolean;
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
    },
  ) => void;
  removeStaffMember: (staffId: string) => void;
  simulateAcceptInvite: (staffId: string) => void;
  assignStaffBranch: (staffId: string, branchId: string | null) => void;

  seatBooking: (bookingId: string) => string;
  addWalkInBooking: (input: {
    branchId: string;
    barberId: string;
    serviceId: string;
    customerName: string;
  }) => string;
  updateQueueBooking: (
    bookingId: string,
    patch: {
      customerName: string;
      barberId: string;
      serviceId?: string;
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

  categories: [
    { id: 'cat-1', name: 'Hair' },
    { id: 'cat-2', name: 'Beard' },
    { id: 'cat-3', name: 'Massage' },
    { id: 'cat-4', name: 'Packages' },
  ],

  masterServices: [
    {
      id: 'srv-1',
      categoryId: 'cat-1',
      name: 'Skin Fade & Precision Cut',
      price: 1500,
      duration: 30,
      tone: 'primary',
      imgLabel: 'Haircut Style',
    },
    {
      id: 'srv-2',
      categoryId: 'cat-1',
      name: 'Ladies Layer Cut & Blow Dry',
      price: 2800,
      duration: 45,
      tone: 'danger',
      imgLabel: 'Blow Dry',
    },
    {
      id: 'srv-3',
      categoryId: 'cat-2',
      name: 'Royal Hot Towel Beard Sculpt',
      price: 850,
      duration: 20,
      tone: 'warning',
      imgLabel: 'Beard Trim',
    },
    {
      id: 'srv-4',
      categoryId: 'cat-3',
      name: 'Ayurvedic Head & Neck Massage',
      price: 1600,
      duration: 25,
      tone: 'success',
      imgLabel: 'Head Spa',
    },
    {
      id: 'srv-5',
      categoryId: 'cat-4',
      name: 'Executive Grooming Package (Hair + Beard + Massage)',
      price: 3500,
      duration: 65,
      tone: 'purple',
      imgLabel: 'VIP Combo',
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
    },
  ],

  branches: [
    {
      id: 'br-1',
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Colombo 03',
      area: 'No. 42, Galle Road, Colombo 03',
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
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Kandy',
      area: 'No. 118, Peradeniya Road, Kandy',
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
      groupName: 'Velvet Blade',
      name: 'Velvet Blade — Negombo',
      area: 'No. 19, Lewis Place, Negombo',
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
      dateLabel: 'Today',
      timeSlot: '4:30 PM',
      serviceNames: ['Executive Grooming Package (Hair + Beard + Massage)'],
      amount: 3500,
      duration: 65,
      status: 'UPCOMING',
      paymentMethod: null,
      isWalkIn: false,
    },
    {
      id: 'bk-103',
      branchId: 'br-1',
      barberId: 'st-2',
      customerName: 'Roshan Mendis',
      dateKey: 'TODAY',
      dateLabel: 'Today',
      timeSlot: '5:00 PM',
      serviceNames: ['Ayurvedic Head & Neck Massage'],
      amount: 1600,
      duration: 25,
      status: 'UPCOMING',
      paymentMethod: null,
      isWalkIn: true,
    },
    {
      id: 'bk-104',
      branchId: 'br-1',
      barberId: 'st-1',
      customerName: 'Dinesh Jayawardena',
      dateKey: 'TODAY',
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
      dateLabel: 'Nov 19',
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
      dateLabel: 'Yesterday',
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
      dateLabel: 'Yesterday',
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
      dateLabel: 'Yesterday',
      timeSlot: '5:15 PM',
      serviceNames: ['Skin Fade & Precision Cut', 'Royal Hot Towel Beard Sculpt'],
      amount: 2350,
      duration: 50,
      status: 'COMPLETED',
      paymentMethod: 'CASH',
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

  bookingFlow: {
    branchId: 'br-1',
    step: 1,
    barberId: 'ANY',
    activeCatId: 'cat-1',
    selectedServiceIds: ['srv-1'],
    dateLabel: 'Today, Nov 23',
    timeSlot: '4:00 PM',
  },
  bookingOverlayOpen: false,
  portfolioOverlayOpen: false,
  ownerBranchDetailId: null,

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

  startSignUp: ({ name, username, contact, accountRole, salonName }) => {
    const cleanName = name.trim();
    const cleanUser = username.trim().replace(/^@/, '').toLowerCase();
    const cleanContact = contact.trim();

    if (!cleanName || !cleanContact) {
      return { ok: false, errorKey: 'ui.auth.errFillRequired' };
    }

    const kind = detectIdentifierKind(cleanContact);
    const email = kind === 'EMAIL' ? cleanContact.toLowerCase() : '';
    const phone = kind === 'PHONE' ? cleanContact : '';

    const draft: PendingAuthDraft = {
      mode: 'SIGNUP',
      identifier: cleanContact,
      name: cleanName,
      username: cleanUser || cleanName.toLowerCase().replace(/\s+/g, '_'),
      email,
      phone,
      accountRole,
      salonName: salonName?.trim() || undefined,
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
    let existingUser = s.registeredUsers.find((u) => {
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
      };
      updatedUsers.push(finalUser);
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

    // Determine initial role screen on login:
    // - Owners land on 'owner'
    // - Accepted Barbers/Receptionists land on 'barber' / 'receptionist'
    // - Users with a PENDING invite (or regular customers) land on 'customer' where they see the Invite Request card!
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

    get().triggerSkeleton(320);
    set({
      registeredUsers: updatedUsers,
      staff: updatedStaff,
      currentUser: finalUser,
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
    set((s) => ({
      bookings: s.bookings.map((b) => (b.id === bookingId ? { ...b, status: 'CANCELLED' } : b)),
    })),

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
        step: 3, // Jump directly to Step 3: Time Slot section!
        barberId: bk.barberId || 'ANY',
        activeCatId: branchServices[0]?.categoryId ?? 'cat-1',
        selectedServiceIds:
          matchedSrvIds.length > 0
            ? matchedSrvIds
            : branchServices[0]
              ? [branchServices[0].id]
              : [],
        dateLabel: 'Today, Nov 23',
        timeSlot: bk.timeSlot || '4:00 PM',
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
    const branchServices = s.masterServices.filter((srv) => br.assignedServiceIds.includes(srv.id));
    set({
      bookingFlow: {
        branchId: br.id,
        step: 1,
        barberId: preselectedBarberId,
        activeCatId: branchServices[0]?.categoryId ?? 'cat-1',
        selectedServiceIds: branchServices[0] ? [branchServices[0].id] : [],
        dateLabel: 'Today, Nov 23',
        timeSlot: '4:00 PM',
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
      bookingFlow: { ...s.bookingFlow, barberId },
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

  confirmCustomerAppointment: () => {
    const s = get();
    const br = s.branches.find((b) => b.id === s.bookingFlow.branchId) ?? s.branches[0]!;
    const branchBarbers = s.staff.filter(
      (st) => st.role === 'BARBER' && st.assignedBranchId === br.id,
    );
    const barberId =
      s.bookingFlow.barberId === 'ANY'
        ? (branchBarbers[0]?.id ?? 'st-1')
        : s.bookingFlow.barberId;
    const picked = s.masterServices.filter((srv) =>
      s.bookingFlow.selectedServiceIds.includes(srv.id),
    );
    const amount = picked.reduce((sum, srv) => sum + srv.price, 0);
    const duration = picked.reduce((sum, srv) => sum + srv.duration, 0);
    const slot = s.bookingFlow.timeSlot;
    const shortDate = s.bookingFlow.dateLabel.split(',')[0] ?? 'Today';
    const reschedulingId = s.bookingFlow.reschedulingBookingId;

    if (reschedulingId) {
      set((state) => ({
        bookings: state.bookings.map((b) =>
          b.id === reschedulingId
            ? {
                ...b,
                branchId: br.id,
                barberId,
                dateLabel: shortDate,
                timeSlot: slot,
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
      return { slot, isReschedule: true };
    }

    const newBooking: SalonBooking = {
      id: `bk-${Date.now()}`,
      branchId: br.id,
      barberId,
      customerName: s.currentUser.name || 'Nimal Perera',
      dateKey: 'TODAY',
      dateLabel: shortDate,
      timeSlot: slot,
      serviceNames: picked.map((srv) => srv.name),
      amount,
      duration,
      status: 'UPCOMING',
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
    return { slot, isReschedule: false };
  },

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
    let isOpen = true;
    let shortName = 'Branch';
    set((s) => ({
      branches: s.branches.map((b) => {
        if (b.id !== branchId) return b;
        isOpen = !b.isOpenToday;
        shortName = b.name.replace('Velvet Blade — ', '');
        return { ...b, isOpenToday: isOpen };
      }),
      recentActivities: [
        {
          id: `act-${Date.now()}`,
          text: `Branch status set to ${isOpen ? 'Open Today' : 'Closed Today'}`,
          branch: shortName,
          time: 'Just now',
          icon: 'storefront',
          tone: isOpen ? 'success' : 'warning',
        },
        ...s.recentActivities,
      ],
    }));
    return isOpen;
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

  toggleBranchBarber: (branchId, barberId) =>
    set((s) => ({
      staff: s.staff.map((st) => {
        if (st.id !== barberId) return st;
        return {
          ...st,
          assignedBranchId: st.assignedBranchId === branchId ? null : branchId,
        };
      }),
    })),

  updateBranchDetails: (branchId, patch) =>
    set((s) => ({
      branches: s.branches.map((b) => (b.id === branchId ? { ...b, ...patch } : b)),
    })),

  createBranch: ({ name, area, description, audience }) =>
    set((s) => ({
      branches: [
        ...s.branches,
        {
          id: `br-${Date.now()}`,
          groupName: 'Velvet Blade',
          name,
          area: area || 'Colombo',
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

  addCategory: (name) =>
    set((s) => ({
      categories: [...s.categories, { id: `cat-${Date.now()}`, name }],
    })),

  updateCategory: (categoryId, name) =>
    set((s) => ({
      categories: s.categories.map((c) =>
        c.id === categoryId ? { ...c, name: name.trim() || c.name } : c,
      ),
    })),

  removeCategory: (categoryId) =>
    set((s) => {
      const remaining = s.categories.filter((c) => c.id !== categoryId);
      const fallbackCatId = remaining[0]?.id ?? 'cat-1';
      return {
        categories: remaining,
        masterServices: s.masterServices.map((srv) =>
          srv.categoryId === categoryId ? { ...srv, categoryId: fallbackCatId } : srv,
        ),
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
          tone: 'primary',
          imgLabel: name.split(' ')[0] ?? 'Service',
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

  updateStaffMember: (staffId, { name, role, specialty, phone, hasSmartphone }) =>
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
              inviteStatus: !hasSmartphone
                ? 'NO_PHONE'
                : st.inviteStatus === 'NO_PHONE'
                  ? 'PENDING'
                  : st.inviteStatus,
            }
          : st,
      ),
    })),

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

  assignStaffBranch: (staffId, branchId) =>
    set((s) => ({
      staff: s.staff.map((st) =>
        st.id === staffId ? { ...st, assignedBranchId: branchId } : st,
      ),
    })),

  seatBooking: (bookingId) => {
    let customerName = '';
    set((s) => ({
      bookings: s.bookings.map((b) => {
        if (b.id !== bookingId) return b;
        customerName = b.customerName;
        return { ...b, status: 'IN_CHAIR' };
      }),
    }));
    return customerName;
  },

  addWalkInBooking: ({ branchId, barberId, serviceId, customerName }) => {
    const s = get();
    const name = customerName.trim() || 'Walk-In Guest';
    const srv = s.masterServices.find((x) => x.id === serviceId);
    const br = s.branches.find((x) => x.id === branchId);
    const bar = s.staff.find((x) => x.id === barberId);

    const newBooking: SalonBooking = {
      id: `bk-${Date.now()}`,
      branchId,
      barberId,
      customerName: name,
      dateKey: 'TODAY',
      dateLabel: 'Today',
      timeSlot: 'Walk-In',
      serviceNames: srv ? [srv.name] : ['Salon Service'],
      amount: srv ? srv.price : 1500,
      duration: srv ? srv.duration : 30,
      status: 'UPCOMING',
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

  updateQueueBooking: (bookingId, { customerName, barberId, serviceId, timeSlot }) =>
    set((s) => {
      const srv = serviceId
        ? s.masterServices.find((x) => x.id === serviceId)
        : undefined;
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                customerName: customerName.trim() || b.customerName,
                barberId: barberId || b.barberId,
                timeSlot: timeSlot?.trim() || b.timeSlot,
                serviceNames: srv ? [srv.name] : b.serviceNames,
                amount: srv ? srv.price : b.amount,
                duration: srv ? srv.duration : b.duration,
              }
            : b,
        ),
      };
    }),

  removeQueueBooking: (bookingId) =>
    set((s) => ({
      bookings: s.bookings.filter((b) => b.id !== bookingId),
    })),

  completeBookingWork: ({ bookingId, amount, paymentMethod }) =>
    set((s) => {
      const target = s.bookings.find((b) => b.id === bookingId);
      const br = s.branches.find((b) => b.id === target?.branchId);
      const finalAmount = amount || target?.amount || 1500;
      return {
        bookings: s.bookings.map((b) =>
          b.id === bookingId
            ? { ...b, amount: finalAmount, status: 'COMPLETED', paymentMethod }
            : b,
        ),
        recentActivities: target
          ? [
              {
                id: `act-${Date.now()}`,
                text: `Completed ${target.serviceNames[0] ?? 'Service'} (Rs. ${finalAmount.toLocaleString()} • ${paymentMethod}) for ${target.customerName}`,
                branch: br ? br.name.replace('Velvet Blade — ', '') : 'Branch',
                time: 'Just now',
                icon: 'checkmark-circle',
                tone: 'success',
              },
              ...s.recentActivities,
            ]
          : s.recentActivities,
      };
    }),
}));
