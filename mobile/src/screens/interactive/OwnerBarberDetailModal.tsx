import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { amountDue, defaultBonusTiers, summarizeStaffDay, validateBonusTiers } from '../../features/salon/payroll';
import { useBonusSettingsStore, useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useMockAppStore, type StaffMember } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Avatar, BottomSheet, Button, Card, StatusDotLabel, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable, getBookingIsoDate } from '../../utils/reportDates';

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

export function StaffIdentity({ member, owner = false }: { member: StaffMember; owner?: boolean }) {
  const t = useT();
  const photo = useMockAppStore((s) => s.registeredUsers.find((user) => user.id === member.userId)?.avatarUrl);
  return (
    <View style={styles.identity}>
      <Avatar name={member.name} uri={member.avatarUrl ?? photo} size="sm" />
      <View style={styles.flex}>
        <AppText variant="bodyBold" numberOfLines={2}>{owner ? t('ui.payroll.ownerYou', { name: member.name }) : member.name}</AppText>
        <AppText variant="caption">{member.phone || t('ui.payroll.noPhone')}</AppText>
      </View>
    </View>
  );
}

function usePayroll(member: StaffMember | undefined) {
  const staffId = member?.id;
  const bookings = useMockAppStore((s) => s.bookings);
  const payouts = useMockAppStore((s) => s.barberPayouts);
  const currentOwnerId = useMockAppStore((s) => s.role === 'owner' ? s.currentUser.id : undefined);
  const tiersByOwner = useBonusSettingsStore((s) => s.tiersByOwner);
  const branches = useMockAppStore((s) => s.branches);
  const today = getLocalTodayIso();
  const dayFor = (date: string) => {
    if (!member) return null;
    const branchId = payouts.find((item) => item.barberId === staffId && item.date === date)?.branchId ??
      bookings.find((item) => item.barberId === staffId && item.status === 'COMPLETED' && getBookingIsoDate(item) === date)?.branchId ??
      member.assignedBranchId;
    const ownerId = currentOwnerId ?? branches.find((branch) => branch.id === branchId)?.ownerId;
    const tiers = ownerId ? tiersByOwner[ownerId] ?? defaultBonusTiers : defaultBonusTiers;
    return summarizeStaffDay(member, date, bookings, payouts, tiers, today);
  };
  const dates = [...new Set([
    ...bookings.filter((b) => b.barberId === staffId && b.status === 'COMPLETED').map(getBookingIsoDate),
    ...payouts.filter((p) => p.barberId === staffId).map((p) => p.date),
  ])].filter((date) => date < today).sort((a, b) => b.localeCompare(a));
  return { dayFor, dates, today, branches };
}
type Day = ReturnType<typeof summarizeStaffDay>;

function DayMetrics({ day, branchNames }: { day: Day; branchNames: string }) {
  const t = useT();
  const { colors } = useTheme();
  const metrics = [
    { label: t('ui.owner.incomeShort'), value: formatCurrency(day.income) },
    { label: t('ui.owner.bookingsShort'), value: String(day.bookingCount) },
    { label: t('ui.payroll.workDuration'), value: t('ui.booking.mins', { mins: day.minutes }) },
  ];
  return (
    <>
      <View style={styles.metrics}>
        {metrics.map(({ label, value }) => (
          <View key={label} style={[styles.flex, styles.metric, { backgroundColor: colors.surfaceMuted }]}>
            <AppText variant="caption" tone="secondary" style={styles.metricLabel}>{label}</AppText>
            <AppText variant="bodyBold" style={styles.amount}>{value}</AppText>
          </View>
        ))}
      </View>
      {branchNames ? (
        <View style={styles.workLocation}>
          <Ionicons name="location-outline" size={16} color={colors.primary} />
          <AppText variant="caption" style={styles.flex}>{branchNames}</AppText>
        </View>
      ) : null}
      {day.pending > 0 ? <StatusDotLabel tone="warning" label={t('ui.payroll.pendingCount', { count: day.pending })} /> : null}
    </>
  );
}

function PayDay({ staffId, day, canSettle }: { staffId: string; day: Day; canSettle: boolean }) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const settle = useMockAppStore((s) => s.settleStaffDay);
  const [includeBonus, setIncludeBonus] = useState(true);
  const due = amountDue(day, includeBonus);
  const baseLabel = day.rule.type === 'DAILY' ? 'ui.payroll.fixedSalary'
    : day.rule.type === 'PERCENT' ? 'ui.payroll.commissionPay' : 'ui.payroll.perServicePay';
  const baseBasis = day.rule.type === 'PERCENT'
    ? t('ui.payroll.commissionBasis', { rate: day.rule.value, income: formatCurrency(day.income) })
    : day.rule.type === 'FIXED'
      ? t('ui.payroll.perServiceBasis', { count: day.completed, rate: formatCurrency(day.rule.value) })
      : undefined;
  return (
    <View style={[styles.stack, styles.total, { borderColor: colors.border }]}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="bodyBold">{t(baseLabel)}</AppText>
          {baseBasis && <AppText variant="caption">{baseBasis}</AppText>}
        </View>
        <AppText variant="bodyBold">{formatCurrency(day.base)}</AppText>
      </View>
      {day.paid > 0 && (
        <View style={styles.row}>
          <AppText variant="caption" tone="secondary" style={styles.flex}>{t('ui.payroll.alreadyPaid')}</AppText>
          <AppText variant="bodyBold" tone="secondary">−{formatCurrency(day.paid)}</AppText>
        </View>
      )}
      {canSettle && !day.paidOff && !day.hasSettlement && (
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="bodyBold">{t(day.bonus > 0 ? 'ui.payroll.bonusInclude' : 'ui.payroll.bonus')}</AppText>
            <AppText variant="caption">
              {day.bonus > 0
                ? t('ui.payroll.bonusLine', { rate: day.bonusRate, amount: formatCurrency(day.bonus) })
                : day.rule.type === 'DAILY'
                  ? t('ui.payroll.noMatchingBonus', { income: formatCurrency(day.income) })
                  : t('ui.payroll.bonusFixedDailyOnly')}
            </AppText>
          </View>
          {day.bonus > 0 ? (
            <Switch accessibilityLabel={t('ui.payroll.bonusInclude')}
              trackColor={{ false: colors.border, true: colors.primary }}
              value={includeBonus} onValueChange={setIncludeBonus} />
          ) : <AppText variant="bodyBold" tone="secondary">{formatCurrency(0)}</AppText>}
        </View>
      )}
      {(!canSettle || day.hasSettlement || day.paidOff) && day.bonus > 0 && <View style={styles.row}>
        <AppText variant="caption">{t('ui.payroll.bonus')}</AppText>
        <AppText variant="caption">{t('ui.payroll.bonusLine', { rate: day.bonusRate, amount: formatCurrency(day.bonus) })}</AppText>
      </View>}
      <View style={[styles.row, styles.balance, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}>
        <AppText variant="bodyBold" style={styles.flex}>{t('ui.owner.remainingPayment')}</AppText>
        <AppText variant="numeric" tone="primary" style={styles.balanceValue}>{formatCurrency(due)}</AppText>
      </View>
      {day.paidOff ? <StatusDotLabel tone="success" label={t('ui.payroll.salaryPaid')} /> : (
        <>
          {canSettle && day.pending > 0 && <AppText variant="caption">{t('ui.payroll.payAfterBookings')}</AppText>}
          {canSettle && (due > 0 || (!includeBonus && day.base > 0 && day.paid >= day.base)) && (
            <Button disabled={day.pending > 0} leftIcon="checkmark-circle-outline"
              label={due > 0 ? t('ui.owner.markPaid', { amount: formatCurrency(due) }) : t('ui.payroll.finishPayment')}
              onPress={() => {
                const amount = settle(staffId, day.date, includeBonus);
                if (amount !== null) showToast({
                  title: amount > 0 ? t('ui.owner.payoutRecorded', { amount: formatCurrency(amount) }) : t('ui.payroll.salaryPaid'),
                  tone: 'success',
                });
              }} />
          )}
        </>
      )}
    </View>
  );
}

export function OwnerBarberHistoryScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'StaffHistory'>) {
  const member = useMockAppStore((s) => s.role === 'owner' ? s.staff.find((item) => item.id === route.params.staffId) : undefined);
  return <StaffPayHistory member={member} onBack={navigation.goBack} onBonusSettings={() => navigation.push('BonusSettings')} />;
}

export function StaffEarningsScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'MyEarnings'>) {
  const member = useMockAppStore(getStaffWorkspaceMember);
  return <StaffPayHistory member={member} onBack={navigation.goBack} />;
}

function StaffPayHistory({ member, onBack, onBonusSettings }: {
  member?: StaffMember;
  onBack: () => void;
  onBonusSettings?: () => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const canSettle = Boolean(onBonusSettings);
  const isFocused = useIsFocused();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const { dayFor, dates, today, branches } = usePayroll(member);
  const day = dayFor(today);
  const pastDay = selectedDate ? dayFor(selectedDate) : null;
  const branchNames = (ids: string[]) => branches.filter((b) => ids.includes(b.id)).map((b) => b.name).join(' · ');
  return (
    <WorkspacePage title={t(canSettle ? 'ui.owner.barberHistory' : 'ui.payroll.myEarnings')} onBack={onBack}>
      {member && day && <ScrollView contentContainerStyle={styles.content}>
        <Card><StaffIdentity member={member} /></Card>
        <Card style={styles.stack}>
          <View style={styles.row}>
            <AppText variant="heading3" style={styles.flex}>{t('ui.owner.todayEarnings')}</AppText>
            {onBonusSettings && <Pressable accessibilityRole="button" onPress={onBonusSettings} style={styles.bonusLink}>
              <AppText variant="label" tone="primary" style={styles.bonusLinkLabel}>{t('ui.payroll.bonusSettings')}</AppText>
              <Ionicons name="chevron-forward" size={14} color={colors.primary} />
            </Pressable>}
          </View>
          <DayMetrics day={day} branchNames={branchNames(day.branchIds)} />
          <PayDay key={day.date} staffId={member.id} day={day} canSettle={canSettle} />
        </Card>
        {dates.map((date) => {
          const past = dayFor(date)!;
          return (
            <Card key={date} style={styles.stack} onPress={() => setSelectedDate(date)}>
              <View style={styles.row}>
                <AppText variant="bodyBold">{formatIsoDateReadable(date)}</AppText>
                {past.paidOff && <StatusDotLabel tone="success" label={t('ui.payroll.salaryPaid')} />}
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.row}>
                <AppText variant="bodyBold">{formatCurrency(past.income)}</AppText>
                <AppText variant="caption">{t('ui.owner.bookingsValue', { count: past.bookingCount })}</AppText>
              </View>
              <AppText variant="caption">{branchNames(past.branchIds)}</AppText>
            </Card>
          );
        })}
      </ScrollView>}
      <BottomSheet
        visible={isFocused && pastDay !== null}
        onClose={() => setSelectedDate(null)}
        title={t('ui.payroll.workday')}
        subtitle={pastDay ? formatIsoDateReadable(pastDay.date) : undefined}
      >
        {member && pastDay && (
          <>
            <DayMetrics day={pastDay} branchNames={branchNames(pastDay.branchIds)} />
            <PayDay key={pastDay.date} staffId={member.id} day={pastDay} canSettle={canSettle} />
          </>
        )}
      </BottomSheet>
    </WorkspacePage>
  );
}

export function OwnerBonusScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'BonusSettings'>) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const ownerId = useMockAppStore((s) => s.currentUser.id);
  const tiers = useOwnerBonusTiers(ownerId);
  const setTiers = useBonusSettingsStore((s) => s.setTiers);
  const [draft, setDraft] = useState(() => tiers.map((tier, id) => ({
    id, min: String(tier.min), max: tier.max === null ? '' : String(tier.max), rate: String(tier.rate),
  })));
  const [nextId, setNextId] = useState(tiers.length);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const fields = [['min', 'ui.payroll.bonusMin'], ['max', 'ui.payroll.bonusMax'], ['rate', 'ui.payroll.bonusRate']] as const;
  const values = draft.map(({ min, max, rate }) => ({
    min: min.trim() ? Number(min) : NaN,
    max: max.trim() ? Number(max) : null,
    rate: rate.trim() ? Number(rate) : NaN,
  }));
  const issues = validateBonusTiers(values);
  const save = () => {
    if (!setTiers(ownerId, values)) {
      setSaveAttempted(true);
      showToast({
        title: t(issues.includes('overlap') ? 'ui.payroll.bonusOverlap' : 'ui.payroll.bonusInvalid'),
        tone: 'warning',
      });
      return;
    }
    navigation.goBack();
  };
  return (
    <WorkspacePage title={t('ui.payroll.bonusSettings')} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="caption">{t('ui.payroll.bonusHint')}</AppText>
        <AppText variant="caption">{t('ui.payroll.bonusRangeHint')}</AppText>
        {draft.map((row, index) => {
          const tier = values[index]!;
          const issue = issues[index];
          const showIssue = issue === 'overlap' || (saveAttempted && issue === 'invalid');
          const rangeLabel = Number.isFinite(tier.min) && tier.min >= 0
            ? tier.max === null
              ? t('ui.payroll.bonusOpenRange', { amount: formatCurrency(tier.min) })
              : Number.isFinite(tier.max) && tier.max > tier.min
                ? t('ui.payroll.bonusClosedRange', { from: formatCurrency(tier.min), to: formatCurrency(tier.max) })
                : null
            : null;
          return (
            <Card key={row.id} style={styles.stack}>
              <View style={styles.row}>
                <AppText variant="bodyBold" style={styles.flex}>{rangeLabel ?? t('ui.payroll.bonus')}</AppText>
                <Pressable accessibilityRole="button" accessibilityLabel={t('ui.payroll.bonusRemove')}
                  style={styles.back} onPress={() => setDraft((items) => items.filter((item) => item.id !== row.id))}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </View>
              <View style={styles.metrics}>
                {fields.map(([field, label]) => (
                  <View key={field} style={styles.flex}>
                    <AppText variant="caption">{t(label)}</AppText>
                    <TextInput accessibilityLabel={t(label)} value={row[field]} keyboardType="decimal-pad"
                      placeholder={field === 'max' ? t('ui.payroll.bonusNoLimit') : undefined}
                      placeholderTextColor={colors.textMuted}
                      onChangeText={(value) => setDraft((items) => items.map((item) => item.id === row.id ? { ...item, [field]: value } : item))}
                      style={[styles.field, {
                        color: colors.text,
                        borderColor: showIssue && field !== 'rate' ? colors.danger : colors.border,
                        backgroundColor: colors.inputBackground,
                      }]} />
                  </View>
                ))}
              </View>
              {showIssue && <AppText variant="caption" tone="danger">
                {t(issue === 'overlap' ? 'ui.payroll.bonusOverlap' : 'ui.payroll.bonusInvalid')}
              </AppText>}
            </Card>
          );
        })}
        <Button label={t('ui.payroll.bonusAdd')} variant="secondary" leftIcon="add" onPress={() => {
          setDraft((items) => [...items, { id: nextId, min: '', max: '', rate: '' }]);
          setNextId(nextId + 1);
        }} />
        <Button label={t('common.save')} onPress={save} />
      </ScrollView>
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
  bonusLink: { minHeight: 44, maxWidth: '55%', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  bonusLinkLabel: { flexShrink: 1, textAlign: 'right' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  metric: { padding: spacing.sm, borderRadius: radius.md, justifyContent: 'space-between', gap: spacing.xs },
  metricLabel: { fontSize: 12, lineHeight: 17 },
  amount: { fontVariant: ['tabular-nums'] },
  workLocation: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  balance: { borderRadius: radius.md, borderWidth: 1, padding: spacing.md },
  balanceValue: { flexShrink: 1, textAlign: 'right' },
  total: { borderTopWidth: 1, paddingTop: spacing.sm },
  field: { minHeight: 44, marginTop: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radius.md },
});
