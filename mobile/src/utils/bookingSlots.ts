import type { SalonBooking, StaffMember } from '../store/mockAppStore';

export type SlotMatchState = 'FREE' | 'TIGHT_GAP' | 'CONFLICT';

export interface EvaluatedTimeSlot {
  slot: string;
  startMinutes: number;
  state: SlotMatchState;
  recommendedBarberId: string | null;
  warningDetail?: {
    type: 'TIGHT_GAP' | 'CONFLICT';
    nextBookingCustomer?: string;
    nextBookingSlot?: string;
    overlapMinutes?: number;
    bufferMinutes?: number;
  };
}

export interface RequestScheduleImpact {
  state: SlotMatchState;
  affectedBookingId?: string;
  affectedCustomerName?: string;
  affectedTimeSlot?: string;
  shiftMinutes?: number;
  overlapMinutes?: number;
  suggestedNextFreeSlot?: string;
}

/** Active booking statuses that occupy a barber's chair/schedule today. */
export const SCHEDULE_ACTIVE_STATUSES: ReadonlySet<SalonBooking['status']> = new Set([
  'PENDING',
  'SUGGESTED',
  'APPROVED',
  'IN_CHAIR',
]);

/** Formats today's local date as YYYY-MM-DD. */
export function getLocalTodayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses "09:30 AM" or "4:00 PM" into minutes since midnight. */
export function parseTimeSlotToMinutes(slot: string): number {
  const match = slot.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 9 * 60;
  let hours = parseInt(match[1]!, 10);
  const mins = parseInt(match[2]!, 10);
  const period = match[3]!.toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

/** Formats minutes since midnight into "04:30 PM". */
export function formatMinutesToTimeSlot(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

/** Generates 30-minute intervals between openMinutes (default 9:00 AM) and closeMinutes (default 8:30 PM). */
export function generateDaySlotMinutes(
  openMinutes = 9 * 60,
  closeMinutes = 20 * 60 + 30,
  stepMinutes = 30,
): number[] {
  const result: number[] = [];
  for (let m = openMinutes; m <= closeMinutes; m += stepMinutes) {
    result.push(m);
  }
  return result;
}

/** Minimum allowed booking start time for today: exact current time + 60 minutes. */
export function getMinBookableMinutes(now = new Date()): number {
  return now.getHours() * 60 + now.getMinutes() + 60;
}

/** Checks how a candidate interval [start, start + duration] fits a single barber's today bookings. */
export function checkBarberIntervalFit(options: {
  startMinutes: number;
  durationMinutes: number;
  barberId: string;
  branchId: string;
  bookings: SalonBooking[];
  ignoreBookingId?: string | null;
}): {
  state: SlotMatchState;
  affectedBooking?: SalonBooking;
  overlapMinutes: number;
  bufferMinutes: number;
  shiftMinutes: number;
} {
  const {
    startMinutes,
    durationMinutes,
    barberId,
    branchId,
    bookings,
    ignoreBookingId,
  } = options;

  const endMinutes = startMinutes + Math.max(15, durationMinutes);
  const today = getLocalTodayIso();
  const barberBookings = bookings
    .filter(
      (b) =>
        b.id !== ignoreBookingId &&
        b.branchId === branchId &&
        (b.barberId === barberId || (b.status === 'SUGGESTED' && b.suggestedBarberId === barberId)) &&
        (b.isoDate ? b.isoDate === today : b.dateKey === 'TODAY') &&
        SCHEDULE_ACTIVE_STATUSES.has(b.status),
    )
    .flatMap((b) => {
      const slots: string[] = [];
      if (b.barberId === barberId) slots.push(b.timeSlot);
      if (b.status === 'SUGGESTED' && b.suggestedBarberId === barberId && b.suggestedTimeSlot) slots.push(b.suggestedTimeSlot);
      return [...new Set(slots)].map((slot) => {
        const bStart = parseTimeSlotToMinutes(slot);
        return { booking: b, bStart, bEnd: bStart + Math.max(15, b.duration || 30) };
      });
    })
    .sort((a, b) => a.bStart - b.bStart);

  let worstState: SlotMatchState = 'FREE';
  let affectedBooking: SalonBooking | undefined;
  let overlapMinutes = 0;
  let bufferMinutes = 999;
  let shiftMinutes = 0;

  for (const item of barberBookings) {
    const { booking, bStart, bEnd } = item;
    // Direct overlap check
    if (startMinutes < bEnd && bStart < endMinutes) {
      const overlap = Math.min(endMinutes, bEnd) - Math.max(startMinutes, bStart);
      // Small spill into the start of the next booking (<= 15m) -> TIGHT_GAP (can shift next booking slightly)
      if (bStart > startMinutes && overlap <= 15) {
        if (worstState === 'FREE') {
          worstState = 'TIGHT_GAP';
          affectedBooking = booking;
          overlapMinutes = overlap;
          bufferMinutes = 0;
          shiftMinutes = Math.ceil(overlap / 5) * 5 + 5;
        }
      } else {
        return {
          state: 'CONFLICT',
          affectedBooking: booking,
          overlapMinutes: overlap,
          bufferMinutes: 0,
          shiftMinutes: 0,
        };
      }
    } else if (bStart >= endMinutes) {
      // Next booking starts right after our candidate ends
      const gap = bStart - endMinutes;
      if (gap < 10 && worstState === 'FREE') {
        worstState = 'TIGHT_GAP';
        affectedBooking = booking;
        overlapMinutes = 0;
        bufferMinutes = gap;
        shiftMinutes = gap === 0 ? 10 : 5;
      }
    } else if (startMinutes >= bEnd) {
      // Previous booking ends just before candidate starts
      const gap = startMinutes - bEnd;
      if (gap < 5 && worstState === 'FREE') {
        worstState = 'TIGHT_GAP';
        affectedBooking = booking;
        overlapMinutes = 0;
        bufferMinutes = gap;
        shiftMinutes = 0;
      }
    }
  }

  return {
    state: worstState,
    affectedBooking,
    overlapMinutes,
    bufferMinutes,
    shiftMinutes,
  };
}

/** Evaluates all bookable today slots (>= now + 60m) for the customer booking step. */
export function evaluateTodayCustomerSlots(options: {
  branchId: string;
  barberId: string | 'ANY';
  durationMinutes: number;
  barbers: StaffMember[];
  bookings: SalonBooking[];
  now?: Date;
  ignoreBookingId?: string | null;
}): EvaluatedTimeSlot[] {
  const {
    branchId,
    barberId,
    durationMinutes,
    barbers,
    bookings,
    now = new Date(),
    ignoreBookingId,
  } = options;

  const minMinutes = getMinBookableMinutes(now);
  const allSlots = generateDaySlotMinutes(9 * 60, 21 * 60, 30);
  const eligibleBarbers =
    barberId === 'ANY'
      ? barbers.filter((b) => (b.role === 'BARBER' || b.canPerformServices) && b.assignedBranchId === branchId)
      : barbers.filter((b) => b.id === barberId);

  const effectiveDuration = Math.max(15, durationMinutes || 30);

  return allSlots
    .filter((m) => m >= minMinutes)
    .map((startMinutes) => {
      const slot = formatMinutesToTimeSlot(startMinutes);
      if (eligibleBarbers.length === 0) {
        return {
          slot,
          startMinutes,
          state: 'FREE' as const,
          recommendedBarberId: null,
        };
      }

      if (barberId !== 'ANY') {
        const fit = checkBarberIntervalFit({
          startMinutes,
          durationMinutes: effectiveDuration,
          barberId,
          branchId,
          bookings,
          ignoreBookingId,
        });
        return {
          slot,
          startMinutes,
          state: fit.state,
          recommendedBarberId: barberId,
          warningDetail:
            fit.state === 'FREE'
              ? undefined
              : {
                  type: fit.state,
                  nextBookingCustomer: fit.affectedBooking?.customerName,
                  nextBookingSlot: fit.affectedBooking?.timeSlot,
                  overlapMinutes: fit.overlapMinutes,
                  bufferMinutes: fit.bufferMinutes,
                },
        };
      }

      // ANY BARBER: pick best match across all branch barbers
      let freeBarberId: string | null = null;
      let tightFit: {
        barberId: string;
        fit: ReturnType<typeof checkBarberIntervalFit>;
      } | null = null;
      let conflictFit: ReturnType<typeof checkBarberIntervalFit> | null = null;

      for (const b of eligibleBarbers) {
        const fit = checkBarberIntervalFit({
          startMinutes,
          durationMinutes: effectiveDuration,
          barberId: b.id,
          branchId,
          bookings,
          ignoreBookingId,
        });
        if (fit.state === 'FREE') {
          freeBarberId = b.id;
          break;
        }
        if (fit.state === 'TIGHT_GAP' && !tightFit) {
          tightFit = { barberId: b.id, fit };
        }
        if (fit.state === 'CONFLICT' && !conflictFit) {
          conflictFit = fit;
        }
      }

      if (freeBarberId) {
        return {
          slot,
          startMinutes,
          state: 'FREE' as const,
          recommendedBarberId: freeBarberId,
        };
      }

      if (tightFit) {
        return {
          slot,
          startMinutes,
          state: 'TIGHT_GAP' as const,
          recommendedBarberId: tightFit.barberId,
          warningDetail: {
            type: 'TIGHT_GAP',
            nextBookingCustomer: tightFit.fit.affectedBooking?.customerName,
            nextBookingSlot: tightFit.fit.affectedBooking?.timeSlot,
            overlapMinutes: tightFit.fit.overlapMinutes,
            bufferMinutes: tightFit.fit.bufferMinutes,
          },
        };
      }

      return {
        slot,
        startMinutes,
        state: 'CONFLICT' as const,
        recommendedBarberId: eligibleBarbers[0]?.id ?? null,
        warningDetail: {
          type: 'CONFLICT',
          nextBookingCustomer: conflictFit?.affectedBooking?.customerName,
          nextBookingSlot: conflictFit?.affectedBooking?.timeSlot,
          overlapMinutes: conflictFit?.overlapMinutes,
        },
      };
    });
}

/** Evaluates schedule impact on the Barber/Receptionist side when reviewing a pending request. */
export function evaluateStaffRequestImpact(options: {
  request: SalonBooking;
  targetBarberId: string;
  bookings: SalonBooking[];
  now?: Date;
}): RequestScheduleImpact {
  const { request, targetBarberId, bookings, now = new Date() } = options;
  const startMinutes = parseTimeSlotToMinutes(request.timeSlot);
  const fit = checkBarberIntervalFit({
    startMinutes,
    durationMinutes: request.duration,
    barberId: targetBarberId,
    branchId: request.branchId,
    bookings,
    ignoreBookingId: request.id,
  });

  // Find a suggested nearby free slot for convenience
  const minNow = Math.max(now.getHours() * 60 + now.getMinutes() + 30, startMinutes + 30);
  const candidateSlots = generateDaySlotMinutes(9 * 60, 21 * 60, 30).filter(
    (m) => m >= minNow,
  );
  let suggestedNextFreeSlot: string | undefined;
  for (const m of candidateSlots) {
    const check = checkBarberIntervalFit({
      startMinutes: m,
      durationMinutes: request.duration,
      barberId: targetBarberId,
      branchId: request.branchId,
      bookings,
      ignoreBookingId: request.id,
    });
    if (check.state === 'FREE') {
      suggestedNextFreeSlot = formatMinutesToTimeSlot(m);
      break;
    }
  }

  return {
    state: fit.state,
    affectedBookingId: fit.affectedBooking?.id,
    affectedCustomerName: fit.affectedBooking?.customerName,
    affectedTimeSlot: fit.affectedBooking?.timeSlot,
    shiftMinutes: fit.shiftMinutes,
    overlapMinutes: fit.overlapMinutes,
    suggestedNextFreeSlot,
  };
}
