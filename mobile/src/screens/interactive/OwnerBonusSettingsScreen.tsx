import { useQuery } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { type BonusTier } from '../../features/salon/payroll';
import { useInteractiveMode } from '../../store/interactiveStore';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppText } from '../../components/AppText';
import { useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { validateBonusTiers } from '../../features/salon/payroll';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useInteractiveStore } from '../../store/interactiveStore';
import { Button, Card, IconButton, Input, spacing, useToast } from '../../ui';
import { WorkspacePage } from './OwnerBarberDetailModal';

const fields = [['min', 'ui.payroll.bonusMin'], ['max', 'ui.payroll.bonusMax'], ['rate', 'ui.payroll.bonusRate']] as const;

export function OwnerBonusSettingsScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'BonusSettings'>) {
  const t = useT();
  const { showToast } = useToast();
  const ownerId = useInteractiveStore((state) => state.currentUser.id);
  const tiers = useOwnerBonusTiers(ownerId);
  const saveTiers = useInteractiveStore((state) => state.saveOwnerBonusTiers);
  const [draft, setDraft] = useState(() => tiers.map((tier, id) => ({
    id, min: String(tier.min), max: tier.max === null ? '' : String(tier.max), rate: String(tier.rate),
  })));
  const [nextId, setNextId] = useState(tiers.length);
  const [attempted, setAttempted] = useState(false);
  const demo = useInteractiveMode((state) => state.demo);
  const query = useQuery({ queryKey: ['bookee-bonus', ownerId], enabled: !demo && Boolean(ownerId),
    queryFn: () => bookee<BonusTier[]>('/owner/bonus-tiers') });
  useEffect(() => {
    if (!query.data) return;
    setDraft(query.data.map((tier, id) => ({ id, min: String(tier.min), max: tier.max === null ? '' : String(tier.max), rate: String(tier.rate) })));
    setNextId(query.data.length);
  }, [query.data]);
  const values = draft.map(({ min, max, rate }) => ({
    min: min.trim() ? Number(min) : NaN,
    max: max.trim() ? Number(max) : null,
    rate: rate.trim() ? Number(rate) : NaN,
  }));
  const issues = validateBonusTiers(values);

  const save = async () => {
    if (!(await saveTiers(values))) {
      setAttempted(true);
      return;
    }
    if (!demo) void query.refetch();
    showToast({ title: t('ui.payroll.bonusSaved'), tone: 'success' });
    navigation.goBack();
  };
  if (!demo && !query.data) return <WorkspacePage title={t('ui.payroll.bonusSettings')} onBack={navigation.goBack}>
    <AppText>{t(query.isError ? 'ui.expenses.saveUnavailable' : 'app.loading')}</AppText>
  </WorkspacePage>;
  return (
    <WorkspacePage title={t('ui.payroll.bonusSettings')} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="bodySmall">{t('ui.payroll.bonusHint')}</AppText>
        <AppText variant="caption">{t('ui.payroll.bonusRangeHint')}</AppText>
        {draft.map((row, index) => {
          const issue = issues[index];
          const showIssue = issue === 'overlap' || (attempted && issue === 'invalid');
          return <Card key={row.id} style={styles.range}>
            <View style={styles.row}>
              <AppText variant="bodyBold" style={styles.flex}>{t('ui.payroll.bonusRangeNumber', { number: index + 1 })}</AppText>
              <IconButton icon="trash-outline" variant="subtle" accessibilityLabel={t('ui.payroll.bonusRemove')}
                onPress={() => setDraft((rows) => rows.filter((item) => item.id !== row.id))} />
            </View>
            <View style={styles.row}>
              {fields.map(([field, label]) => <Input key={field} containerStyle={styles.flex}
                label={t(label)} value={row[field]} keyboardType="decimal-pad"
                placeholder={field === 'max' ? t('ui.payroll.bonusNoLimit') : undefined}
                onChangeText={(value) => setDraft((rows) => rows.map((item) => item.id === row.id ? { ...item, [field]: value } : item))} />)}
            </View>
            {showIssue && <AppText variant="caption" tone="danger">
              {t(issue === 'overlap' ? 'ui.payroll.bonusOverlap' : 'ui.payroll.bonusInvalid')}
            </AppText>}
          </Card>;
        })}
        <Button variant="secondary" label={t('ui.payroll.bonusAdd')} leftIcon="add-outline" onPress={() => {
          setDraft((rows) => [...rows, { id: nextId, min: '', max: '', rate: '' }]);
          setNextId(nextId + 1);
        }} />
        <Button label={t('common.save')} leftIcon="checkmark-outline" onPress={save} />
      </ScrollView>
    </WorkspacePage>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  range: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
});
