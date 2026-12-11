import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pressable, StyleSheet, View } from 'react-native';
import { bookee, useBookeeSession } from '../../api/bookee';
import { bookeeReviewQueryKey } from '../../api/queries';
import { AppText } from '../../components/AppText';
import type { UnratedVisit } from '../../features/salon/bookeeReviews';
import { loadBranch, refreshWorkspace } from '../../features/salon/bookeeWorkspace';
import { useT } from '../../i18n';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, Button, Input, spacing, useToast } from '../../ui';

const choices = [1, 2, 3, 4, 5];

export function CustomerReviewSheet({ visit, userId, onClose, onSaved }: {
  visit: UnratedVisit;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const mutation = useMutation({
    mutationFn: async () => {
      const revision = useBookeeSession.getState().revision;
      await bookee(`/customer/visits/${visit.id}/review`, 'PUT', { stars, comment: comment.trim() });
      return revision;
    },
    onSuccess: (revision) => {
      if (useBookeeSession.getState().revision !== revision) return;
      const queryKey = [...bookeeReviewQueryKey, userId];
      client.setQueryData<UnratedVisit[]>(queryKey, (visits) => visits?.filter((row) => row.id !== visit.id));
      void client.invalidateQueries({ queryKey });
      void Promise.allSettled([refreshWorkspace(), loadBranch(visit.branchId)]);
      onSaved();
      showToast({ title: t('ui.review.saved'), tone: 'success' });
    },
  });
  const dismiss = () => { if (!mutation.isPending) onClose(); };
  return (
    <BottomSheet visible title={t('ui.review.title')} onClose={dismiss}
      subtitle={t('ui.review.visit', { barber: visit.barberName, salon: visit.salonName || visit.branchName })}
      footer={<View style={styles.footer}>
        <Button label={t('ui.review.submit')} disabled={stars === 0 || mutation.isPending}
          loading={mutation.isPending} onPress={() => mutation.mutate()} />
        <Button label={t('ui.review.later')} variant="ghost" disabled={mutation.isPending} onPress={dismiss} />
      </View>}>
      <View style={styles.body}>
        <View accessibilityRole="radiogroup" style={styles.stars}>
          {choices.map((value) => (
            <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: stars === value }}
              accessibilityLabel={t('ui.review.stars', { count: value })}
              disabled={mutation.isPending} hitSlop={6} style={styles.choice} onPress={() => setStars(value)}>
              <Ionicons name={value <= stars ? 'star' : 'star-outline'} size={31}
                color={value <= stars ? colors.star : colors.textSecondary} />
            </Pressable>
          ))}
        </View>
        <Input label={t('ui.review.comment')} maxLength={500} multiline value={comment}
          editable={!mutation.isPending} onChangeText={setComment} />
        {mutation.isError && <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {t('ui.action.saveFailed')}
        </AppText>}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs },
  choice: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  footer: { gap: spacing.xs },
});
