import { useT } from '../../i18n';
import { useMockAppStore } from '../../store/mockAppStore';

export function useStaffHistoryName() {
  const t = useT();
  const staff = useMockAppStore((state) => state.staff);
  const formerStaff = useMockAppStore((state) => state.formerStaff);

  return (staffId: string) => {
    const former = formerStaff[staffId];
    return former ? t('ui.team.formerMemberName', { name: former.name })
      : staff.find((member) => member.id === staffId)?.name;
  };
}
