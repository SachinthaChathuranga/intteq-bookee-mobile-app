import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore, type DateFilterKey } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Card, StatusDotLabel, haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { bookingMatchesDateFilter, getBookingIsoDate, getDateFilterMeta } from '../../utils/reportDates';
import { StaffIdentity, WorkspacePage } from './OwnerBarberDetailModal';
import { OwnerPettyCashCards } from './OwnerPettyCashCards';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { summarizeStaffDay } from '../../features/salon/payroll';
import { useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { canTakeBookings } from '../../features/salon/staffScheduling';

export function OwnerBranchAnalyticsScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'BranchAnalytics'>) {
  const { branchId } = route.params;
  const isFocused = useIsFocused();
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const branch = useMockAppStore((s) => s.branches.find((item) => item.id === branchId));
  const staff = useMockAppStore((s) => s.staff);
  const bookings = useMockAppStore((s) => s.bookings);
  const payouts = useMockAppStore((s) => s.barberPayouts);
  const [dateKey, setDateKey] = useState<DateFilterKey>('TODAY');
  const [customDate, setCustomDate] = useState(getLocalTodayIso());
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const toggleBarber = useMockAppStore((s) => s.toggleBranchBarber);
  const expenses = useMockAppStore((s) => s.dailyExpenses);
  const ownerId = useMockAppStore((s) => s.currentUser.id);
  const tiers = useOwnerBonusTiers(ownerId);
  const today = getLocalTodayIso();
  const meta = getDateFilterMeta(dateKey, t);
  const branchBookings = useMemo(() => bookings.filter(
    (booking) => booking.branchId === branchId && !['CANCELLED', 'REJECTED'].includes(booking.status) && bookingMatchesDateFilter(booking, dateKey, t),
  ), [bookings, branchId, dateKey, t]);
  const completed = branchBookings.filter((booking) => booking.status === 'COMPLETED');
  const income = completed.reduce((sum, booking) => sum + booking.amount, 0);
  const barbers = staff.filter((member) => (member.assignedBranchId === branchId && canTakeBookings(member)) ||
    branchBookings.some((booking) => booking.barberId === member.id));
  const expenseTotal = expenses.filter((item) => item.branchId === branchId && item.date >= meta.startIso && item.date <= meta.endIso)
    .reduce((sum, item) => sum + item.amount, 0);
  if (!branch) return <WorkspacePage title={t('ui.owner.salonBranches')} onBack={navigation.goBack}>{null}</WorkspacePage>;

  return (
    <WorkspacePage title={branch.name} onBack={navigation.goBack} action={
      <Pressable accessibilityRole="button" accessibilityLabel={t('ui.owner.selectDateTitle')} onPress={() => setDateSheetOpen(true)}
        style={[styles.datePicker, { backgroundColor: colors.primaryLight }]}>
        <Ionicons name="calendar-outline" size={19} color={colors.primary} />
      </Pressable>
    }>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Card variant="ink" style={styles.summary}>
            <View style={styles.headingRow}>
              <AppText variant="caption" style={[styles.flex, { color: colors.onInkMuted }]}>{t('ui.owner.branchIncome')}</AppText>
              <View style={[styles.period, { backgroundColor: colors.inkSubtle, borderColor: colors.highlightBorder }]}>
                <Ionicons name="calendar-outline" size={14} color={colors.onInkMuted} />
                <AppText variant="caption" style={{ color: colors.onInk }}>{meta.rangeLabel}</AppText>
              </View>
            </View>
            <AppText variant="heading1" style={{ color: colors.onInk, fontVariant: ['tabular-nums'], fontSize: 28 }}>{formatCurrency(income)}</AppText>
            <View style={[styles.metrics, { borderTopColor: colors.inkBorder }]}>
              <Metric label={t('ui.owner.totalBookings')} value={String(branchBookings.length)} onDark />
              <Metric label={t('ui.owner.completedServices')} value={String(completed.length)} onDark />
              <Metric label={t('ui.owner.activeBarbers')} value={String(barbers.length)} onDark />
            </View>
          </Card>
          <OwnerPettyCashCards key={meta.endIso} branchId={branchId} date={meta.endIso} />
          <Card onPress={() => navigation.push('Expenses', { branchId })} padding="md" style={styles.action}>
            <View style={[styles.expenseIcon, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="receipt-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <AppText variant="bodyBold">{t('ui.expenses.title')}</AppText>
              <AppText variant="caption">{t('ui.payroll.expensesForPeriod')}</AppText>
            </View>
            <AppText variant="bodyBold">{formatCurrency(expenseTotal)}</AppText>
            <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
          </Card>
          <View style={styles.section}>
            <AppText variant="heading3">{t('ui.owner.barberPerformance')}</AppText>
            <AppText variant="caption">{t('ui.owner.barberPerformanceSub')}</AppText>
            <Pressable onPress={() => setAssignOpen(true)} style={[styles.assign, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Ionicons name="person-add-outline" size={17} color={colors.text} />
              <AppText variant="bodyBold">{t('ui.owner.assignBarbersShort')}</AppText>
            </Pressable>
          </View>
          {barbers.map((barber) => {
            const work = branchBookings.filter((booking) => booking.barberId === barber.id);
            const completed = work.filter((booking) => booking.status === 'COMPLETED');
            const days = [...new Set([
              ...work.map(getBookingIsoDate),
              ...payouts.filter((p) => p.barberId === barber.id && p.branchId === branch.id && p.date >= meta.startIso && p.date <= meta.endIso).map((p) => p.date),
              ...(meta.startIso === meta.endIso ? [meta.startIso] : []),
            ])].map((date) => summarizeStaffDay(barber, date, bookings, payouts, tiers, today));
            const paid = days.some((day) => day.paidOff) && days.every((day) => day.paidOff || !day.base);
            const base = days.reduce((sum, day) => sum + day.base, 0);
            const bonus = days.reduce((sum, day) => sum + (day.paidOff ? 0 : day.bonus), 0);
            const earnings = completed.reduce((sum, booking) => sum + booking.amount, 0);
            const duration = completed.reduce((sum, booking) => sum + booking.duration, 0);
            return (
              <Card key={barber.id} onPress={() => navigation.push('StaffHistory', { staffId: barber.id })} style={styles.barber}>
                <View style={styles.person}>
                  <StaffIdentity member={barber} />
                  {base > 0 && <StatusDotLabel label={t(paid ? 'ui.payroll.salaryPaid' : 'ui.payroll.salaryUnpaid')} tone={paid ? 'success' : 'warning'} size="xs" />}
                  <Ionicons name="chevron-forward" size={17} color={colors.textSecondary} />
                </View>
                <View style={[styles.metrics, { borderTopColor: colors.divider }]}>
                  <Metric label={t('ui.owner.incomeShort')} value={formatCurrency(earnings)} />
                  <Metric label={t('ui.owner.bookingsShort')} value={String(work.length)} />
                  <Metric label={t('ui.payroll.workDuration')} value={t('ui.booking.mins', { mins: duration })} />
                </View>
                <View style={styles.headingRow}>
                  <AppText variant="caption">{t('ui.payroll.salary')}</AppText>
                  <AppText variant="bodyBold">{bonus > 0
                    ? t('ui.payroll.withBonus', { salary: formatCurrency(base), bonus: formatCurrency(bonus) })
                    : formatCurrency(base)}</AppText>
                </View>
              </Card>
            );
          })}
        </ScrollView>
        <BottomSheet visible={isFocused && dateSheetOpen} onClose={() => setDateSheetOpen(false)} title={t('ui.owner.selectDateTitle')} subtitle={t('ui.owner.selectDateSub')}>
          <View style={styles.options}>
            {(['TODAY', 'YESTERDAY', 'WEEK', 'MONTH'] as DateFilterKey[]).map((key) => <Pressable key={key} onPress={() => { haptics.selection(); setDateKey(key); setDateSheetOpen(false); }} style={[styles.option, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <View><AppText variant="bodyBold">{getDateFilterMeta(key, t).titleLabel}</AppText><AppText variant="caption">{getDateFilterMeta(key, t).rangeLabel}</AppText></View>
              {dateKey === key ? <Ionicons name="checkmark" size={19} color={colors.primary} /> : null}
            </Pressable>)}
            <AppText variant="label">{t('ui.owner.customDate')}</AppText>
            <View style={styles.customRow}>
              <TextInput value={customDate} onChangeText={setCustomDate} placeholder={t('ui.owner.datePlaceholder')} placeholderTextColor={colors.placeholder} style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]} />
              <Pressable onPress={() => {
                const valid = /^\d{4}-\d{2}-\d{2}$/.test(customDate) && !Number.isNaN(Date.parse(customDate)) && new Date(customDate).toISOString().slice(0, 10) === customDate;
                if (!valid) { showToast({ title: t('ui.owner.invalidDate'), tone: 'warning' }); return; }
                setDateKey(customDate); setDateSheetOpen(false);
              }} style={[styles.apply, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('common.apply')}</AppText></Pressable>
            </View>
          </View>
        </BottomSheet>
        <BottomSheet visible={isFocused && assignOpen} onClose={() => setAssignOpen(false)} title={t('ui.owner.assignBarbersShort')}>
          {staff.filter(canTakeBookings).map((member) => (
            <Pressable key={member.id} style={[styles.option, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => {
                if (!toggleBarber(branch.id, member.id)) showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
              }}>
              <StaffIdentity member={member} />
              <Ionicons name={member.assignedBranchId === branch.id ? 'checkbox' : 'square-outline'} color={colors.primary} size={21} />
            </Pressable>
          ))}
        </BottomSheet>
    </WorkspacePage>
  );
}

function Metric({ label, value, onDark = false }: { label: string; value: string; onDark?: boolean }) {
  const { colors } = useTheme();
  return <View style={styles.metric}><AppText variant="caption" style={{ color: onDark ? colors.onInkMuted : colors.textMuted, fontSize: 10 }} numberOfLines={2}>{label}</AppText><AppText variant="bodyBold" style={{ color: onDark ? colors.onInk : colors.text, fontVariant: ['tabular-nums'] }} numberOfLines={1}>{value}</AppText></View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  datePicker: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  summary: { borderRadius: radius.xxl, gap: spacing.sm },
  period: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderWidth: 1, borderRadius: radius.md },
  metrics: { flexDirection: 'row', borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.sm }, metric: { flex: 1, gap: 4 },
  action: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  expenseIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 4, marginTop: spacing.sm }, assign: { minHeight: 46, borderWidth: 1, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  barber: { gap: spacing.md }, person: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  options: { gap: spacing.sm }, option: { minHeight: 54, borderRadius: radius.md, borderWidth: 1, padding: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, customRow: { flexDirection: 'row', gap: spacing.sm }, input: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: spacing.md }, apply: { minWidth: 76, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
