import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  fetchAdminBusinesses,
  setBusinessStatus,
  type AdminBusiness,
  type BusinessStatus,
} from '../../api/admin';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { WorkspaceHeader } from '../../navigation/workspaces/WorkspaceHeader';
import { useTheme } from '../../theme/ThemeProvider';
import {
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Screen,
  SearchInput,
  SectionHeader,
  SegmentedControl,
  SkeletonCard,
  StatusBadge,
  radius,
  spacing,
  useToast,
} from '../../ui';

type Filter = 'all' | BusinessStatus;

export function AdminHomeScreen() {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [pending, setPending] = useState<AdminBusiness | null>(null);

  const query = useQuery({ queryKey: ['admin-businesses'], queryFn: fetchAdminBusinesses });
  const stats = query.data?.stats;

  const mutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BusinessStatus }) =>
      setBusinessStatus(id, status),
    onSuccess: () => {
      showToast({ title: t('admin.statusUpdated'), tone: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
    },
    onError: () => showToast({ title: t('common.error.generic'), tone: 'error' }),
    onSettled: () => setPending(null),
  });

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (query.data?.businesses ?? []).filter((b) => {
      if (filter !== 'all' && b.status !== filter) return false;
      if (!q) return true;
      return [b.name, b.owner_name ?? '', b.owner_phone].some((v) => v.toLowerCase().includes(q));
    });
  }, [query.data, search, filter]);

  const statTiles: {
    key: string;
    label: string;
    value: number;
    icon: keyof typeof Ionicons.glyphMap;
    fg: string;
    bg: string;
  }[] = stats
    ? [
        { key: 'biz', label: t('admin.statSalons'), value: stats.businesses, icon: 'storefront-outline', fg: colors.primary, bg: colors.primaryLight },
        { key: 'owners', label: t('admin.statOwners'), value: stats.owners, icon: 'person-outline', fg: colors.info, bg: colors.infoLight },
        { key: 'active', label: t('admin.statActive'), value: stats.active, icon: 'checkmark-circle-outline', fg: colors.success, bg: colors.successLight },
        { key: 'suspended', label: t('admin.statSuspended'), value: stats.suspended, icon: 'pause-circle-outline', fg: colors.danger, bg: colors.dangerLight },
      ]
    : [];

  const suspending = pending?.status === 'active';

  return (
    <View style={styles.flex}>
      <WorkspaceHeader title={t('workspace.admin.title')} />
      <Screen scroll={false} padded={false}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => void query.refetch()}
              tintColor={colors.primary}
            />
          }
        >
          {query.isLoading ? (
            <>
              <SkeletonCard />
              <SkeletonCard />
            </>
          ) : query.isError || !stats ? (
            <ErrorState
              title={t('admin.loadError')}
              retryLabel={t('common.retry')}
              onRetry={() => void query.refetch()}
            />
          ) : (
            <>
              {/* Platform overview */}
              <View style={styles.sectionBlock}>
                <SectionHeader
                  title={t('admin.overview')}
                  subtitle={t('admin.branchesTotal', { count: stats.branches })}
                />
                <View style={styles.statGrid}>
                  {statTiles.map((s) => (
                    <Card key={s.key} padding="md" style={styles.statTile}>
                      <View style={[styles.statIcon, { backgroundColor: s.bg }]}>
                        <Ionicons name={s.icon} size={18} color={s.fg} />
                      </View>
                      <AppText variant="heading1">{String(s.value)}</AppText>
                      <AppText variant="caption" numberOfLines={1}>
                        {s.label}
                      </AppText>
                    </Card>
                  ))}
                </View>
              </View>

              {/* Accounts list */}
              <View style={styles.sectionBlock}>
                <SectionHeader
                  title={t('admin.salonsSection')}
                  subtitle={t('admin.salonsSectionSubtitle')}
                />
                <SearchInput
                  value={search}
                  onChangeText={setSearch}
                  onClear={() => setSearch('')}
                  placeholder={t('admin.searchPlaceholder')}
                />
                <SegmentedControl<Filter>
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { key: 'all', label: t('admin.filterAll'), count: stats.businesses },
                    { key: 'active', label: t('admin.status.active'), count: stats.active },
                    { key: 'suspended', label: t('admin.status.suspended'), count: stats.suspended },
                  ]}
                />

                {visible.length === 0 ? (
                  <EmptyState
                    compact
                    icon="storefront-outline"
                    title={t('admin.empty')}
                    description={t('admin.emptyDesc')}
                  />
                ) : (
                  visible.map((b) => (
                    <Card key={b.id} padding="lg" style={styles.bizCard}>
                      <View style={styles.bizTop}>
                        <View
                          style={[
                            styles.bizIcon,
                            {
                              backgroundColor:
                                b.status === 'active' ? colors.primaryLight : colors.dangerLight,
                            },
                          ]}
                        >
                          <Ionicons
                            name="storefront"
                            size={20}
                            color={b.status === 'active' ? colors.primary : colors.danger}
                          />
                        </View>
                        <View style={styles.flex}>
                          <AppText variant="heading3" numberOfLines={1}>
                            {b.name}
                          </AppText>
                          <AppText variant="caption" numberOfLines={1}>
                            {t('admin.joined', { date: new Date(b.created_at).toLocaleDateString() })}
                          </AppText>
                        </View>
                        <StatusBadge
                          label={t(b.status === 'active' ? 'admin.status.active' : 'admin.status.suspended')}
                          tone={b.status === 'active' ? 'success' : 'danger'}
                          size="sm"
                        />
                      </View>

                      <View style={[styles.ownerBox, { backgroundColor: colors.surfaceMuted }]}>
                        <InfoLine icon="person-outline" text={`${t('admin.owner')}: ${b.owner_name ?? '—'}`} />
                        <InfoLine icon="call-outline" text={b.owner_phone} />
                        <View style={styles.countRow}>
                          <InfoLine icon="business-outline" text={t('admin.branchesCount', { count: b.branch_count })} />
                          <InfoLine icon="people-outline" text={t('admin.staffCount', { count: b.staff_count })} />
                        </View>
                      </View>

                      <Button
                        size="sm"
                        variant={b.status === 'active' ? 'danger' : 'primary'}
                        leftIcon={b.status === 'active' ? 'pause-circle-outline' : 'play-circle-outline'}
                        label={t(b.status === 'active' ? 'admin.suspend' : 'admin.activate')}
                        onPress={() => setPending(b)}
                      />
                    </Card>
                  ))
                )}
              </View>
            </>
          )}
        </ScrollView>
      </Screen>

      <ConfirmationDialog
        visible={pending !== null}
        title={t(suspending ? 'admin.suspendTitle' : 'admin.activateTitle', { name: pending?.name ?? '' })}
        description={t(suspending ? 'admin.suspendDesc' : 'admin.activateDesc')}
        confirmLabel={t(suspending ? 'admin.suspend' : 'admin.activate')}
        cancelLabel={t('common.cancel')}
        tone={suspending ? 'danger' : 'primary'}
        icon={suspending ? 'pause-circle-outline' : 'play-circle-outline'}
        loading={mutation.isPending}
        onConfirm={() => {
          if (!pending) return;
          mutation.mutate({ id: pending.id, status: suspending ? 'suspended' : 'active' });
        }}
        onCancel={() => setPending(null)}
      />
    </View>
  );
}

function InfoLine({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.infoLine}>
      <Ionicons name={icon} size={14} color={colors.textMuted} />
      <AppText variant="bodySmall" style={{ color: colors.textSecondary }} numberOfLines={1}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  sectionBlock: { gap: spacing.md },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  statTile: { width: '47%', flexGrow: 1, gap: 4 },
  statIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  bizCard: { gap: spacing.md },
  bizTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bizIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerBox: { borderRadius: radius.md, padding: spacing.md, gap: 6 },
  countRow: { flexDirection: 'row', gap: spacing.lg },
  infoLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
