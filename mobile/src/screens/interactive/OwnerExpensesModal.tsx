import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { WorkspacePage } from './OwnerBarberDetailModal';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore, type ExpenseCategory } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Button, Card, getShadow, haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { summarizePettyCash } from '../../features/salon/pettyCash';
import { canManageBranch, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';

const CATEGORIES: ExpenseCategory[] = ['TEA', 'UTILITIES', 'CLEANING', 'PRODUCTS', 'OTHER'];

export function OwnerExpensesScreen({ navigation, route }: NativeStackScreenProps<InteractiveStackParams, 'Expenses'>) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const role = useMockAppStore((s) => s.role);
  const member = useMockAppStore(getStaffWorkspaceMember);
  const branches = useMockAppStore((s) => s.branches);
  const bookings = useMockAppStore((s) => s.bookings);
  const expenses = useMockAppStore((s) => s.dailyExpenses);
  const openings = useMockAppStore((s) => s.openingPettyCash);
  const adjustments = useMockAppStore((s) => s.closingPettyCashAdjustments);
  const addExpense = useMockAppStore((s) => s.addDailyExpense);
  const [category, setCategory] = useState<ExpenseCategory>('TEA');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const today = getLocalTodayIso();
  const branch = branches.find((b) => b.id === route.params.branchId);
  if (!branch || !canManageBranch(role, member, branch.id)) return <WorkspacePage title={t('ui.expenses.title')} onBack={navigation.goBack}>{null}</WorkspacePage>;
  const todayExpenses = expenses.filter((e) => e.branchId === branch.id && e.date === today);
  const cash = role === 'owner' ? summarizePettyCash(branch.id, today, bookings, expenses, openings, adjustments) : null;
  const monthExpenses = cash ? expenses.filter((e) => e.branchId === branch.id && e.date.slice(0, 7) === today.slice(0, 7)).reduce((sum, e) => sum + e.amount, 0) : 0;

  const saveExpense = () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      showToast({ title: t('ui.expenses.invalidAmount'), tone: 'warning' });
      return;
    }
    if (!addExpense({ branchId: branch.id, date: getLocalTodayIso(), category, amount: value, note: note.trim() })) {
      showToast({ title: t('ui.expenses.saveUnavailable'), tone: 'warning' });
      return;
    }
    setAmount('');
    setNote('');
    haptics.success();
    showToast({ title: t('ui.expenses.saved'), tone: 'success' });
  };

  return <WorkspacePage title={t('ui.expenses.title')} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="caption">{branch.name}</AppText>
        {cash && <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }, getShadow(colors, 'sm')]}>
          <AppText variant="caption">{t('ui.expenses.closing')}</AppText>
          <AppText variant="heading1">{formatCurrency(cash.closing)}</AppText>
          <View style={styles.heroRow}>
            <View style={styles.flex}><AppText variant="caption">{t('ui.expenses.cashIncome')}</AppText><AppText variant="bodyBold">{formatCurrency(cash.cashIncome)}</AppText></View>
            <View style={styles.flex}><AppText variant="caption">{t('ui.expenses.todayTotal')}</AppText><AppText variant="bodyBold">{formatCurrency(cash.expenseTotal)}</AppText></View>
          </View>
        </View>}
        <Card padding="md" style={styles.form}>
          <View style={styles.row}><Ionicons name="add-circle-outline" size={20} color={colors.primary} /><AppText variant="bodyBold">{t('ui.expenses.add')}</AppText></View>
          <View style={styles.categories}>
            {CATEGORIES.map((item) => {
              const selected = category === item;
              return <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setCategory(item)}
                style={[styles.category, { backgroundColor: selected ? colors.primaryLight : colors.inputBackground, borderColor: selected ? colors.primary : colors.border }]}>
                <AppText variant="label" tone={selected ? 'primary' : 'secondary'}>{t(`ui.expenses.category.${item}`)}</AppText>
              </Pressable>;
            })}
          </View>
          <TextInput accessibilityLabel={t('ui.expenses.amount')} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder={t('ui.expenses.amount')} placeholderTextColor={colors.placeholder} style={[styles.input, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]} />
          <TextInput accessibilityLabel={t('ui.expenses.note')} value={note} onChangeText={setNote} placeholder={t('ui.expenses.note')} placeholderTextColor={colors.placeholder} style={[styles.input, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]} />
          <Button onPress={saveExpense} leftIcon="checkmark-outline" label={t('ui.expenses.save')} />
        </Card>
        <Card padding="md" style={styles.form}>
          <AppText variant="bodyBold">{t('ui.expenses.todayList')}</AppText>
          {todayExpenses.length ? todayExpenses.map((e) => <View key={e.id} style={[styles.expenseRow, { borderTopColor: colors.divider }]}><View style={styles.flex}><AppText variant="bodyBold" style={{ fontSize: 12 }}>{t(`ui.expenses.category.${e.category}`)}</AppText>{e.note ? <AppText variant="caption">{e.note}</AppText> : null}</View><AppText variant="bodyBold" style={{ color: colors.danger }}>{formatCurrency(e.amount)}</AppText></View>) : <AppText variant="caption">{t('ui.expenses.empty')}</AppText>}
          {cash && <View style={[styles.expenseRow, { borderTopColor: colors.divider }]}><AppText variant="bodyBold">{t('ui.expenses.monthTotal')}</AppText><AppText variant="bodyBold">{formatCurrency(monthExpenses)}</AppText></View>}
        </Card>
      </ScrollView>
  </WorkspacePage>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  hero: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  heroRow: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm },
  form: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { minHeight: 44, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  category: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  expenseRow: { borderTopWidth: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
});
