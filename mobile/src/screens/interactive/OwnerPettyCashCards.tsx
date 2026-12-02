import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { parseCashAmount, summarizePettyCash } from '../../features/salon/pettyCash';
import { roundMoney } from '../../features/salon/payroll';
import { useT } from '../../i18n';
import { useMockAppStore } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Button, Card, radius, spacing } from '../../ui';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable } from '../../utils/reportDates';

type Amounts = { opening?: string; closing?: string };

export function OwnerPettyCashCards({ branchId, date }: { branchId: string; date: string }) {
  const t = useT();
  const { colors } = useTheme();
  const isFocused = useIsFocused();
  const bookings = useMockAppStore((s) => s.bookings);
  const expenses = useMockAppStore((s) => s.dailyExpenses);
  const openings = useMockAppStore((s) => s.openingPettyCash);
  const adjustments = useMockAppStore((s) => s.closingPettyCashAdjustments);
  const savePettyCash = useMockAppStore((s) => s.updatePettyCash);
  const [draft, setDraft] = useState<Amounts | null>(null);
  const [invalid, setInvalid] = useState(false);
  const cash = useMemo(() => summarizePettyCash(branchId, date, bookings, expenses, openings, adjustments),
    [branchId, date, bookings, expenses, openings, adjustments]);
  const opening = draft?.opening === undefined ? cash.opening : parseCashAmount(draft.opening);
  const calculatedClosing = opening === null
    ? cash.closing
    : roundMoney(opening + cash.cashIncome - cash.expenseTotal + cash.adjustment);
  const closing = draft?.closing === undefined ? calculatedClosing : parseCashAmount(draft.closing);
  const dateLabel = formatIsoDateReadable(date);

  const save = () => {
    if (opening === null || closing === null) {
      setInvalid(true);
      return;
    }
    savePettyCash(branchId, date, {
      opening: draft?.opening === undefined ? undefined : opening,
      closing: draft?.closing === undefined ? undefined : closing,
    });
    setDraft(null);
  };

  const fields = [
    { key: 'opening', label: 'ui.expenses.opening', icon: 'wallet-outline' },
    { key: 'closing', label: 'ui.expenses.closing', icon: 'calculator-outline' },
  ] as const;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <AppText variant="bodyBold">{t('ui.expenses.pettyCash')}</AppText>
        <AppText variant="caption">{dateLabel}</AppText>
      </View>
      <View style={styles.cards}>
        {fields.map(({ key, label, icon }) => (
          <View key={key} style={styles.cardColumn}>
            <Card style={styles.card} padding="md" onPress={() => {
              setInvalid(false);
              setDraft({});
            }}>
              <View style={styles.cardHeader}>
                <View style={[styles.icon, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name={icon} size={18} color={colors.primary} />
                </View>
                <Ionicons name="create-outline" size={15} color={colors.textMuted} />
              </View>
              <AppText variant="caption" tone="secondary">{t(label)}</AppText>
              <AppText variant="bodyBold" style={styles.amount}>{formatCurrency(cash[key])}</AppText>
            </Card>
          </View>
        ))}
      </View>
      <BottomSheet
        visible={isFocused && draft !== null}
        onClose={() => setDraft(null)}
        title={t('ui.expenses.editPettyCash')}
        subtitle={dateLabel}
        footer={<Button onPress={save} label={t('common.save')} />}
      >
        {fields.map(({ key, label }) => (
          <View key={key} style={styles.field}>
            <AppText variant="bodyBold">{t(label)}</AppText>
            <TextInput
              accessibilityLabel={t(label)}
              keyboardType="decimal-pad"
              selectTextOnFocus
              value={draft?.[key] ?? String(key === 'opening' ? cash.opening : calculatedClosing)}
              onChangeText={(value) => {
                setInvalid(false);
                setDraft((previous) => ({ ...previous, [key]: value }));
              }}
              style={[styles.input, { backgroundColor: colors.inputBackground, color: colors.text, borderColor: colors.border }]}
            />
          </View>
        ))}
        <AppText variant="caption">{t('ui.expenses.closingHint')}</AppText>
        {invalid && <AppText variant="error">{t('ui.expenses.invalidAmount')}</AppText>}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  cards: { flexDirection: 'row', gap: spacing.sm },
  cardColumn: { flex: 1, minWidth: 0 },
  card: { gap: spacing.xs },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  icon: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  amount: { fontVariant: ['tabular-nums'] },
  field: { gap: spacing.xs },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md },
});
