import { bookee } from './bookee';
import { BOOKEE_API_URL } from '../config/api';
import { ApiError, apiRequest } from './client';

export type DeletionReason = 'NO_LONGER_USING' | 'PRIVACY' | 'BOOKING_EXPERIENCE' | 'DUPLICATE_ACCOUNT' | 'OTHER';

export interface AccountDeletionRequest {
  id: string;
  requesterName: string | null;
  contact: string | null;
  matchedUserName: string | null;
  reason: DeletionReason | null;
  reasonDetails: string | null;
  requestedAt: string;
  status: 'PENDING' | 'IN_REVIEW' | 'COMPLETED' | 'REJECTED';
}

export type ReviewAction = 'review' | 'complete' | 'reject';
const path = '/admin/account-deletion-requests';

function options(bearer?: string) {
  if (!BOOKEE_API_URL) throw new ApiError(0, 'NETWORK_ERROR');
  return { baseUrl: BOOKEE_API_URL, auth: false, bearer } as const;
}

export function openDeletionReview(identifier: string, password: string) {
  return apiRequest<{ accessToken: string }>(`${path}/session`, {
    ...options(), method: 'POST', body: { identifier, password },
  });
}

export function closeDeletionReview(token: string) {
  return apiRequest('/auth/logout', { ...options(token), method: 'POST' });
}

export function listDeletionRequests(token: string | null, scope: 'open' | 'closed', before?: string) {
  const url = `${path}?scope=${scope}${before ? `&before=${encodeURIComponent(before)}` : ''}`;
  type Result = { requests: AccountDeletionRequest[]; nextCursor: string | null };
  return token ? apiRequest<Result>(url, options(token)) : bookee<Result>(url);
}

export function updateDeletionRequest(token: string | null, id: string, action: ReviewAction) {
  const url = `${path}/${encodeURIComponent(id)}`;
  const body = { action, ...(action === 'complete' ? { confirmed: true } : {}) };
  return token ? apiRequest(url, { ...options(token), method: 'PATCH', body }) : bookee(url, 'PATCH', body);
}
