import type { AppRole, MasterService, RegisteredUser, SalonBooking, SalonBranch, StaffMember, StaffMemberRole } from '../../store/mockAppStore';
import { getLocalTodayIso, readTimedSlot, SCHEDULE_ACTIVE_STATUSES } from '../../utils/bookingSlots';
import { normalizeDigits } from '../../utils/format';
import { normalizeSlMobile } from '../../utils/phone';
import { getBookingIsoDate } from '../../utils/reportDates';

export const ANY_WALK_IN_BARBER = 'ANY';

export const staffWorkspaceRoles = { BARBER: 'barber', RECEPTIONIST: 'receptionist', MANAGER: 'manager' } satisfies Record<StaffMemberRole, AppRole>;

export function getManagedBranchIds(member: StaffMember | undefined) {
  if (member?.role !== 'MANAGER') return [];
  return member.managedBranchIds ?? (member.assignedBranchId ? [member.assignedBranchId] : []);
}

export function findWalkInCustomer(users: RegisteredUser[], phone: string) {
  if (!phone) return undefined;
  const matches = users.filter((user) => normalizeSlMobile(user.phone) === phone);
  return matches.find((user) => user.isRegistered) ?? matches[0];
}

export function canTakeWalkInServices(member: StaffMember, serviceIds: string[]) {
  const allowed = member.assignedServiceIds;
  return canTakeBookings(member) && (!allowed || serviceIds.every((id) => allowed.includes(id)));
}

export function isWaitingGeneralWalkIn(booking: SalonBooking) {
  return booking.isWalkIn && booking.barberId === ANY_WALK_IN_BARBER && booking.status === 'APPROVED';
}

export function getNextWalkInForChair(
  bookings: SalonBooking[],
  barber: StaffMember,
  services: MasterService[],
  now = new Date(),
) {
  const waiting = bookings.filter((booking) => booking.branchId === barber.assignedBranchId && booking.status === 'APPROVED');
  const ready = (booking: SalonBooking) => !booking.noShowFlagged && coversBooking(barber, booking, services) &&
    (booking.isWalkIn || !!booking.queueEntryId);
  const fifo = (a: SalonBooking, b: SalonBooking) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0);
  const personal = waiting.filter((booking) => booking.barberId === barber.id && ready(booking)).sort((a, b) =>
    Number(b.queueStatus === 'CALLED') - Number(a.queueStatus === 'CALLED') ||
    (a.manualPosition ?? Infinity) - (b.manualPosition ?? Infinity) || fifo(a, b));
  const general = waiting.filter((booking) => isWaitingGeneralWalkIn(booking) && ready(booking)).sort(fifo);
  const next = personal[0] ?? general[0];
  if (!next || !next.isWalkIn) return { next };
  const reservation = getWalkInReservation(waiting, barber.id, next.duration, now);
  if (!reservation) return { next };
  if (next.queueStatus !== 'CALLED' && ready(reservation)) return { next: reservation };
  return { next, blockedBy: reservation };
}

export function getWalkInReservation(bookings: SalonBooking[], barberId: string, duration: number, now: Date) {
  const finish = +now + duration * 60_000;
  return bookings.filter((booking) => booking.barberId === barberId && !booking.isWalkIn && booking.status === 'APPROVED' &&
    scheduledStart(booking, now) < finish).sort((a, b) => scheduledStart(a, now) - scheduledStart(b, now))[0];
}

export function scheduledStart(booking: SalonBooking, now: Date) {
  if (booking.startsAt) return Date.parse(booking.startsAt);
  const minutes = readTimedSlot(booking.timeSlot);
  if (minutes === undefined) return Infinity;
  const date = new Date(now);
  date.setHours(0, minutes, 0, 0);
  return +date;
}

export function canTakeBookings(member: StaffMember) {
  return member.role === 'BARBER' ||
    (member.canPerformServices ?? Boolean(member.assignedServiceIds?.length));
}

export function customerBarbersForServices(barbers: StaffMember[], choice: string, serviceIds: string[]) {
  return barbers.filter((member) => member.liveStatus !== 'UNAVAILABLE' && member.acceptsAppointments !== false &&
    (choice === ANY_WALK_IN_BARBER || member.id === choice || member.userId === choice) &&
    (!member.assignedServiceIds || serviceIds.every((id) => member.assignedServiceIds?.includes(id))));
}

export function isAssignedBranchBarber(member: StaffMember, branchId: string) {
  return member.assignedBranchId === branchId && canTakeBookings(member);
}

export function coversBooking(member: StaffMember, booking: SalonBooking, services: MasterService[]) {
  const allowed = member.assignedServiceIds;
  if (!allowed) return true;
  if (booking.serviceIds?.length) return booking.serviceIds.every((id) => allowed.includes(id));
  return booking.serviceNames.every((name) => services.some(
    (service) => service.name === name && allowed.includes(service.id),
  ));
}

export function bookingServiceIds(booking: SalonBooking, services: MasterService[]) {
  if (booking.serviceIds?.length) {
    return booking.serviceIds.every((id) => services.some((service) => service.id === id)) ? booking.serviceIds : [];
  }
  const selected = booking.serviceNames.map((name) => services.filter((service) => service.name === name));
  return selected.every((matches) => matches.length === 1) ? selected.map((matches) => matches[0]!.id) : [];
}

function isActiveBooking(booking: SalonBooking, today: string) {
  return SCHEDULE_ACTIVE_STATUSES.has(booking.status) &&
    (booking.status === 'IN_CHAIR' || getBookingIsoDate(booking) >= today);
}

export function isBookingInChairToday(booking: SalonBooking, today: string) {
  return booking.status === 'IN_CHAIR' && getBookingIsoDate(booking) === today;
}

export const CUSTOMER_BOOKING_CHANGE_MINUTES = 15;

export function canCustomerChangeBookingTime(booking: SalonBooking, now = new Date()) {
  const date = getBookingIsoDate(booking);
  const today = getLocalTodayIso(now);
  if (!isActiveBooking(booking, today) || booking.status === 'IN_CHAIR') return false;
  if (booking.status !== 'APPROVED' || booking.isWalkIn || date > today) return true;
  const start = readTimedSlot(booking.timeSlot);
  return start !== undefined && start * 60_000 - (now.getHours() * 60 + now.getMinutes()) * 60_000 -
    now.getSeconds() * 1000 - now.getMilliseconds() >= CUSTOMER_BOOKING_CHANGE_MINUTES * 60_000;
}

export function hasCurrentStaffBookings(staffId: string, bookings: SalonBooking[], today: string) {
  return bookings.some((booking) => isActiveBooking(booking, today) && (
    booking.barberId === staffId ||
    (booking.status === 'PENDING' && booking.requestedBarberId === staffId) ||
    (booking.status === 'SUGGESTED' && booking.suggestedBarberId === staffId)
  ));
}

export function hasIncompatibleStaffBooking(
  member: StaffMember, bookings: SalonBooking[], services: MasterService[], today: string,
) {
  return bookings.some((booking) =>
    (booking.barberId === member.id || booking.suggestedBarberId === member.id) &&
    isActiveBooking(booking, today) &&
    (!canTakeBookings(member) || !coversBooking(member, booking, services)));
}

export function hasStaffBookingsOutsideBranch(
  member: StaffMember,
  branchId: string | null,
  bookings: SalonBooking[],
  staff: StaffMember[],
  today: string,
) {
  const staffIds = new Set([member.id]);
  if (canTakeBookings(member)) {
    const phone = normalizeDigits(member.phone);
    const email = member.email?.trim().toLowerCase();
    for (const candidate of staff) {
      if ((member.userId && candidate.userId === member.userId) ||
        (phone.length >= 9 && normalizeDigits(candidate.phone) === phone) ||
        (email && candidate.email?.trim().toLowerCase() === email)) {
        staffIds.add(candidate.id);
      }
    }
  }
  return bookings.some((booking) =>
    booking.branchId !== branchId && isActiveBooking(booking, today) &&
    (staffIds.has(booking.barberId) || (booking.suggestedBarberId !== undefined && staffIds.has(booking.suggestedBarberId))),
  );
}

export function getStaffWorkspaceMember({ role, staff, currentUser, loggedInBarberId }: {
  role: AppRole;
  staff: StaffMember[];
  currentUser: RegisteredUser;
  loggedInBarberId: string;
}) {
  if (role === 'owner' || role === 'customer') return undefined;
  const phone = normalizeDigits(currentUser.phone);
  const owned = staff.filter((member) => member.inviteStatus === 'ACCEPTED' && (
    member.userId === currentUser.id ||
    (!member.userId && phone.length >= 9 && phone === normalizeDigits(member.phone))
  ));
  if (role !== 'barber') return owned.find((member) => staffWorkspaceRoles[member.role] === role);
  return owned.find((member) => member.id === loggedInBarberId && canTakeBookings(member)) ??
    owned.find((member) => member.role === 'BARBER') ?? owned.find(canTakeBookings);
}

export function getStaffWorkspaceBranch(state: Parameters<typeof getStaffWorkspaceMember>[0] & {
  branches: SalonBranch[];
}) {
  const member = getStaffWorkspaceMember(state);
  return state.branches.find((branch) => !branch.archived && branch.id === member?.assignedBranchId);
}

export function canManageBranch(role: AppRole, member: StaffMember | undefined, branchId: string) {
  return role === 'owner' || ((role === 'manager' || role === 'barber' || role === 'receptionist') && member?.assignedBranchId === branchId);
}

export function canAccessCashier(role: AppRole, member: StaffMember | undefined, branch: SalonBranch, userId: string) {
  return role === 'owner' ? isOwnedBranch(branch, userId) : !branch.archived && role === 'manager' && getManagedBranchIds(member).includes(branch.id);
}

export function canPayStaffAtBranch(
  role: AppRole, actor: StaffMember | undefined, userId: string, member: StaffMember, branch: SalonBranch,
) {
  if (role === 'owner') return isOwnedBranch(branch, userId) && (!member.ownerId || member.ownerId === userId);
  return !branch.archived && role === 'manager' && member.role === 'BARBER' &&
    (!member.ownerId || member.ownerId === (branch.ownerId ?? actor?.ownerId)) &&
    getManagedBranchIds(actor).includes(branch.id);
}

export function isOwnedBranch(branch: SalonBranch, ownerId: string) {
  return branch.ownerId === ownerId;
}

export function countBranchBookingsBlockingClose(bookings: SalonBooking[], branchId: string, today: string) {
  return bookings.filter((booking) => booking.branchId === branchId && isActiveBooking(booking, today)).length;
}

export function canAssignStaffBooking(role: AppRole, member: StaffMember | undefined, branchId: string, barberId: string) {
  return canManageBranch(role, member, branchId) && (role !== 'barber' || member?.id === barberId);
}

export function canReviewRequest(booking: SalonBooking, role: AppRole, member: StaffMember | undefined) {
  if (!canManageBranch(role, member, booking.branchId)) return false;
  if (role !== 'barber') return true;
  if (!member) return false;
  if (booking.status === 'SUGGESTED') return (booking.suggestedBarberId ?? booking.barberId) === member.id;
  return booking.requestedBarberId === 'ANY' ||
    (booking.requestedBarberId ?? booking.barberId) === member.id;
}

export function canDeclineRequest(booking: SalonBooking, role: AppRole, member: StaffMember | undefined) {
  return canReviewRequest(booking, role, member) && (role !== 'barber' || booking.requestedBarberId !== 'ANY');
}

export function getBranchBookingRequests(
  bookings: SalonBooking[],
  branchId: string,
  today: string,
  role: AppRole,
  member: StaffMember | undefined,
) {
  return bookings.filter((booking) =>
    booking.branchId === branchId && getBookingIsoDate(booking) === today &&
    (booking.status === 'PENDING' || booking.status === 'SUGGESTED') &&
    canReviewRequest(booking, role, member),
  );
}

export function getNewFloorRequests(
  bookings: SalonBooking[], previousBookings: SalonBooking[], branchId: string, today: string,
  role: AppRole, member: StaffMember | undefined,
) {
  const pendingIds = new Set(previousBookings.filter((booking) => booking.status === 'PENDING').map((booking) => booking.id));
  return getBranchBookingRequests(bookings, branchId, today, role, member)
    .filter((booking) => booking.status === 'PENDING' && !pendingIds.has(booking.id));
}
