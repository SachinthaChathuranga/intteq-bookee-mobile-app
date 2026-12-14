import { expenseModel, useBookeeExpenses } from '../../features/salon/bookeeMoney';
import { useInteractiveMode } from '../../store/interactiveStore';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { WorkspacePage } from './OwnerBarberDetailModal';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { type ExpenseCategory } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Button, Card, ConfirmationDialog, IconButton, Input, haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable } from '../../utils/reportDates';
import { canRecordExpenseOn, canViewExpenseOn, parseCashAmount, summarizePettyCash } from '../../features/salon/pettyCash';
import { roundMoney } from '../../features/salon/payroll';
import { canAccessCashier, canManageBranch, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';

const CATEGORIES: ExpenseCategory[] = ['TEA', 'UTILITIES', 'CLEANING', 'PRODUCTS', 'OTHER'];

export function OwnerExpensesScreen({ navigation, route }: NativeStackScreenProps<InteractiveStackParams, 'Expenses'>) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const role = useInteractiveStore((state) => state.role);
  const user = useInteractiveStore((state) => state.currentUser);
  const member = useInteractiveStore(getStaffWorkspaceMember);
  const branch = useInteractiveStore((state) => state.branches.find((item) => item.id === route.params.branchId));
  const bookings = useInteractiveStore((state) => state.bookings);
  const payouts = useInteractiveStore((state) => state.barberPayouts);
  const expenses = useInteractiveStore((state) => state.dailyExpenses);
  const openings = useInteractiveStore((state) => state.openingPettyCash);
  const adjustments = useInteractiveStore((state) => state.closingPettyCashAdjustments);
  const addExpense = useInteractiveStore((state) => state.addDailyExpense);
  const voidExpense = useInteractiveStore((state) => state.voidExpense);
  const verifications = useInteractiveStore((state) => state.cashierVerifications);
  const [category, setCategory] = useState<ExpenseCategory>('TEA');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingVoid, setPendingVoid] = useState<string | null>(null);
  const today = getLocalTodayIso();
  const date = route.params.date ?? today;
  const demo = useInteractiveMode((state) => state.demo);
  const expenseQuery = useBookeeExpenses(route.params.branchId, date, Boolean(branch) && canViewExpenseOn(role, date, today));
  const closed = expenseQuery.data?.closed ?? Boolean(verifications[`${route.params.branchId}:${date}`]);
  const canAdd = !demo ? Boolean(expenseQuery.data?.canAdd) : !closed && !branch?.archived && canRecordExpenseOn(role, date, today);

  const allowed = branch && (role === 'manager' || role === 'owner'
    ? canAccessCashier(role, member, branch, user.id) : canManageBranch(role, member, branch.id));
  if (!canViewExpenseOn(role, date, today) || !branch || !allowed) {
    return <WorkspacePage title={t('ui.expenses.title')} onBack={navigation.goBack}>{null}</WorkspacePage>;
  }

  const entries = !demo ? (expenseQuery.data?.entries ?? []).map((entry) => expenseModel(entry, branch.id)) : expenses.filter((expense) => expense.branchId === branch.id && expense.date === date);
  const total = expenseQuery.data?.totalLkr ?? roundMoney(entries.reduce((sum, expense) => sum + (expense.voidedBy ? 0 : expense.amount), 0));
  const cash = !demo ? expenseQuery.data?.cash && { closing: expenseQuery.data.cash.cashInDrawerLkr } : canAccessCashier(role, member, branch, user.id)
    ? summarizePettyCash(branch.id, date, bookings, expenses, openings, adjustments, payouts)
    : null;

  if (!demo && !expenseQuery.data) return <WorkspacePage title={t('ui.expenses.title')} onBack={navigation.goBack}>
    {expenseQuery.isError ? <View style={styles.content}>
      <AppText variant="caption">{t('common.error.generic')}</AppText>
      <Button variant="secondary" label={t('common.retry')} onPress={() => { void expenseQuery.refetch(); }} />
    </View> : <AppText style={styles.entriesHeading}>{t('app.loading')}</AppText>}
  </WorkspacePage>;

  const saveExpense = async () => {
    if (saving) return;
    const value = parseCashAmount(amount);
    if (value === null || value <= 0) {
      showToast({ title: t('ui.expenses.invalidAmount'), tone: 'warning' });
      return;
    }
    setSaving(true);
    try {
      if (!(await addExpense({ branchId: branch.id, date, category, amount: value, note: note.trim() }))) {
        showToast({ title: t('ui.expenses.saveUnavailable'), tone: 'warning' });
        return;
      }
      setAmount('');
      setNote('');
      haptics.success();
      showToast({ title: t('ui.expenses.saved'), tone: 'success' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkspacePage title={t('ui.expenses.title')} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="caption">{branch.name} · {formatIsoDateReadable(date)}</AppText>
        {cash && <Card padding="md" style={styles.hero}>
          <View style={styles.flex}>
            <AppText variant="caption">{t('ui.expenses.cashInDrawer')}</AppText>
            <AppText variant="heading2" tone={cash.closing < 0 ? 'danger' : 'default'}>{formatCurrency(cash.closing)}</AppText>
          </View>
          <View style={[styles.totalSide, { borderLeftColor: colors.divider }]}>
            <AppText variant="caption" style={styles.end}>{t('ui.expenses.dayTotal')}</AppText>
            <AppText variant="bodyBold" tone="danger" style={styles.end}>{formatCurrency(total)}</AppText>
          </View>
        </Card>}
        {canAdd ? <Card padding="md" style={styles.form}>
          <View style={styles.row}>
            <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
            <View style={styles.flex}>
              <AppText variant="bodyBold">{t('ui.expenses.add')}</AppText>
              <AppText variant="caption">{t('ui.expenses.addedBy', { name: user.name })}</AppText>
            </View>
          </View>
          <View style={styles.categories}>
            {CATEGORIES.map((item) => {
              const selected = category === item;
              return <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                onPress={() => setCategory(item)} style={[styles.category, {
                  backgroundColor: selected ? colors.primaryLight : colors.inputBackground,
                  borderColor: selected ? colors.primaryBorder : colors.border,
                }]}>
                <AppText variant="label" tone={selected ? 'primary' : 'secondary'}>{t(`ui.expenses.category.${item}`)}</AppText>
              </Pressable>;
            })}
          </View>
          <Input label={t('ui.expenses.amount')} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Input label={t('ui.expenses.note')} value={note} onChangeText={setNote} />
          <Button onPress={saveExpense} loading={saving} disabled={saving} leftIcon="checkmark-outline" label={t('ui.expenses.save')} />
        </Card> : <AppText variant="caption">{t(closed ? 'ui.audit.drawerClosed' : 'ui.expenses.dateReadOnly')}</AppText>}
        <Card padding="none">
          <AppText variant="bodyBold" style={styles.entriesHeading}>{t('ui.expenses.entries')}</AppText>
          {entries.length ? entries.map((expense) => (
            <View key={expense.id} style={[styles.expenseRow, { borderTopColor: colors.divider }]}>
              <View style={styles.expenseText}>
                <AppText variant="bodyBold">{t(`ui.expenses.category.${expense.category}`)}</AppText>
                {!!expense.note && <AppText variant="caption">{expense.note}</AppText>}
                <AppText variant="caption" tone="muted">{expense.createdBy
                  ? t('ui.expenses.addedBy', { name: expense.createdBy.name })
                  : t('ui.expenses.authorUnknown')}</AppText>
                {expense.voidedBy && <AppText variant="caption" tone="muted">{t('ui.audit.voided', { name: expense.voidedBy.name })}</AppText>}
              </View>
              <AppText variant="bodyBold" tone={expense.voidedBy ? 'muted' : 'danger'} style={styles.end}>{formatCurrency(expense.amount)}</AppText>
              {(demo ? role === 'owner' && !closed : expenseQuery.data?.canVoid) && !expense.voidedBy && <IconButton icon="close-circle-outline" variant="subtle"
                accessibilityLabel={t('ui.audit.voidExpense')} onPress={() => setPendingVoid(expense.id)} />}
            </View>
          )) : <AppText variant="caption" style={styles.entriesHeading}>{t('ui.expenses.empty')}</AppText>}
          <View style={[styles.expenseRow, { backgroundColor: colors.surfaceMuted, borderTopColor: colors.divider }]}>
            <AppText variant="bodyBold" style={styles.flex}>{t('ui.expenses.total')}</AppText>
            <AppText variant="bodyBold" tone="danger" style={styles.end}>{formatCurrency(total)}</AppText>
          </View>
        </Card>
      </ScrollView>
      <ConfirmationDialog visible={pendingVoid !== null} title={t('ui.audit.voidExpense')} description={t('ui.audit.voidConfirm')}
        cancelLabel={t('common.cancel')} confirmLabel={t('ui.audit.voidExpense')} onCancel={() => setPendingVoid(null)}
        onConfirm={async () => {
          const saved = pendingVoid !== null && (await voidExpense(pendingVoid, branch.id));
          setPendingVoid(null);
          showToast({ title: t(saved ? 'ui.audit.entryVoided' : 'ui.audit.changeUnavailable'), tone: saved ? 'success' : 'warning' });
        }} />
    </WorkspacePage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  totalSide: { flex: 1, minWidth: 0, borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: spacing.md, gap: spacing.xs },
  end: { textAlign: 'right', fontVariant: ['tabular-nums'], flexShrink: 1 },
  form: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  category: { borderWidth: 1, borderRadius: radius.full, minHeight: 36, paddingHorizontal: spacing.md, justifyContent: 'center' },
  entriesHeading: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  expenseText: { flex: 1, minWidth: 0, gap: spacing.xs },
  expenseRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.md, paddingVertical: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
