import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { validateBonusTiers, type BonusTier } from './payroll';

interface BonusSettingsState {
  tiersByOwner: Record<string, BonusTier[]>;
  hydrated: boolean;
  setTiers: (ownerId: string, tiers: BonusTier[]) => boolean;
  setHydrated: () => void;
}

export const useBonusSettingsStore = create<BonusSettingsState>()(
  persist(
    (set) => ({
      tiersByOwner: {},
      hydrated: false,
      setTiers: (ownerId, tiers) => {
        if (validateBonusTiers(tiers).some(Boolean)) return false;
        set((state) => ({
          tiersByOwner: { ...state.tiersByOwner, [ownerId]: [...tiers].sort((a, b) => a.min - b.min) },
        }));
        return true;
      },
      setHydrated: () => set({ hydrated: true }),
    }),
    {
      name: 'salon-bonus-settings',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ tiersByOwner: state.tiersByOwner }),
      onRehydrateStorage: (state) => () => state.setHydrated(),
    },
  ),
);

const noBonusTiers: BonusTier[] = [];

export function useOwnerBonusTiers(ownerId: string) {
  return useBonusSettingsStore((state) => state.tiersByOwner[ownerId] ?? noBonusTiers);
}
