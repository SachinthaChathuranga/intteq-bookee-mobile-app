import { useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { getSalonStatus, validateSalonLocations } from '../../features/salon/onboarding';
import { useT } from '../../i18n';
import { useMockAppStore, type SalonBranch } from '../../store/mockAppStore';
import { isValidSlMobile } from '../../utils/phone';
import { BottomSheet, Button, Card, ConfirmationDialog, Input, SegmentedControl, spacing, StatusDotLabel, useToast } from '../../ui';
import { SalonLocationFields, useSalonLocations } from './SalonLocationFields';

const salonStatusLabels = {
  PENDING: 'ui.salon.pendingApproval',
  ON_HOLD: 'ui.salon.onHold',
  PUBLISHED: 'ui.salon.live',
  REJECTED: 'ui.salon.rejected',
} as const;

export function SuperAdminWorkspace() {
  const t = useT();
  const navigation = useNavigation<NativeStackNavigationProp<InteractiveStackParams>>();
  const signOut = useMockAppStore((state) => state.signOutToAuth);
  const switchRole = useMockAppStore((state) => state.switchRole);
  const branches = useMockAppStore((state) => state.branches);
  const users = useMockAppStore((state) => state.registeredUsers);
  const review = useMockAppStore((state) => state.reviewSalon);
  const rename = useMockAppStore((state) => state.renameSalon);
  const { showToast } = useToast();
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<'requests' | 'published' | 'rejected'>('requests');
  const [editing, setEditing] = useState<SalonBranch>();
  const [draftName, setDraftName] = useState('');
  const [rejecting, setRejecting] = useState<SalonBranch>();
  const salons = new Map<string, SalonBranch[]>();
  for (const branch of branches) {
    if (branch.archived) continue;
    const key = branch.businessId ?? JSON.stringify([branch.ownerId, branch.groupName]);
    const locations = salons.get(key) ?? [];
    locations.push(branch);
    salons.set(key, locations);
  }
  const results = Array.from(salons.values()).filter((locations) => {
    const status = getSalonStatus(locations[0]!);
    if (view === 'published') return status === 'PUBLISHED';
    if (view === 'rejected') return status === 'REJECTED';
    return status === 'PENDING' || status === 'ON_HOLD';
  });

  const applyReview = (branch: SalonBranch, action: 'accept' | 'hold' | 'resume' | 'reject') => {
    if (!review(branch.id, action)) return;
    showToast({ title: t(action === 'accept' ? 'ui.salon.published' : 'ui.salon.statusUpdated'), tone: 'success' });
  };
  if (creating) return <CreateSalonForm onClose={() => setCreating(false)} onCreated={() => setView('published')} />;

  return (
    <>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.actions}>
          <Button label={t('ui.salon.createSalon')} leftIcon="add-outline" size="sm" fullWidth={false}
            onPress={() => setCreating(true)} />
          <Button label={t('ui.account.editProfile')} leftIcon="person-outline" variant="secondary" size="sm" fullWidth={false}
            onPress={() => navigation.push('EditProfile')} />
          <Button label={t('ui.deletion.title')} leftIcon="shield-checkmark-outline" variant="secondary" size="sm" fullWidth={false}
            onPress={() => navigation.push('AccountDeletionReview')} />
        </View>
        <SegmentedControl value={view} onChange={setView} options={[
          { key: 'requests', label: t('ui.salon.salonRequests') },
          { key: 'published', label: t('ui.salon.live') },
          { key: 'rejected', label: t('ui.salon.rejected') },
        ]} />
        {!results.length && <Card><AppText variant="caption">{t(view === 'requests' ? 'ui.salon.noRequests' : 'ui.salon.noResults')}</AppText></Card>}
        {results.map((locations) => {
          const salon = locations[0]!;
          const owner = users.find((user) => user.id === salon.ownerId);
          const status = getSalonStatus(salon);
          const canDecide = salon.publicationStatus === 'PENDING';
          return (
            <Card key={salon.id} style={styles.stack}>
              <View style={styles.titleRow}>
                <View style={styles.identity}>
                  <AppText variant="heading3">{salon.groupName}</AppText>
                  {owner && <AppText variant="caption">{owner.name}{owner.phone ? ' · ' + owner.phone : ''}</AppText>}
                </View>
                <StatusDotLabel label={t(salonStatusLabels[status])} tone={status === 'PUBLISHED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning'} size="xs" />
              </View>
              {locations.map((branch) => (
                <View key={branch.id}>
                  <AppText variant="bodyBold">{branch.name}</AppText>
                  <AppText variant="caption">{branch.area}</AppText>
                </View>
              ))}
              <View style={styles.actions}>
                {canDecide && <Button label={t('ui.salon.approveAndPublish')} leftIcon="checkmark-outline"
                  size="sm" fullWidth={false} onPress={() => applyReview(salon, 'accept')} />}
                {status !== 'REJECTED' && <Button label={t(salon.onHold ? 'ui.salon.resume' : 'ui.salon.hold')}
                  leftIcon={salon.onHold ? 'play-outline' : 'pause-outline'} variant="secondary" size="sm" fullWidth={false}
                  onPress={() => applyReview(salon, salon.onHold ? 'resume' : 'hold')} />}
                <Button label={t('ui.salon.rename')} leftIcon="pencil-outline" variant="secondary" size="sm" fullWidth={false}
                  onPress={() => { setDraftName(salon.groupName); setEditing(salon); }} />
                {canDecide && <Button label={t('ui.salon.reject')} leftIcon="close-outline" variant="danger" size="sm" fullWidth={false}
                  onPress={() => setRejecting(salon)} />}
              </View>
            </Card>
          );
        })}
        <View style={styles.stack}>
          <Button label={t('workspace.backToCustomer')} variant="secondary" leftIcon="swap-horizontal-outline"
            onPress={() => switchRole('customer')} />
          <Button label={t('profile.signOut')} variant="ghost" onPress={signOut} />
        </View>
      </ScrollView>
      <BottomSheet visible={!!editing} title={t('ui.salon.rename')} onClose={() => setEditing(undefined)}
        footer={<Button label={t('common.save')} disabled={!draftName.trim() || draftName.trim() === editing?.groupName}
          onPress={() => {
            if (editing && rename(editing.id, draftName)) {
              setEditing(undefined);
              showToast({ title: t('ui.salon.nameUpdated'), tone: 'success' });
            }
          }} />}>
        <Input label={t('ui.auth.salonNameLabel')} value={draftName} onChangeText={setDraftName} />
      </BottomSheet>
      <ConfirmationDialog visible={!!rejecting} title={t('ui.salon.reject')} description={rejecting?.groupName}
        confirmLabel={t('ui.salon.reject')} cancelLabel={t('common.cancel')} tone="danger"
        onCancel={() => setRejecting(undefined)} onConfirm={() => {
          if (rejecting) applyReview(rejecting, 'reject');
          setRejecting(undefined);
        }} />
    </>
  );
}

function CreateSalonForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const { showToast } = useToast();
  const create = useMockAppStore((state) => state.createSalonAsAdmin);
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const salon = useSalonLocations();

  const submit = () => {
    if (!name.trim() || !ownerName.trim() || !isValidSlMobile(phone)) {
      showToast({ title: t('ui.salon.ownerDetailsRequired'), tone: 'warning' });
    } else if (!validateSalonLocations(name, salon.locations)) {
      showToast({ title: t('ui.salon.completeLocations'), tone: 'warning' });
    } else if (create({ name, ownerName, phone, locations: salon.locations })) {
      onClose();
      onCreated();
      showToast({ title: t('ui.salon.published'), tone: 'success' });
    } else {
      showToast({ title: t('ui.salon.createFailed'), tone: 'warning' });
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen}>
      <AppText variant="heading2">{t('ui.salon.createSalon')}</AppText>
      <Input label={t('ui.auth.salonNameLabel')} value={name} onChangeText={setName} />
      <Input label={t('ui.salon.ownerName')} value={ownerName} onChangeText={setOwnerName} />
      <Input label={t('ui.salon.ownerPhone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <SalonLocationFields model={salon} />
      <Button label={t('ui.salon.createAndPublish')} leftIcon="checkmark-outline" onPress={submit} />
      <Button label={t('common.cancel')} variant="ghost" onPress={onClose} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: spacing.lg, gap: spacing.lg },
  stack: { gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  identity: { flex: 1, minWidth: 0 },
});
