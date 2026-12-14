import { monthlyFinance, useBookeeReports } from '../../features/salon/bookeeMoney';
import { useInteractiveMode } from '../../store/interactiveStore';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { summarizeMonthlyFinances } from '../../features/salon/branchReports';
import { isOwnedBranch } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Button, Card, IconButton, radius, spacing } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateShort } from '../../utils/reportDates';
import { WorkspacePage } from './OwnerBarberDetailModal';

const columns = [
  { key: 'income', label: 'ui.owner.incomeShort', tone: 'success' },
  { key: 'payments', label: 'ui.owner.staffPayments', tone: 'default' },
  { key: 'expenses', label: 'ui.expenses.dayTotal', tone: 'danger' },
  { key: 'advances', label: 'ui.payroll.advances', tone: 'default' },
] as const;

export function OwnerMonthlyFinancesScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'MonthlyFinances'>) {
  const t = useT();
  const { colors } = useTheme();
  const language = useSettingsStore((state) => state.language) ?? 'en';
  const role = useInteractiveStore((state) => state.role);
  const user = useInteractiveStore((state) => state.currentUser);
  const allBranches = useInteractiveStore((state) => state.branches);
  const bookings = useInteractiveStore((state) => state.bookings);
  const expenses = useInteractiveStore((state) => state.dailyExpenses);
  const payouts = useInteractiveStore((state) => state.barberPayouts);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchPicker, setBranchPicker] = useState(false);
  const [offset, setOffset] = useState(0);
  const today = getLocalTodayIso();
  const { start, end, label } = getMonth(today, offset, language);
  const branches = useMemo(() => allBranches.filter((branch) => isOwnedBranch(branch, user.id)), [allBranches, user.id]);
  const selected = branches.find((branch) => branch.id === branchId);
  const demo = useInteractiveMode((state) => state.demo);
  const query = useBookeeReports(start, end, branchId, role === 'owner');
  const demoReport = useMemo(() => summarizeMonthlyFinances({
    branchIds: selected ? [selected.id] : branches.map((branch) => branch.id),
    startIso: start, endIso: end, bookings, expenses, payouts,
  }), [selected, branches, start, end, bookings, expenses, payouts]);

  const report = demo ? demoReport : query.data && monthlyFinance(query.data);

  return (
    <WorkspacePage title={t('ui.owner.monthlyFinances')} onBack={navigation.goBack}>
      {role === 'owner' && <>
        <ScrollView contentContainerStyle={styles.content}>
          <Button variant="secondary" label={selected?.name ?? t('ui.owner.allBranches')}
            leftIcon="storefront-outline" rightIcon="chevron-down" onPress={() => setBranchPicker(true)} />
          <View style={styles.heading}>
            <IconButton icon="chevron-back" variant="subtle" accessibilityLabel={t('ui.payroll.previousPeriod')}
              onPress={() => setOffset((current) => current + 1)} />
            <AppText variant="heading3" style={styles.month}>{label}</AppText>
            <IconButton icon="chevron-forward" variant="subtle" accessibilityLabel={t('ui.payroll.nextPeriod')}
              disabled={offset === 0} onPress={() => setOffset((current) => current - 1)} />
          </View>
          {!report && (query.isError ? <Card style={styles.stack}>
            <AppText variant="caption">{t('common.error.generic')}</AppText>
            <Button variant="secondary" label={t('common.retry')} onPress={() => { void query.refetch(); }} />
          </Card> : <AppText>{t('app.loading')}</AppText>)}
          {report && <><Card padding="none">
            <AppText variant="bodyBold" style={styles.cell}>{t('ui.expenses.monthTotal')}</AppText>
            {columns.map(({ key, label: columnLabel, tone }) => <View key={key}
              style={[styles.totalRow, { borderTopColor: colors.divider }]}>
              <AppText variant="body" style={styles.main}>{t(columnLabel)}</AppText>
              <AppText variant="bodyBold" tone={tone} style={styles.amount}>{formatCurrency(report.totals[key])}</AppText>
            </View>)}
          </Card>
          <AppText variant="heading3">{t('ui.owner.dailyFinances')}</AppText>
          {report.days.length > 0 ? <Card padding="none" style={styles.table}>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View accessibilityRole="summary">
                <View style={[styles.tableRow, { backgroundColor: colors.surfaceMuted }]}>
                  <AppText variant="label" style={[styles.cell, styles.date]}>{t('ui.payroll.date')}</AppText>
                  {columns.map(({ key, label: columnLabel }) => <AppText key={key} variant="label"
                    style={[styles.cell, styles.amount, styles.column]}>{t(columnLabel)}</AppText>)}
                </View>
                {report.days.map((day) => <View key={day.date} style={[styles.tableRow, { borderTopColor: colors.divider }]}>
                  <AppText variant="bodyBold" style={[styles.cell, styles.date]}>{formatIsoDateShort(day.date)}</AppText>
                  {columns.map(({ key, tone }) => <AppText key={key} variant="bodySmall" tone={tone}
                    style={[styles.cell, styles.amount, styles.column]}>{formatCurrency(day[key])}</AppText>)}
                </View>)}
              </View>
            </ScrollView>
          </Card> : <Card><AppText variant="caption">{t('ui.owner.noMonthlyFinances')}</AppText></Card>}
          </>}
        </ScrollView>
        <BottomSheet visible={branchPicker} onClose={() => setBranchPicker(false)} title={t('ui.owner.branchFilter')}>
          {[{ id: null, name: t('ui.owner.allBranches') }, ...branches].map((branch) => {
            const active = branch.id === (selected?.id ?? null);
            return <Pressable key={branch.id ?? 'all'} accessibilityRole="radio" accessibilityState={{ checked: active }}
              onPress={() => { setBranchId(branch.id); setBranchPicker(false); }}
              style={[styles.branchOption, { backgroundColor: active ? colors.primaryLight : colors.surfaceMuted }]}>
              <AppText variant="bodyBold" style={styles.main}>{branch.name}</AppText>
              {active && <Ionicons name="checkmark" color={colors.primary} size={18} />}
            </Pressable>;
          })}
        </BottomSheet>
      </>}
    </WorkspacePage>
  );
}

function getMonth(today: string, offset: number, language: string) {
  const date = new Date(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() - offset;
  const first = new Date(Date.UTC(year, month, 1));
  return {
    start: first.toISOString().slice(0, 10),
    end: offset === 0 ? today : new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first),
  };
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  stack: { gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  month: { flex: 1, textAlign: 'center' },
  main: { flex: 1, minWidth: 0 },
  cell: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, padding: spacing.md },
  table: { overflow: 'hidden' },
  tableRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  date: { width: 84 },
  column: { width: 112 },
  amount: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  branchOption: { minHeight: 44, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md },
});
