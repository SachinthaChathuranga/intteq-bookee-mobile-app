import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { AppText } from '../../components/AppText';
import { performShift } from '../../features/salon/bookeeActions';
import { currentShift } from '../../features/salon/bookeeWorkspace';
import { formatWorkDuration } from '../../features/salon/payroll';
import { useT } from '../../i18n';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import type { StaffMember } from '../../store/mockAppStore';
import { Button, Card, StatusDotLabel, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatIsoDateReadable, shiftIsoDate } from '../../utils/reportDates';

const labels = { ACTIVE: 'shift.active', PAUSED: 'shift.paused', ENDED: 'shift.ended' } as const;
type Shift = { id: string; date: string; status: keyof typeof labels; startedAt: string; endedAt: string | null; durationSeconds: number | null };

export function BookeeShiftControls({ member, branchId }: { member: StaffMember; branchId: string }) {
  const demo = useInteractiveMode((state) => state.demo);
  const status = useInteractiveStore(() => currentShift(branchId, member.id)?.status ?? 'ENDED');
  const t = useT();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  if (demo) return null;

  const change = async (action: 'start' | 'pause' | 'resume' | 'end') => {
    if (busy) return;
    setBusy(true);
    try {
      if (!await performShift(branchId, member.id, action)) {
        showToast({ title: t(action === 'end' ? 'shift.mustResolveQueue' : 'ui.action.saveFailed'), tone: 'warning' });
      }
    } finally {
      setBusy(false);
    }
  };
  const action = status === 'ENDED' ? 'start' : status === 'ACTIVE' ? 'pause' : 'resume';
  return <Card style={{ gap: spacing.sm }}>
    <StatusDotLabel label={t(labels[status])} tone={status === 'ACTIVE' ? 'success' : 'muted'} />
    <Button label={t(`shift.${action}`)} loading={busy} onPress={() => change(action)} />
    {status !== 'ENDED' && <Button label={t('shift.end')} variant="secondary" disabled={busy} onPress={() => change('end')} />}
    <BookeeShiftHistory member={member} branchId={branchId} />
  </Card>;
}

export function BookeeShiftHistory({ member, branchId, branchName }: { member: StaffMember; branchId: string; branchName?: string }) {
  const t = useT();
  const demo = useInteractiveMode((state) => state.demo);
  const userId = useInteractiveStore((state) => state.currentUser.id);
  const [open, setOpen] = useState(false);
  const today = getLocalTodayIso();
  const from = shiftIsoDate(today, -29);
  const query = useQuery({
    queryKey: ['bookee-finance', 'shifts', userId, member.userId, branchId, today],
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
