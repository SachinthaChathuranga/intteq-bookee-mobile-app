import { useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, View } from 'react-native';
import { bookee } from '../../api/bookee';
import { ApiError } from '../../api/client';
import { AppText } from '../../components/AppText';
import { changeBarberShift } from '../../features/salon/bookeeActions';
import { branchDate } from '../../features/salon/bookeeModels';
import { formatWorkDuration } from '../../features/salon/payroll';
import { useT } from '../../i18n';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import type { SalonBranch, StaffMember } from '../../store/mockAppStore';
import { Button, Card, StatusDotLabel, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatIsoDateReadable, shiftIsoDate } from '../../utils/reportDates';

const labels = { ACTIVE: 'shift.active', PAUSED: 'shift.paused', ENDED: 'shift.ended' } as const;
type Shift = { id: string; date: string; status: keyof typeof labels; startedAt: string; endedAt: string | null; durationSeconds: number | null };
type ShiftAction = 'start' | 'pause' | 'resume' | 'end';

const actionToast = {
  start: 'shift.active',
  pause: 'shift.paused',
  resume: 'shift.active',
  end: 'shift.ended',
} as const;

export function BookeeShiftControls({ member, branchId, status, canEnd, showHistory }: {
  member: StaffMember;
  branchId: string;
  status?: Shift['status'];
  canEnd: boolean;
  showHistory?: boolean;
}) {
  const demo = useInteractiveMode((state) => state.demo);
  const client = useQueryClient();
  const t = useT();
  const { showToast } = useToast();
  const [busyAction, setBusyAction] = useState<ShiftAction | null>(null);
  if (demo) return null;

  const runAction = async (action: ShiftAction) => {
    if (busyAction) return;
    setBusyAction(action);
    try {
      await changeBarberShift(branchId, member.id, action);
      await client.invalidateQueries({ queryKey: ['bookee-finance', 'shifts'] });
      showToast({ title: t(actionToast[action]), tone: 'success' });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      showToast({ title: t(code === 'SHIFT_HAS_CUSTOMERS' ? 'shift.mustResolveQueue'
        : code === 'SHIFT_CHANGE_UNAVAILABLE' ? 'ui.desk.barberOffShift'
        : code === 'STAFF_WORK_BRANCH_LOCKED' ? 'ui.team.workBranchLocked'
        : code === 'STAFF_WORK_BRANCH_ONLY' ? 'ui.team.workBranchOnly'
        : code === 'NETWORK_ERROR' ? 'common.error.network' : 'ui.action.saveFailed'), tone: 'warning' });
    } finally {
      setBusyAction(null);
    }
  };

  const tone = status === 'ACTIVE' ? 'success' : status === 'PAUSED' ? 'warning' : 'muted';

  return <View style={{ gap: spacing.sm }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm }}>
      <StatusDotLabel label={t(status ? labels[status] : 'owner.status.off')} tone={tone} />
      {canEnd && (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs }}>
          {status === 'ACTIVE' && (
            <Button label={t('shift.pause')} variant="subtle" size="sm" leftIcon="pause-outline"
              fullWidth={false} disabled={busyAction !== null} loading={busyAction === 'pause'}
              onPress={() => { void runAction('pause'); }} />
          )}
          {status === 'PAUSED' && (
            <Button label={t('shift.resume')} variant="primary" size="sm" leftIcon="play-outline"
              fullWidth={false} disabled={busyAction !== null} loading={busyAction === 'resume'}
              onPress={() => { void runAction('resume'); }} />
          )}
          {(!status || status === 'ENDED') && (
            <Button label={t('shift.start')} variant="primary" size="sm" leftIcon="play-outline"
              fullWidth={false} disabled={busyAction !== null} loading={busyAction === 'start'}
              onPress={() => { void runAction('start'); }} />
          )}
          {(status === 'ACTIVE' || status === 'PAUSED') && (
            <Button label={t('shift.end')} variant="secondary" size="sm"
              fullWidth={false} disabled={busyAction !== null} loading={busyAction === 'end'}
              onPress={() => Alert.alert(t('shift.end'), t('shift.endTodayConfirm', { name: member.name }), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('shift.end'), style: 'destructive', onPress: () => { void runAction('end'); } },
              ])} />
          )}
        </View>
      )}
    </View>
    {showHistory && <BookeeShiftHistory member={member} branchId={branchId} />}
  </View>;
}

export function BookeeTeamMemberShift({ member, branch, now, title }: {
  member: StaffMember;
  branch: SalonBranch;
  now: Date;
  title?: string;
}) {
  const isFocused = useIsFocused();
  const demo = useInteractiveMode((state) => state.demo);
  const t = useT();
  const userId = useInteractiveStore((state) => state.currentUser.id);
  const today = branchDate(now.toISOString(), branch.timeZone);
  const query = useQuery({
    queryKey: ['bookee-finance', 'shifts', userId, member.userId, branch.id, today, today],
    enabled: !demo && isFocused && Boolean(member.userId),
    queryFn: () => bookee<Shift[]>(`/salon/branches/${branch.id}/barbers/${member.userId}/shifts?from=${today}&to=${today}`),
    refetchInterval: 30_000,
  });
  if (demo || !member.userId) return null;
  return <Card style={{ gap: spacing.sm }}>
    <AppText variant="bodyBold">{title ?? branch.name}</AppText>
    {query.isError ? <Button variant="secondary" label={t('common.retry')} onPress={() => { void query.refetch(); }} />
      : query.isPending ? <AppText variant="caption">{t('app.loading')}</AppText>
      : <BookeeShiftControls member={member} branchId={branch.id} status={query.data?.[0]?.status} canEnd />}
    <BookeeShiftHistory member={member} branchId={branch.id} branchName={title ?? branch.name} today={today} />
  </Card>;
}

function BookeeShiftHistory({ member, branchId, branchName, today = getLocalTodayIso() }: {
  member: StaffMember; branchId: string; branchName?: string; today?: string;
}) {
  const t = useT();
  const demo = useInteractiveMode((state) => state.demo);
  const userId = useInteractiveStore((state) => state.currentUser.id);
  const [open, setOpen] = useState(false);
  const from = shiftIsoDate(today, -29);
  const query = useQuery({
    queryKey: ['bookee-finance', 'shifts', userId, member.userId, branchId, from, today],
    enabled: !demo && open && Boolean(member.userId && branchId),
    queryFn: () => bookee<Shift[]>(`/salon/branches/${branchId}/barbers/${member.userId}/shifts?from=${from}&to=${today}`),
  });
  if (demo || !member.userId) return null;
  if (!open) return <Button label={t('shift.history')} variant="secondary" leftIcon="time-outline" onPress={() => setOpen(true)} />;
  return <Card style={{ gap: spacing.sm }}>
    <AppText variant="bodyBold">{t('shift.history')}{branchName && ' · ' + branchName}</AppText>
    {query.isError ? <Button variant="secondary" label={t('common.retry')} onPress={() => { void query.refetch(); }} />
      : query.data?.length ? query.data.map((shift) => <AppText key={shift.id} variant="bodySmall">
        {formatIsoDateReadable(shift.date)} · {t(labels[shift.status])}
        {shift.durationSeconds !== null && ' · ' + formatWorkDuration({ seconds: shift.durationSeconds, incomplete: false }, t, { showRecordedLabel: false })}
      </AppText>) : <AppText variant="caption">{t(query.isLoading ? 'app.loading' : 'shift.historyEmpty')}</AppText>}
    <Button label={t('common.close')} variant="secondary" onPress={() => setOpen(false)} />
  </Card>;
}
