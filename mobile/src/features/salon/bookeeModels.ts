import { mediaUri, type BookeeProfile, type BookeeRole, type BusinessStatus } from '../../api/bookee';
import type { AppRole, BookingStatus, FixedCategoryId, MasterService, RegisteredUser, SalonBooking, SalonBranch, StaffMember } from '../../store/mockAppStore';
import { formatMinutesToTimeSlot } from '../../utils/bookingSlots';
import { branchWeekdays } from '../../utils/branchHours';

export const appRoles: Record<BookeeRole, AppRole> = {
  SUPER_ADMIN: 'superAdmin', OWNER: 'owner', MANAGER: 'manager', BARBER: 'barber', RECEPTIONIST: 'receptionist',
};
export const workspaceOrder: BookeeRole[] = ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'BARBER', 'RECEPTIONIST'];
export const categoryIds = { STANDARD: 'cat-standard', SPECIAL: 'cat-special', PACKAGE: 'cat-package' } as const;
export const serviceCategories = { 'cat-standard': 'STANDARD', 'cat-special': 'SPECIAL', 'cat-package': 'PACKAGE' } as const;

export interface ServiceRecord {
  id: string;
  name: string;
  priceLkr: number;
  durationMinutes: number;
  category?: keyof typeof categoryIds;
  templateId?: string | null;
  active?: boolean;
}

export interface BranchRecord {
  id: string;
  businessId: string;
  name: string;
  branchName?: string;
  businessName?: string;
  businessStatus?: BusinessStatus;
  heldFromStatus?: BusinessStatus | null;
  address?: string;
  area?: string;
  latitude?: number;
  longitude?: number;
  audience?: SalonBranch['audience'];
  publicPhone?: string | null;
  isOpenToday?: boolean;
  manualStatusDate?: string | null;
  manualOpen?: boolean | null;
  onlineBookingsPaused?: boolean;
  cashierClosed?: boolean;
  timeZone?: string;
  description?: string;
  rating?: number | null;
  coverUrl?: string | null;
  hours?: { day: number; opens: string; closes: string }[];
  gallery?: { id: string; title: string; url: string }[];
  services?: ServiceRecord[];
  serviceIds?: string[];
  barberCount?: number;
  serviceCount?: number;
}

export interface StaffRecord {
  id: string;
  userId: string;
  ownerId?: string;
  name: string;
  contact: string | null;
  role: StaffMember['role'];
  specialty: string;
  hasSmartphone: boolean;
  inviteStatus: StaffMember['inviteStatus'];
  branchIds: string[];
  workingBranchId?: string | null;
  serviceIds: string[];
  commissionType: StaffMember['commissionType'];
  commissionValue: number;
  bonusEnabled: boolean;
  avatarUrl: string | null;
  canPerformServices: boolean;
}

export interface BarberRecord {
  id?: string;
  barberId?: string;
  staffId?: string | null;
  name: string;
  role?: StaffMember['role'];
  specialty?: string;
  hasApp: boolean;
  onShift?: boolean;
  acceptsAppointments?: boolean;
  liveStatus?: StaffMember['liveStatus'];
  rating?: number | null;
  serviceIds: string[];
  avatarUrl?: string | null;
}

export interface BookingRecord {
  id: string;
  branchId: string;
  branchName?: string;
  timeZone?: string;
  customerId?: string | null;
  barberId: string | null;
  barberName?: string;
  canChange?: boolean;
  customerName?: string;
  customerPhone?: string | null;
  date?: string;
  startAt?: string;
  suggestedFromStartAt?: string | null;
  suggestedStartAt?: string | null;
  suggestedBarberId?: string | null;
  status: string;
  queueStatus?: string | null;
  manualPosition?: number | null;
  queueEntryId?: string | null;
  appointmentId?: string | null;
  joinedAt?: string;
  startedAt?: string | null;
  closedAt?: string | null;
  completedAt?: string | null;
  services: ServiceRecord[];
  amountLkr?: number | null;
  originalLkr?: number | null;
  adjustmentReason?: string | null;
  completedBy?: string | null;
  completedById?: string | null;
  method?: SalonBooking['paymentMethod'];
  requestTarget?: 'BARBER' | 'DESK';
  requestedBarberId?: string | null;
  bookingMode?: 'ANY' | 'SPECIFIC';
  tightGap?: boolean;
  noShowFlagged?: boolean;
  shiftedByMinutes?: number;
  suggestedNote?: string | null;
  rejectionReason?: string | null;
  source?: string;
  tokenNumber?: number | null;
}

export function localTime(value: string, timeZone = 'Asia/Colombo') {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(value));
  const minutes = Number(parts.find(({ type }) => type === 'hour')?.value) * 60 + Number(parts.find(({ type }) => type === 'minute')?.value);
  return formatMinutesToTimeSlot(minutes);
}

export function branchDate(value: string, timeZone = 'Asia/Colombo') {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  return ['year', 'month', 'day'].map((key) => parts.find(({ type }) => type === key)?.value).join('-');
}

export function fromProfile(profile: BookeeProfile): RegisteredUser {
  return {
    id: profile.id, name: profile.name, username: '', email: profile.email ?? '', phone: profile.phone ?? '',
    accountRole: profile.roles.includes('OWNER') ? 'OWNER' : 'CUSTOMER', isRegistered: true,
    isSuperAdmin: profile.roles.includes('SUPER_ADMIN'), avatarUrl: mediaUri(profile.avatarUrl),
    salonName: profile.workspaces.find(({ role }) => role === 'OWNER')?.businessName ?? undefined,
    lat: profile.location?.latitude, lng: profile.location?.longitude, locationLabel: profile.location?.label,
  };
}

export function serviceModel(record: ServiceRecord, ownerId: string, id = record.id): MasterService {
  const categoryId: FixedCategoryId = categoryIds[record.category ?? 'STANDARD'];
  return { id, ownerId, name: record.name, categoryId, price: Number(record.priceLkr), duration: record.durationMinutes,
    tone: 'primary', imgLabel: record.name, archived: false };
}

const hoursToMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function branchModel(record: BranchRecord, ownerId?: string): SalonBranch {
  return {
    id: record.id, ownerId, businessId: record.businessId, groupName: record.businessName ?? record.name,
    name: record.branchName ?? record.name, area: record.address ?? record.area ?? '',
    lat: record.latitude ?? 0, lng: record.longitude ?? 0, audience: record.audience ?? 'BOTH',
    isOpenToday: record.isOpenToday ?? (record.hours?.length ?? 0) > 0,
    publicationStatus: record.businessStatus === 'ON_HOLD'
      ? (record.heldFromStatus === 'PUBLISHED' ? 'PUBLISHED' : record.heldFromStatus === 'REJECTED' ? 'REJECTED' : 'PENDING')
      : record.businessStatus ?? 'PUBLISHED',
    onHold: record.businessStatus === 'ON_HOLD', publicPhone: record.publicPhone ?? undefined,
    manualStatusDate: record.manualStatusDate ?? undefined, manualStatus: record.manualOpen ?? undefined,
    onlineBookingsPaused: record.onlineBookingsPaused, cashierClosed: record.cashierClosed, openHours: '', timeZone: record.timeZone,
    workingHours: record.hours ? branchWeekdays.map((dayOfWeek) => {
      const found = record.hours!.find((day) => day.day === dayOfWeek);
      return found
        ? { dayOfWeek, openMinute: hoursToMinutes(found.opens), closeMinute: hoursToMinutes(found.closes), isClosed: false }
        : { dayOfWeek, openMinute: 9 * 60, closeMinute: 20 * 60, isClosed: true };
    }) : undefined,
    assignedServiceIds: record.services?.filter(({ active }) => active !== false).map((service) => service.templateId ?? service.id)
      ?? record.serviceIds ?? [],
    description: record.description ?? '', coverUri: mediaUri(record.coverUrl), isFavorite: false,
    rating: record.rating ?? 0, barberCount: record.barberCount, serviceCount: record.serviceCount,
    gallery: (record.gallery ?? []).map((item) => ({ id: item.id, title: item.title, tone: 'primary', imageUri: mediaUri(item.url) })),
  };
}

export function staffModel(record: StaffRecord, ownerId?: string): StaffMember {
  return {
    id: record.id, ownerId: record.ownerId ?? ownerId, userId: record.userId, name: record.name,
    phone: record.contact?.includes('@') ? '' : record.contact ?? '', email: record.contact?.includes('@') ? record.contact : undefined,
    role: record.role, specialty: record.specialty, hasSmartphone: record.hasSmartphone, inviteStatus: record.inviteStatus,
    assignedBranchId: record.workingBranchId && record.branchIds.includes(record.workingBranchId)
      ? record.workingBranchId : record.branchIds[0] ?? null, managedBranchIds: record.branchIds,
    commissionType: record.commissionType, commissionValue: record.commissionValue, bonusEnabled: record.bonusEnabled,
    assignedServiceIds: record.serviceIds, avatarUrl: mediaUri(record.avatarUrl), canPerformServices: record.canPerformServices, isFavorite: false,
  };
}

export function barberModel(record: BarberRecord, branch: SalonBranch): StaffMember {
  const userId = record.barberId ?? record.id!;
  return {
    id: record.staffId ?? `${branch.id}:${userId}`, userId, ownerId: branch.ownerId, name: record.name, phone: '',
    role: record.role ?? 'BARBER', specialty: record.specialty ?? '', hasSmartphone: record.hasApp,
    inviteStatus: record.hasApp ? 'ACCEPTED' : 'NO_PHONE', assignedBranchId: branch.id, isFavorite: false,
    commissionType: 'PERCENT', commissionValue: 0, assignedServiceIds: record.serviceIds,
    avatarUrl: mediaUri(record.avatarUrl), canPerformServices: true, onShift: record.onShift, liveStatus: record.liveStatus,
    acceptsAppointments: record.acceptsAppointments, rating: record.rating,
  };
}

export function bookingModel(record: BookingRecord, staff: StaffMember[], branch?: SalonBranch): SalonBooking {
  const queueStatus = record.queueStatus ?? record.status;
  const status: BookingStatus = queueStatus === 'IN_SERVICE' ? 'IN_CHAIR'
    : queueStatus === 'CALLED' || queueStatus === 'WAITING' ? 'APPROVED'
      : queueStatus === 'LEFT' ? 'CANCELLED' : record.status as BookingStatus;
  const memberId = (userId: string) => staff.find((item) => item.userId === userId && item.assignedBranchId === record.branchId)?.id ??
    staff.find((item) => item.userId === userId)?.id ?? userId;
  const when = record.suggestedFromStartAt && status === 'SUGGESTED' ? record.suggestedFromStartAt : record.startAt ?? record.joinedAt;
  const zone = record.timeZone ?? branch?.timeZone;
  const date = record.date ?? (when ? branchDate(when, zone) : '');
  const duration = record.services.reduce((sum, item) => sum + item.durationMinutes, 0);
  const price = record.services.reduce((sum, item) => sum + item.priceLkr, 0);
  const visit = record.completedAt ?? (status === 'COMPLETED' ? record.closedAt : null);
  return {
    id: record.appointmentId ?? record.id, queueEntryId: record.queueEntryId ?? (record.source ? record.id : undefined),
    startsAt: record.startAt, timeZone: zone, branchId: record.branchId, branchName: record.branchName,
    barberId: record.barberId ? memberId(record.barberId) : 'ANY', historicalBarberName: record.barberName, canChange: record.canChange,
    customerId: record.customerId ?? undefined, customerName: record.customerName ??
      (record.tokenNumber ? `W-${String(record.tokenNumber).padStart(2, '0')}` : ''),
    customerPhone: record.customerPhone ?? undefined, dateKey: date, isoDate: date,
    timeSlot: when ? localTime(when, zone) : '', amount: record.amountLkr ?? price, duration, status,
    serviceIds: record.services.map((item) => item.templateId ?? item.id), serviceNames: record.services.map(({ name }) => name),
    joinedAt: record.joinedAt ? Date.parse(record.joinedAt) : undefined,
    queueStatus: queueStatus === 'WAITING' || queueStatus === 'CALLED' ? queueStatus : undefined,
    manualPosition: record.manualPosition ?? undefined,
    startedAt: record.startedAt ? Date.parse(record.startedAt) : undefined, completedAt: visit ? Date.parse(visit) : undefined,
    requestedTarget: record.requestTarget === 'DESK' ? 'RECEPTIONIST' : record.requestTarget,
    requestedBarberId: record.bookingMode === 'ANY' ? 'ANY' : record.requestedBarberId ? memberId(record.requestedBarberId) : undefined,
    suggestedBarberId: record.suggestedBarberId ? memberId(record.suggestedBarberId) : undefined,
    suggestedTimeSlot: record.suggestedStartAt ? localTime(record.suggestedStartAt, zone) : undefined,
    suggestedNote: record.suggestedNote ?? undefined, shiftedByMinutes: record.shiftedByMinutes,
    rejectionReason: record.rejectionReason ?? undefined, hasTightGap: record.tightGap, noShowFlagged: record.noShowFlagged,
    isWalkIn: Boolean(record.source && record.source !== 'APPOINTMENT'), paymentMethod: record.method ?? (status === 'COMPLETED' ? 'CASH' : null),
    priceAdjustment: record.adjustmentReason && record.originalLkr != null ? {
      originalAmount: record.originalLkr, reason: record.adjustmentReason,
      changedBy: { id: record.completedById ?? '', name: record.completedBy ?? '', at: visit ? Date.parse(visit) : 0 },
    } : undefined,
  };
}
