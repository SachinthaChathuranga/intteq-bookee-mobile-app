import { payoutErrorKey, previewStaffPayment } from '../../features/salon/bookeeActions';
import { branchDate } from '../../features/salon/bookeeModels';
import { payrollModel, useBookeeExpenses, useBookeePayroll } from '../../features/salon/bookeeMoney';
import { useInteractiveMode } from '../../store/interactiveStore';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { useBonusSettingsStore } from '../../features/salon/bonusSettingsStore';
import { amountDue, canSettleStaffBalance, formatWorkDuration, getStaffAdvances, getStaffPayBalances, isPercentagePay,
  payWorkdayKey, planStaffPayments, roundMoney, summarizeStaffWorkdays, type StaffPayBalance } from '../../features/salon/payroll';
import { parseCashAmount } from '../../features/salon/pettyCash';
import { canPayStaffAtBranch, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { type BarberPayoutRecord, type StaffMember } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Avatar, BottomSheet, Button, Card, ConfirmationDialog, IconButton, Input, SegmentedControl, StatusDotLabel, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable, formatIsoDateShort, shiftIsoDate } from '../../utils/reportDates';

export function WorkspacePage({ title, onBack, children, action }: {
  title: string;
  onBack: () => void;
  children: ReactNode;
  action?: ReactNode;
}) {
  const t = useT();
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={onBack} style={styles.back}>
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>
        <AppText variant="heading3" style={styles.flex} numberOfLines={2}>{title}</AppText>
        {action}
      </View>
      {children}
    </SafeAreaView>
  );
}

export function StaffIdentity({ member, owner = false, former = false, roleLabel, paymentStatus }: {
  member: Pick<StaffMember, 'userId' | 'name' | 'phone' | 'avatarUrl'>;
  owner?: boolean;
  former?: boolean;
  roleLabel?: string;
  paymentStatus?: 'paid' | 'unpaid' | 'none';
}) {
  const t = useT();
  const photo = useInteractiveStore((s) => s.registeredUsers.find((user) => user.id === member.userId)?.avatarUrl);
  const name = former ? t('ui.team.formerMemberName', { name: member.name })
    : owner ? t('ui.payroll.ownerYou', { name: member.name }) : member.name;
  return (
    <View style={styles.identity}>
      <Avatar name={member.name} uri={member.avatarUrl ?? photo} size="sm" />
      <View style={styles.flex}>
        <AppText variant="bodyBold" numberOfLines={2}>{name}</AppText>
        {paymentStatus
          ? <StatusDotLabel size="xs" tone={paymentStatus === 'paid' ? 'success' : paymentStatus === 'unpaid' ? 'warning' : 'muted'}
              label={t(paymentStatus === 'paid' ? 'ui.payroll.salaryPaid'
                : paymentStatus === 'unpaid' ? 'ui.payroll.salaryUnpaid' : 'ui.payroll.noSalaryDue')} />
          : !former && <AppText variant="caption">{roleLabel ?? (member.phone || t('ui.payroll.noPhone'))}</AppText>}
      </View>
    </View>
  );
}

type Day = StaffPayBalance;
type Advance = ReturnType<typeof getStaffAdvances>[number];
type HistoryPeriod = 'ALL' | 'WEEK' | 'MONTH';

function usePaymentStaff(staffId?: string, branchId?: string) {
  const demo = useInteractiveMode((state) => state.demo);
  return useInteractiveStore((state) => {
    if (!staffId) return undefined;
    const member = state.staff.find((item) => item.id === staffId) ??
      (state.role === 'owner' ? state.formerStaff[staffId] : undefined);
    if (!member) return undefined;
    if (state.role === 'owner') return !member.ownerId || member.ownerId === state.currentUser.id ? member : undefined;
    const branch = state.branches.find((item) => item.id === branchId);
    if (!branch || !canPayStaffAtBranch(state.role, getStaffWorkspaceMember(state), state.currentUser.id, member, branch)) return undefined;
    if (!demo) return member;
    return member.assignedBranchId === branchId ||
      state.bookings.some((booking) => booking.branchId === branchId && booking.barberId === member.id) ||
      state.barberPayouts.some((payout) => payout.branchId === branchId && payout.barberId === member.id)
      ? member : undefined;
  });
}

function usePayroll(member: StaffMember | undefined, branchId?: string) {
  const bookings = useInteractiveStore((state) => state.bookings);
  const payouts = useInteractiveStore((state) => state.barberPayouts);
  const ownerId = useInteractiveStore((state) => state.role === 'owner' ? state.currentUser.id : member?.ownerId);
  const tiersByOwner = useBonusSettingsStore((state) => state.tiersByOwner);
  const workdays = useInteractiveStore((state) => state.staffWorkdays);
  const branches = useInteractiveStore((state) => state.branches);
  const demo = useInteractiveMode((state) => state.demo);
  const relatedBranchId = member?.assignedBranchId ??
    payouts.find((payout) => payout.barberId === member?.id)?.branchId ??
    bookings.find((booking) => booking.barberId === member?.id)?.branchId;
  const branch = branches.find((item) => item.id === (branchId ?? relatedBranchId));
  const today = demo ? getLocalTodayIso() : branchDate(new Date().toISOString(), branch?.timeZone);
  const payrollOwner = ownerId ?? branch?.ownerId;
  const tiers = (payrollOwner && tiersByOwner[payrollOwner]) || [];
  const history = useBookeePayroll(member?.id, today, branchId);
  const live = history.data && payrollModel(history.data);
  const advances = !demo ? (live?.advances ?? []) : member ? getStaffAdvances(member.id, payouts, today) : [];
  const balances = !demo ? (live?.days ?? []) : member ? getStaffPayBalances(summarizeStaffWorkdays(member, bookings, payouts, tiers, today, workdays), advances)
    .filter((day) => !branchId || (day.branchIds.length === 1 && day.branchIds[0] === branchId)) : [];
  const previousDays = balances.filter((day) => day.date < today).reverse();
  const branchNames = (ids: string[]) => ids.map((id) => live?.branchNames.get(id) ?? branches.find((branch) => branch.id === id)?.name).filter(Boolean).join(' · ');
  return { today, todayDays: balances.filter((day) => day.date === today), previousDays,
    advances: branchId ? advances.filter((advance) => advance.branchId === branchId) : advances,
    branchNames, balances, history };
}

function DayMetrics({ day, branchNames }: { day: Day; branchNames: string }) {
  const t = useT();
  const { colors } = useTheme();
  const metrics = [
    { label: t('ui.owner.incomeShort'), value: formatCurrency(day.income), tone: 'success' },
    { label: t('ui.owner.bookingsShort'), value: String(day.bookingCount), tone: 'default' },
    { label: t('ui.payroll.workDuration'), value: formatWorkDuration(day.workDuration, t, { showRecordedLabel: false }), tone: 'default' },
  ] as const;
  return (
    <>
      <View style={styles.row}>
        {metrics.map(({ label, value, tone }) => (
          <View key={label} style={[styles.flex, styles.metric, { backgroundColor: colors.surfaceMuted }]}>
            <AppText variant="caption" tone="secondary">{label}</AppText>
            <AppText variant="bodyBold" tone={tone}>{value}</AppText>
          </View>
        ))}
      </View>
      {!!branchNames && <AppText variant="caption">{branchNames}</AppText>}
      {day.pending > 0 && <StatusDotLabel tone="warning" label={t('ui.payroll.pendingCount', { count: day.pending })} />}
    </>
  );
}

function PayoutCorrection({ payout, allocated: allocatedProp }: { payout: BarberPayoutRecord; allocated?: boolean }) {
  const t = useT();
  const { showToast } = useToast();
  const demo = useInteractiveMode((state) => state.demo);
  const voidPayout = useInteractiveStore((state) => state.voidPayout);
  const owner = useInteractiveStore((state) => state.role === 'owner');
  const paidDate = payout.paidOn ?? payout.date;
  const demoClosed = useInteractiveStore((state) => Boolean(state.cashierVerifications[`${payout.branchId}:${paidDate}`]));
  const liveDrawer = useBookeeExpenses(payout.branchId, paidDate, !demo && owner && !payout.voidedBy);
  const closed = demo ? demoClosed : Boolean(liveDrawer.data?.closed);
  const demoAllocated = useInteractiveStore((state) => payout.type === 'ADVANCE' && state.barberPayouts.some((record) =>
    !record.voidedBy && record.advanceAllocations?.some((allocation) => allocation.advanceId === payout.id)));
  const allocated = allocatedProp ?? demoAllocated;
  if (payout.voidedBy) return <AppText variant="caption" tone="muted">{t('ui.audit.voided', { name: payout.voidedBy.name })}</AppText>;
  if (!owner || closed) return null;
  const label = t(payout.type === 'ADVANCE' ? 'ui.audit.voidAdvance' : 'ui.audit.voidPayout');
  return <IconButton icon="close-circle-outline" variant="subtle" accessibilityLabel={label} onPress={() => {
    if (allocated) {
      showToast({ title: t('ui.audit.advanceAllocated'), tone: 'warning' });
      return;
    }
    Alert.alert(label, t('ui.audit.voidConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: async () => {
        const saved = (await voidPayout(payout.id, payout.branchId));
        showToast({ title: t(saved ? 'ui.audit.entryVoided' : 'ui.audit.changeUnavailable'), tone: saved ? 'success' : 'warning' });
      } },
    ]);
  }} />;
}

function PayDay({ day, member, today, showRecordedRate, onPay }: {
  day: Day; member: StaffMember; today: string; showRecordedRate?: boolean; onPay?: (days: Day[]) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const demo = useInteractiveMode((state) => state.demo);
  const targetBranchId = day.branchIds[0] ?? '';
  const demoClosed = useInteractiveStore((state) => Boolean(state.cashierVerifications[`${targetBranchId}:${today}`]));
  const liveDrawer = useBookeeExpenses(targetBranchId, today, !demo && Boolean(onPay && targetBranchId));
  const closed = demo ? demoClosed : Boolean(liveDrawer.data?.closed);
  const recordedRateDiffers = day.rule.type !== member.commissionType || day.rule.value !== member.commissionValue;
  return (
    <View style={[styles.stack, styles.payDetail, { borderColor: colors.border }]}>
      <View style={styles.row}>
        <AppText variant="bodyBold" style={styles.flex}>{t('ui.payroll.salary')}</AppText>
        <AppText variant="bodyBold">{formatCurrency(day.base)}</AppText>
      </View>
      {day.bonusRate > 0 && <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>{t('ui.payroll.bonusWithRate', { rate: day.bonusRate })}</AppText>
        <AppText variant="bodyBold">{formatCurrency(day.bonus)}</AppText>
      </View>}
      {day.alreadyPaid > 0 && <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>{t('ui.payroll.alreadyPaid')}</AppText>
        <AppText variant="bodyBold">{formatCurrency(day.alreadyPaid)}</AppText>
      </View>}
      {day.paymentRecords.filter((payment) => payment.amount > 0 || payment.paidBy).map((payment) => (
        <View key={payment.id} style={styles.row}>
          <AppText variant="caption" tone="muted" style={styles.flex}>{payment.paidBy
            ? t('ui.payroll.paidBy', { name: payment.paidBy.name })
            : t('ui.payroll.payerUnknown')}</AppText>
          {payment.amount > 0 && <AppText variant="caption">{formatCurrency(payment.amount)}</AppText>}
          <PayoutCorrection payout={payment} />
        </View>
      ))}
      {day.earlierAdvance > 0 && <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>{t('ui.payroll.earlierAdvance')}</AppText>
        <AppText variant="bodyBold">{formatCurrency(day.earlierAdvance)}</AppText>
      </View>}
      {day.carriedAdvance > 0 && <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>{t('ui.payroll.advanceCarry')}</AppText>
        <AppText variant="bodyBold" tone="warning">{formatCurrency(-day.carriedAdvance)}</AppText>
      </View>}
      <View style={[styles.row, styles.balance, { backgroundColor: colors.surfaceMuted }]}>
        <AppText variant="bodyBold" style={styles.flex}>{t('ui.owner.remainingPayment')}</AppText>
        <AppText variant="bodyBold" tone={day.cashDue > 0 ? 'warning' : 'default'}>{formatCurrency(day.cashDue)}</AppText>
      </View>
      {day.paidOff && <StatusDotLabel tone="success" label={t('ui.payroll.salaryPaid')} />}
      {showRecordedRate && recordedRateDiffers && <AppText variant="caption">{t('ui.payroll.recordedRate', {
        rate: isPercentagePay(day.rule.type) ? `${day.rule.value}%` : formatCurrency(day.rule.value),
      })}</AppText>}
      {onPay && day.pending > 0 && <AppText variant="caption">{t('ui.payroll.payAfterBookings')}</AppText>}
      {onPay && day.pending === 0 && !day.paidOff && amountDue(day) === 0 &&
        <AppText variant="caption">{t('ui.payroll.noSalaryDue')}</AppText>}
      {onPay && canSettleStaffBalance(day) &&
        <Button label={day.cashDue > 0 ? t('ui.owner.markPaid', { amount: formatCurrency(day.cashDue) }) : t('ui.payroll.finishPayment')}
          leftIcon="checkmark-circle-outline" disabled={closed} onPress={() => onPay([day])} />}
      {onPay && closed && canSettleStaffBalance(day) && <AppText variant="caption">{t('ui.audit.drawerClosed')}</AppText>}
    </View>
  );
}

function usePayConfirmation(member: StaffMember | undefined, balances: Day[], branchId?: string) {
  const t = useT();
  const { showToast } = useToast();
  const settle = useInteractiveStore((state) => state.settleStaffDays);
  const demo = useInteractiveMode((state) => state.demo);
  const [selection, setSelection] = useState<null | { dates: string[]; amount: number; credit: number; quoted: { key: string; cashDue: number }[] }>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const confirm = async (days: Day[]) => {
    if (!member || busy.current || selection) return;
    const dates = days.map(payWorkdayKey);
    const plan = planStaffPayments(balances, dates).sort((a, b) => a.date.localeCompare(b.date));
    if (!plan.length) return;
    const verifications = useInteractiveStore.getState().cashierVerifications;
    const today = getLocalTodayIso();
    if (plan.some((day) => verifications[`${day.branchIds[0]}:${today}`])) {
      showToast({ title: t('ui.audit.drawerClosed'), tone: 'warning' });
      return;
    }
    const target = plan[0]?.branchIds[0];
    busy.current = true;
    setSaving(true);
    try {
      if (!demo && target && plan.every((day) => day.branchIds[0] === target)) {
        const quote = await previewStaffPayment(member.id, target, plan.map((day) => day.date));
        if (!quote.days.length) {
          showToast({ title: t('ui.payroll.noSalaryDue'), tone: 'info' });
          return;
        }
        const quoted = quote.days.map((day) => ({ key: payWorkdayKey({ date: day.date, branchIds: [target] }), cashDue: day.cashLkr }));
        setSelection({ dates: quoted.map(({ key }) => key), quoted,
          amount: roundMoney(quote.days.reduce((sum, day) => sum + day.cashLkr, 0)),
          credit: roundMoney(quote.days.reduce((sum, day) => sum + day.advanceLkr, 0)) });
      } else {
        const amount = roundMoney(plan.reduce((sum, day) => sum + day.cashDue, 0));
        const credit = roundMoney(plan.reduce((sum, day) => sum + day.advanceCredit, 0));
        setSelection({ dates: plan.map(payWorkdayKey), amount, credit,
          quoted: plan.map((day) => ({ key: payWorkdayKey(day), cashDue: day.cashDue })) });
      }
    } catch (error) {
      showToast({ title: t(payoutErrorKey(error)), tone: 'warning' });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const cancel = () => { if (!busy.current) setSelection(null); };
  const save = async () => {
    if (!member || !selection || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const result = await settle(member.id, selection.dates, selection.amount, branchId, selection.quoted);
      showToast({
        title: result === null ? t('ui.payroll.paymentUnavailable')
          : result > 0 ? t('ui.owner.payoutRecorded', { amount: formatCurrency(result) }) : t('ui.payroll.salaryPaid'),
        tone: result === null ? 'warning' : 'success',
      });
    } catch (error) {
      showToast({ title: t(payoutErrorKey(error)), tone: 'warning' });
    } finally {
      busy.current = false;
      setSaving(false);
      setSelection(null);
    }
  };
  const description = selection ? [
    t('ui.payroll.paymentSummary', { count: selection.dates.length, amount: formatCurrency(selection.amount) }),
    selection.credit > 0 ? t('ui.payroll.advanceWillDeduct', { amount: formatCurrency(selection.credit) }) : '',
  ].filter(Boolean).join('\n') : undefined;
  return {
    confirm,
    cancel,
    save,
    saving,
    description,
    dialog: <ConfirmationDialog visible={selection !== null}
      title={t('ui.payroll.confirmPayment')} cancelLabel={t('common.cancel')} confirmLabel={t('common.confirm')}
      description={description} loading={saving} onCancel={cancel} onConfirm={save} />,
  };
}

function PayOutstanding({ days, onPay }: { days: Day[]; onPay: (days: Day[]) => void }) {
  const t = useT();
  const eligible = days.filter(canSettleStaffBalance);
  if (!eligible.length) return null;
  const outstanding = roundMoney(eligible.reduce((sum, day) => sum + day.cashDue, 0));
  return (
    <Card style={styles.stack}>
      <View style={styles.row}>
        <AppText variant="bodyBold" style={styles.flex}>{t('ui.payroll.pastBalance')}</AppText>
        <AppText variant="bodyBold" tone="warning">{formatCurrency(outstanding)}</AppText>
      </View>
      <Button label={t(outstanding > 0 ? 'ui.payroll.payAll' : 'ui.payroll.settleCoveredDays')}
        leftIcon="wallet-outline" onPress={() => onPay(eligible)} />
    </Card>
  );
}

function AdvanceSheet({ member, canPay, advances, branchId, today, visible, onClose }: {
  member: StaffMember;
  canPay: boolean;
  advances: Advance[];
  branchId?: string;
  today: string;
  visible: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { showToast } = useToast();
  const demo = useInteractiveMode((state) => state.demo);
  const record = useInteractiveStore((state) => state.recordStaffAdvance);
  const targetBranch = branchId ?? member.assignedBranchId ?? '';
  const demoClosed = useInteractiveStore((state) => Boolean(state.cashierVerifications[`${targetBranch}:${today}`]));
  const liveDrawer = useBookeeExpenses(targetBranch, today, !demo && visible && canPay && Boolean(targetBranch));
  const closed = demo ? demoClosed : Boolean(liveDrawer.data?.closed);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const amount = parseCashAmount(draft);
  const valid = amount !== null && amount > 0;
  const balance = roundMoney(advances.reduce((total, advance) => total + advance.remaining, 0));
  return (
    <BottomSheet visible={visible} onClose={() => { if (!saving) { setDraft(''); onClose(); } }} title={t('ui.payroll.advances')}
      footer={canPay && !closed ? <Button disabled={!valid || saving} loading={saving} label={t('ui.payroll.recordAdvance')} onPress={async () => {
        if (!valid || saving) return;
        setSaving(true);
        try {
          if (!(await record(member.id, amount, branchId))) {
            showToast({ title: t('ui.payroll.advanceUnavailable'), tone: 'warning' });
            return;
          }
          setDraft('');
          showToast({ title: t('ui.payroll.advanceSaved'), tone: 'success' });
        } finally {
          setSaving(false);
        }
      }} /> : undefined}>
      <View style={styles.row}>
        <AppText variant="bodyBold" style={styles.flex}>{t('ui.payroll.advanceBalance')}</AppText>
        <AppText variant="bodyBold" tone={balance > 0 ? 'warning' : 'default'}>{formatCurrency(balance)}</AppText>
      </View>
      {canPay && closed && <AppText variant="caption">{t('ui.audit.drawerClosed')}</AppText>}
      {canPay && !closed && <Input label={t('ui.expenses.amount')} accessibilityLabel={t('ui.expenses.amount')}
        value={draft} onChangeText={setDraft} keyboardType="decimal-pad" helperText={t('ui.payroll.advanceHint')}
        error={draft && !valid ? t('ui.expenses.invalidAmount') : undefined} />}
      {[...advances].reverse().map((advance) => <Card key={advance.id} padding="sm" style={styles.stack}>
        <View style={styles.row}>
          <AppText variant="caption" style={styles.flex}>{formatIsoDateReadable(advance.date)}</AppText>
          <AppText variant="bodyBold">{formatCurrency(advance.amount)}</AppText>
          <PayoutCorrection payout={advance} allocated={advance.deductions.length > 0} />
        </View>
        <AppText variant="caption" tone="muted">{advance.paidBy
          ? t('ui.payroll.paidBy', { name: advance.paidBy.name })
          : t('ui.payroll.payerUnknown')}</AppText>
        {advance.deductions.map((deduction, index) => <View key={`${deduction.date}:${index}`} style={styles.row}>
          <AppText variant="caption" style={styles.flex}>{t('ui.payroll.advanceTakenOn', { date: formatIsoDateReadable(deduction.date) })}</AppText>
          <AppText variant="caption">{formatCurrency(deduction.amount)}</AppText>
        </View>)}
        {!advance.voidedBy && <AppText variant="caption" tone={advance.remaining > 0 ? 'warning' : 'success'}>
          {advance.remaining > 0 ? t('ui.payroll.advanceRemaining', { amount: formatCurrency(advance.remaining) }) : t('ui.payroll.advanceCleared')}
        </AppText>}
      </Card>)}
      {!advances.length && <AppText variant="caption">{t('ui.payroll.noAdvances')}</AppText>}
    </BottomSheet>
  );
}

export function OwnerBarberHistoryScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'StaffHistory'>) {
  const { staffId, branchId } = route.params;
  const member = usePaymentStaff(staffId, branchId);
  const former = useInteractiveStore((state) => Boolean(state.formerStaff[staffId]));
  return <StaffPayHome member={member} former={former} branchId={branchId} onBack={navigation.goBack} canPay
    openHistory={() => navigation.push('PastStaffPay', { staffId, branchId })} />;
}

export function StaffEarningsScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'MyEarnings'>) {
  const member = useInteractiveStore(getStaffWorkspaceMember);
  return <StaffPayHome member={member} onBack={navigation.goBack}
    openHistory={() => navigation.push('PastStaffPay', {})} />;
}

function StaffPayHome({ member, onBack, canPay = false, former = false, branchId, openHistory }: {
  member?: StaffMember;
  onBack: () => void;
  canPay?: boolean;
  former?: boolean;
  branchId?: string;
  openHistory: () => void;
}) {
  const t = useT();
  const isFocused = useIsFocused();
  const [advancesOpen, setAdvancesOpen] = useState(false);
  const { today, todayDays, previousDays, advances, branchNames, balances, history } = usePayroll(member, branchId);
  const { confirm, dialog } = usePayConfirmation(member, balances, branchId);
  const currentBranch = branchId ?? member?.assignedBranchId;
  const assignedHere = Boolean(currentBranch && (member?.assignedBranchId === currentBranch ||
    member?.managedBranchIds?.includes(currentBranch)));
  return (
    <WorkspacePage title={t(canPay ? 'ui.owner.barberHistory' : 'ui.payroll.myEarnings')} onBack={onBack}>
      {member && <>
        <ScrollView contentContainerStyle={styles.content}>
          <Card><StaffIdentity member={member} former={former} /></Card>
          {history.isLoading && <AppText>{t('app.loading')}</AppText>}
          {history.isError && <Button variant="secondary" label={t('common.retry')} onPress={() => { void history.refetch(); }} />}
          {todayDays.map((day) => <Card key={payWorkdayKey(day)} style={styles.stack}>
            <AppText variant="heading3">{t('ui.owner.todayEarnings')}</AppText>
            <DayMetrics day={day} branchNames={branchNames(day.branchIds)} />
            <PayDay day={day} member={member} today={today} onPay={canPay ? confirm : undefined} />
          </Card>)}
          {canPay && <PayOutstanding days={previousDays} onPay={confirm} />}
          <Button label={t('ui.payroll.pastWork')} variant="secondary" leftIcon="calendar-outline"
            rightIcon="chevron-forward" onPress={openHistory} />
          <Button label={t('ui.payroll.advances')} variant="secondary" leftIcon="cash-outline"
            rightIcon="chevron-forward" onPress={() => setAdvancesOpen(true)} />
        </ScrollView>
        <AdvanceSheet member={member} canPay={canPay && !former && assignedHere} advances={advances} branchId={branchId}
          today={today} visible={isFocused && advancesOpen} onClose={() => setAdvancesOpen(false)} />
      </>}
      {dialog}
    </WorkspacePage>
  );
}

function getPeriodRange(today: string, period: Exclude<HistoryPeriod, 'ALL'>, offset: number) {
  const date = new Date(today);
  if (period === 'WEEK') {
    const start = shiftIsoDate(today, -((date.getUTCDay() + 6) % 7) - offset * 7);
    return { start, end: shiftIsoDate(start, 6) };
  }
  const month = date.getUTCMonth() - offset;
  const year = date.getUTCFullYear();
  return {
    start: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10),
  };
}

export function PastStaffPayScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'PastStaffPay'>) {
  const t = useT();
  const { colors } = useTheme();
  const isFocused = useIsFocused();
  const { staffId, branchId } = route.params;
  const paymentMember = usePaymentStaff(staffId, branchId);
  const former = useInteractiveStore((state) => !!staffId && Boolean(state.formerStaff[staffId]));
  const staff = useInteractiveStore(getStaffWorkspaceMember);
  const member = staffId ? paymentMember : staff;
  const canPay = !!paymentMember;
  const { previousDays, balances, today, branchNames, history } = usePayroll(member, branchId);
  const payment = usePayConfirmation(member, balances, branchId);
  const [period, setPeriod] = useState<HistoryPeriod>('ALL');
  const [offset, setOffset] = useState(0);
  const [layout, setLayout] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [selected, setSelected] = useState<string | null>(null);
  const day = previousDays.find((item) => payWorkdayKey(item) === selected);
  const range = period === 'ALL' ? null : getPeriodRange(today, period, offset);
  const days = range ? previousDays.filter((item) => item.date >= range.start && item.date <= range.end) : previousDays;
  const openDay = (item: Day) => setSelected(payWorkdayKey(item));
  return (
    <WorkspacePage title={t('ui.payroll.pastWork')} onBack={navigation.goBack} action={member && (
      <View style={[styles.layoutSwitch, { backgroundColor: colors.surfaceMuted }]}>
        {(['CARDS', 'TABLE'] as const).map((option) => {
          const active = layout === option;
          return <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: active }}
            accessibilityLabel={t(option === 'CARDS' ? 'ui.payroll.cards' : 'ui.payroll.table')}
            onPress={() => setLayout(option)} style={[styles.layoutOption, active && { backgroundColor: colors.primaryLight }]}>
            <Ionicons name={option === 'CARDS' ? 'grid-outline' : 'list-outline'} size={19}
              color={active ? colors.primary : colors.textSecondary} />
          </Pressable>;
        })}
      </View>
    )}>
      {member && <ScrollView contentContainerStyle={styles.content}>
        {former && <Card><StaffIdentity member={member} former /></Card>}
        <SegmentedControl options={[
          { key: 'ALL', label: t('ui.payroll.allDates') },
          { key: 'WEEK', label: t('ui.payroll.weekly') },
          { key: 'MONTH', label: t('ui.payroll.monthly') },
        ]} value={period} onChange={(value) => { setPeriod(value); setOffset(0); }} />
        {range && <View style={styles.row}>
          <Pressable style={styles.back} accessibilityRole="button" accessibilityLabel={t('ui.payroll.previousPeriod')}
            disabled={!previousDays.some((item) => item.date < range.start)} onPress={() => setOffset(offset + 1)}>
            <Ionicons name="chevron-back" size={21} color={previousDays.some((item) => item.date < range.start) ? colors.text : colors.textMuted} />
          </Pressable>
          <AppText variant="bodyBold" style={styles.center}>{formatIsoDateShort(range.start)} – {formatIsoDateReadable(range.end)}</AppText>
          <Pressable style={styles.back} accessibilityRole="button" accessibilityLabel={t('ui.payroll.nextPeriod')}
            disabled={offset === 0} onPress={() => setOffset(offset - 1)}>
            <Ionicons name="chevron-forward" size={21} color={offset === 0 ? colors.textMuted : colors.text} />
          </Pressable>
        </View>}
        {canPay && <PayOutstanding days={days} onPay={payment.confirm} />}
        {history.isLoading ? <AppText>{t('app.loading')}</AppText> :
          history.isError ? <Button variant="secondary" label={t('common.retry')} onPress={() => { void history.refetch(); }} /> :
          !days.length ? <Card><AppText variant="caption">{t('ui.owner.noWorkHistory')}</AppText></Card> :
          layout === 'CARDS' ? days.map((item) => (
            <Card key={payWorkdayKey(item)} style={styles.stack} onPress={() => openDay(item)}>
              <View style={styles.row}>
                <AppText variant="bodyBold" style={styles.flex}>{formatIsoDateReadable(item.date)}</AppText>
                {item.paidOff && <StatusDotLabel tone="success" label={t('ui.payroll.salaryPaid')} />}
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.row}>
                <AppText variant="bodyBold" tone="success">{formatCurrency(item.income)}</AppText>
                <AppText variant="caption">{t('ui.owner.bookingsValue', { count: item.bookingCount })}</AppText>
              </View>
              {!!branchNames(item.branchIds) && <AppText variant="caption">{branchNames(item.branchIds)}</AppText>}
              {item.cashDue > 0 && <AppText variant="caption" tone="warning">
                {t('ui.payroll.balanceAmount', { amount: formatCurrency(item.cashDue) })}
              </AppText>}
              {item.earlierAdvance > 0 && <AppText variant="caption">
                {t('ui.payroll.earlierAdvanceAmount', { amount: formatCurrency(item.earlierAdvance) })}
              </AppText>}
              {item.carriedAdvance > 0 && <AppText variant="caption" tone="warning">
                {t('ui.payroll.advanceCarryAmount', { amount: formatCurrency(-item.carriedAdvance) })}
              </AppText>}
            </Card>
          )) : <Card padding="sm">
            <View style={styles.tableRow}>
              <AppText variant="label" style={styles.flex}>{t('ui.payroll.date')}</AppText>
              <AppText variant="label" style={styles.tableValue}>{t('ui.owner.bookingsShort')}</AppText>
              <AppText variant="label" style={styles.tableValue}>{t('ui.expenses.amount')}</AppText>
            </View>
            {days.map((item) => {
              const balance = item.cashDue || -item.carriedAdvance;
              const amount = balance || roundMoney(item.base + item.bonus);
              return <Pressable key={payWorkdayKey(item)} accessibilityRole="button" onPress={() => openDay(item)}
                accessibilityHint={balance > 0 ? t('ui.payroll.salaryUnpaid') : item.paidOff ? t('ui.payroll.salaryPaid') : undefined}
                style={[styles.tableRow, {
                  borderTopWidth: 1, borderTopColor: colors.divider,
                  backgroundColor: balance > 0 ? colors.warningLight : colors.transparent,
                }]}>
                <View style={styles.flex}>
                  <AppText variant="caption">{formatIsoDateReadable(item.date)}</AppText>
                  {!branchId && days.some((other) => other !== item && other.date === item.date) &&
                    <AppText variant="caption" tone="muted">{branchNames(item.branchIds)}</AppText>}
                </View>
                <AppText variant="caption" style={styles.tableValue}>{item.bookingCount}</AppText>
                <AppText variant="caption" style={styles.tableValue}
                  tone={balance < 0 ? 'danger' : balance > 0 ? 'warning' : 'default'}>
                  {formatCurrency(amount)}
                </AppText>
              </Pressable>;
            })}
          </Card>}
      </ScrollView>}
      <BottomSheet visible={isFocused && !!day} onClose={() => { if (!payment.saving) { payment.cancel(); setSelected(null); } }}
        title={t(payment.description ? 'ui.payroll.confirmPayment' : 'ui.payroll.workday')}
        subtitle={day ? formatIsoDateReadable(day.date) : undefined}
        footer={payment.description ? <Button label={t('common.confirm')} loading={payment.saving} onPress={payment.save} /> : undefined}>
        {day && member && (payment.description ? <>
          <AppText variant="body">{payment.description}</AppText>
          <Button variant="secondary" label={t('common.cancel')} disabled={payment.saving} onPress={payment.cancel} />
        </> : <>
          <DayMetrics day={day} branchNames={branchNames(day.branchIds)} />
          <PayDay day={day} member={member} today={today} showRecordedRate onPay={canPay ? payment.confirm : undefined} />
        </>)}
      </BottomSheet>
      {day ? null : payment.dialog}
    </WorkspacePage>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  header: { minHeight: 60, borderBottomWidth: 1, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  stack: { gap: spacing.sm },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  metric: { padding: spacing.sm, borderRadius: radius.md, gap: spacing.xs },
  payDetail: { paddingTop: spacing.md, borderTopWidth: 1 },
  balance: { borderRadius: radius.md, padding: spacing.md },
  center: { textAlign: 'center', flex: 1 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing.sm, paddingVertical: spacing.sm },
  tableValue: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  layoutSwitch: { flexDirection: 'row', borderRadius: radius.md, padding: 2 },
  layoutOption: { width: 38, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
});
