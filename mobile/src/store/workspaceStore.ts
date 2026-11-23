import { create } from 'zustand';
import type { StaffRole, UserRole } from './authStore';

/** Order used to pick the dashboard a staff user lands on after login. */
const ROLE_PRIORITY: StaffRole[] = ['SUPER_ADMIN', 'OWNER', 'BARBER', 'RECEPTIONIST'];

/** Highest-priority staff role, or null for plain customers. */
export function pickDefaultWorkspace(roles: UserRole[]): UserRole | null {
  for (const role of ROLE_PRIORITY) {
    const match = roles.find((r) => r.role === role);
    if (match) return match;
  }
  return null;
}

interface WorkspaceState {
  activeWorkspace: UserRole | null;
  activeBranchId: string | null;
  /** True once the post-login auto-entry into the staff dashboard has run for this session. */
  autoEntered: boolean;
  setActiveWorkspace: (workspace: UserRole | null) => void;
  setActiveBranchId: (branchId: string | null) => void;
  clearWorkspace: () => void;
  markAutoEntered: () => void;
  /** Atomically opens the post-login dashboard (or none for customers) and marks auto-entry done. */
  autoEnter: (workspace: UserRole | null) => void;
  resetSession: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeWorkspace: null,
  activeBranchId: null,
  autoEntered: false,
  setActiveWorkspace: (workspace) =>
    set({
      activeWorkspace: workspace,
      activeBranchId: workspace?.branch_id ?? null,
    }),
  setActiveBranchId: (branchId) => set({ activeBranchId: branchId }),
  clearWorkspace: () => set({ activeWorkspace: null, activeBranchId: null }),
  markAutoEntered: () => set({ autoEntered: true }),
  autoEnter: (workspace) =>
    set({
      activeWorkspace: workspace,
      activeBranchId: workspace?.branch_id ?? null,
      autoEntered: true,
    }),
  resetSession: () => set({ activeWorkspace: null, activeBranchId: null, autoEntered: false }),
}));
