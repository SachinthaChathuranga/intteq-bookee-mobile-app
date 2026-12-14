import { create } from 'zustand';
import { ApiError } from '../../api/client';
import { bookee, useBookeeSession, type BookeeProfile, type BusinessStatus } from '../../api/bookee';
import { createInteractiveStore, type MasterService, type MockAppState, type RegisteredUser, type SalonBooking, type SalonBranch, type StaffMember } from '../../store/mockAppStore';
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
interface CustomerBranch {
  branch: SalonBranch;
  barbers: StaffMember[];
  services: MasterService[];
}
interface CustomerFavourites {
  branches: { id: string }[];
  barbers: (BarberRecord & { id: string; branchId: string })[];
}
const emptyCustomerData = {
  directory: [] as SalonBranch[],
  branches: {} as Record<string, CustomerBranch>,
  favouriteBarbers: [] as StaffMember[],
  bookings: [] as SalonBooking[],
};
export const useCustomerData = create(() => emptyCustomerData);

export function customerBarber(branchId: string, id?: string | null) {
  if (!id || id === 'ANY') return undefined;
  return useCustomerData.getState().branches[branchId]?.barbers.find((member) => member.id === id || member.userId === id);
}

export function customerBarberById(id: string) {
  const { branches, favouriteBarbers } = useCustomerData.getState();
  return Object.values(branches).flatMap(({ barbers }) => barbers).find((member) => member.id === id) ??
    favouriteBarbers.find((member) => member.id === id);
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
  heldFromStatus?: BusinessStatus | null;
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
let customerLoad = 0;
let appliedCustomerLoad = 0;
let favouriteBarberLoad = 0;

export function resetWorkspace() {
  activeProfile = undefined;
  servicesByBranch.clear();
  chairsByBranch.clear();
  floorBookings.clear();
  useCustomerData.setState(emptyCustomerData);
  bookeeWorkspace.setState({ ...localState, ...emptyWorkspace, authStage: 'auth' });
}
resetWorkspace();

export function branchServiceIds(branchId: string, ids: string[]) {
  const services = servicesByBranch.get(branchId) ?? [];
  return ids.map((id) => services.find((item) => item.active !== false && (item.templateId === id || item.id === id))?.id ?? id);
}

export function userBarberId(id?: string | null) {
  return liveState().staff.find((item) => item.id === id)?.userId || (id && id !== 'ANY' ? id : undefined);
}

export function currentShift(branchId: string, barberId: string) {
  return chairsByBranch.get(branchId)?.findLast((item) => item.barberId === userBarberId(barberId));
}

function mergeById<T extends { id: string }>(current: T[], items: T[]) {
  const merged = new Map(current.map((item) => [item.id, item]));
  for (const item of items) merged.set(item.id, item);
  return [...merged.values()];
}

export function publishBookings() {
  bookeeWorkspace.setState({ bookings: mergeById(useCustomerData.getState().bookings, [...floorBookings.values()].flat()) });
}

export function rememberCustomerBooking(booking: SalonBooking) {
  appliedCustomerLoad = ++customerLoad;
  useCustomerData.setState((state) => ({ bookings: mergeById(state.bookings, [booking]) }));
  publishBookings();
}

function favouriteBarberModels(records: CustomerFavourites['barbers'], branches: Map<string, SalonBranch>) {
  return records.flatMap((record) => {
    const branch = branches.get(record.branchId);
    return branch ? [barberModel({ ...record, staffId: null }, branch)] : [];
  });
}

function setFavouriteBarbers(favouriteBarbers: StaffMember[]) {
  useCustomerData.setState({ favouriteBarbers });
  bookeeWorkspace.setState(({ currentUser }) => ({ currentUser: { ...currentUser, favoriteStaffIds: favouriteBarbers.map(({ id }) => id) } }));
}

export function rememberFavouriteBarber(member: StaffMember, saved: boolean) {
  favouriteBarberLoad++;
  const remaining = useCustomerData.getState().favouriteBarbers.filter(({ id }) => id !== member.id);
  setFavouriteBarbers(saved ? [...remaining, member] : remaining);
}

export async function loadFavouriteBarbers() {
  const revision = useBookeeSession.getState().revision;
  const request = ++favouriteBarberLoad;
  const { barbers } = await bookee<CustomerFavourites>('/customer/favourites');
  if (request !== favouriteBarberLoad || useBookeeSession.getState().revision !== revision) return;
  const branches = new Map(useCustomerData.getState().directory.map((branch) => [branch.id, branch]));
  setFavouriteBarbers(favouriteBarberModels(barbers, branches));
}

function rememberOwnerBranch(record: BranchRecord, ownerId?: string) {
  const existing = liveState().branches.find((item) => item.id === record.id);
  const branch = branchModel(record, ownerId ?? existing?.ownerId);
  if (record.services) servicesByBranch.set(branch.id, record.services);
  const services = (record.services ?? []).map((item) => serviceModel(item, branch.ownerId ?? branch.id, item.templateId ?? item.id));
  bookeeWorkspace.setState((state) => ({
    branches: mergeById(state.branches, [branch]),
    masterServices: mergeById(state.masterServices, services.filter((item) => !state.masterServices.some(({ id }) => id === item.id))),
  }));
  return branch;
}

export async function loadBranch(branchId: string, kind: 'customer' | 'owner' = 'customer') {
  const revision = useBookeeSession.getState().revision;
  const record = await bookee<BranchDetail>(kind === 'owner' ? `/owner/branches/${branchId}` : `/customer/salons/${branchId}`);
  if (useBookeeSession.getState().revision !== revision) throw new ApiError(401, 'SESSION_EXPIRED');
  if (kind === 'owner') return rememberOwnerBranch(record, activeProfile?.id);
  const branch = branchModel(record);
  const barbers = (record.barbers ?? []).map((barber) => barberModel({ ...barber, staffId: null }, branch));
  useCustomerData.setState((state) => ({
    branches: { ...state.branches, [branchId]: { branch, barbers,
      services: (record.services ?? []).map((item) => serviceModel(item, branchId)) } },
    directory: state.directory.map((item) => item.id === branchId
      ? { ...item, barberCount: branch.barberCount, serviceCount: branch.serviceCount } : item),
    favouriteBarbers: state.favouriteBarbers.map((member) => member.assignedBranchId === branchId
      ? barbers.find(({ id }) => id === member.id) ?? { ...member, liveStatus: 'UNAVAILABLE' } : member),
  }));
  return branch;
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

export async function loadCustomerBookings(fullHistory = true) {
  const revision = useBookeeSession.getState().revision;
  const request = ++customerLoad;
  const customerId = liveState().currentUser.id;
  const today = getLocalTodayIso();
  const [appointments, queue, history] = await Promise.all([
    fullHistory ? listAppointments() : bookee<BookingRecord[]>('/appointments/mine'),
    bookee<BookingRecord[]>('/customer/queue'),
    fullHistory
      ? bookee<BookingRecord[]>(`/customer/queue/history?from=${shiftIsoDate(today, -365)}&to=${today}`)
      : Promise.resolve([] as BookingRecord[]),
  ]);
  if (useBookeeSession.getState().revision !== revision || request < appliedCustomerLoad) return;
  appliedCustomerLoad = request;
  const catalog = useCustomerData.getState().branches;
  const mapRow = (row: BookingRecord) => {
    const detail = catalog[row.branchId];
    // Both endpoints are scoped to the signed-in customer. Older API builds omit customerId on appointments.
    return bookingModel({ ...row, customerId: row.customerId ?? customerId }, detail?.barbers ?? [],
      detail?.branch ?? liveState().branches.find((item) => item.id === row.branchId));
  };
  const fresh = mergeById(mergeById(history, queue).filter((row) => !row.appointmentId), appointments).map(mapRow);
  const bookings = fullHistory ? fresh : mergeById(useCustomerData.getState().bookings, fresh);
  useCustomerData.setState({ bookings });
  publishBookings();
}

export async function refreshWorkspace(enter = false) {
  const revision = useBookeeSession.getState().revision;
  const profile = await bookee<BookeeProfile>('/auth/me');
  const favouritesRequest = ++favouriteBarberLoad;
  const owner = profile.roles.includes('OWNER');
  const admin = profile.roles.includes('SUPER_ADMIN');
  const [publicBranches, favourites, memberships, invitations, owned, team, templates, salons, bonusTiers] = await Promise.all([
    bookee<BranchRecord[]>('/customer/salons').catch(() => [] as BranchRecord[]),
    bookee<CustomerFavourites>('/customer/favourites').catch(() => ({ branches: [], barbers: [] } as CustomerFavourites)),
    bookee<StaffRecord[]>('/salon/staff/me').catch(() => [] as StaffRecord[]),
    bookee<Invitation[]>('/staff-invitations').catch(() => [] as Invitation[]),
    owner ? bookee<BranchRecord[]>('/owner/branches') : [],
    owner ? bookee<StaffRecord[]>('/owner/team') : [],
    owner ? bookee<ServiceRecord[]>('/owner/service-templates') : [],
    admin ? bookee<AdminSalon[]>('/admin/salons') : [],
    owner ? bookee<BonusTier[]>('/owner/bonus-tiers').catch(() => null) : null,
  ]);
  if (useBookeeSession.getState().revision !== revision) return;
  activeProfile = profile;
  const catalogueBranches = new Map(publicBranches.map((record) => [record.id, branchModel(record)]));
  const favouriteBarbers = favouritesRequest === favouriteBarberLoad ? favouriteBarberModels(favourites.barbers, catalogueBranches)
    : useCustomerData.getState().favouriteBarbers;
  useCustomerData.setState({ directory: [...catalogueBranches.values()], favouriteBarbers });
  if (bonusTiers) useBonusSettingsStore.getState().setTiers(profile.id, bonusTiers);
  const currentUser = { ...fromProfile(profile), favoriteBranchIds: favourites.branches.map(({ id }) => id),
    favoriteStaffIds: favouriteBarbers.map(({ id }) => id) };
  const companies = salons.flatMap((salon) => salon.branches.map((branch) => branchModel({
    ...branch, businessId: salon.id, businessName: salon.name, businessStatus: salon.status, heldFromStatus: salon.heldFromStatus,
  }, salon.owner.id)));
  const branchIds = new Set(publicBranches.map(({ id }) => id));
  const assignments = profile.workspaces.flatMap((item) => item.branchId && item.businessId && !branchIds.has(item.branchId) ?
    [branchModel({ id: item.branchId, name: item.branchName ?? '', businessId: item.businessId,
      businessName: item.businessName ?? undefined, businessStatus: item.businessStatus ?? undefined })] : []);
  const discovered = mergeById(mergeById(publicBranches.map((item) => branchModel(item)), assignments),
    mergeById(owned.map((item) => branchModel(item, profile.id)), companies));
  const ownerServiceIds = new Map(owned.map(({ id, serviceIds }) => [id, serviceIds]));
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
              gallery: prior.gallery, assignedServiceIds: ownerServiceIds.get(branch.id) ?? prior.assignedServiceIds } : branch;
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
  await loadCustomerBookings().catch(() => {});
}

export function openLiveBooking(branchId: string, barberId?: string) {
  bookeeWorkspace.setState({ bookingFlow: { branchId, barberId: barberId ?? 'ANY', selectedServiceIds: [],
    step: 1, activeCatId: 'ALL', timeSlot: '' }, bookingOverlayOpen: true, portfolioOverlayOpen: false });
}
