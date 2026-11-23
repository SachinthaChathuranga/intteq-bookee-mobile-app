import { apiRequest } from './client';

export type BusinessStatus = 'active' | 'suspended';

export interface AdminBusiness {
  id: string;
  name: string;
  type: string;
  status: BusinessStatus;
  created_at: string;
  owner_id: string;
  owner_name: string | null;
  owner_phone: string;
  branch_count: number;
  staff_count: number;
}

export interface AdminStats {
  businesses: number;
  active: number;
  suspended: number;
  owners: number;
  branches: number;
}

export async function fetchAdminBusinesses(): Promise<{ stats: AdminStats; businesses: AdminBusiness[] }> {
  return await apiRequest<{ stats: AdminStats; businesses: AdminBusiness[] }>('/admin/businesses');
}

export async function setBusinessStatus(businessId: string, status: BusinessStatus): Promise<void> {
  await apiRequest(`/admin/businesses/${businessId}/status`, {
    method: 'PATCH',
    body: { status },
  });
}
