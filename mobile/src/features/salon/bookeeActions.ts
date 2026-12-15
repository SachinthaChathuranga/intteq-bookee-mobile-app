import { uuid } from 'expo';
import { refreshBookeeMoney } from '../../api/queries';
import { ApiError } from '../../api/client';
import { bookee, useBookeeSession, type BookeeProfile } from '../../api/bookee';
import type { BookingFlowState, BookingStatus, MockAppState, SalonBranch } from '../../store/mockAppStore';
import type { TranslationKey } from '../../i18n/en';
import { signOutOfBookee } from '../../store/bookeeAuth';
import { roundMoney, type BonusTier } from './payroll';
import { useBonusSettingsStore } from './bonusSettingsStore';
import { readTimedSlot } from '../../utils/bookingSlots';
import { normalizeProfileContact, type ProfileContactField } from '../../utils/profileContact';
import { validateSalonLocations } from './onboarding';
import { customerBarbersForServices, getManagedBranchIds, isAssignedBranchBarber } from './staffScheduling';
import { appRoles, branchDate, fromProfile, localTime, serviceCategories, type StaffRecord } from './bookeeModels';
import { activeProfile, bookeeWorkspace, branchServiceIds, customerBarber, customerBarberById, liveState, loadBranch,
  loadCustomerBookings, loadFloor, openLiveBooking, refreshWorkspace, rememberCustomerBooking, rememberFavouriteBarber, useCustomerData, userBarberId } from './bookeeWorkspace';

type Params<K extends keyof MockAppState> = MockAppState[K] extends (...args: infer P) => unknown ? P : never;
const findBooking = (id: string) => liveState().bookings.find((item) => item.id === id);
const findCustomerBooking = (id: string) => useCustomerData.getState().bookings.find((item) => item.id === id);
const findBranch = (id: string) => liveState().branches.find((item) => item.id === id);
const findStaff = (id: string) => liveState().staff.find((item) => item.id === id);
const branchRoute = (id: string) => `/salon/branches/${id}`;
const ownerBranch = (id: string) => `/owner/branches/${id}`;
const finance = (id: string) => `${branchRoute(id)}/finance`;
const teamMember = (id: string) => `/owner/team/${id}`;
const decision = (id: string) => `/appointments/staff/${id}/decision`;
const seatErrors: Record<string, TranslationKey> = {
  CUSTOMER_ALREADY_IN_QUEUE: 'ui.desk.customerAlreadyInQueue',
  BARBER_CHAIR_BUSY: 'ui.desk.barberChairBusy',
  NEXT_APPOINTMENT_CONFLICT: 'ui.desk.nextAppointmentConflict',
  SHIFT_NOT_ACTIVE: 'ui.desk.barberOffShift',
  CASHIER_CLOSED: 'ui.audit.drawerClosed',
  STAFF_WORK_BRANCH_LOCKED: 'ui.team.workBranchLocked',
  STAFF_WORK_BRANCH_ONLY: 'ui.team.workBranchOnly',
  NETWORK_ERROR: 'common.error.network',
};
const payoutErrors: Record<string, TranslationKey> = {
  CASHIER_CLOSED: 'ui.audit.drawerClosed',
  PAYROLL_PENDING_BOOKINGS: 'ui.payroll.payAfterBookings',
  PAYOUT_PARTIALLY_RECORDED: 'ui.payroll.partialBatchSaved',
  NETWORK_ERROR: 'common.error.network',
};

export function payoutErrorKey(error: unknown): TranslationKey {
  return (error instanceof ApiError ? payoutErrors[error.code] : undefined) ?? 'ui.payroll.paymentUnavailable';
}

const bookingErrors: Record<string, TranslationKey> = {
  CASHIER_CLOSED: 'ui.booking.cashierClosed',
  SLOT_UNAVAILABLE: 'ui.booking.slotChanged',
  SERVICE_UNAVAILABLE: 'ui.booking.slotChanged',
  CUSTOMER_TIME_CONFLICT: 'ui.booking.customerTimeConflict',
  NETWORK_ERROR: 'common.error.network',
};

export function bookingErrorKey(error: unknown): TranslationKey {
  return (error instanceof ApiError ? bookingErrors[error.code] : undefined) ?? 'ui.action.saveFailed';
}

export function previewStaffPayment(staffId: string, branchId: string, dates: string[]) {
  return bookee<{ days: { date: string; cashLkr: number; advanceLkr: number }[] }>(
    `${branchRoute(branchId)}/staff/${staffId}/settlements/preview`, 'POST', { dates },
  );
}
let bookingRetry: { key: string; requestId: string } | undefined;
let contactChallenge: { challengeId: string; field: ProfileContactField; value: string } | undefined;
let lastLocationSync: { lat: number; lng: number; label: string; at: number } | undefined;

async function success(run: () => Promise<unknown>, revalidate?: () => Promise<unknown>, refreshMoney = true) {
  try { await run(); } catch { return false; }
  if (revalidate) await revalidate().catch(() => {});
  if (refreshMoney) void refreshBookeeMoney();
  return true;
}

export async function customerSlots(flow: BookingFlowState) {
  const detail = useCustomerData.getState().branches[flow.branchId];
  const candidates = customerBarbersForServices(detail?.barbers ?? [], flow.barberId, flow.selectedServiceIds);
  if (!flow.reschedulingBookingId && !candidates.length) return [];
  const barberId = flow.barberId === 'ANY' ? undefined : candidates[0]?.userId;
  if (!flow.reschedulingBookingId && flow.barberId !== 'ANY' && !barberId) return [];
  const result = flow.reschedulingBookingId
    ? await bookee<{ startAt: string; tightGap: boolean }[]>(`/customer/bookings/${flow.reschedulingBookingId}/slots`)
    : await bookee<{ startAt: string; tightGap: boolean }[]>(`/customer/salons/${flow.branchId}/slots`, 'POST', {
      serviceIds: flow.selectedServiceIds, barberId,
    });
  return result.map((slot) => ({ ...slot, slot: localTime(slot.startAt, detail?.branch.timeZone),
    state: slot.tightGap ? 'TIGHT_GAP' as const : 'FREE' as const }));
}

function bookingTime(slot: string, branch?: SalonBranch, day = branchDate(new Date().toISOString(), branch?.timeZone)) {
  const minutes = readTimedSlot(slot);
  if (minutes === undefined) throw new Error('INVALID_SLOT');
  const utc = Date.parse(day + 'T00:00:00Z') + minutes * 60_000;
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: branch?.timeZone ?? 'Asia/Colombo',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const read = (timestamp: number) => Object.fromEntries(format.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
  const parts = read(utc);
  const zoned = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return new Date(2 * utc - zoned).toISOString();
}

function setProfile(profile: BookeeProfile) {
  bookeeWorkspace.setState(({ currentUser }) => ({ currentUser: { ...currentUser, ...fromProfile(profile) } }));
}

function updateStaff(id: string, patch: Record<string, unknown>) {
  return success(async () => {
    const updated = await bookee<StaffRecord>(teamMember(id), 'PATCH', patch);
    await refreshStaffBranch(updated);
  });
}

async function refreshStaffBranch(member: StaffRecord) {
  await refreshWorkspace().catch(() => {});
  const branch = member.workingBranchId ?? member.branchIds[0];
  if (branch) await loadBranch(branch, 'owner').catch(() => {});
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const servicePayload = (input: Params<'addMasterService'>[0]) => ({
  name: input.name, category: serviceCategories[input.categoryId], priceLkr: input.price, durationMinutes: input.duration,
});

export const bookeeActions = {
  signOutToAuth: signOutOfBookee,
  ensureOwnerStaff: () => {},
  simulateAcceptInvite: () => false,
  recordWorkdays: () => {},
  setUserLocation(loc: Params<'setUserLocation'>[0], isLive = false) {
    bookeeWorkspace.setState((state) => ({
      userLocation: { ...loc, isLive },
      currentUser: { ...state.currentUser, lat: loc.lat, lng: loc.lng, locationLabel: loc.label },
    }));
    if (!useBookeeSession.getState().tokens?.accessToken) return;
    const now = Date.now();
    if (isLive && lastLocationSync) {
      const moved = Math.abs(lastLocationSync.lat - loc.lat) > 0.0025 || Math.abs(lastLocationSync.lng - loc.lng) > 0.0025;
      if (!moved && lastLocationSync.label === loc.label) return;
      if (now - lastLocationSync.at < 60_000) return;
    }
    lastLocationSync = { lat: loc.lat, lng: loc.lng, label: loc.label, at: now };
    void bookee<BookeeProfile>('/profile', 'PATCH', {
      location: { label: loc.label, latitude: loc.lat, longitude: loc.lng },
    }).then(setProfile).catch(() => {});
  },
  switchRole(role: MockAppState['role']) {
    if (role !== 'customer' && !activeProfile?.workspaces.some((item) => appRoles[item.role] === role)) return;
    bookeeWorkspace.setState({ role, ownerTab: 'dashboard', ownerBranchDetailId: null, customerTab: 'explore', bookingOverlayOpen: false, portfolioOverlayOpen: false });
  },
  switchCustomerTab(customerTab: Params<'switchCustomerTab'>[0]) {
    bookeeWorkspace.setState({ customerTab });
  },
  setCustAudience(custAudience: Params<'setCustAudience'>[0]) {
    bookeeWorkspace.setState({ custAudience });
  },
  setCustBookingTab(custBookingTab: Params<'setCustBookingTab'>[0]) {
    bookeeWorkspace.setState({ custBookingTab });
  },
  switchOwnerTab(ownerTab: Params<'switchOwnerTab'>[0]) {
    bookeeWorkspace.setState({ ownerTab, ownerBranchDetailId: null });
  },
  setOwnerDeskBranch(ownerDeskBranchId: Params<'setOwnerDeskBranch'>[0]) {
    bookeeWorkspace.setState({ ownerDeskBranchId });
  },
  updateCurrentUser: async (patch: Params<'updateCurrentUser'>[0]) => success(async () => {
    if (patch.avatarUrl?.startsWith('data:')) {
      await bookee('/profile/avatar/data', 'POST', { imageData: patch.avatarUrl });
    }
    setProfile(await bookee('/profile', 'PATCH', { name: patch.name.trim() }));
  }, undefined, false),
  requestProfileContactChange: async (field: ProfileContactField, raw: string): Promise<'invalid' | 'duplicate' | 'saved' | 'verify'> => {
    const value = normalizeProfileContact(field, raw);
    if (!value || value === normalizeProfileContact(field, liveState().currentUser[field])) return 'invalid';
    try {
      const { challengeId } = await bookee<{ challengeId: string }>('/profile/contact/otp/request', 'POST', { channel: field, destination: value });
      contactChallenge = { challengeId, field, value };
      return 'verify';
    } catch (error) {
      return error instanceof ApiError && error.status === 409 ? 'duplicate' : 'invalid';
    }
  },
  verifyProfileContactChange: async (code: string): Promise<'saved' | 'invalid' | 'expired' | 'duplicate'> => {
    if (!contactChallenge) return 'expired';
    try {
      const { proof } = await bookee<{ proof: string }>('/profile/contact/otp/verify', 'POST', { challengeId: contactChallenge.challengeId, code });
      setProfile(await bookee('/profile/contact', 'PATCH', { proof }));
      contactChallenge = undefined;
      return 'saved';
    } catch (error) {
      return error instanceof ApiError && error.status === 409 ? 'duplicate' : 'invalid';
    }
  },
  cancelProfileContactChange: () => { contactChallenge = undefined; },
  toggleSalonFav: async (id: string) => {
    const saved = !liveState().currentUser.favoriteBranchIds?.includes(id);
    if (!await success(() => bookee(`/customer/favourites/branches/${id}`, 'PUT', { saved }), undefined, false)) return null;
    bookeeWorkspace.setState(({ currentUser }) => ({ currentUser: { ...currentUser, favoriteBranchIds: saved
      ? [...new Set([...(currentUser.favoriteBranchIds ?? []), id])]
      : currentUser.favoriteBranchIds?.filter((item) => item !== id) } }));
    return saved;
  },
  toggleBarberFav: async (id: string) => {
    const member = customerBarberById(id);
    if (!member?.assignedBranchId || !member.userId) return null;
    const saved = !liveState().currentUser.favoriteStaffIds?.includes(id);
    if (!await success(() => bookee(`/customer/favourites/branches/${member.assignedBranchId}/barbers/${member.userId}`, 'PUT', { saved }), undefined, false)) return null;
    rememberFavouriteBarber(member, saved);
    return saved;
  },
  acceptMyStaffInvite: async (id: string) => success(() => bookee(`/staff-invitations/${id}/accept`, 'POST'), refreshWorkspace),
  declineMyStaffInvite: async (id: string) => success(() => bookee(`/staff-invitations/${id}/decline`, 'POST'), refreshWorkspace, false),
  cancelBooking: async (id: string) => {
    const booking = findCustomerBooking(id);
    return success(() => booking?.isWalkIn && booking.queueEntryId ? bookee(`/customer/queue/${booking.queueEntryId}`, 'DELETE')
      : bookee(`/customer/bookings/${id}/change`, 'POST', { action: 'cancel' }), () => loadCustomerBookings(false), false);
  },
  acceptSuggestedTime: async (id: string) => success(() => bookee(`/customer/bookings/${id}/change`, 'POST', { action: 'accept' }), () => loadCustomerBookings(false), false),
  openFullScreenSalonBooking: async (branchId: string, barberId?: string) => {
    try {
      await loadBranch(branchId);
      openLiveBooking(branchId, customerBarber(branchId, barberId)?.id ?? barberId);
      return true;
    } catch { return false; }
  },
  openRescheduleBookingFlow: async (id: string) => {
    const booking = findCustomerBooking(id);
    if (!booking || !await success(() => loadBranch(booking.branchId), undefined, false)) return false;
    const barber = booking.requestedBarberId ?? booking.barberId;
    openLiveBooking(booking.branchId, customerBarber(booking.branchId, barber)?.id ?? barber);
    bookeeWorkspace.setState(({ bookingFlow }) => ({ bookingFlow: { ...bookingFlow, step: 3,
      selectedServiceIds: booking.serviceIds ?? [], reschedulingBookingId: id } }));
    return true;
  },
  setBookingBarber: (barberId: string) => {
    bookeeWorkspace.setState(({ bookingFlow }) => {
      const detail = useCustomerData.getState().branches[bookingFlow.branchId];
      const coverage = customerBarber(bookingFlow.branchId, barberId)?.assignedServiceIds;
      return { bookingFlow: { ...bookingFlow, barberId, timeSlot: '',
        selectedServiceIds: bookingFlow.selectedServiceIds.filter((id) => detail?.services.some((service) => service.id === id) &&
          (!coverage || coverage.includes(id))) } };
    });
  },
  confirmCustomerAppointment: async (selectedStartAt?: string) => {
    const flow = liveState().bookingFlow;
    const detail = useCustomerData.getState().branches[flow.branchId];
    if (!detail) return null;
    const barber = customerBarber(flow.branchId, flow.barberId);
    if (!flow.reschedulingBookingId && (!customerBarbersForServices(detail.barbers, flow.barberId, flow.selectedServiceIds).length ||
        (flow.barberId !== 'ANY' && !barber?.userId))) return null;
    const barberId = barber?.userId;
    let startAt: string;
    try { startAt = selectedStartAt ?? bookingTime(flow.timeSlot, detail.branch); } catch { return null; }
    const isReschedule = Boolean(flow.reschedulingBookingId);
    const serviceIds = flow.selectedServiceIds;
    const revision = useBookeeSession.getState().revision;
    const retryKey = JSON.stringify([revision, flow.branchId, barberId, startAt, [...serviceIds].sort()]);
    if (bookingRetry?.key !== retryKey) bookingRetry = { key: retryKey, requestId: uuid.v4() };
    try {
      const receipt = isReschedule
        ? await bookee<{ id: string; status: BookingStatus }>(`/customer/bookings/${flow.reschedulingBookingId}/change`, 'POST', { action: 'reschedule', startAt })
        : await bookee<{ id: string; status: BookingStatus }>(`/customer/salons/${flow.branchId}/bookings`, 'POST', {
          startAt, barberId, serviceIds, requestId: bookingRetry.requestId,
        });
      if (useBookeeSession.getState().revision !== revision) return null;
      const previous = findCustomerBooking(receipt.id);
      const services = detail.services.filter((item) => serviceIds.includes(item.id));
      const date = branchDate(startAt, detail.branch.timeZone);
      const current = liveState().currentUser;
      rememberCustomerBooking({
        ...previous, id: receipt.id, branchId: flow.branchId, branchName: detail.branch.name, timeZone: detail.branch.timeZone,
        customerId: current.id, customerName: current.name, barberId: barber?.id ?? previous?.barberId ?? 'ANY',
        historicalBarberName: barber?.name ?? previous?.historicalBarberName, requestedBarberId: flow.barberId,
        startsAt: startAt, isoDate: date, dateKey: date, timeSlot: localTime(startAt, detail.branch.timeZone),
        serviceIds, serviceNames: previous?.serviceNames ?? services.map(({ name }) => name),
        amount: previous?.amount ?? services.reduce((total, service) => total + service.price, 0),
        duration: previous?.duration ?? services.reduce((total, service) => total + service.duration, 0),
        status: receipt.status, canChange: receipt.status === 'PENDING', isWalkIn: false, paymentMethod: null,
      });
    } catch (error) {
      if (useBookeeSession.getState().revision === revision) void loadBranch(flow.branchId).catch(() => {});
      throw error;
    }
    if (bookingRetry?.key === retryKey) bookingRetry = undefined;
    bookeeWorkspace.setState({ bookingOverlayOpen: false, customerTab: 'bookings', custBookingTab: 'UPCOMING' });
    void loadCustomerBookings().catch(() => {});
    return { slot: flow.timeSlot, isReschedule,
      routedTo: barber?.hasSmartphone ? 'BARBER' as const : 'RECEPTIONIST' as const };
  },
  approveBookingRequest: async (id: string, barber?: string): Promise<ReturnType<MockAppState['approveBookingRequest']>> => {
    const item = findBooking(id);
    let shifted: { customerName: string; startAt: string; shiftMinutes: number } | undefined;
    const ok = Boolean(item && await success(async () => {
      const reply = await bookee<{ id: string; status: string; shifted?: { customerName: string; startAt: string; shiftMinutes: number } }>(
        decision(id), 'POST', { action: 'approve', barberId: userBarberId(barber) },
      );
      shifted = reply?.shifted;
    }, () => loadFloor(item.branchId)));
    const tz = item ? findBranch(item.branchId)?.timeZone : undefined;
    return {
      ok,
      customerName: item?.customerName ?? '',
      ...(shifted ? {
        shiftedCustomerName: shifted.customerName,
        shiftMinutes: shifted.shiftMinutes,
        shiftedToSlot: localTime(shifted.startAt, tz),
      } : {}),
    };
  },
  suggestBookingTime: async (id: string, slot: string, barber?: string, note?: string) => {
    const item = findBooking(id);
    return Boolean(item && await success(() => bookee(decision(id), 'POST', { action: 'suggest',
      startAt: bookingTime(slot, findBranch(item.branchId), item.isoDate), barberId: userBarberId(barber), note,
    }), () => loadFloor(item.branchId)));
  },
  rejectBookingRequest: async (id: string, note?: string) => {
    const item = findBooking(id);
    return Boolean(item && await success(() => bookee(decision(id), 'POST', { action: 'reject', note }), () => loadFloor(item.branchId)));
  },
  seatBooking: async (id: string, worker?: string, force = false): Promise<string | { errorKey: TranslationKey }> => {
    const item = findBooking(id);
    if (!item) return { errorKey: 'ui.audit.bookingChanged' };
    const base = branchRoute(item.branchId);
    try {
      const entry = item.queueEntryId ?? (await bookee<{ id: string }>(`${base}/appointments/${id}/arrive`, 'POST')).id;
      await bookee(`${base}/queue/${entry}/seat`, 'POST', { barberId: userBarberId(worker), ...(force ? { force: true } : {}) });
      void refreshBookeeMoney();
      return item.customerName;
    } catch (error) {
      return { errorKey: (error instanceof ApiError ? seatErrors[error.code] : undefined) ?? 'ui.desk.startUnavailable' };
    } finally {
      await loadFloor(item.branchId).catch(() => {});
    }
  },
  seatNextWalkIn: async (id: string): Promise<string | { errorKey: TranslationKey }> => {
    const branchId = findStaff(id)?.assignedBranchId;
    if (!branchId) return '';
    const base = branchRoute(branchId);
    try {
      const picked = await bookee<{ customerName: string } | undefined>(`${base}/queue/start-next`, 'POST', { barberId: userBarberId(id) });
      if (!picked) return '';
      void refreshBookeeMoney();
      return picked.customerName;
    } catch (error) {
      return { errorKey: (error instanceof ApiError ? seatErrors[error.code] : undefined) ?? 'ui.desk.startUnavailable' };
    } finally {
      await loadFloor(branchId).catch(() => {});
    }
  },
  toggleBookingNoShowFlag: async (id: string) => {
    const item = findBooking(id);
    if (!item) return { customerName: '', flagged: false };
    const kind = item.isWalkIn ? 'queue' : 'appointments';
    const target = item.isWalkIn ? item.queueEntryId ?? id : id;
    const flagged = !item.noShowFlagged;
    const ok = await success(() => bookee(`${branchRoute(item.branchId)}/${kind}/${target}/no-show-flag`, 'PUT', { flagged }), () => loadFloor(item.branchId));
    return { customerName: ok ? item.customerName : '', flagged: ok ? flagged : Boolean(item.noShowFlagged) };
  },
  confirmBookingNoShow: async (id: string) => {
    const item = findBooking(id);
    return Boolean(item?.noShowFlagged && !item.isWalkIn && await success(
      () => bookee(decision(id), 'POST', { action: 'no-show' }), () => loadFloor(item.branchId)));
  },
  confirmEndOfDayNoShows: async (branchId?: string) => {
    const ids = branchId && branchId !== 'ALL' ? [branchId] : liveState().branches.filter((item) => item.ownerId === liveState().currentUser.id).map(({ id }) => id);
    let count = 0;
    for (const id of ids) {
      await success(async () => { count += (await bookee<{ count: number }>(`${branchRoute(id)}/queue/confirm-no-shows`, 'POST')).count; }, () => loadFloor(id));
    }
    return count;
  },
  addWalkInBooking: async (input: Params<'addWalkInBooking'>[0]) => {
    const ids = input.serviceIds ?? (input.serviceId ? [input.serviceId] : []);
    let name = '';
    const ok = await success(async () => {
      const posted = await bookee<{ customerName: string }>(`${branchRoute(input.branchId)}/walk-ins`, 'POST', {
        requestId: uuid.v4(), serviceIds: branchServiceIds(input.branchId, ids), barberId: userBarberId(input.barberId),
        customerName: input.customerName, phone: input.customerPhone || undefined,
      });
      name = posted.customerName;
    }, () => loadFloor(input.branchId));
    return ok ? name : '';
  },
  updateQueueBooking: async (id: string, input: Params<'updateQueueBooking'>[1]) => {
    const item = findBooking(id);
    if (!item) return false;
    const ids = branchServiceIds(item.branchId, input.serviceIds ?? (input.serviceId ? [input.serviceId] : []));
    const barberId = userBarberId(input.barberId);
    return success(() => item.isWalkIn
      ? bookee(`${branchRoute(item.branchId)}/walk-ins/${item.queueEntryId ?? id}`, 'PATCH', { serviceIds: ids, barberId: barberId ?? null, customerName: input.customerName })
      : bookee(`/appointments/staff/${id}`, 'PATCH', { serviceIds: ids, barberId,
        startAt: input.timeSlot && input.timeSlot !== item.timeSlot ? bookingTime(input.timeSlot, findBranch(item.branchId), item.isoDate) : undefined }),
    () => loadFloor(item.branchId));
  },
  removeQueueBooking: async (id: string) => {
    const item = findBooking(id);
    return Boolean(item && await success(() => item.isWalkIn
      ? bookee(`${branchRoute(item.branchId)}/queue/${item.queueEntryId ?? id}/left`, 'POST', {})
      : bookee(decision(id), 'POST', { action: 'cancel' }), () => loadFloor(item.branchId)));
  },
  completeBookingWork: async ({ bookingId, amount, adjustmentReason }: Params<'completeBookingWork'>[0]) => {
    const item = findBooking(bookingId);
    if (!item) return false;
    const payload = { amountLkr: amount, adjustmentReason: adjustmentReason?.trim() || undefined };
    return success(() => item.queueEntryId
      ? bookee(`${branchRoute(item.branchId)}/queue/${item.queueEntryId}/complete`, 'POST', payload)
      : bookee(decision(bookingId), 'POST', { ...payload, action: 'complete' }), () => loadFloor(item.branchId));
  },
  setBranchAudience: (id: string, audience: SalonBranch['audience']) =>
    success(() => bookee(ownerBranch(id), 'PATCH', { audience }), () => loadBranch(id, 'owner')),
  setBranchOpenStatus: async (id: string, enabled: boolean) => {
    try {
      await bookee(`${ownerBranch(id)}/open`, 'PUT', { enabled });
      await loadBranch(id, 'owner').catch(() => {});
      return { ok: true, pendingCount: 0 };
    } catch (error) {
      return { ok: false, pendingCount: error instanceof ApiError && error.status === 409 ? 1 : 0 };
    }
  },
  setOnlineBookingsPaused: (id: string, enabled: boolean) =>
    success(() => bookee(`${ownerBranch(id)}/online-bookings-paused`, 'PUT', { enabled }), () => loadBranch(id, 'owner')),
  toggleBranchService: (id: string, template: string) => success(() =>
    bookee(`${ownerBranch(id)}/service-templates/${template}`, 'PUT', { enabled: !findBranch(id)?.assignedServiceIds.includes(template) }),
  () => loadBranch(id, 'owner')),
  updateBranchDetails: async (id: string, patch: Params<'updateBranchDetails'>[1]) => {
    const current = findBranch(id);
    if (!current) return false;
    const location = patch.area !== undefined || patch.lat !== undefined || patch.lng !== undefined
      ? { label: patch.area ?? current.area, latitude: patch.lat ?? current.lat, longitude: patch.lng ?? current.lng } : undefined;
    return success(async () => {
      if (patch.workingHours) await bookee(`${ownerBranch(id)}/hours`, 'PUT', { hours: patch.workingHours.filter((day) => !day.isClosed)
        .map((day) => ({ day: day.dayOfWeek, opens: clock(day.openMinute), closes: clock(day.closeMinute) })) });
      if (patch.name !== undefined || patch.description !== undefined || patch.audience !== undefined || patch.publicPhone !== undefined || location) {
        await bookee(ownerBranch(id), 'PATCH', { name: patch.name, description: patch.description, audience: patch.audience,
          publicPhone: patch.publicPhone === '' ? null : patch.publicPhone, location });
      }
      const uploadedPhotoIds = new Map<string, string>();
      if (patch.gallery) {
        for (const item of current.gallery) {
          if (item.id && !patch.gallery.some(({ id: photoId }) => photoId === item.id)) await bookee(`${ownerBranch(id)}/photos/${item.id}`, 'DELETE');
        }
        for (const item of patch.gallery) {
          if (item.id && item.imageUri?.startsWith('data:')) {
            await bookee(`${ownerBranch(id)}/photos/${item.id}`, 'DELETE');
            const created = await bookee<{ id: string }>(`${ownerBranch(id)}/photos/data`, 'POST', { imageData: item.imageUri, title: item.title });
            uploadedPhotoIds.set(item.imageUri, created.id);
          } else if (item.id) {
            if (item.title !== current.gallery.find((photo) => photo.id === item.id)?.title) {
              await bookee(`${ownerBranch(id)}/photos/${item.id}`, 'PATCH', { title: item.title });
            }
          } else if (item.imageUri?.startsWith('data:')) {
            const created = await bookee<{ id: string }>(`${ownerBranch(id)}/photos/data`, 'POST', { imageData: item.imageUri, title: item.title });
            uploadedPhotoIds.set(item.imageUri, created.id);
          }
        }
      }
      if (patch.coverUri && patch.coverUri !== current.coverUri) {
        const existing = current.gallery.find((photo) => photo.imageUri === patch.coverUri);
        const photoId = uploadedPhotoIds.get(patch.coverUri) ?? existing?.id ?? (patch.coverUri.startsWith('data:')
          ? (await bookee<{ id: string }>(`${ownerBranch(id)}/photos/data`, 'POST', { imageData: patch.coverUri, title: current.name })).id
          : undefined);
        if (photoId) await bookee(`${ownerBranch(id)}/cover`, 'PUT', { photoId });
      }
    }, () => loadBranch(id, 'owner'));
  },
  createBranch: async (input: Params<'createBranch'>[0]) => {
    const businessId = findBranch(input.salonBranchId ?? '')?.businessId ?? activeProfile?.workspaces.find(({ role }) => role === 'OWNER')?.businessId;
    if (!businessId || input.lat === undefined || input.lng === undefined) return false;
    return success(() => bookee(`/owner/businesses/${businessId}/branches`, 'POST', {
      name: input.name, label: input.area, latitude: input.lat, longitude: input.lng, description: input.description, audience: input.audience,
    }), refreshWorkspace);
  },
  removeBranch: async (id: string) => {
    try { await bookee(ownerBranch(id), 'DELETE'); } catch (error) {
      return error instanceof ApiError && error.status === 409 ? 'activeBookings' as const : 'unavailable' as const;
    }
    bookeeWorkspace.setState((state) => {
      const remaining = state.branches.filter((branch) => branch.id !== id && branch.ownerId === state.currentUser.id && !branch.archived);
      return {
        ownerBranchDetailId: state.ownerBranchDetailId === id ? null : state.ownerBranchDetailId,
        ownerDeskBranchId: state.ownerDeskBranchId === id ? (remaining[0]?.id ?? '') : state.ownerDeskBranchId,
      };
    });
    await refreshWorkspace().catch(() => {});
    return 'archived' as const;
  },
  addMasterService: (input: Params<'addMasterService'>[0]) =>
    success(() => bookee('/owner/service-templates', 'POST', servicePayload(input)), refreshWorkspace),
  updateMasterService: (id: string, input: Params<'updateMasterService'>[1]) =>
    success(() => bookee(`/owner/service-templates/${id}`, 'PUT', servicePayload(input)), refreshWorkspace),
  removeMasterService: (id: string) => success(() => bookee(`/owner/service-templates/${id}`, 'DELETE'), refreshWorkspace),
  addStaffMemberByIdentifier: async (input: Params<'addStaffMemberByIdentifier'>[0]) => {
    try {
      const member = await bookee<StaffRecord>('/owner/team', 'POST', {
        name: input.customName.trim() || undefined, identifier: input.identifier.trim() || undefined,
        role: input.role, specialty: input.specialty, hasSmartphone: input.hasSmartphone, commissionType: input.commissionType,
        commissionValue: input.commissionValue, bonusEnabled: input.bonusEnabled, serviceIds: input.assignedServiceIds,
        branchIds: input.role === 'MANAGER' ? input.managedBranchIds : input.assignedBranchId ? [input.assignedBranchId] : [],
      });
      await refreshStaffBranch(member);
      return { ok: true, resolvedName: member.name, errorKey: undefined };
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      const errorKey: TranslationKey = code === 'INVALID_CONTACT' ? 'ui.auth.errEnterIdentifier'
        : code === 'STAFF_CONTACT_DUPLICATE' ? 'ui.account.contactInUse'
        : code === 'NETWORK_ERROR' ? 'common.error.network'
        : 'ui.audit.changeUnavailable';
      return { ok: false, errorKey };
    }
  },
  updateStaffMember: (id: string, input: Params<'updateStaffMember'>[1]) => updateStaff(id, {
    name: input.name, role: input.role, specialty: input.specialty, identifier: input.phone.trim() || undefined,
    hasSmartphone: input.hasSmartphone, commissionType: input.commissionType, commissionValue: input.commissionValue,
    bonusEnabled: input.bonusEnabled, serviceIds: input.assignedServiceIds, branchIds: input.managedBranchIds,
  }),
  removeStaffMember: async (id: string) => {
    try { await bookee(teamMember(id), 'DELETE'); } catch (error) {
      return error instanceof ApiError && error.status === 409 ? 'activeBookings' as const : 'unavailable' as const;
    }
    await refreshWorkspace().catch(() => {});
    return 'removed' as const;
  },
  resendStaffInvite: (id: string) => success(() => bookee(`${teamMember(id)}/invite/renew`, 'POST'), refreshWorkspace),
  assignStaffBranch: (id: string, branch: string | null) => updateStaff(id, { branchIds: branch ? [branch] : [] }),
  assignManagerBranches: (id: string, branchIds: string[], workingBranchId?: string | null, canPerformServices?: boolean) =>
    updateStaff(id, { branchIds, workingBranchId, canPerformServices }),
  toggleBranchBarber: (branch: string, id: string) => {
    const member = findStaff(id);
    if (member?.role === 'MANAGER') {
      if (!getManagedBranchIds(member).includes(branch)) return false;
      return updateStaff(id, { workingBranchId: branch, canPerformServices: !isAssignedBranchBarber(member, branch) });
    }
    return updateStaff(id, { branchIds: member?.assignedBranchId === branch ? [] : [branch] });
  },
  setStaffServices: (id: string, serviceIds: string[]) => updateStaff(id, { serviceIds }),
  enableOwnerBarber: async (id: string, openChair = true) => {
    const saved = await success(() => bookee(`${ownerBranch(id)}/owner-barber`, 'POST'), refreshWorkspace);
    if (saved && openChair) {
      const { staff, currentUser } = liveState();
      const member = staff.find((item) => item.userId === currentUser.id && item.ownerId === currentUser.id && item.assignedBranchId === id);
      if (member) bookeeWorkspace.setState({ loggedInBarberId: member.id, role: 'barber' });
    }
    return saved;
  },
  saveOwnerBonusTiers: (tiers: Params<'saveOwnerBonusTiers'>[0]) => success(async () => {
    const ownerId = liveState().currentUser.id;
    const saved = await bookee<BonusTier[]>('/owner/bonus-tiers', 'PUT', { tiers });
    useBonusSettingsStore.getState().setTiers(ownerId, saved);
  }),
  reviewSalon: (id: string, action: Params<'reviewSalon'>[1]) => {
    const businessId = findBranch(id)?.businessId;
    if (!businessId) return Promise.resolve(false);
    return success(() => bookee(`/admin/salons/${businessId}/decision`, 'POST', { action }), refreshWorkspace);
  },
  renameSalon: (id: string, name: string) => {
    const businessId = findBranch(id)?.businessId;
    if (!businessId) return Promise.resolve(false);
    return success(() => bookee(`/admin/salons/${businessId}/name`, 'PATCH', { name }), refreshWorkspace);
  },
  createSalonAsAdmin: async (input: Params<'createSalonAsAdmin'>[0]) => {
    const locations = validateSalonLocations(input.name, input.locations);
    if (!locations) return false;
    return success(() => bookee('/admin/salons', 'POST', {
      name: input.name, ownerName: input.ownerName, ownerPhone: input.phone,
      branches: locations.map(({ name, location }) => ({ name, label: location.label, latitude: location.lat, longitude: location.lng })),
    }), refreshWorkspace);
  },
  addDailyExpense: (input: Params<'addDailyExpense'>[0]) =>
    success(() => bookee(`${finance(input.branchId)}/expenses`, 'POST', {
      date: input.date, category: input.category, amountLkr: input.amount, note: input.note,
    })),
  voidExpense: async (id: string, branchId?: string) => {
    return Boolean(branchId && await success(() => bookee(`${finance(branchId)}/expenses/${id}`, 'DELETE')));
  },
  reopenCashier: (id: string, date: string) => success(() => bookee(`${finance(id)}/reopen`, 'POST', { date })),
  updatePettyCash: (id: string, date: string, values: Params<'updatePettyCash'>[2]) =>
    success(() => bookee(`${finance(id)}/opening`, 'PUT', { date, openingLkr: values.opening })),
  verifyCashier: (id: string, date: string, values: Params<'verifyCashier'>[2]) =>
    success(() => bookee(`${finance(id)}/close`, 'POST', { date, countedLkr: values.countedCash, carryLkr: values.nextDayCash })),
  cancelExpiredBookings: async (id: string, date: string) => {
    try {
      const result = await bookee<{ cancelledAppointments: number; closedQueueEntries: number }>(`${finance(id)}/clear-expired-bookings`, 'POST', { date });
      await loadFloor(id).catch(() => {});
      void refreshBookeeMoney();
      return result.cancelledAppointments + result.closedQueueEntries;
    } catch { return 0; }
  },
  recordStaffAdvance: (id: string, amount: number, branch = findStaff(id)?.assignedBranchId) => {
    if (!branch) return Promise.resolve(false);
    return success(() => bookee(`${branchRoute(branch)}/staff/${id}/advances`, 'POST', { requestId: uuid.v4(), amountLkr: amount }));
  },
  settleStaffDays: async (id: string, dates: string[], expected: number, branch?: string,
    quoted?: { key: string; cashDue: number }[]) => {
    const batches: { branchId: string; dates: string[]; expected: number }[] = [];
    for (const key of dates) {
      const [date, workedBranch] = key.split(':');
      const target = workedBranch || branch || findStaff(id)?.assignedBranchId;
      if (!date || !target) return null;
      const last = batches.at(-1);
      const batch = last?.branchId === target && last.dates.length < 62 ? last
        : { branchId: target, dates: [], expected: 0 };
      if (batch !== last) batches.push(batch);
      batch.dates.push(date);
      batch.expected = roundMoney(batch.expected + (quoted?.find((item) => item.key === key)?.cashDue ?? 0));
    }
    if (batches.length !== 1 && (!quoted || roundMoney(batches.reduce((sum, batch) => sum + batch.expected, 0)) !== expected)) return null;
    let total = 0;
    let recorded = false;
    try {
      for (const batch of batches) {
        const result = await bookee<{ cashLkr: number; payments: unknown[] }>(`${branchRoute(batch.branchId)}/staff/${id}/settlements`, 'POST', {
          requestId: uuid.v4(), dates: batch.dates, expectedCashLkr: batches.length === 1 ? expected : batch.expected,
        });
        recorded ||= result.payments.length > 0;
        total = roundMoney(total + result.cashLkr);
      }
      return total;
    } catch (error) {
      if (recorded) throw new ApiError(409, 'PAYOUT_PARTIALLY_RECORDED');
      throw error;
    }
    finally { void refreshBookeeMoney(); }
  },
  voidPayout: async (id: string, branchId?: string) => {
    return Boolean(branchId && await success(() => bookee(`${branchRoute(branchId)}/payouts/${id}`, 'DELETE')));
  },
};

export async function changeBarberShift(
  branchId: string,
  barberId: string,
  action: 'start' | 'pause' | 'resume' | 'end',
) {
  await bookee(`${branchRoute(branchId)}/shifts/${action}`, 'POST', { barberId: userBarberId(barberId) });
  await loadFloor(branchId).catch(() => {});
}

export async function endBarberShift(branchId: string, barberId: string) {
  return changeBarberShift(branchId, barberId, 'end');
}
