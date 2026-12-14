import { expenseModel, useBookeeSummary } from '../../features/salon/bookeeMoney';
import { useInteractiveMode } from '../../store/interactiveStore';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, type SemanticTextColor } from '../../components/AppText';
import { summarizeBranchPeriod } from '../../features/salon/branchReports';
import { roundMoney } from '../../features/salon/payroll';
import { parseCashAmount } from '../../features/salon/pettyCash';
import { canAccessCashier, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { useStaffHistoryName } from '../../features/salon/useStaffHistoryName';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Button, Card, ConfirmationDialog, Input, SegmentedControl, StatusDotLabel, haptics, spacing, useToast } from '../../ui';
import { ShimmerOverlay } from '../../ui/motion';
import { getLocalTodayIso, SCHEDULE_ACTIVE_STATUSES } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable, getBookingIsoDate, isIsoDate, shiftIsoDate } from '../../utils/reportDates';
import { WorkspacePage } from './OwnerBarberDetailModal';

type CashEdit =
  | { kind: 'opening'; amount: string }
  | { kind: 'verify'; counted: string; carry?: string };

function readNonNegativeCash(value: string) {
  const amount = parseCashAmount(value);
  return amount !== null && amount >= 0 ? amount : null;
}

export function OwnerBranchSummaryScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'BranchSummary'>) {
  const { branchId, startIso, endIso } = route.params;
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();
  const isFocused = useIsFocused();
  const role = useInteractiveStore((state) => state.role);
  const manager = role === 'manager';
  const today = getLocalTodayIso();
  const yesterday = shiftIsoDate(today, -1);
  const branch = useInteractiveStore((state) => state.branches.find((item) => item.id === branchId &&
    canAccessCashier(state.role, getStaffWorkspaceMember(state), item, state.currentUser.id)));
  const bookings = useInteractiveStore((state) => state.bookings);
  const expenses = useInteractiveStore((state) => state.dailyExpenses);
  const payouts = useInteractiveStore((state) => state.barberPayouts);
  const staffHistoryName = useStaffHistoryName();
  const openings = useInteractiveStore((state) => state.openingPettyCash);
  const closingAdjustments = useInteractiveStore((state) => state.closingPettyCashAdjustments);
  const updatePettyCash = useInteractiveStore((state) => state.updatePettyCash);
  const verifyCashier = useInteractiveStore((state) => state.verifyCashier);
  const reopenCashier = useInteractiveStore((state) => state.reopenCashier);
  const cancelExpiredBookings = useInteractiveStore((state) => state.cancelExpiredBookings);
  const demo = useInteractiveMode((state) => state.demo);
  const validRange = isIsoDate(startIso) && isIsoDate(endIso) && startIso <= endIso && endIso <= today;
  const summary = useBookeeSummary(branchId, startIso, endIso, Boolean(branch) && validRange);
  const data = summary.data;
  const demoVerification = useInteractiveStore((state) => state.cashierVerifications[`${branchId}:${endIso}`]);
  const [cashEdit, setCashEdit] = useState<CashEdit | null>(null);
  const [savingCash, setSavingCash] = useState(false);
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [confirmExpired, setConfirmExpired] = useState(false);

  const demoReport = useMemo(() => {
    if (!branch || !isIsoDate(startIso) || !isIsoDate(endIso) || startIso > endIso) return null;
    return summarizeBranchPeriod({ branchId, startIso, endIso, bookings, expenses, payouts, openings, closingAdjustments, verifiedCarry: demoVerification?.nextDayCash });
  }, [branch, branchId, startIso, endIso, bookings, expenses, payouts, openings, closingAdjustments, demoVerification]);
  const verification = demo ? demoVerification : data?.close;
  const report = demo ? demoReport : data && {
    income: data.incomeLkr, cashIncome: data.cashIncomeLkr, completedCount: data.completedCount,
    expenseTotal: data.expenseTotalLkr, periodExpenses: data.periodExpenses.map((row) => expenseModel(row, branchId)),
    paymentsByStaff: data.paymentsByStaff.map((row) => ({ ...row, key: row.staffId + ':' + row.paidById, amount: row.amountLkr })),
    paidTotal: data.paidTotalLkr, openingCash: data.openingLkr, cashierCash: data.cashInDrawerLkr,
    expectedCashierCash: data.expectedLkr, cashAdjustment: data.cashAdjustmentLkr,
    nextDay: data.nextDay, nextDayCash: data.nextDayCashLkr, ownerTakeHome: data.ownerTakeHomeLkr,
  };

  const title = t(manager ? 'ui.manager.cashier' : 'ui.owner.branchSummary');
  const managerDateAllowed = startIso === endIso && (endIso === today || endIso === yesterday);
  if (!branch || !report || (manager && !managerDateAllowed)) return <WorkspacePage title={title} onBack={navigation.goBack}>
    {summary.isError ? <View style={styles.content}>
      <AppText variant="caption">{t('common.error.generic')}</AppText>
      <Button variant="secondary" label={t('common.retry')} onPress={() => { void summary.refetch(); }} />
    </View> : summary.isLoading ? <AppText style={styles.content}>{t('app.loading')}</AppText> : null}
  </WorkspacePage>;

  const startLabel = formatIsoDateReadable(startIso);
  const periodLabel = startIso === endIso ? startLabel : t('ui.date.rangeFromTo', { from: startLabel, to: formatIsoDateReadable(endIso) });
  const nextDayLabel = formatIsoDateReadable(report.nextDay);
  const endLabel = formatIsoDateReadable(endIso);
  const canVerify = data?.canVerify ?? (!verification && (manager ? endIso === today : endIso <= today));
  const activeBookings = data?.hasPendingVisits ?? bookings.some((booking) => booking.branchId === branchId && getBookingIsoDate(booking) === endIso &&
    SCHEDULE_ACTIVE_STATUSES.has(booking.status));
  const canEditOpening = !manager && canVerify && startIso === endIso;
  const takeHomeAmount = formatCurrency(report.ownerTakeHome);
  const takeHomeCalculation = t('ui.owner.takeHomeCalculation', {
    income: formatCalculationAmount(report.income),
    expenses: formatCalculationAmount(report.expenseTotal),
    payments: formatCalculationAmount(report.paidTotal),
    opening: formatCalculationAmount(report.openingCash),
    adjustment: formatCalculationAmount(report.cashAdjustment),
    carry: formatCalculationAmount(report.nextDayCash),
    total: takeHomeAmount,
  });
  const openVerification = () => {
    const existingCarry = openings[`${branchId}:${report.nextDay}`];
    setCashEdit({
      kind: 'verify',
      counted: String(Math.max(0, report.cashierCash)),
      carry: !data && existingCarry === undefined ? undefined : String(report.nextDayCash),
    });
  };
  const countedCash = cashEdit?.kind === 'verify' ? readNonNegativeCash(cashEdit.counted) : null;
  const carry = cashEdit?.kind === 'verify' && cashEdit.carry !== undefined ? readNonNegativeCash(cashEdit.carry) : countedCash;
  const carryTooHigh = countedCash !== null && carry !== null && carry > countedCash;
  const opening = cashEdit?.kind === 'opening' ? readNonNegativeCash(cashEdit.amount) : null;
  const saveCash = async () => {
    if (savingCash) return;
    setSavingCash(true);
    try {
      const saved = cashEdit?.kind === 'opening'
        ? opening !== null && (await updatePettyCash(branchId, startIso, { opening }))
        : countedCash !== null && carry !== null && !carryTooHigh && (await verifyCashier(branchId, endIso, { countedCash, nextDayCash: carry }));
      if (saved) {
        setCashEdit(null);
        haptics.success();
      } else {
        showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
      }
    } finally {
      setSavingCash(false);
    }
  };

  return (
    <WorkspacePage title={title} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card variant="ink">
          <AppText variant="bodyBold" style={{ color: colors.onInk }}>{branch.name}</AppText>
          <AppText variant="caption" style={{ color: colors.onInkMuted }}>{periodLabel}</AppText>
        </Card>

        {manager && <SegmentedControl
          options={[{ key: today, label: t('ui.owner.date.today') }, { key: yesterday, label: t('ui.owner.date.yesterday') }]}
          value={endIso} onChange={(date) => {
            setCashEdit(null);
            navigation.setParams({ startIso: date, endIso: date });
          }} />}
        {manager && <Button variant="secondary" label={t('ui.expenses.title')} leftIcon="receipt-outline"
          rightIcon="chevron-forward" onPress={() => navigation.push('Expenses', { branchId, date: endIso })} />}
        <Card padding="none" style={styles.reportTable}>
          <SummaryRow
            label={t('ui.expenses.opening')}
            subtitle={startLabel}
            value={formatCurrency(report.openingCash)}
            onPress={canEditOpening ? () => setCashEdit({ kind: 'opening', amount: String(report.openingCash) }) : undefined}
          />
          <SummaryRow
            label={manager ? t('ui.expenses.cashIncome') : t('ui.owner.completedBookingsIncome', { count: report.completedCount })}
            value={formatCurrency(manager ? report.cashIncome : report.income)}
            tone="success"
          />

          <ExpandableTotal label={t('ui.expenses.dayTotal')} value={formatCurrency(report.expenseTotal)} tone="danger">
            {report.periodExpenses.length > 0 ? report.periodExpenses.map((expense) => (
              <SummaryRow
                key={expense.id}
                label={t(`ui.expenses.category.${expense.category}`)}
                subtitle={[startIso !== endIso && formatIsoDateReadable(expense.date), expense.note].filter(Boolean).join(' · ')}
                value={formatCurrency(expense.amount)}
                tone="danger"
              />
            )) : <AppText variant="caption" style={styles.empty}>{t('ui.owner.summaryExpensesEmpty')}</AppText>}
          </ExpandableTotal>

          {manager
            ? <SummaryRow label={t('ui.owner.staffPayments')} value={formatCurrency(report.paidTotal)} tone="danger" />
            : <ExpandableTotal label={t('ui.owner.staffPayments')} value={formatCurrency(report.paidTotal)} tone="danger">
            {report.paymentsByStaff.length > 0 ? report.paymentsByStaff.map((payment) => {
              return (
                <SummaryRow key={payment.key}
                  label={staffHistoryName(payment.staffId) ?? payment.staffName ?? t('ui.owner.formerStaff')}
                  subtitle={payment.payerName
                    ? t('ui.payroll.paidBy', { name: payment.payerName })
                    : t('ui.payroll.payerUnknown')}
                  value={formatCurrency(payment.amount)} tone="danger" />
              );
            }) : <AppText variant="caption" style={styles.empty}>{t('ui.owner.staffPaymentsEmpty')}</AppText>}
          </ExpandableTotal>}

          {report.cashAdjustment !== 0 && <SummaryRow label={t('ui.expenses.cashAdjustment')} value={formatCurrency(report.cashAdjustment)}
            tone={report.cashAdjustment < 0 ? 'danger' : 'success'} />}
          <SummaryRow label={t('ui.expenses.cashInDrawer')} subtitle={endLabel} value={formatCurrency(report.cashierCash)} tone={report.cashierCash < 0 ? 'danger' : 'default'} />
          <SummaryRow label={t('ui.expenses.nextDayCash')} subtitle={nextDayLabel} value={formatCurrency(report.nextDayCash)}
            onPress={canVerify && !activeBookings ? openVerification : undefined} last />
        </Card>

        {!manager && <View style={styles.group}>
          <Card variant="selected" style={styles.takeHomeCard}>
            <ShimmerOverlay gradient={gradients.takeHomeSheen} enabled={isFocused && cashEdit === null} duration={1850} pause={1800} />
            <View style={styles.row}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.owner.takeHome')}</AppText>
              <AppText variant="heading2" tone={report.ownerTakeHome < 0 ? 'danger' : 'primary'} style={styles.amount}>
                {takeHomeAmount}
              </AppText>
            </View>
          </Card>
          <View style={styles.calculation}>
            <AppText variant="caption">{t('ui.owner.takeHomeFormula')}</AppText>
            <AppText variant="caption" tone="secondary" style={styles.equation}>{takeHomeCalculation}</AppText>
          </View>
        </View>}
        {manager && endIso === yesterday && <AppText variant="caption">{t('ui.manager.yesterdayReadOnly')}</AppText>}
        {verification && <View style={styles.group}>
          <StatusDotLabel label={t('ui.expenses.cashVerified')} tone="success" />
          {!manager && <Button label={t('ui.audit.reopenDrawer')} variant="secondary" leftIcon="lock-open-outline" onPress={() => setConfirmReopen(true)} />}
        </View>}
        {canVerify && (
          <View style={styles.group}>
            {activeBookings && <AppText variant="caption">{t('ui.audit.closeActiveBookings')}</AppText>}
            {!manager && activeBookings && endIso < today && <Button label={t('ui.audit.cancelExpired')} variant="secondary"
              onPress={() => setConfirmExpired(true)} />}
            <Button label={t('ui.expenses.verifyAndClose')} disabled={activeBookings}
              leftIcon="checkmark-circle-outline" onPress={openVerification} />
          </View>
        )}
      </ScrollView>
      <BottomSheet
        visible={isFocused && cashEdit !== null && canVerify}
        onClose={() => { if (!savingCash) setCashEdit(null); }}
        title={t(cashEdit?.kind === 'opening' ? 'ui.expenses.opening' : 'ui.expenses.verifyAndClose')}
        subtitle={cashEdit?.kind === 'opening' ? startLabel : endLabel}
        footer={<Button label={t(cashEdit?.kind === 'opening' ? 'common.save' : 'ui.expenses.confirmCash')}
          loading={savingCash}
          disabled={savingCash || (cashEdit?.kind === 'opening' ? opening === null : activeBookings || countedCash === null || carry === null || carryTooHigh)}
          onPress={saveCash} />}
      >
        {cashEdit?.kind === 'opening' && <Input
          label={t('ui.expenses.amount')} accessibilityLabel={t('ui.expenses.amount')} keyboardType="decimal-pad" selectTextOnFocus
          value={cashEdit.amount} onChangeText={(amount) => setCashEdit({ kind: 'opening', amount })}
          error={cashEdit.amount && opening === null ? t('ui.expenses.invalidCashAmount') : undefined} />}
        {cashEdit?.kind === 'verify' && (
          <>
            <SummaryRow label={t('ui.expenses.expectedCash')} value={formatCurrency(report.expectedCashierCash)} last />
            <CashAmountRow label={t('ui.expenses.countedCash')} value={cashEdit.counted}
              onChange={(counted) => setCashEdit({ ...cashEdit, counted })}
              error={cashEdit.counted && countedCash === null ? t('ui.expenses.invalidCashAmount') : undefined} />
            {countedCash !== null && <SummaryRow label={t('ui.expenses.cashAdjustment')}
              value={formatCurrency(roundMoney(countedCash - report.expectedCashierCash))}
              tone={countedCash < report.expectedCashierCash ? 'danger' : countedCash > report.expectedCashierCash ? 'success' : 'default'} last />}
            <CashAmountRow label={t('ui.expenses.nextDayCash')} subtitle={nextDayLabel}
              value={cashEdit.carry ?? (countedCash === null ? '' : String(countedCash))}
              onChange={(value) => setCashEdit({ ...cashEdit, carry: value })}
              error={carryTooHigh ? t('ui.expenses.carryExceedsCash')
                : cashEdit.carry && carry === null ? t('ui.expenses.invalidCashAmount') : undefined} />
          </>
        )}
      </BottomSheet>
      <ConfirmationDialog visible={confirmReopen && isFocused} title={t('ui.audit.reopenDrawer')} description={t('ui.audit.reopenDrawerHint')}
        cancelLabel={t('common.cancel')} confirmLabel={t('ui.audit.reopenDrawer')} onCancel={() => setConfirmReopen(false)}
        onConfirm={async () => {
          setConfirmReopen(false);
          const saved = (await reopenCashier(branchId, endIso));
          showToast({ title: t(saved ? 'ui.audit.drawerReopened' : 'ui.audit.changeUnavailable'), tone: saved ? 'success' : 'warning' });
        }} />
      <ConfirmationDialog visible={confirmExpired && isFocused} title={t('ui.audit.cancelExpired')} description={t('ui.audit.cancelExpiredHint')}
        cancelLabel={t('common.cancel')} confirmLabel={t('ui.audit.cancelExpired')} onCancel={() => setConfirmExpired(false)}
        onConfirm={async () => {
          setConfirmExpired(false);
          const count = (await cancelExpiredBookings(branchId, endIso));
          showToast({ title: t(count ? 'ui.audit.expiredCancelled' : 'ui.audit.changeUnavailable'), tone: count ? 'success' : 'warning' });
        }} />
    </WorkspacePage>
  );
}

function CashAmountRow({ label, subtitle, value, error, onChange }: {
  label: string;
  subtitle?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.cashFieldRow}>
      <View style={styles.flex}>
        <AppText variant="body">{label}</AppText>
        {subtitle && <AppText variant="caption">{subtitle}</AppText>}
      </View>
      <Input accessibilityLabel={label} keyboardType="decimal-pad" selectTextOnFocus value={value}
        onChangeText={onChange} error={error} containerStyle={styles.cashField} style={styles.cashValue} />
    </View>
  );
}

function ExpandableTotal({ label, value, tone, children }: {
  label: string;
  value: string;
  tone: SemanticTextColor;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={[styles.tableDivider, { borderBottomColor: colors.divider }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          haptics.selection();
          setExpanded((previous) => !previous);
        }}
        style={styles.tableRow}
      >
        <AppText variant="bodyBold" style={styles.flex}>{label}</AppText>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
        <AppText variant="bodyBold" tone={tone} style={styles.amount}>{value}</AppText>
      </Pressable>
      {expanded && <View style={[styles.totalDetails, { backgroundColor: colors.surfaceMuted }]}>{children}</View>}
    </View>
  );
}

function formatCalculationAmount(amount: number): string {
  const value = formatCurrency(amount);
  return amount < 0 ? `(${value})` : value;
}

function SummaryRow({ label, value, subtitle, onPress, tone, last = false }: {
  label: string;
  value: string;
  subtitle?: string;
  onPress?: () => void;
  tone?: SemanticTextColor;
  last?: boolean;
}) {
  const { colors } = useTheme();
  const rowStyle = [styles.tableRow, !last && styles.tableDivider, { borderBottomColor: colors.divider }];
  const Row = onPress ? Pressable : View;
  return (
    <Row style={rowStyle} accessibilityRole={onPress ? 'button' : undefined} onPress={onPress}>
      <View style={styles.flex}>
        <AppText variant="body" tone="secondary">{label}</AppText>
        {subtitle && <AppText variant="caption">{subtitle}</AppText>}
      </View>
      {onPress && <Ionicons name="create-outline" size={17} color={colors.primary} />}
      <AppText variant="bodyBold" tone={tone} style={styles.amount}>{value}</AppText>
    </Row>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  group: { gap: spacing.sm },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  reportTable: { paddingVertical: spacing.sm },
  cashFieldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.md },
  cashField: { width: '46%', maxWidth: 180 },
  cashValue: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  amount: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tableRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tableDivider: { borderBottomWidth: StyleSheet.hairlineWidth },
  totalDetails: { paddingLeft: spacing.xs },
  empty: { padding: spacing.md },
  takeHomeCard: { overflow: 'hidden' },
  calculation: { paddingHorizontal: spacing.sm, gap: spacing.xs },
  equation: { fontVariant: ['tabular-nums'] },
});
