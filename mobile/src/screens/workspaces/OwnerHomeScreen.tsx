import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { fetchBranches, fetchOwnerSummary, type OwnerBarberToday } from '../../api/owner';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import type { OwnerStackParamList } from '../../navigation/types';
import { WorkspaceHeader } from '../../navigation/workspaces/WorkspaceHeader';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  Avatar,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Screen,
  SectionHeader,
  SkeletonCard,
  StatusBadge,
  radius,
  spacing,
} from '../../ui';
import { formatCurrency } from '../../utils/format';

type Props = NativeStackScreenProps<OwnerStackParamList, 'OwnerHome'>;

export function OwnerHomeScreen({ navigation }: Props) {
  const t = useT();
  const { colors } = useTheme();
  const activeBranchId = useWorkspaceStore((s) => s.activeBranchId);
  const setActiveBranchId = useWorkspaceStore((s) => s.setActiveBranchId);

  const branchesQuery = useQuery({ queryKey: ['branches'], queryFn: fetchBranches });
  const branches = branchesQuery.data ?? [];

  useEffect(() => {
    if (branches.length > 0 && !branches.some((b) => b.id === activeBranchId)) {
      setActiveBranchId(branches[0].id);
    }
  }, [branches, activeBranchId, setActiveBranchId]);

  const activeBranch = branches.find((b) => b.id === activeBranchId) ?? null;

  const summaryQuery = useQuery({
    queryKey: ['owner-summary', activeBranch?.id],
    queryFn: () => fetchOwnerSummary(activeBranch!.id),
    enabled: Boolean(activeBranch),
  });
  const summary = summaryQuery.data;

  const handleRefresh = () => {
    void branchesQuery.refetch();
    if (activeBranch) void summaryQuery.refetch();
  };

  // Refresh numbers whenever the dashboard comes back into view (e.g. after adding a service).
  useFocusEffect(
    useCallback(() => {
      if (activeBranch) void summaryQuery.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeBranch?.id]),
  );

  const address =
    activeBranch && typeof activeBranch.address === 'string' ? activeBranch.address : null;

  // Today vs yesterday
  let changeLabel: string | null = null;
  let changeUp = true;
  if (summary) {
    const { income: today } = summary.today;
    const { income: yesterday } = summary.yesterday;
    if (yesterday > 0) {
      const pct = Math.round(((today - yesterday) / yesterday) * 100);
      changeUp = pct >= 0;
      changeLabel =
        pct === 0
          ? t('owner.sameAsYesterday')
          : t('owner.vsYesterday', { change: `${pct > 0 ? '+' : ''}${pct}%` });
    } else if (today > 0) {
      changeLabel = t('owner.vsYesterday', { change: '+100%' });
    }
  }

  const needsServices = summary ? summary.active_services_count === 0 : false;
  const needsBarbers = summary ? summary.barbers.length === 0 : false;

  const quickActions: {
    key: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
  }[] = activeBranch
    ? [
        {
          key: 'service',
          label: t('owner.addService'),
          icon: 'add-circle-outline',
          onPress: () => navigation.navigate('ServiceEdit', { branchId: activeBranch.id }),
        },
        {
          key: 'invite',
          label: t('owner.inviteBarber'),
          icon: 'person-add-outline',
          onPress: () => navigation.navigate('InviteBarber', { branchId: activeBranch.id }),
        },
        {
          key: 'edit',
          label: t('owner.editBranch'),
          icon: 'create-outline',
          onPress: () => navigation.navigate('BranchEdit', { branchId: activeBranch.id }),
        },
        {
          key: 'new',
          label: t('owner.newBranch'),
          icon: 'business-outline',
          onPress: () => navigation.navigate('BranchEdit', {}),
        },
      ]
    : [];

  const renderBarber = (b: OwnerBarberToday) => {
    const status = !b.is_active
      ? { label: t('owner.status.inactive'), tone: 'neutral' as const, avatar: 'offline' as const }
      : b.shift_status === 'ACTIVE'
        ? { label: t('owner.status.onShift'), tone: 'success' as const, avatar: 'online' as const }
        : b.shift_status === 'PAUSED'
          ? { label: t('owner.status.paused'), tone: 'warning' as const, avatar: 'paused' as const }
          : { label: t('owner.status.off'), tone: 'neutral' as const, avatar: 'offline' as const };

    return (
      <View key={b.barber_id} style={styles.barberRow}>
        <Avatar name={b.name} uri={b.avatar_url} size="sm" status={status.avatar} />
        <View style={styles.flex}>
          <AppText variant="bodyBold" numberOfLines={1}>
            {b.name ?? '—'}
          </AppText>
          <StatusBadge label={status.label} tone={status.tone} size="sm" />
        </View>
        <View style={styles.alignEnd}>
          <AppText variant="bodyBold">{formatCurrency(b.income)}</AppText>
          <AppText variant="caption">{t('owner.servicesDone', { count: b.count })}</AppText>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.flex}>
      <WorkspaceHeader title={t('workspace.owner.title')} />
      <Screen scroll={false} padded={false}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={branchesQuery.isRefetching || summaryQuery.isRefetching}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
            />
          }
        >
          {branchesQuery.isLoading ? (
            <SkeletonCard />
          ) : branchesQuery.isError ? (
            <ErrorState
              title={t('owner.loadError')}
              retryLabel={t('common.retry')}
              onRetry={handleRefresh}
            />
          ) : !activeBranch ? (
            <EmptyState
              icon="business-outline"
              title={t('owner.noBranches')}
              actionLabel={t('owner.createBranch')}
              onActionPress={() => navigation.navigate('BranchEdit', {})}
            />
          ) : (
            <>
              {/* Branch selector */}
              <View style={styles.sectionBlock}>
                <View style={styles.metaRow}>
                  <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                  <AppText variant="caption" numberOfLines={1} style={styles.flex}>
                    {[activeBranch.name, address].filter(Boolean).join(' • ')}
                  </AppText>
                </View>
                {branches.length > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipRow}
                  >
                    {branches.map((b) => (
                      <Chip
                        key={b.id}
                        label={b.name}
                        leftIcon="business-outline"
                        selected={b.id === activeBranch.id}
                        onPress={() => setActiveBranchId(b.id)}
                      />
                    ))}
                  </ScrollView>
                ) : null}
              </View>

              {/* Income hero */}
              {summaryQuery.isLoading ? (
                <SkeletonCard />
              ) : summaryQuery.isError || !summary ? (
                <ErrorState
                  title={t('owner.loadError')}
                  retryLabel={t('common.retry')}
                  onRetry={handleRefresh}
                />
              ) : (
                <>
                  <Card variant="ink" padding="xl" style={styles.heroCard}>
                    <AppText variant="label" style={{ color: colors.onInkMuted }}>
                      {t('owner.todayIncome')}
                    </AppText>
                    <AppText variant="display" style={{ color: colors.onInk }} numberOfLines={1}>
                      {formatCurrency(summary.today.income)}
                    </AppText>
                    <View style={styles.heroMetaRow}>
                      {changeLabel ? (
                        <View
                          style={[
                            styles.changePill,
                            { backgroundColor: changeUp ? colors.successLight : colors.dangerLight },
                          ]}
                        >
                          <Ionicons
                            name={changeUp ? 'trending-up' : 'trending-down'}
                            size={14}
                            color={changeUp ? colors.success : colors.danger}
                          />
                          <AppText
                            variant="label"
                            style={{ color: changeUp ? colors.success : colors.danger }}
                          >
                            {changeLabel}
                          </AppText>
                        </View>
                      ) : null}
                      <AppText variant="caption" style={{ color: colors.onInkMuted }}>
                        {t('owner.servicesDone', { count: summary.today.count })}
                        {'  •  '}
                        {t('owner.tips', { amount: formatCurrency(summary.today.tips) })}
                      </AppText>
                    </View>
                  </Card>

                  <View style={styles.row}>
                    <PeriodCard
                      label={t('owner.thisWeek')}
                      amount={summary.week.income}
                      count={summary.week.count}
                    />
                    <PeriodCard
                      label={t('owner.thisMonth')}
                      amount={summary.month.income}
                      count={summary.month.count}
                    />
                  </View>

                  {/* Setup checklist — only while incomplete */}
                  {needsServices || needsBarbers ? (
                    <Card variant="selected" padding="lg" style={styles.setupCard}>
                      <View style={{ gap: 2 }}>
                        <AppText variant="heading3">{t('owner.setupTitle')}</AppText>
                        <AppText variant="caption">{t('owner.setupSubtitle')}</AppText>
                      </View>
                      <SetupStep
                        done={!needsServices}
                        label={t('owner.setupServices')}
                        onPress={() =>
                          navigation.navigate('ServiceEdit', { branchId: activeBranch.id })
                        }
                      />
                      <SetupStep
                        done={!needsBarbers}
                        label={t('owner.setupBarbers')}
                        onPress={() =>
                          navigation.navigate('InviteBarber', { branchId: activeBranch.id })
                        }
                      />
                    </Card>
                  ) : null}

                  {/* Team today */}
                  <View style={styles.sectionBlock}>
                    <SectionHeader
                      title={t('owner.teamToday')}
                      subtitle={t('owner.teamTodaySubtitle')}
                    />
                    {summary.barbers.length === 0 ? (
                      <EmptyState
                        compact
                        icon="people-outline"
                        title={t('owner.noBarbers')}
                        description={t('owner.noBarbersDesc')}
                        actionLabel={t('owner.inviteBarber')}
                        onActionPress={() =>
                          navigation.navigate('InviteBarber', { branchId: activeBranch.id })
                        }
                      />
                    ) : (
                      <Card padding="md" style={styles.teamCard}>
                        {summary.barbers.map((b, i) => (
                          <View key={b.barber_id}>
                            {i > 0 ? (
                              <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                            ) : null}
                            {renderBarber(b)}
                          </View>
                        ))}
                      </Card>
                    )}
                  </View>
                </>
              )}

              {/* Quick actions */}
              <View style={styles.sectionBlock}>
                <SectionHeader title={t('owner.quickActions')} />
                <View style={styles.actionGrid}>
                  {quickActions.map((a) => (
                    <Card key={a.key} padding="md" onPress={a.onPress} style={styles.actionTile}>
                      <View style={[styles.actionIcon, { backgroundColor: colors.primaryLight }]}>
                        <Ionicons name={a.icon} size={20} color={colors.primary} />
                      </View>
                      <AppText variant="bodyBold" numberOfLines={2}>
                        {a.label}
                      </AppText>
                    </Card>
                  ))}
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </Screen>
    </View>
  );
}

function PeriodCard({ label, amount, count }: { label: string; amount: number; count: number }) {
  const t = useT();
  return (
    <Card padding="md" style={styles.periodCard}>
      <AppText variant="caption">{label}</AppText>
      <AppText variant="heading2" numberOfLines={1}>
        {formatCurrency(amount)}
      </AppText>
      <AppText variant="caption">{t('owner.servicesDone', { count })}</AppText>
    </Card>
  );
}

function SetupStep({ done, label, onPress }: { done: boolean; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Card variant="outlined" padding="md" onPress={done ? undefined : onPress}>
      <View style={styles.setupRow}>
        <Ionicons
          name={done ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          color={done ? colors.success : colors.textMuted}
        />
        <AppText
          variant="body"
          style={[styles.flex, done ? { color: colors.textMuted, textDecorationLine: 'line-through' } : null]}
        >
          {label}
        </AppText>
        {done ? null : <Ionicons name="chevron-forward" size={18} color={colors.primary} />}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  alignEnd: { alignItems: 'flex-end', gap: 2 },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  sectionBlock: { gap: spacing.sm + 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipRow: { gap: spacing.sm, paddingRight: spacing.lg },
  heroCard: { borderRadius: radius.xxl, gap: spacing.xs },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  changePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  row: { flexDirection: 'row', gap: spacing.md },
  periodCard: { flex: 1, gap: 2 },
  setupCard: { gap: spacing.sm + 2 },
  setupRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  teamCard: { gap: 0 },
  barberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: { height: StyleSheet.hairlineWidth },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  actionTile: { width: '47%', flexGrow: 1, gap: spacing.sm },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
