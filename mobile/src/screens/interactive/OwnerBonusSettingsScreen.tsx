import { useQuery, useQueryClient } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { type BonusTier } from '../../features/salon/payroll';
import { useInteractiveMode } from '../../store/interactiveStore';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppText } from '../../components/AppText';
import { useOwnerBonusTiers } from '../../features/salon/bonusSettingsStore';
import { validateBonusTiers } from '../../features/salon/payroll';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useInteractiveStore } from '../../store/interactiveStore';
import { Button, Card, IconButton, Input, spacing, useToast } from '../../ui';
import { formatCurrency } from '../../utils/format';
import { WorkspacePage } from './OwnerBarberDetailModal';

const fields = [['min', 'ui.payroll.bonusMin'], ['max', 'ui.payroll.bonusMax'], ['rate', 'ui.payroll.bonusRate']] as const;

export function OwnerBonusSettingsScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'BonusSettings'>) {
  const t = useT();
  const ownerId = useInteractiveStore((state) => state.currentUser.id);
  const tiers = useOwnerBonusTiers(ownerId);
  const demo = useInteractiveMode((state) => state.demo);
  const queryKey = ['bookee-bonus', ownerId];
  const query = useQuery({ queryKey, enabled: !demo && Boolean(ownerId), queryFn: () => bookee<BonusTier[]>('/owner/bonus-tiers') });
  const queryClient = useQueryClient();
  const saved = demo ? tiers : query.data;
  return <WorkspacePage title={t('ui.payroll.bonusSettings')} onBack={navigation.goBack}>
    {saved ? <BonusEditor key={ownerId} saved={saved} onSaved={(updated) => {
      if (!demo) queryClient.setQueryData(queryKey, updated);
    }} /> : query.isError ? <Button label={t('common.retry')} onPress={() => { void query.refetch(); }} />
      : <AppText>{t('app.loading')}</AppText>}
  </WorkspacePage>;
}

function BonusEditor({ saved, onSaved }: { saved: BonusTier[]; onSaved: (tiers: BonusTier[]) => void }) {
  const t = useT();
  const { showToast } = useToast();
  const saveTiers = useInteractiveStore((state) => state.saveOwnerBonusTiers);
  const [draft, setDraft] = useState(() => saved.map((tier, id) => ({
    id, min: String(tier.min), max: tier.max === null ? '' : String(tier.max), rate: String(tier.rate),
  })));
  const [nextId, setNextId] = useState(saved.length);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const values = draft.map(({ min, max, rate }) => ({
    min: min.trim() ? Number(min) : NaN,
    max: max.trim() ? Number(max) : null,
    rate: rate.trim() ? Number(rate) : NaN,
  }));
  const issues = validateBonusTiers(values);
  const sorted = [...values].sort((a, b) => a.min - b.min);
  const dirty = sorted.length !== saved.length || sorted.some((value, index) => {
    const previous = saved[index];
    return value.min !== previous.min || value.max !== previous.max || value.rate !== previous.rate;
  });

  const save = async () => {
    if (saving || !dirty) return;
    setAttempted(true);
    if (issues.some(Boolean)) return;
    setSaving(true);
    try {
      if (!(await saveTiers(sorted))) {
        showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
        return;
      }
      onSaved(sorted);
      setAttempted(false);
      showToast({ title: t('ui.payroll.bonusSaved'), tone: 'success' });
    } finally {
      setSaving(false);
    }
  };
  return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText variant="bodySmall">{t('ui.payroll.bonusHint')}</AppText>
        <AppText variant="caption">{t('ui.payroll.bonusRangeHint')}</AppText>
        {draft.map((row, index) => {
          const issue = issues[index];
          const showIssue = issue === 'overlap' || (attempted && issue === 'invalid');
          const { min, max, rate } = values[index];
          const range = max === null ? t('ui.payroll.bonusOpenRange', { amount: formatCurrency(min) })
            : t('ui.payroll.bonusClosedRange', { from: formatCurrency(min), to: formatCurrency(max) });
          return <Card key={row.id} style={styles.range}>
            <View style={styles.row}>
              <AppText variant="bodyBold" style={styles.flex}>{issue === 'invalid' ? t('ui.payroll.bonusRangeNumber', { number: index + 1 }) : range}</AppText>
              {issue !== 'invalid' && <AppText variant="bodyBold" tone="primary">{t('ui.payroll.bonusWithRate', { rate })}</AppText>}
              <IconButton icon="trash-outline" variant="subtle" disabled={saving} accessibilityLabel={t('ui.payroll.bonusRemove')}
                onPress={() => setDraft((rows) => rows.filter((item) => item.id !== row.id))} />
            </View>
            <View style={styles.row}>
              {fields.map(([field, label]) => <Input key={field} containerStyle={styles.flex}
                label={t(label)} value={row[field]} keyboardType="decimal-pad" editable={!saving}
                placeholder={field === 'max' ? t('ui.payroll.bonusNoLimit') : undefined}
                onChangeText={(value) => setDraft((rows) => rows.map((item) => item.id === row.id ? { ...item, [field]: value } : item))} />)}
            </View>
            {showIssue && <AppText variant="caption" tone="danger">
              {t(issue === 'overlap' ? 'ui.payroll.bonusOverlap' : 'ui.payroll.bonusInvalid')}
            </AppText>}
          </Card>;
        })}
        <Button variant="secondary" disabled={saving} label={t('ui.payroll.bonusAdd')} leftIcon="add-outline" onPress={() => {
          setDraft((rows) => [...rows, { id: nextId, min: '', max: '', rate: '' }]);
          setNextId(nextId + 1);
        }} />
        {dirty && <Button label={t('common.save')} loading={saving} leftIcon="checkmark-outline" onPress={save} />}
      </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  range: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
});
