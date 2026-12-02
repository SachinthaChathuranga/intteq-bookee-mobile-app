import type { AppRole, MasterService, RegisteredUser, SalonBooking, StaffMember } from '../../store/mockAppStore';
import { parseTimeSlotToMinutes, SCHEDULE_ACTIVE_STATUSES } from '../../utils/bookingSlots';
import { normalizeDigits } from '../../utils/format';
import { getBookingIsoDate } from '../../utils/reportDates';

export function canTakeBookings(member: StaffMember) {
  return member.role === 'BARBER' || member.canPerformServices === true;
}

export function coversBooking(member: StaffMember, booking: SalonBooking, services: MasterService[]) {
  const allowed = member.assignedServiceIds;
  if (!allowed) return true;
  if (booking.serviceIds?.length) return booking.serviceIds.every((id) => allowed.includes(id));
  return booking.serviceNames.every((name) => services.some(
    (service) => service.name === name && allowed.includes(service.id),
  ));
}

function intervals(booking: SalonBooking) {
  const slots = [booking.timeSlot];
  if (booking.status === 'SUGGESTED' && booking.suggestedTimeSlot) slots.push(booking.suggestedTimeSlot);
  return slots.map((slot) => {
    const start = parseTimeSlotToMinutes(slot);
    return { start, end: start + Math.max(15, booking.duration) };
  });
}

export function planStaffTransfer(
  member: StaffMember,
  branchId: string | null,
  bookings: SalonBooking[],
  staff: StaffMember[],
  services: MasterService[],
  today: string,
): SalonBooking[] | null {
  const active = bookings.filter((b) => SCHEDULE_ACTIVE_STATUSES.has(b.status) && getBookingIsoDate(b) >= today);
  const affected = active.filter((b) =>
    b.branchId !== branchId && (b.barberId === member.id || b.suggestedBarberId === member.id),
  );
  if (!affected.length) return bookings;
  if (affected.some((b) => b.status === 'IN_CHAIR' || b.isWalkIn)) return null;

  const replacements = new Map<string, string>();
  const options = affected.map((booking) => ({
    booking,
    candidates: staff.filter((candidate) => candidate.id !== member.id && canTakeBookings(candidate) &&
      candidate.assignedBranchId === booking.branchId && coversBooking(candidate, booking, services)),
  })).sort((a, b) => a.candidates.length - b.candidates.length);
  const affectedIds = new Set(affected.map((b) => b.id));
  const conflicts = (a: SalonBooking, b: SalonBooking) =>
    getBookingIsoDate(a) === getBookingIsoDate(b) &&
    (b.isWalkIn || intervals(a).some((slot) => intervals(b).some((other) => slot.start < other.end && other.start < slot.end)));

  const allocate = (index: number): boolean => {
    const option = options[index];
    if (!option) return true;
    for (const candidate of option.candidates) {
      const busy = active.some((booking) => (
        (!affectedIds.has(booking.id) && [booking.barberId, booking.suggestedBarberId].includes(candidate.id)) ||
        replacements.get(booking.id) === candidate.id
      ) && conflicts(option.booking, booking));
      if (busy) continue;
      replacements.set(option.booking.id, candidate.id);
      if (allocate(index + 1)) return true;
      replacements.delete(option.booking.id);
    }
    return false;
  };

  if (!allocate(0)) return null;
  return bookings.map((booking) => {
    const replacement = replacements.get(booking.id);
    if (!replacement) return booking;
    const assigned = staff.find((candidate) => candidate.id === replacement)!;
    return {
      ...booking,
      barberId: replacement,
      requestedTarget: booking.requestedBarberId !== 'ANY' && assigned.hasSmartphone && assigned.inviteStatus === 'ACCEPTED' ? 'BARBER' : 'RECEPTIONIST',
      requestedBarberId: booking.requestedBarberId === member.id ? replacement : booking.requestedBarberId,
      suggestedBarberId: booking.suggestedBarberId ? replacement : undefined,
    };
  });
}

export function getStaffWorkspaceMember({ role, staff, currentUser, loggedInBarberId }: {
  role: AppRole;
  staff: StaffMember[];
  currentUser: RegisteredUser;
  loggedInBarberId: string;
}) {
  if (role !== 'barber' && role !== 'receptionist') return undefined;
  const phone = normalizeDigits(currentUser.phone);
  const owned = staff.filter((member) => member.inviteStatus === 'ACCEPTED' && (
    member.userId === currentUser.id ||
    (!member.userId && phone.length >= 9 && phone === normalizeDigits(member.phone))
  ));
  if (role === 'receptionist') return owned.find((member) => member.role === 'RECEPTIONIST');
  return owned.find((member) => member.id === loggedInBarberId && canTakeBookings(member)) ??
    owned.find((member) => member.role === 'BARBER');
}

export function canManageBranch(role: AppRole, member: StaffMember | undefined, branchId: string) {
  return role === 'owner' || (role !== 'customer' && member?.assignedBranchId === branchId);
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
