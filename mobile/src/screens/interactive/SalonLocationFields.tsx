import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { MAX_SIGNUP_LOCATIONS, type SalonLocationDraft } from '../../features/salon/onboarding';
import { useT } from '../../i18n';
import { Button, Card, Input, LocationMapPicker, SegmentedControl, spacing } from '../../ui';

const emptyLocation: SalonLocationDraft = { name: '', location: null };

export function useSalonLocations() {
  const [multiple, setMultiple] = useState(false);
  const [countText, setCountText] = useState('2');
  const [drafts, setDrafts] = useState<Record<number, SalonLocationDraft>>({});
  const count = multiple ? Number(countText) : 1;
  const validCount = !multiple || (count >= 2 && count <= MAX_SIGNUP_LOCATIONS && Number.isInteger(count));
  const locations = validCount ? Array.from({ length: count }, (_, index) => drafts[index] ?? emptyLocation) : [];
  const update = (index: number, patch: Partial<SalonLocationDraft>) => setDrafts((previous) => ({
    ...previous,
    [index]: { ...(previous[index] ?? emptyLocation), ...patch },
  }));
  return { multiple, setMultiple, countText, setCountText, locations, validCount, update };
}

export function SalonLocationFields({ model }: { model: ReturnType<typeof useSalonLocations> }) {
  const t = useT();
  const [mapIndex, setMapIndex] = useState<number | null>(null);
  return (
    <View style={styles.stack}>
      <AppText variant="bodyBold">{t('ui.salon.multipleQuestion')}</AppText>
      <SegmentedControl options={[
        { key: 'one', label: t('ui.salon.oneLocation') },
        { key: 'multiple', label: t('ui.salon.multipleLocations') },
      ]} value={model.multiple ? 'multiple' : 'one'} onChange={(key) => model.setMultiple(key === 'multiple')} />
      {model.multiple && (
        <Input label={t('ui.salon.branchCount')} value={model.countText} keyboardType="number-pad" maxLength={2}
          onChangeText={(value) => model.setCountText(value.replace(/\D/g, ''))}
          error={model.validCount ? undefined : t('ui.salon.branchCountError', { max: MAX_SIGNUP_LOCATIONS })} />
      )}
      {model.locations.map((draft, index) => (
        <Card key={index} style={styles.stack}>
          <AppText variant="bodyBold">{model.multiple
            ? t('ui.salon.branchNumber', { count: index + 1 }) : t('ui.location.salonExactLocationLabel')}</AppText>
          {model.multiple && <Input label={t('ui.salon.branchName')} value={draft.name}
            onChangeText={(name) => model.update(index, { name })} />}
          {draft.location && <AppText variant="caption">{draft.location.label}</AppText>}
          <Button label={t('ui.location.pickOnMapBtn')} variant="secondary" leftIcon="map-outline" size="sm"
            onPress={() => setMapIndex(index)} />
        </Card>
      ))}
      <LocationMapPicker visible={mapIndex !== null}
        initialLocation={mapIndex === null ? null : model.locations[mapIndex]?.location}
        title={t('ui.location.salonExactLocationLabel')} subtitle={t('ui.location.salonExactHint')}
        onClose={() => setMapIndex(null)} onConfirm={(location) => {
          if (mapIndex !== null) model.update(mapIndex, { location });
          setMapIndex(null);
        }} />
    </View>
  );
}

const styles = StyleSheet.create({ stack: { gap: spacing.sm } });
