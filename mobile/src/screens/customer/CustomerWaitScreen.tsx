import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Animated, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { fetchCustomerActiveQueue, leaveCustomerQueue } from '../../api/customer';
import { useQueueSocket } from '../../api/socket';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import type { CustomerStackParamList } from '../../navigation/types';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  Divider,
  EmptyState,
  Screen,
  ScreenHeader,
  SkeletonCard,
  StatusBadge,
  Stepper,
  getShadow,
  haptics,
  radius,
  resolveSalonCoverSource,
  spacing,
  useToast,
} from '../../ui';
import { formatCurrency } from '../../utils/format';

type Props = NativeStackScreenProps<CustomerStackParamList, 'CustomerWait'>;

export function CustomerWaitScreen({ navigation }: Props) {
  const t = useT();
  const { colors, gradients } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const ringAnim = useRef(new Animated.Value(0.85)).current;

  const activeQueueQuery = useQuery({
    queryKey: ['customer-active-queue'],
    queryFn: fetchCustomerActiveQueue,
  });

  const activeQueue = activeQueueQuery.data;

  useQueueSocket(activeQueue?.branch_id);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.03,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1200,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(ringAnim, {
            toValue: 1.12,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(ringAnim, {
            toValue: 0.85,
            duration: 1200,
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim, ringAnim]);

  const leaveMutation = useMutation({
    mutationFn: leaveCustomerQueue,
    onSuccess: () => {
      haptics.medium();
      setConfirmLeaveOpen(false);
      queryClient.setQueryData(['customer-active-queue'], null);
      queryClient.invalidateQueries({ queryKey: ['customer-active-queue'] });
      navigation.navigate('CustomerTabs', { screen: 'HomeTab' });
    },
    onError: (err: any) => {
      setConfirmLeaveOpen(false);
      showToast({ title: err?.message || t('common.error.generic'), tone: 'error' });
    },
  });

  if (activeQueueQuery.isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('waitScreen.title')} onBack={() => navigation.goBack()} />
        <View style={{ gap: spacing.md, marginTop: spacing.md }}>
          <SkeletonCard />
          <SkeletonCard />
        </View>
      </Screen>
    );
  }

  if (!activeQueue) {
    return (
      <Screen>
        <ScreenHeader title={t('waitScreen.title')} onBack={() => navigation.goBack()} />
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="time-outline"
            title={t('waitScreen.notInQueueTitle')}
            description={t('waitScreen.notInQueueDesc')}
            actionLabel={t('waitScreen.backToHome')}
            onActionPress={() => navigation.navigate('CustomerTabs', { screen: 'HomeTab' })}
          />
        </View>
      </Screen>
    );
  }

  const isCalled = activeQueue.status === 'CALLED';
  const isInService = activeQueue.status === 'IN_SERVICE';

  const statusLabel = isCalled
    ? t('waitScreen.statusCalled')
    : isInService
      ? t('waitScreen.statusInService')
      : t('waitScreen.statusWaiting');

  const statusTone = isCalled ? 'warning' : isInService ? 'success' : 'primary';

  const progressSteps = [
    t('waitScreen.statusWaiting'),
    t('waitScreen.statusCalled'),
    t('waitScreen.statusInService'),
  ];
  const currentStepIndex = isInService ? 2 : isCalled ? 1 : 0;

  const coverSource = resolveSalonCoverSource({
    coverImageUrl: activeQueue.branch_cover_image_url,
    seed: activeQueue.branch_id,
  });

  return (
    <Screen scroll={false}>
      <View style={styles.flex}>
        <ScreenHeader
          title={t('waitScreen.title')}
          subtitle={activeQueue.business_name}
          onBack={() => navigation.goBack()}
          rightAction={
            activeQueue.token_number ? (
              <Badge label={`#${activeQueue.token_number}`} tone="primary" />
            ) : undefined
          }
        />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={activeQueueQuery.isRefetching}
              onRefresh={() => {
                void activeQueueQuery.refetch();
              }}
              tintColor={colors.primary}
            />
          }
        >
          {/* Animated Queue Ticket Hero */}
          <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
            <View
              style={[
                styles.heroTicket,
                getShadow(colors, 'lg'),
                {
                  backgroundColor: isCalled
                    ? colors.warning
                    : isInService
                      ? colors.success
                      : colors.ink,
                  experimental_backgroundImage:
                    !isCalled && !isInService ? gradients.ink : undefined,
                },
              ]}
            >
              <View style={styles.ticketTopRow}>
                <StatusBadge label={statusLabel} tone={statusTone} />
                {activeQueue.token_number ? (
                  <View style={[styles.tokenGlassPill, { backgroundColor: colors.glass }]}>
                    <Ionicons name="ticket-outline" size={14} color={colors.onInk} />
                    <AppText variant="label" style={{ color: colors.onInk }}>
                      #{activeQueue.token_number}
                    </AppText>
                  </View>
                ) : null}
              </View>

              <View style={styles.dialContainer}>
                <Animated.View
                  style={[
                    styles.pulseRingOuter,
                    {
                      borderColor: colors.glass,
                      transform: [{ scale: ringAnim }],
                    },
                  ]}
                />
                <View style={[styles.dialCircle, { backgroundColor: colors.glass }]}>
                  <AppText
                    variant="display"
                    style={{
                      fontSize: 46,
                      lineHeight: 52,
                      color: colors.onInk,
                      fontWeight: '800',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    #{activeQueue.position}
                  </AppText>
                </View>
              </View>

              <AppText
                variant="heading2"
                style={[styles.centerText, { color: colors.onInk }]}
              >
                {activeQueue.people_ahead === 0
                  ? t('waitScreen.youAreNext')
                  : t('waitScreen.peopleAhead', { count: activeQueue.people_ahead })}
              </AppText>

              <View style={[styles.waitTimePill, { backgroundColor: colors.glass }]}>
                <Ionicons name="time-outline" size={16} color={colors.onInk} />
                <AppText variant="bodyBold" style={{ color: colors.onInk }}>
                  {t('waitScreen.estimatedWait', {
                    minutes: activeQueue.estimated_wait_minutes,
                  })}
                </AppText>
              </View>
            </View>
          </Animated.View>

          {/* Live Queue Progress Stepper */}
          <Card variant="elevated" padding="md">
            <Stepper steps={progressSteps} currentStep={currentStepIndex} />
          </Card>

          {/* Salon & Branch Card with Photography */}
          <Card variant="elevated" padding="md">
            <View style={styles.rowCenter}>
              <AppImage
                source={coverSource.primary}
                fallbackSource={coverSource.fallback}
                borderRadius={radius.lg}
                style={styles.salonPhotoThumb}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <AppText variant="heading3" numberOfLines={1}>
                  {activeQueue.business_name}
                </AppText>
                <View style={styles.locationMetaRow}>
                  <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                  <AppText
                    variant="caption"
                    style={{ color: colors.textSecondary, flex: 1 }}
                    numberOfLines={2}
                  >
                    {activeQueue.branch_name}
                    {activeQueue.branch_address ? ` • ${activeQueue.branch_address}` : ''}
                  </AppText>
                </View>
              </View>
            </View>
          </Card>

          {/* Barber Assignment Card */}
          <Card variant="elevated" padding="lg">
            <AppText
              variant="label"
              style={{ color: colors.textMuted, marginBottom: spacing.sm }}
            >
              {t('waitScreen.barber')}
            </AppText>
            {activeQueue.barber_id && activeQueue.barber_name ? (
              <View style={styles.rowCenter}>
                <Avatar
                  name={activeQueue.barber_name}
                  uri={activeQueue.barber_avatar}
                  size="lg"
                  status="online"
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="heading3">{activeQueue.barber_name}</AppText>
                  <AppText variant="caption" style={{ color: colors.textSecondary }}>
                    {t('term.barber')}
                  </AppText>
                </View>
              </View>
            ) : (
              <View style={styles.rowCenter}>
                <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="people-outline" size={24} color={colors.primary} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="bodyBold">{t('waitScreen.anyBarber')}</AppText>
                  <AppText variant="caption">{t('waitScreen.anyBarberSub')}</AppText>
                </View>
              </View>
            )}
          </Card>

          {/* Selected Services Breakdown */}
          {activeQueue.services && activeQueue.services.length > 0 ? (
            <Card variant="elevated" padding="lg">
              <AppText
                variant="label"
                style={{ color: colors.textMuted, marginBottom: spacing.sm }}
              >
                {t('waitScreen.selectedServices')}
              </AppText>
              <View style={{ gap: spacing.sm }}>
                {activeQueue.services.map((s) => (
                  <View key={s.id} style={styles.serviceRow}>
                    <View style={{ flex: 1 }}>
                      <AppText variant="bodyBold">{s.name}</AppText>
                      <AppText variant="caption">
                        {t('booking.duration', { mins: s.duration_minutes })}
                      </AppText>
                    </View>
                    <AppText variant="bodyBold" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatCurrency(s.price)}
                    </AppText>
                  </View>
                ))}
                <Divider spacingVertical="xs" />
                <View style={styles.serviceRow}>
                  <AppText variant="heading3">{t('waitScreen.total')}</AppText>
                  <AppText variant="numeric" style={{ color: colors.primary }}>
                    {formatCurrency(activeQueue.total_price)}
                  </AppText>
                </View>
              </View>
            </Card>
          ) : null}

          {activeQueue.status === 'WAITING' ? (
            <Button
              label={t('waitScreen.leaveQueue')}
              variant="danger"
              leftIcon="exit-outline"
              loading={leaveMutation.isPending}
              onPress={() => setConfirmLeaveOpen(true)}
            />
          ) : null}
        </ScrollView>

        <ConfirmationDialog
          visible={confirmLeaveOpen}
          title={t('waitScreen.leaveQueueConfirmTitle')}
          description={t('waitScreen.leaveQueueConfirmDesc')}
          confirmLabel={t('waitScreen.leaveQueueConfirmAction')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          icon="exit-outline"
          loading={leaveMutation.isPending}
          onConfirm={() => leaveMutation.mutate()}
          onCancel={() => setConfirmLeaveOpen(false)}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    gap: spacing.md,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  scrollContent: {
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  heroTicket: {
    borderRadius: radius.xxl,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  ticketTopRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tokenGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  dialContainer: {
    width: 136,
    height: 136,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: spacing.xs,
  },
  pulseRingOuter: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 2,
  },
  dialCircle: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  waitTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 3,
    borderRadius: radius.full,
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  salonPhotoThumb: {
    width: 68,
    height: 68,
  },
  locationMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
