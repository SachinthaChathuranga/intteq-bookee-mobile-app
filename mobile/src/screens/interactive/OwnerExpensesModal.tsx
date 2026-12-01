import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore, type ExpenseCategory } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { getBookingIsoDate } from '../../utils/reportDates';

const CATEGORIES: ExpenseCategory[] = ['TEA', 'UTILITIES', 'CLEANING', 'PRODUCTS', 'OTHER'];

export function OwnerExpensesModal({ visible, onClose, initialBranchId }: { visible: boolean; onClose: () => void; initialBranchId: string | null }) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const branches = useMockAppStore((s) => s.branches);
  const bookings = useMockAppStore((s) => s.bookings);
  const expenses = useMockAppStore((s) => s.dailyExpenses);
  const openings = useMockAppStore((s) => s.openingPettyCash);
  const addExpense = useMockAppStore((s) => s.addDailyExpense);
  const setOpening = useMockAppStore((s) => s.setOpeningPettyCash);
  const [category, setCategory] = useState<ExpenseCategory>('TEA');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [openingDraft, setOpeningDraft] = useState('');
  const today = getLocalTodayIso();
  const branch = branches.find((b) => b.id === initialBranchId) ?? branches[0];
  if (!branch) return null;
  const todayExpenses = expenses.filter((e) => e.branchId === branch.id && e.date === today);
  const expenseTotal = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const cashIncome = bookings.filter((b) => b.branchId === branch.id && getBookingIsoDate(b) === today && b.status === 'COMPLETED' && b.paymentMethod === 'CASH').reduce((sum, b) => sum + b.amount, 0);
  const previous = new Date(`${today}T12:00:00`);
  previous.setDate(previous.getDate() - 1);
  const yesterday = previous.toISOString().slice(0, 10);
  const previousExpenses = expenses.filter((e) => e.branchId === branch.id && e.date === yesterday).reduce((sum, e) => sum + e.amount, 0);
  const previousCash = bookings.filter((b) => b.branchId === branch.id && getBookingIsoDate(b) === yesterday && b.status === 'COMPLETED' && b.paymentMethod === 'CASH').reduce((sum, b) => sum + b.amount, 0);
  const previousClosing = (openings[`${branch.id}:${yesterday}`] ?? 0) + previousCash - previousExpenses;
  const opening = openings[`${branch.id}:${today}`] ?? previousClosing;
  const closing = opening + cashIncome - expenseTotal;
  const monthExpenses = expenses.filter((e) => e.branchId === branch.id && e.date.slice(0, 7) === today.slice(0, 7)).reduce((sum, e) => sum + e.amount, 0);

  return <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={onClose} style={[styles.back, { backgroundColor: colors.surfaceMuted }]} accessibilityRole="button" accessibilityLabel={t('common.back')}>
          <Ionicons name="arrow-back" size={19} color={colors.text} />
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="heading3">{t('ui.expenses.title')}</AppText>
          <AppText variant="caption">{t('ui.expenses.subtitle')}</AppText>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="caption">{branch.name}</AppText>
        <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText variant="caption">{t('ui.expenses.closing')}</AppText>
          <AppText variant="heading1">{formatCurrency(closing)}</AppText>
          <View style={styles.heroRow}>
            <View style={styles.flex}><AppText variant="caption">{t('ui.expenses.cashIncome')}</AppText><AppText variant="bodyBold">{formatCurrency(cashIncome)}</AppText></View>
            <View style={styles.flex}><AppText variant="caption">{t('ui.expenses.todayTotal')}</AppText><AppText variant="bodyBold">{formatCurrency(expenseTotal)}</AppText></View>
          </View>
        </View>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText variant="bodyBold">{t('ui.expenses.opening')}</AppText>
          <AppText variant="caption">{t('ui.expenses.openingHint')}</AppText>
          <View style={styles.inputRow}>
            <TextInput keyboardType="decimal-pad" value={openingDraft} onChangeText={setOpeningDraft} placeholder={String(opening)} placeholderTextColor={colors.placeholder} style={[styles.input, styles.flex, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]} />
            <Pressable onPress={() => { const value = Number(openingDraft); if (!Number.isFinite(value) || value < 0 || !openingDraft.trim()) return showToast({ title: t('ui.expenses.invalidAmount'), tone: 'warning' }); setOpening(branch.id, today, value); setOpeningDraft(''); haptics.success(); }} style={[styles.action, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('common.save')}</AppText></Pressable>
          </View>
        </View>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.row}><Ionicons name="add-circle-outline" size={20} color={colors.primary} /><AppText variant="bodyBold">{t('ui.expenses.add')}</AppText></View>
          <View style={styles.categories}>{CATEGORIES.map((item) => <Pressable key={item} onPress={() => setCategory(item)} style={[styles.category, { backgroundColor: category === item ? colors.primaryLight : colors.inputBackground, borderColor: category === item ? colors.primary : colors.border }]}><AppText variant="label" style={{ color: category === item ? colors.primary : colors.textSecondary, fontSize: 11 }}>{t(`ui.expenses.category.${item}`)}</AppText></Pressable>)}</View>
          <TextInput keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder={t('ui.expenses.amount')} placeholderTextColor={colors.placeholder} style={[styles.input, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]} />
          <TextInput value={note} onChangeText={setNote} placeholder={t('ui.expenses.note')} placeholderTextColor={colors.placeholder} style={[styles.input, { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.border }]} />
          <Pressable onPress={() => { const value = Number(amount); if (!Number.isFinite(value) || value <= 0) return showToast({ title: t('ui.expenses.invalidAmount'), tone: 'warning' }); addExpense({ branchId: branch.id, date: today, category, amount: value, note: note.trim() }); setAmount(''); setNote(''); haptics.success(); showToast({ title: t('ui.expenses.saved'), tone: 'success' }); }} style={[styles.wideAction, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('ui.expenses.save')}</AppText></Pressable>
        </View>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText variant="bodyBold">{t('ui.expenses.todayList')}</AppText>
          {todayExpenses.length ? todayExpenses.map((e) => <View key={e.id} style={[styles.expenseRow, { borderTopColor: colors.divider }]}><View style={styles.flex}><AppText variant="bodyBold" style={{ fontSize: 12 }}>{t(`ui.expenses.category.${e.category}`)}</AppText>{e.note ? <AppText variant="caption">{e.note}</AppText> : null}</View><AppText variant="bodyBold" style={{ color: colors.danger }}>{formatCurrency(e.amount)}</AppText></View>) : <AppText variant="caption">{t('ui.expenses.empty')}</AppText>}
          <View style={[styles.expenseRow, { borderTopColor: colors.divider }]}><AppText variant="bodyBold">{t('ui.expenses.monthTotal')}</AppText><AppText variant="bodyBold">{formatCurrency(monthExpenses)}</AppText></View>
        </View>
      </ScrollView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, header: { padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderBottomWidth: 1 }, back: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }, content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }, hero: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }, heroRow: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm }, card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm }, row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, inputRow: { flexDirection: 'row', gap: spacing.sm }, input: { minHeight: 44, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md }, action: { minWidth: 80, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }, categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }, category: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm }, wideAction: { minHeight: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }, expenseRow: { borderTopWidth: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
});
