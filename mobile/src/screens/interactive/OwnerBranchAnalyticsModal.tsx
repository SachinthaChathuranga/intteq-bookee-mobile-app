import { payrollModel, rememberFormerStaff, reportBookings, useBookeeExpenses, useBookeePayroll, useBookeeReports, useBookeeSummary } from '../../features/salon/bookeeMoney';
import { loadBranch, loadFloor } from '../../features/salon/bookeeWorkspace';
import { useInteractiveMode } from '../../store/interactiveStore';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMinuteClock } from '../../hooks/useMinuteClock';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { type DateFilterKey, type StaffMember } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Button, Card, Input, StatusDotLabel, haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { getDateFilterMeta, isIsoDate } from '../../utils/reportDates';
import { StaffIdentity, WorkspacePage } from './OwnerBarberDetailModal';
import { OnlineBookingsButton } from './OwnerDashboardCards';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { roundMoney, summarizeStaffWorkdays } from '../../features/salon/payroll';
import { getBranchReportBookings } from '../../features/salon/branchReports';
import { useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { canTakeBookings, countBranchBookingsBlockingClose, getManagedBranchIds, isAssignedBranchBarber, isOwnedBranch } from '../../features/salon/staffScheduling';
import { summarizePettyCash } from '../../features/salon/pettyCash';
import { branchOpenNow } from '../../utils/branchHours';

export function OwnerBranchAnalyticsScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'BranchAnalytics'>) {
  const { branchId } = route.params;
  const isFocused = useIsFocused();
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const branch = useInteractiveStore((s) => s.role === 'owner'
    ? s.branches.find((item) => item.id === branchId && isOwnedBranch(item, s.currentUser.id))
    : undefined);
  const staff = useInteractiveStore((s) => s.staff);
  const formerStaff = useInteractiveStore((s) => s.formerStaff);
  const bookings = useInteractiveStore((s) => s.bookings);
  const payouts = useInteractiveStore((s) => s.barberPayouts);
  const workdays = useInteractiveStore((s) => s.staffWorkdays);
  const [dateKey, setDateKey] = useState<DateFilterKey>('TODAY');
  const [customDate, setCustomDate] = useState(getLocalTodayIso());
  const [customEndDate, setCustomEndDate] = useState('');
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [closeAttempted, setCloseAttempted] = useState(false);
  const now = useMinuteClock();
  const toggleBarber = useInteractiveStore((s) => s.toggleBranchBarber);
  const setBranchOpenStatus = useInteractiveStore((s) => s.setBranchOpenStatus);
  const expenses = useInteractiveStore((s) => s.dailyExpenses);
  const openings = useInteractiveStore((s) => s.openingPettyCash);
  const adjustments = useInteractiveStore((s) => s.closingPettyCashAdjustments);
  const ownerId = useInteractiveStore((s) => s.currentUser.id);
  const tiers = useOwnerBonusTiers(ownerId);
  const today = getLocalTodayIso(now);
  const meta = getDateFilterMeta(dateKey, t);
  const { startIso, endIso } = meta;
  const demo = useInteractiveMode((state) => state.demo);
  const summary = useBookeeSummary(branchId, startIso, endIso, Boolean(branch) && endIso <= today);
  const report = useBookeeReports(startIso, endIso, branchId, Boolean(branch) && startIso <= today);
  useEffect(() => {
    if (report.data) rememberFormerStaff(report.data, ownerId);
  }, [ownerId, report.data]);
  const staffExpenses = useBookeeExpenses(branchId, startIso, Boolean(branch) && startIso === endIso && endIso <= today);
  useEffect(() => {
    if (!demo && isFocused && branchId) {
      void loadBranch(branchId, 'owner').catch(() => {});
      void loadFloor(branchId).catch(() => {});
    }
  }, [demo, isFocused, branchId]);
  const demoDrawerClosed = useInteractiveStore((s) => Boolean(s.cashierVerifications[`${branchId}:${endIso}`]));
  const drawerClosed = staffExpenses.data?.closed ?? demoDrawerClosed;
  const yesterday = getDateFilterMeta('YESTERDAY', t).startIso;
  const isSingleDay = meta.startIso === meta.endIso;
  const isToday = isSingleDay && startIso === today && !branch?.archived;
  const showDailyExpenses = isSingleDay && meta.startIso <= today;
  const branchBookings = useMemo(() => getBranchReportBookings(bookings, { branchId, startIso, endIso }),
    [bookings, branchId, startIso, endIso]);
  const completed = branchBookings.filter((booking) => booking.status === 'COMPLETED');
  const income = summary.data?.incomeLkr ?? completed.reduce((sum, booking) => sum + booking.amount, 0);
  const workStaffIds = new Set([
    ...completed.map((booking) => booking.barberId),
    ...(report.data ? reportBookings(report.data).map((booking) => booking.barberId) : []),
    ...(report.data?.attendance ?? []).map(({ staffId }) => staffId),
    ...Object.values(workdays).filter((day) => day.branchId === branchId && day.attended &&
      day.date >= startIso && day.date <= endIso).map((day) => day.staffId),
  ]);
  const assignedBarbers = staff.filter((member) => member.ownerId === ownerId && member.inviteStatus !== 'PENDING' &&
    isAssignedBranchBarber(member, branchId));
  const barbers = isToday ? assignedBarbers : [
    ...staff.filter((member) => member.ownerId === ownerId && workStaffIds.has(member.id)),
    ...Object.values(formerStaff).filter((member) => member.ownerId === ownerId && workStaffIds.has(member.id)),
  ];
  const expenseTotal = staffExpenses.data?.totalLkr ?? expenses.filter((item) => !item.voidedBy && item.branchId === branchId && item.date >= meta.startIso && item.date <= meta.endIso)
    .reduce((sum, item) => sum + item.amount, 0);
  const cash = useMemo(() => summarizePettyCash(branchId, endIso, bookings, expenses, openings, adjustments, payouts),
    [branchId, endIso, bookings, expenses, openings, adjustments, payouts]);
  const closing = summary.data?.cashInDrawerLkr ?? cash.closing;
  const bookingCount = report.data?.daily.reduce((total, row) => total + row.bookingCount, 0) ?? branchBookings.length;
  if (!branch) return <WorkspacePage title={t('ui.owner.salonBranches')} onBack={navigation.goBack}>{null}</WorkspacePage>;
  const open = branchOpenNow(branch, now);
  const pendingCloseCount = closeAttempted && isToday && open ? countBranchBookingsBlockingClose(bookings, branchId, today) : 0;
  const openDateSheet = () => setDateSheetOpen(true);

  const toggleBranch = async () => {
    if (startIso !== getLocalTodayIso()) return;
    const currentBranch = useInteractiveStore.getState().branches.find((item) => item.id === branchId);
    if (!currentBranch) return;
    const wasOpen = branchOpenNow(currentBranch);
    const result = (await setBranchOpenStatus(branchId, !wasOpen));
    setCloseAttempted(!result.ok && result.pendingCount > 0);
    if (result.ok) showToast({ title: t(wasOpen ? 'ui.owner.manuallyClosed' : 'ui.owner.manuallyOpened'), tone: 'success' });
  };

  const applyCustomDate = () => {
    const start = customDate.trim();
    const end = customEndDate.trim();
    if (!isIsoDate(start) || (end && !isIsoDate(end))) {
      showToast({ title: t('ui.owner.invalidDate'), tone: 'warning' });
      return;
    }
    setDateKey(end && end !== start ? `RANGE:${start}:${end}` : start);
    setDateSheetOpen(false);
  };

  return (
    <WorkspacePage title={branch.name} onBack={navigation.goBack} action={
      <Pressable accessibilityRole="button" accessibilityLabel={t('ui.owner.selectDateTitle')} onPress={openDateSheet}
        style={[styles.datePicker, { backgroundColor: colors.primaryLight }]}>
        <Ionicons name="calendar-outline" size={19} color={colors.primary} />
      </Pressable>
    }>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Card variant="ink" style={styles.summary}>
            <View style={styles.headingRow}>
              <AppText variant="caption" style={[styles.flex, { color: colors.onInkMuted }]}>{t('ui.owner.branchIncome')}</AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('ui.owner.selectDateTitle')}
                accessibilityValue={{ text: meta.rangeLabel }}
                hitSlop={6}
                onPress={openDateSheet}
                style={({ pressed }) => [
                  styles.period,
                  { backgroundColor: pressed ? colors.inkRaised : colors.inkSubtle, borderColor: colors.highlightBorder },
                ]}
              >
                <Ionicons name="calendar-outline" size={14} color={colors.onInkMuted} accessible={false} />
                <AppText variant="caption" style={[styles.periodLabel, { color: colors.onInk }]}>{meta.rangeLabel}</AppText>
                <Ionicons name="chevron-down" size={13} color={colors.onInkMuted} accessible={false} />
              </Pressable>
            </View>
            <AppText variant="heading1" style={{ color: colors.onInk, fontVariant: ['tabular-nums'], fontSize: 28 }}>{formatCurrency(income)}</AppText>
            <View style={[styles.metrics, { borderTopColor: colors.inkBorder }]}>
              <Metric label={t('ui.owner.totalBookings')} value={String(bookingCount)} onDark />
              <Metric label={t('ui.owner.completedServices')} value={String(summary.data?.completedCount ?? completed.length)} onDark />
              <Metric label={t('ui.owner.activeBarbers')} value={String(barbers.length)} onDark />
            </View>
          </Card>
          <Card padding="none" style={styles.cashCard}>
            <View style={styles.cashHeading}>
              <View style={[styles.cashIcon, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="wallet-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <AppText variant="caption" tone="secondary">{t('ui.expenses.cashInDrawer')}</AppText>
                <AppText variant="heading2" tone={closing < 0 ? 'danger' : 'default'}>{formatCurrency(closing)}</AppText>
              </View>
            </View>
            <Pressable accessibilityRole="button" onPress={() => navigation.push('BranchSummary', { branchId, startIso, endIso })}
              style={({ pressed }) => [styles.summaryLink, {
                borderColor: colors.divider,
                backgroundColor: pressed ? colors.primaryLight : colors.surfaceMuted,
              }]}>
              <AppText variant="bodyBold" tone="primary" style={styles.flex}>{t('ui.owner.viewBranchSummary')}</AppText>
              <Ionicons name="arrow-forward" size={18} color={colors.primary} />
            </Pressable>
          </Card>
          {showDailyExpenses && (
            <Card onPress={() => navigation.push('Expenses', { branchId, date: meta.startIso })} padding="md" style={styles.action}>
              <View style={[styles.expenseIcon, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="receipt-outline" size={18} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyBold">{t('ui.expenses.title')}</AppText>
                <AppText variant="caption">{t(meta.startIso < yesterday || drawerClosed || branch.archived ? 'ui.expenses.entries' : 'ui.expenses.add')}</AppText>
              </View>
              <AppText variant="bodyBold">{formatCurrency(expenseTotal)}</AppText>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </Card>
          )}
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <AppText variant="heading3" style={styles.flex}>{t('ui.owner.barberPerformance')}</AppText>
              <Button size="sm" fullWidth={false} variant="subtle"
                label={t('ui.owner.serviceLog')} rightIcon="chevron-forward"
                onPress={() => navigation.push('BranchServiceLog', { branchId, startIso, endIso })} />
            </View>
            {isToday && (
              <Pressable accessibilityRole="button" onPress={() => setAssignOpen(true)} style={[styles.assign, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <Ionicons name="person-add-outline" size={17} color={colors.text} />
                <AppText variant="bodyBold">{t('ui.owner.assignBarbersShort')}</AppText>
              </Pressable>
            )}
          </View>
          {barbers.map((barber) => {
            const days = summarizeStaffWorkdays(barber, bookings, payouts, tiers, today, workdays)
              .filter((day) => day.branchIds[0] === branchId && day.date >= startIso && day.date <= endIso);
            return <BarberPerformance key={barber.id} member={barber} branchId={branchId} today={today}
              from={startIso} to={endIso} demoDays={days} former={Boolean(formerStaff[barber.id])}
              onPress={() => navigation.push('StaffHistory', { staffId: barber.id, branchId })} />;
          })}
          {isToday && (
            <Card style={styles.branchControls}>
              <View style={styles.headingRow}>
                <AppText variant="bodyBold" style={styles.flex}>{t('ui.owner.branchControls')}</AppText>
                <StatusDotLabel label={t(open ? 'ui.status.openToday' : 'ui.status.closedToday')} tone={open ? 'success' : 'muted'} />
              </View>
              <View style={styles.headingRow}>
                <OnlineBookingsButton branch={branch} />
              </View>
              <Button variant={open ? 'danger' : 'secondary'}
                leftIcon={open ? 'lock-closed-outline' : 'lock-open-outline'}
                label={t(open ? 'ui.owner.closeBranch' : 'ui.owner.openBranchNow')}
                onPress={toggleBranch} />
              {pendingCloseCount > 0 && (
                <View style={styles.closeWarning}>
                  <Ionicons name="information-circle-outline" size={16} color={colors.warning} accessible={false} />
                  <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" variant="caption" tone="warning" style={styles.flex}>
                    {t('ui.owner.activeBookingNotice', { count: pendingCloseCount })}
                  </AppText>
                </View>
              )}
            </Card>
          )}
        </ScrollView>
        <BottomSheet visible={isFocused && dateSheetOpen} onClose={() => setDateSheetOpen(false)} title={t('ui.owner.selectDateTitle')} subtitle={t('ui.owner.selectDateSub')}>
          <View style={styles.options}>
            {(['TODAY', 'YESTERDAY', 'WEEK', 'MONTH'] as DateFilterKey[]).map((key) => <Pressable key={key} onPress={() => { haptics.selection(); setDateKey(key); setDateSheetOpen(false); }} style={[styles.option, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <View><AppText variant="bodyBold">{getDateFilterMeta(key, t).titleLabel}</AppText><AppText variant="caption">{getDateFilterMeta(key, t).rangeLabel}</AppText></View>
              {dateKey === key ? <Ionicons name="checkmark" size={19} color={colors.primary} /> : null}
            </Pressable>)}
            <Input label={t('ui.owner.customDate')} accessibilityLabel={t('ui.owner.customDate')} maxLength={10}
              value={customDate} onChangeText={setCustomDate} placeholder={t('ui.owner.datePlaceholder')} />
            <Input label={t('ui.owner.customEndDate')} accessibilityLabel={t('ui.owner.customEndDate')} maxLength={10}
              value={customEndDate} onChangeText={setCustomEndDate} placeholder={t('ui.owner.datePlaceholder')} />
            <Button label={t('common.apply')} onPress={applyCustomDate} />
          </View>
        </BottomSheet>
        <BottomSheet visible={isFocused && isToday && assignOpen} onClose={() => setAssignOpen(false)} title={t('ui.owner.assignBarbersShort')}>
          {staff.filter((member) => member.ownerId === ownerId && (member.role === 'MANAGER' || canTakeBookings(member))).map((member) => {
            const needsAssignment = member.role === 'MANAGER' && !getManagedBranchIds(member).includes(branchId);
            const assigned = isAssignedBranchBarber(member, branchId);
            return <Pressable key={member.id} accessibilityRole={needsAssignment ? 'button' : 'checkbox'}
              accessibilityState={needsAssignment ? undefined : { checked: assigned }}
              style={[styles.option, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={async () => {
                if (needsAssignment) {
                  setAssignOpen(false);
                  navigation.push('StaffBranches', { staffId: member.id });
                  return;
                }
                if (!(await toggleBarber(branch.id, member.id))) showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
              }}>
              <StaffIdentity member={member} roleLabel={member.role === 'MANAGER'
                ? t(needsAssignment ? 'ui.team.managerAssignCashierBranch' : 'ui.role.manager') : undefined} />
              <Ionicons name={needsAssignment ? 'chevron-forward' : assigned ? 'checkbox' : 'square-outline'} color={colors.primary} size={21} />
            </Pressable>;
          })}
        </BottomSheet>
    </WorkspacePage>
  );
}

function Metric({ label, value, onDark = false }: { label: string; value: string; onDark?: boolean }) {
  const { colors } = useTheme();
  return <View style={styles.metric}><AppText variant="caption" style={{ color: onDark ? colors.onInkMuted : colors.textMuted, fontSize: 10 }} numberOfLines={2}>{label}</AppText><AppText variant="bodyBold" style={{ color: onDark ? colors.onInk : colors.text, fontVariant: ['tabular-nums'] }} numberOfLines={2}>{value}</AppText></View>;
}

function BarberPerformance({ member, branchId, today, from, to, demoDays, former, onPress }: {
  member: StaffMember;
  branchId: string;
  today: string;
  from: string;
  to: string;
  demoDays: ReturnType<typeof summarizeStaffWorkdays>;
  former: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const demo = useInteractiveMode((state) => state.demo);
  const history = useBookeePayroll(member.id, today, branchId);
  const days = demo ? demoDays : history.data ? payrollModel(history.data).days.filter((day) => day.date >= from && day.date <= to) : [];
  const total = roundMoney(days.reduce((sum, day) => sum + day.base + day.bonus, 0));
  const paid = total > 0 && days.every((day) => day.paidOff || day.base + day.bonus === 0);
  return <Card padding="md" onPress={onPress}>
    <View style={styles.person}>
      <StaffIdentity member={member} former={former} paymentStatus={demo || history.data
        ? paid ? 'paid' : total > 0 ? 'unpaid' : 'none'
        : undefined} />
      <AppText variant="bodyBold" style={styles.payAmount}>
        {demo || history.data ? formatCurrency(total) : t(history.isError ? 'ui.expenses.saveUnavailable' : 'app.loading')}
      </AppText>
      <Ionicons name="chevron-forward" size={17} color={colors.textSecondary} />
    </View>
  </Card>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  datePicker: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  summary: { borderRadius: radius.xxl, gap: spacing.sm },
  cashCard: { overflow: 'hidden' },
  cashHeading: { padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cashIcon: { width: 44, height: 44, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  summaryLink: { minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  period: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minHeight: 32, gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderWidth: 1, borderRadius: radius.md },
  periodLabel: { flexShrink: 1 },
  metrics: { flexDirection: 'row', borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.sm }, metric: { flex: 1, gap: 4 },
  action: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  expenseIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 4, marginTop: spacing.sm }, assign: { minHeight: 46, borderWidth: 1, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  payAmount: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  branchControls: { gap: spacing.sm },
  closeWarning: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  options: { gap: spacing.sm }, option: { minHeight: 54, borderRadius: radius.md, borderWidth: 1, padding: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
