import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { fetchBranches, type Branch } from '../../api/owner';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import type { OwnerStackParamList } from '../../navigation/types';
import { WorkspaceHeader } from '../../navigation/workspaces/WorkspaceHeader';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  Button,
  Card,
  EmptyState,
  Screen,
  SkeletonCard,
  StatusBadge,
  haptics,
  radius,
  resolveSalonCoverSource,
  spacing,
} from '../../ui';

type Props = NativeStackScreenProps<OwnerStackParamList, 'BranchList'>;

export function BranchListScreen({ navigation }: Props) {
  const t = useT();
  const { colors } = useTheme();
  const activeBranchId = useWorkspaceStore((s) => s.activeBranchId);
  const setActiveBranchId = useWorkspaceStore((s) => s.setActiveBranchId);

  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: fetchBranches,
  });

  const renderItem = ({ item }: { item: Branch }) => {
    const isCurrent = item.id === activeBranchId;
    const addressStr =
      typeof item.address === 'string'
        ? item.address
        : (item.address as any)?.address;
    const coverSource = resolveSalonCoverSource({
      coverImageUrl: item.cover_image_url,
      seed: item.id,
    });

    return (
      <Card
        variant={isCurrent ? 'selected' : 'elevated'}
        padding="none"
        onPress={() => navigation.navigate('BranchEdit', { branchId: item.id })}
        style={styles.branchCard}
      >
        <AppImage
          source={coverSource.primary}
          fallbackSource={coverSource.fallback}
          scrim="bottom"
          style={styles.branchCover}
        >
          <View style={styles.coverBadgeRow}>
            {isCurrent ? (
              <StatusBadge label={t('owner.activeBranch')} tone="success" size="sm" />
            ) : <View />}
            <StatusBadge
              label={item.is_active ? t('service.active') : t('service.inactive')}
              tone={item.is_active ? 'primary' : 'warning'}
              size="sm"
            />
          </View>
          <AppText
            variant="heading2"
            style={{ color: colors.onGlass, fontWeight: '800' }}
            numberOfLines={1}
          >
            {item.name}
          </AppText>
        </AppImage>

        <View style={styles.branchBody}>
          <View style={{ gap: 4 }}>
            {addressStr ? (
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                <AppText variant="caption" style={{ flex: 1 }} numberOfLines={1}>
                  {addressStr}
                </AppText>
              </View>
            ) : null}
            {item.phone ? (
              <View style={styles.metaRow}>
                <Ionicons name="call-outline" size={14} color={colors.textMuted} />
                <AppText variant="caption">{item.phone}</AppText>
              </View>
            ) : null}
          </View>

          {!isCurrent ? (
            <Button
              variant="secondary"
              size="sm"
              label={t('owner.switchBranch')}
              leftIcon="checkmark-circle-outline"
              onPress={() => {
                haptics.selection();
                setActiveBranchId(item.id);
              }}
            />
          ) : null}
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.flex}>
      <WorkspaceHeader
        title={t('owner.branches')}
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />
      <Screen scroll={false}>
        <FlatList
          data={branchesQuery.data ?? []}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={branchesQuery.isRefetching}
              onRefresh={() => {
                void branchesQuery.refetch();
              }}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            branchesQuery.isLoading ? (
              <SkeletonCard />
            ) : (
              <EmptyState icon="business-outline" title={t('owner.noBranches')} />
            )
          }
        />
        <View style={styles.footer}>
          <Button
            label={t('owner.createBranch')}
            leftIcon="add-circle-outline"
            onPress={() => navigation.navigate('BranchEdit', {})}
          />
        </View>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  list: {
    gap: spacing.lg,
    paddingBottom: spacing.lg,
  },
  branchCard: {
    borderRadius: radius.xxl,
    overflow: 'hidden',
  },
  branchCover: {
    width: '100%',
    height: 152,
    padding: spacing.lg,
    justifyContent: 'space-between',
  },
  coverBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  branchBody: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footer: {
    paddingTop: spacing.sm,
  },
});
