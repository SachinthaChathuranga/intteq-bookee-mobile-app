import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { useInteractiveMode } from '../../store/interactiveStore';
import { useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { getSalonStatus, validateSalonLocations } from '../../features/salon/onboarding';
import { useT } from '../../i18n';
import { type SalonBranch } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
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
  const signOut = useInteractiveStore((state) => state.signOutToAuth);
  const switchRole = useInteractiveStore((state) => state.switchRole);
  const branches = useInteractiveStore((state) => state.branches);
  const users = useInteractiveStore((state) => state.registeredUsers);
  const review = useInteractiveStore((state) => state.reviewSalon);
  const rename = useInteractiveStore((state) => state.renameSalon);
  const { showToast } = useToast();
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<'requests' | 'published' | 'rejected' | 'accounts'>('requests');
  const demo = useInteractiveMode((state) => state.demo);
  const [editing, setEditing] = useState<SalonBranch>();
  const [draftName, setDraftName] = useState('');
  const [rejecting, setRejecting] = useState<SalonBranch>();
  const [busy, setBusy] = useState(false);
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

  const applyReview = async (branch: SalonBranch, action: 'accept' | 'hold' | 'resume' | 'reject') => {
    if (busy) return;
    setBusy(true);
    try {
      if (!(await review(branch.id, action))) {
        showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
        return;
      }
      showToast({ title: t(action === 'accept' ? 'ui.salon.published' : 'ui.salon.statusUpdated'), tone: 'success' });
    } finally {
      setBusy(false);
    }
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
          ...(!demo ? [{ key: 'accounts' as const, label: t('admin.accounts') }] : []),
        ]} />
        {view === 'accounts' ? <AdminAccounts /> : <>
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
                  size="sm" fullWidth={false} disabled={busy} onPress={() => applyReview(salon, 'accept')} />}
                {status !== 'REJECTED' && <Button label={t(salon.onHold ? 'ui.salon.resume' : 'ui.salon.hold')}
                  leftIcon={salon.onHold ? 'play-outline' : 'pause-outline'} variant="secondary" size="sm" fullWidth={false}
                  disabled={busy} onPress={() => applyReview(salon, salon.onHold ? 'resume' : 'hold')} />}
                <Button label={t('ui.salon.rename')} leftIcon="pencil-outline" variant="secondary" size="sm" fullWidth={false}
                  disabled={busy} onPress={() => { setDraftName(salon.groupName); setEditing(salon); }} />
                {canDecide && <Button label={t('ui.salon.reject')} leftIcon="close-outline" variant="danger" size="sm" fullWidth={false}
                  disabled={busy} onPress={() => setRejecting(salon)} />}
              </View>
            </Card>
          );
        })}
        </>}
        <View style={styles.stack}>
          <Button label={t('workspace.backToCustomer')} variant="secondary" leftIcon="swap-horizontal-outline"
            onPress={() => switchRole('customer')} />
          <Button label={t('profile.signOut')} variant="ghost" onPress={signOut} />
        </View>
      </ScrollView>
      <BottomSheet visible={!!editing} title={t('ui.salon.rename')} onClose={() => { if (!busy) setEditing(undefined); }}
        footer={<Button label={t('common.save')} loading={busy} disabled={busy || !draftName.trim() || draftName.trim() === editing?.groupName}
          onPress={async () => {
            if (!editing || busy) return;
            setBusy(true);
            try {
              if (await rename(editing.id, draftName)) {
                setEditing(undefined);
                showToast({ title: t('ui.salon.nameUpdated'), tone: 'success' });
              } else {
                showToast({ title: t('ui.action.saveFailed'), tone: 'warning' });
              }
            } finally {
              setBusy(false);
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

type Account = { id: string; name: string; email: string | null; phone: string | null; status: 'ACTIVE' | 'SUSPENDED' };

function AdminAccounts() {
  const t = useT();
  const actorId = useInteractiveStore((state) => state.currentUser.id);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState<Account>();
  const { showToast } = useToast();
  const query = useInfiniteQuery({
    queryKey: ['bookee-admin-accounts', actorId, search],
    initialPageParam: '',
    queryFn: ({ pageParam }) => bookee<{ items: Account[]; nextCursor: string | null }>(
      `/admin/accounts?limit=30&search=${encodeURIComponent(search)}${pageParam ? '&before=' + pageParam : ''}`,
    ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const update = useMutation({
    mutationFn: (account: Account) => bookee(`/admin/accounts/${account.id}/status`, 'PATCH',
      { status: account.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }),
    onSuccess: async () => { setDecision(undefined); await query.refetch(); },
    onError: () => showToast({ title: t('ui.action.saveFailed'), tone: 'warning' }),
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return <View style={styles.stack}>
    <Input label={t('admin.accountsSearch')} value={draft} onChangeText={setDraft}
      returnKeyType="search" onSubmitEditing={() => setSearch(draft.trim())} autoCapitalize="none" />
    <Button label={t('common.search')} variant="secondary" onPress={() => setSearch(draft.trim())} />
    {query.isError ? <Button label={t('common.retry')} onPress={() => { void query.refetch(); }} />
      : query.isLoading || !items.length ? <AppText>{t(query.isLoading ? 'app.loading' : 'admin.accountsEmpty')}</AppText> : null}
    {items.map((account) => <Card key={account.id} style={styles.stack}>
      <View style={styles.titleRow}>
        <View style={styles.identity}>
          <AppText variant="bodyBold">{account.name}</AppText>
          <AppText variant="caption">{[account.phone, account.email].filter(Boolean).join(' · ')}</AppText>
        </View>
        <StatusDotLabel label={t(account.status === 'ACTIVE' ? 'admin.accountActive' : 'admin.accountSuspended')}
          tone={account.status === 'ACTIVE' ? 'success' : 'danger'} />
      </View>
      {account.id !== actorId && <Button size="sm" fullWidth={false} variant={account.status === 'ACTIVE' ? 'danger' : 'secondary'}
        label={t(account.status === 'ACTIVE' ? 'admin.suspend' : 'admin.activate')} onPress={() => setDecision(account)} />}
    </Card>)}
    {query.hasNextPage && <Button variant="secondary" label={t('ui.deletion.loadMore')} loading={query.isFetchingNextPage}
      onPress={() => { void query.fetchNextPage(); }} />}
    <ConfirmationDialog visible={Boolean(decision)} title={t(decision?.status === 'ACTIVE' ? 'admin.suspendTitle' : 'admin.activateTitle',
      { name: decision?.name ?? '' })}
      confirmLabel={t(decision?.status === 'ACTIVE' ? 'admin.suspend' : 'admin.activate')} cancelLabel={t('common.cancel')}
      onCancel={() => { if (!update.isPending) setDecision(undefined); }}
      onConfirm={() => { if (decision && !update.isPending) update.mutate(decision); }} />
  </View>;
}

function CreateSalonForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const { showToast } = useToast();
  const create = useInteractiveStore((state) => state.createSalonAsAdmin);
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const salon = useSalonLocations();

  const submit = async () => {
    if (saving) return;
    if (!name.trim() || !ownerName.trim() || !isValidSlMobile(phone)) {
      showToast({ title: t('ui.salon.ownerDetailsRequired'), tone: 'warning' });
    } else if (!validateSalonLocations(name, salon.locations)) {
      showToast({ title: t('ui.salon.completeLocations'), tone: 'warning' });
    } else {
      setSaving(true);
      try {
        if (await create({ name, ownerName, phone, locations: salon.locations })) {
          onClose();
          onCreated();
          showToast({ title: t('ui.salon.published'), tone: 'success' });
        } else {
          showToast({ title: t('ui.salon.createFailed'), tone: 'warning' });
        }
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen}>
      <AppText variant="heading2">{t('ui.salon.createSalon')}</AppText>
      <Input label={t('ui.auth.salonNameLabel')} value={name} onChangeText={setName} />
      <Input label={t('ui.salon.ownerName')} value={ownerName} onChangeText={setOwnerName} />
      <Input label={t('ui.salon.ownerPhone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <SalonLocationFields model={salon} />
      <Button label={t('ui.salon.createAndPublish')} leftIcon="checkmark-outline" loading={saving} disabled={saving} onPress={submit} />
      <Button label={t('common.cancel')} variant="ghost" disabled={saving} onPress={onClose} />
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
