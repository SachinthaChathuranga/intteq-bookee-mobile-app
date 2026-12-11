import { ApiError } from '../../api/client';
import { bookee, useBookeeSession, type BookeeProfile, type BusinessStatus } from '../../api/bookee';
import { createInteractiveStore, type MockAppState, type RegisteredUser, type SalonBooking, type SalonBranch, type StaffMember } from '../../store/mockAppStore';
import { useSettingsStore } from '../../store/settingsStore';
import { DEFAULT_SRI_LANKA_LOCATION } from '../../utils/location';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { shiftIsoDate } from '../../utils/reportDates';
import { useBonusSettingsStore } from './bonusSettingsStore';
import type { BonusTier } from './payroll';
import {
  appRoles, barberModel, bookingModel, branchModel, fromProfile, serviceModel, staffModel, workspaceOrder,
  type BarberRecord, type BookingRecord, type BranchRecord, type ServiceRecord, type StaffRecord,
} from './bookeeModels';

export const bookeeWorkspace = createInteractiveStore();
export const liveState = bookeeWorkspace.getState;
const localState = bookeeWorkspace.getInitialState();
const emptyWorkspace = {
  currentUser: { id: '', name: '', phone: '', email: '', username: '', isRegistered: false, accountRole: 'CUSTOMER' } satisfies RegisteredUser,
  registeredUsers: [], branches: [], masterServices: [], staff: [], formerStaff: {}, bookings: [],
  barberPayouts: [], staffWorkdays: {}, dailyExpenses: [], openingPettyCash: {}, closingPettyCashAdjustments: {},
  cashierVerifications: {}, cashierReopenHistory: [], loggedInBarberId: '', ownerDeskBranchId: '',
  userLocation: { ...DEFAULT_SRI_LANKA_LOCATION, isLive: false },
};

interface BranchDetail extends BranchRecord {
  barbers?: BarberRecord[];
}
interface Invitation {
  id: string;
  ownerName: string;
  name: string;
  role: StaffMember['role'];
  branches: string[];
  invitedAt: string;
}
interface AdminSalon {
  id: string;
  name: string;
  status: BusinessStatus;
  owner: { id: string; name: string; phone: string | null };
  branches: { id: string; name: string; address: string; latitude: number; longitude: number }[];
}
interface Floor {
  branch: BranchRecord;
  date: string;
  barbers: BarberRecord[];
  services: ServiceRecord[];
  entries: BookingRecord[];
  shifts: { id: string; barberId: string; status: 'ACTIVE' | 'PAUSED' | 'ENDED' }[];
}

export let activeProfile: BookeeProfile | undefined;
const servicesByBranch = new Map<string, ServiceRecord[]>();
const chairsByBranch = new Map<string, Floor['shifts']>();
const floorBookings = new Map<string, SalonBooking[]>();
let customerBookings: SalonBooking[] = [];

export function resetWorkspace() {
  activeProfile = undefined;
  servicesByBranch.clear();
  chairsByBranch.clear();
  floorBookings.clear();
  customerBookings = [];
  bookeeWorkspace.setState({ ...localState, ...emptyWorkspace, authStage: 'auth' });
}
resetWorkspace();

export function branchServiceIds(branchId: string, ids: string[]) {
  const services = servicesByBranch.get(branchId) ?? [];
  return ids.map((id) => services.find((item) => item.templateId === id || item.id === id)?.id ?? id);
}

export function userBarberId(id?: string | null) {
  return liveState().staff.find((item) => item.id === id)?.userId || (id && id !== 'ANY' ? id : undefined);
}

export function currentShift(branchId: string, barberId: string) {
  return chairsByBranch.get(branchId)?.findLast((item) => item.barberId === userBarberId(barberId) && item.status !== 'ENDED');
}

function mergeById<T extends { id: string }>(current: T[], items: T[]) {
  const merged = new Map(current.map((item) => [item.id, item]));
  for (const item of items) merged.set(item.id, item);
  return [...merged.values()];
}

export function publishBookings() {
  bookeeWorkspace.setState({ bookings: mergeById(customerBookings, [...floorBookings.values()].flat()) });
}

export function rememberBranch(record: BranchDetail, ownerId?: string) {
  const existing = liveState().branches.find((item) => item.id === record.id);
  const branch = branchModel(record, ownerId ?? existing?.ownerId);
  if (record.services) servicesByBranch.set(branch.id, record.services);
  if (record.services) branch.assignedServiceIds = record.services.map(({ id, templateId }) => templateId ?? id);
  const serviceKey = (id: string) => record.services?.find((service) => service.id === id)?.templateId ?? id;
  const services = (record.services ?? []).map((item) => serviceModel(item, branch.ownerId ?? branch.id, item.templateId ?? item.id));
  bookeeWorkspace.setState((state) => ({
    branches: mergeById(state.branches, [branch]),
    masterServices: mergeById(state.masterServices, services.filter((item) => !state.masterServices.some(({ id }) => id === item.id))),
    staff: mergeById(state.staff, (record.barbers ?? []).map((barber) => barberModel({ ...barber, serviceIds: barber.serviceIds.map(serviceKey) }, branch))),
  }));
  return branch;
}

export async function loadBranch(branchId: string, kind: 'customer' | 'owner' = 'customer') {
  const revision = useBookeeSession.getState().revision;
  const record = await bookee<BranchDetail>(kind === 'owner' ? `/owner/branches/${branchId}` : `/customer/salons/${branchId}`);
  if (useBookeeSession.getState().revision !== revision) throw new ApiError(401, 'SESSION_EXPIRED');
  return rememberBranch(record, kind === 'owner' ? activeProfile?.id : undefined);
}

export async function loadFloor(branchId: string) {
  const revision = useBookeeSession.getState().revision;
  const [floor, scheduled] = await Promise.all([
    bookee<Floor>(`/salon/branches/${branchId}/live-floor`),
    bookee<BookingRecord[]>(`/appointments/branches/${branchId}/requests`),
  ]);
  if (useBookeeSession.getState().revision !== revision) return;
  const existing = liveState().branches.find((item) => item.id === branchId);
  const membership = liveState().staff.find((item) => item.userId === activeProfile?.id && item.managedBranchIds?.includes(branchId));
  const floorBranch = branchModel(floor.branch, existing?.ownerId ?? membership?.ownerId);
  const branch = existing ? { ...existing, ...floorBranch,
    area: existing.area, lat: existing.lat, lng: existing.lng, audience: existing.audience,
    archived: existing.archived, publicPhone: existing.publicPhone, description: existing.description,
    rating: existing.rating, barberCount: existing.barberCount, serviceCount: existing.serviceCount,
    coverUri: floorBranch.coverUri ?? existing.coverUri,
    gallery: floor.branch.gallery ? floorBranch.gallery : existing.gallery,
  } : floorBranch;
  servicesByBranch.set(branchId, floor.services);
  chairsByBranch.set(branchId, floor.shifts);
  const roster = floor.barbers.map((record) => {
    const serviceIds = record.serviceIds.map((id) => floor.services.find((service) => service.id === id)?.templateId ?? id);
    const projection = barberModel({ ...record, serviceIds }, branch);
    const current = liveState().staff.find((item) => item.id === projection.id);
    return current ? { ...projection, ...current, assignedBranchId: current.assignedBranchId ?? branch.id } : projection;
  });
  const items = floor.services.map((record) => serviceModel(record, branch.ownerId ?? branch.id, record.templateId ?? record.id));
  bookeeWorkspace.setState((state) => ({
    staff: mergeById(state.staff.filter((member) => member.assignedBranchId !== branchId || !member.id.includes(':')), roster),
    masterServices: mergeById(state.masterServices, items.filter((item) => !state.masterServices.some(({ id }) => id === item.id))),
    branches: mergeById(state.branches, [{ ...branch,
      assignedServiceIds: floor.services.map(({ id, templateId }) => templateId ?? id) }]),
  }));
  const standAlone = floor.entries.filter((entry) => !entry.appointmentId);
  floorBookings.set(branchId, [...scheduled, ...standAlone].map((row) => bookingModel({
    ...row, services: row.services.map((service) => ({
      ...service, templateId: service.templateId ?? floor.services.find((item) => item.id === service.id)?.templateId,
    })),
  }, liveState().staff, branch)));
  publishBookings();
}

async function listAppointments() {
  const appointments: BookingRecord[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: BookingRecord[]; nextCursor: string | null } = await bookee(
      `/appointments/mine/history?limit=200${cursor ? '&cursor=' + cursor : ''}`,
    );
    appointments.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return appointments;
}

export async function loadCustomerBookings() {
  const revision = useBookeeSession.getState().revision;
  const today = getLocalTodayIso();
  const [appointments, queue, history] = await Promise.all([
    listAppointments(), bookee<BookingRecord[]>('/customer/queue'),
    bookee<BookingRecord[]>(`/customer/queue/history?from=${shiftIsoDate(today, -365)}&to=${today}`),
  ]);
  if (useBookeeSession.getState().revision !== revision) return;
  customerBookings = mergeById(mergeById(history, queue).filter((row) => !row.appointmentId), appointments).map((row) =>
    bookingModel(row, liveState().staff, liveState().branches.find((item) => item.id === row.branchId)));
  publishBookings();
}

export async function refreshWorkspace(enter = false) {
  const revision = useBookeeSession.getState().revision;
  const profile = await bookee<BookeeProfile>('/auth/me');
  const owner = profile.roles.includes('OWNER');
  const admin = profile.roles.includes('SUPER_ADMIN');
  const [publicBranches, favourites, memberships, invitations, owned, team, templates, salons, bonusTiers] = await Promise.all([
    bookee<BranchRecord[]>('/customer/salons'),
    bookee<{ branches: { id: string }[]; barbers: { id: string; branchId: string }[] }>('/customer/favourites'),
    bookee<StaffRecord[]>('/salon/staff/me'), bookee<Invitation[]>('/staff-invitations'),
    owner ? bookee<BranchRecord[]>('/owner/branches') : [],
    owner ? bookee<StaffRecord[]>('/owner/team') : [],
    owner ? bookee<ServiceRecord[]>('/owner/service-templates') : [],
    admin ? bookee<AdminSalon[]>('/admin/salons') : [],
    owner ? bookee<BonusTier[]>('/owner/bonus-tiers').catch(() => null) : null,
  ]);
  if (useBookeeSession.getState().revision !== revision) return;
  activeProfile = profile;
  if (bonusTiers) useBonusSettingsStore.getState().setTiers(profile.id, bonusTiers);
  const currentUser = { ...fromProfile(profile), favoriteBranchIds: favourites.branches.map(({ id }) => id),
    favoriteStaffIds: favourites.barbers.map(({ id, branchId }) =>
      team.find((member) => member.userId === id && member.branchIds.includes(branchId))?.id ?? `${branchId}:${id}`) };
  const companies = salons.flatMap((salon) => salon.branches.map((branch) => branchModel({
    ...branch, businessId: salon.id, businessName: salon.name, businessStatus: salon.status,
  }, salon.owner.id)));
  const branchIds = new Set(publicBranches.map(({ id }) => id));
  const assignments = profile.workspaces.flatMap((item) => item.branchId && item.businessId && !branchIds.has(item.branchId) ?
    [branchModel({ id: item.branchId, name: item.branchName ?? '', businessId: item.businessId,
      businessName: item.businessName ?? undefined, businessStatus: item.businessStatus ?? undefined })] : []);
  const discovered = mergeById(mergeById(publicBranches.map((item) => branchModel(item)), assignments),
    mergeById(owned.map((item) => branchModel(item, profile.id)), companies));
  const baseRoster = mergeById(team.map((item) => staffModel(item, profile.id)), memberships.map((item) => staffModel(item)));
  const pendingRoster = invitations.map((invitation): StaffMember => ({
    id: invitation.id, userId: profile.id, name: invitation.name, phone: currentUser.phone, email: currentUser.email,
    role: invitation.role, specialty: invitation.ownerName, hasSmartphone: true, inviteStatus: 'PENDING', invitedAt: Date.parse(invitation.invitedAt),
    assignedBranchId: discovered.find((branch) => branch.name === invitation.branches[0])?.id ?? null,
    isFavorite: false, commissionType: 'PERCENT', commissionValue: 0,
  }));
  const role = workspaceOrder.find((item) => profile.roles.includes(item));
  bookeeWorkspace.setState((previous) => {
    const retained = new Set(discovered.map(({ id }) => id));
    const patch: Partial<MockAppState> = {
      currentUser, registeredUsers: mergeById<RegisteredUser>([currentUser], salons.map(({ owner: record }) => ({
        id: record.id, name: record.name, username: '', email: '', phone: record.phone ?? '', accountRole: 'OWNER', isRegistered: true,
      }))), branches: discovered.map((branch) => {
        const prior = previous.branches.find((item) => item.id === branch.id);
        return servicesByBranch.has(branch.id) && prior
          ? { ...branch, coverUri: prior.coverUri ?? branch.coverUri, publicPhone: prior.publicPhone, workingHours: prior.workingHours,
              gallery: prior.gallery, assignedServiceIds: prior.assignedServiceIds } : branch;
      }),
      staff: mergeById(previous.staff.filter((item) => item.id.includes(':') && item.assignedBranchId && retained.has(item.assignedBranchId)),
        [...baseRoster, ...pendingRoster]),
      masterServices: mergeById(previous.masterServices.filter((service) => service.ownerId !== profile.id),
        templates.map((item) => serviceModel(item, profile.id))),
      ...(enter ? { role: role ? appRoles[role] : 'customer', authStage: 'signedIn', ownerDeskBranchId: owned[0]?.id ?? '',
        loggedInBarberId: baseRoster.find((item) => item.userId === profile.id && item.role === 'BARBER')?.id ?? '',
        userLocation: { ...(profile.location ? { lat: profile.location.latitude, lng: profile.location.longitude, label: profile.location.label }
          : DEFAULT_SRI_LANKA_LOCATION), isLive: false } } : {}),
    };
    return patch;
  });
  if (enter) {
    useSettingsStore.getState().setLanguage(profile.language);
    useSettingsStore.getState().setTheme(profile.theme);
  }
  await loadCustomerBookings();
}

export function openLiveBooking(branchId: string, barberId?: string) {
  bookeeWorkspace.setState({ bookingFlow: { branchId, barberId: barberId ?? 'ANY', selectedServiceIds: [],
    step: 1, activeCatId: 'ALL', timeSlot: '' }, bookingOverlayOpen: true, portfolioOverlayOpen: false });
}
