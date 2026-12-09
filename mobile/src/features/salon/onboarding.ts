import type { SalonBranch } from '../../store/mockAppStore';
import type { GeoLocation } from '../../utils/location';

export interface SalonLocationDraft {
  name: string;
  location: GeoLocation | null;
}

interface SalonLocation {
  name: string;
  location: GeoLocation;
}

export const MAX_SIGNUP_LOCATIONS = 25;

export function validateSalonLocations(salonName: string, drafts: SalonLocationDraft[]): SalonLocation[] | null {
  if (!drafts.length || drafts.length > MAX_SIGNUP_LOCATIONS) return null;
  const locations: SalonLocation[] = [];
  for (const draft of drafts) {
    const name = draft.name.trim() || (drafts.length === 1 ? salonName.trim() : '');
    const location = draft.location;
    if (!name || !location?.label.trim() || !Number.isFinite(location.lat) || !Number.isFinite(location.lng) ||
      Math.abs(location.lat) > 90 || Math.abs(location.lng) > 180) return null;
    locations.push({ name, location: { ...location } });
  }
  return locations;
}

export function isPublishedBranch(branch: SalonBranch) {
  return !branch.archived && getSalonStatus(branch) === 'PUBLISHED';
}

export function getSalonStatus(branch: SalonBranch) {
  return branch.publicationStatus === 'REJECTED' ? 'REJECTED'
    : branch.onHold ? 'ON_HOLD' : branch.publicationStatus ?? 'PUBLISHED';
}

export function isSameSalon(branch: SalonBranch, other: SalonBranch) {
  return branch.businessId || other.businessId
    ? branch.businessId === other.businessId
    : branch.ownerId === other.ownerId && branch.groupName === other.groupName;
}

let salonSequence = 0;

export function createSalonLocations(
  ownerId: string,
  salonName: string,
  locations: SalonLocation[],
  publicationStatus: NonNullable<SalonBranch['publicationStatus']>,
): SalonBranch[] {
  const businessId = `salon-${Date.now()}-${++salonSequence}`;
  return locations.map(({ name, location }, index) => ({
    id: `${businessId}-${index + 1}`,
    businessId,
    publicationStatus,
    ownerId,
    groupName: salonName,
    name,
    area: location.label,
    lat: location.lat,
    lng: location.lng,
    audience: 'BOTH',
    isOpenToday: true,
    openHours: 'Mon – Sun • 9:00 AM – 8:00 PM',
    rating: 0,
    isFavorite: false,
    description: '',
    gallery: [],
    assignedServiceIds: [],
  }));
}
