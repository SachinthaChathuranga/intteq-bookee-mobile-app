import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { closeDeletionReview, listDeletionRequests, openDeletionReview, updateDeletionRequest } from '../../api/accountDeletion';
import type { AccountDeletionRequest, DeletionReason, ReviewAction } from '../../api/accountDeletion';
import { useBookeeSession } from '../../api/bookee';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import { ApiError } from '../../api/client';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, ConfirmationDialog, Input, SegmentedControl, spacing, useToast } from '../../ui';
import { normalizeSlMobile } from '../../utils/phone';
import { normalizeProfileContact } from '../../utils/profileContact';

const statusLabels = {
  PENDING: 'ui.deletion.pending', IN_REVIEW: 'ui.deletion.inReview',
  COMPLETED: 'ui.deletion.completed', REJECTED: 'ui.salon.rejected',
} as const;
const reasonLabels = {
  NO_LONGER_USING: 'ui.deletion.reasonUnused', PRIVACY: 'ui.deletion.reasonPrivacy',
  BOOKING_EXPERIENCE: 'ui.deletion.reasonBooking', DUPLICATE_ACCOUNT: 'ui.deletion.reasonDuplicate', OTHER: 'ui.deletion.reasonOther',
} as const satisfies Record<DeletionReason, string>;
const queueKey = ['admin-account-deletion'];

export function AccountDeletionReview({ onClose }: { onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const { showToast } = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const userId = useInteractiveStore((state) => state.currentUser.id);
  const admin = useInteractiveStore((state) => state.authStage === 'signedIn' && state.currentUser.isSuperAdmin);
  const demo = useInteractiveMode((state) => state.demo);
  const [standaloneFallback, setStandaloneFallback] = useState(false);
  const live = useBookeeSession((state) => Boolean(state.tokens)) && !demo && admin && !standaloneFallback;
  const bearer = token || null;
  const [scope, setScope] = useState<'open' | 'closed'>('open');
  const [decision, setDecision] = useState<{ id: string; action: 'reject' | 'complete' }>();
  useEffect(() => {
    if (token) return () => { void closeDeletionReview(token).catch(() => undefined); };
  }, [token]);
  const signIn = useMutation({
    mutationFn: () => {
      const contact = normalizeSlMobile(identifier) || normalizeProfileContact('email', identifier) || identifier.trim();
      return openDeletionReview(contact, password);
    },
    onSuccess: (session) => { setToken(session.accessToken); setPassword(''); },
  });
  const queue = useInfiniteQuery({
    queryKey: [...queueKey, scope, live ? userId : 'standalone'], queryFn: ({ pageParam }) => listDeletionRequests(bearer, scope, pageParam),
    initialPageParam: undefined as string | undefined, getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(token) || live, retry: false, gcTime: 0,
  });
  const update = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ReviewAction }) => updateDeletionRequest(bearer, id, action),
    onSettled: () => { void client.invalidateQueries({ queryKey: queueKey }); },
    onError: () => showToast({ title: t('ui.deletion.updateFailed'), tone: 'warning' }),
  });
  const sessionExpired = queue.error instanceof ApiError && [401, 403].includes(queue.error.status);
  function leaveReview() {
    if (live && sessionExpired) setStandaloneFallback(true);
    setToken('');
    setDecision(undefined);
    client.removeQueries({ queryKey: queueKey });
  }

  function requestCard(request: AccountDeletionRequest) {
    return <Card key={request.id} style={styles.stack}>
      <AppText variant="heading3">{request.requesterName || t('ui.deletion.unknown')}</AppText>
      {request.contact && <AppText variant="body">{request.contact}</AppText>}
      <AppText variant="caption">{new Date(request.requestedAt).toLocaleString()} · {t(statusLabels[request.status])}</AppText>
      <AppText variant="caption">{request.matchedUserName ? t('ui.deletion.matched', { name: request.matchedUserName }) : t('ui.deletion.unmatched')}</AppText>
      {(request.reason || request.reasonDetails) && <View style={styles.stack}>
        <AppText variant="bodyBold">{t('ui.deletion.reasonLabel')}</AppText>
        {request.reason && <AppText variant="body">{t(reasonLabels[request.reason])}</AppText>}
        {request.reasonDetails && <AppText variant="body" selectable>{request.reasonDetails}</AppText>}
      </View>}
      {scope === 'open' && <View style={styles.actions}>
        {request.status === 'PENDING' ? <Button size="sm" fullWidth={false} label={t('ui.deletion.startReview')}
          disabled={update.isPending} onPress={() => update.mutate({ id: request.id, action: 'review' })} />
          : <Button size="sm" fullWidth={false} label={t('ui.deletion.markCompleted')} disabled={update.isPending}
            onPress={() => setDecision({ id: request.id, action: 'complete' })} />}
        <Button size="sm" fullWidth={false} variant="danger" label={t('ui.deletion.reject')} disabled={update.isPending}
          onPress={() => setDecision({ id: request.id, action: 'reject' })} />
      </View>}
    </Card>;
  }

  const requests = queue.data?.pages.flatMap((page) => page.requests) ?? [];
  return <>
    <ScrollView contentContainerStyle={[styles.screen, { paddingTop: insets.top + spacing.sm }]} keyboardShouldPersistTaps="handled">
      <Button label={t('common.back')} variant="ghost" fullWidth={false} leftIcon="arrow-back-outline"
        onPress={() => { leaveReview(); onClose(); }} />
      <AppText variant="heading2">{t('ui.deletion.title')}</AppText>
      {!token && !live ? <Card style={styles.stack}>
        <AppText variant="body">{t('ui.deletion.adminSignIn')}</AppText>
        <Input label={t('ui.auth.identifierLabel')} value={identifier} onChangeText={setIdentifier} autoCapitalize="none" />
        <Input label={t('ui.auth.passwordLabel')} value={password} onChangeText={setPassword} secureTextEntry />
        {signIn.isError && <AppText variant="caption">{t('ui.deletion.signInFailed')}</AppText>}
        <Button label={t('ui.auth.signInTab')} disabled={signIn.isPending || !identifier.trim() || !password} loading={signIn.isPending}
          onPress={() => signIn.mutate()} />
      </Card> : sessionExpired ? <Card style={styles.stack}>
        <AppText variant="body">{t('ui.deletion.signInAgain')}</AppText>
        <Button label={t('ui.auth.signInTab')} onPress={leaveReview} />
      </Card> : <>
        <SegmentedControl value={scope} onChange={setScope} options={[
          { key: 'open', label: t('ui.deletion.open') }, { key: 'closed', label: t('ui.deletion.closed') },
        ]} />
        {queue.isPending ? <ActivityIndicator /> : queue.isError ? <Card style={styles.stack}>
          <AppText variant="caption">{t('ui.deletion.loadFailed')}</AppText>
          <Button label={t('common.retry')} variant="secondary" onPress={() => void queue.refetch()} />
        </Card> : requests.length ? requests.map(requestCard) : <Card><AppText variant="caption">{t('ui.deletion.empty')}</AppText></Card>}
        {queue.hasNextPage && <Button label={t('ui.deletion.loadMore')} variant="secondary" loading={queue.isFetchingNextPage}
          onPress={() => void queue.fetchNextPage()} />}
      </>}
    </ScrollView>
    <ConfirmationDialog visible={!!decision} title={t(decision?.action === 'complete' ? 'ui.deletion.markCompleted' : 'ui.deletion.reject')}
      description={t(decision?.action === 'complete' ? 'ui.deletion.confirmCompletion' : 'ui.deletion.confirmReject')}
      confirmLabel={t(decision?.action === 'complete' ? 'ui.deletion.markCompleted' : 'ui.deletion.reject')}
      cancelLabel={t('common.cancel')} tone="danger" onCancel={() => setDecision(undefined)} onConfirm={() => {
        if (decision) update.mutate(decision);
        setDecision(undefined);
      }} />
  </>;
}

const styles = StyleSheet.create({
  screen: { padding: spacing.lg, gap: spacing.lg },
  stack: { gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
