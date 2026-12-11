import { useT } from '../../i18n';
import { useInteractiveStore } from '../../store/interactiveStore';

export function useStaffHistoryName() {
  const t = useT();
  const staff = useInteractiveStore((state) => state.staff);
  const formerStaff = useInteractiveStore((state) => state.formerStaff);

  return (staffId: string) => {
    const former = formerStaff[staffId];
    return former ? t('ui.team.formerMemberName', { name: former.name })
      : staff.find((member) => member.id === staffId)?.name;
  };
}
