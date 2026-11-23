import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  addCustomerFavourite,
  fetchCustomerFavourites,
  fetchSalons,
  removeCustomerFavourite,
  type SalonSearchResult,
} from '../../api/customer';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import type { CustomerStackParamList, CustomerTabParamList } from '../../navigation/types';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  CATEGORY_IMAGES,
  EmptyState,
  ErrorState,
  radius,
  SalonCard,
  Screen,
  ScreenHeader,
  SearchInput,
  selectionFeedback,
  SkeletonCard,
  spacing,
} from '../../ui';
import { formatCurrency } from '../../utils/format';

type Props = CompositeScreenProps<
  BottomTabScreenProps<CustomerTabParamList, 'ExploreTab'>,
  NativeStackScreenProps<CustomerStackParamList>
>;

type FilterCategory = 'all' | 'haircut' | 'beard' | 'kids';

export function ExploreScreen({ route, navigation }: Props) {
  const t = useT();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const initialQuery = route.params?.initialQuery ?? '';
  const [searchText, setSearchText] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('all');

  useEffect(() => {
    if (route.params?.initialQuery !== undefined) {
      setSearchText(route.params.initialQuery);
      setDebouncedQuery(route.params.initialQuery);
    }
  }, [route.params?.initialQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchText.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [searchText]);

  const salonsQuery = useQuery({
    queryKey: ['salons', debouncedQuery],
    queryFn: () => fetchSalons({ query: debouncedQuery || undefined }),
  });

  const favouritesQuery = useQuery({
    queryKey: ['customer-favourites'],
    queryFn: fetchCustomerFavourites,
  });

  const toggleFavMutation = useMutation({
    mutationFn: async ({
      type,
      targetId,
      isFav,
    }: {
      type: 'SALON' | 'BARBER';
      targetId: string;
      isFav: boolean;
    }) => {
      if (isFav) {
        await removeCustomerFavourite(type, targetId);
      } else {
        await addCustomerFavourite(type, targetId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-favourites'] });
    },
  });

  const favSalonIds = useMemo(() => {
    const list = favouritesQuery.data ?? [];
    return new Set(list.filter((f) => f.type === 'SALON').map((f) => f.target_id));
  }, [favouritesQuery.data]);

  const salons = salonsQuery.data?.salons ?? [];

  const categoryItems = useMemo(
    () => [
      {
        key: 'all' as FilterCategory,
        label: t('explore.filterAll'),
        keyword: '',
        image: CATEGORY_IMAGES.all,
      },
      {
        key: 'haircut' as FilterCategory,
        label: t('explore.filterHaircut'),
        keyword: 'Haircut',
        image: CATEGORY_IMAGES.haircut,
      },
      {
        key: 'beard' as FilterCategory,
        label: t('explore.filterBeard'),
        keyword: 'Beard',
        image: CATEGORY_IMAGES.beard,
      },
      {
        key: 'kids' as FilterCategory,
        label: t('explore.filterKids'),
        keyword: 'Kids',
        image: CATEGORY_IMAGES.kids,
      },
    ],
    [t],
  );

  const handleCategorySelect = (cat: FilterCategory, keyword: string) => {
    selectionFeedback();
    setActiveCategory(cat);
    setSearchText(keyword);
    setDebouncedQuery(keyword);
  };

  const renderSalonCard = ({ item, index }: { item: SalonSearchResult; index: number }) => {
    const isFav = favSalonIds.has(item.id);
    const minPrice =
      item.services.length > 0
        ? Math.min(...item.services.map((s) => s.price))
        : null;

    const isSpotlight = index === 0;

    return (
      <View style={isSpotlight ? styles.spotlightWrap : undefined}>
        {isSpotlight ? (
          <View style={styles.spotlightLabelRow}>
            <Ionicons name="sparkles" size={13} color={colors.accent} />
            <AppText
              variant="label"
              style={{ color: colors.textSecondary, letterSpacing: 0.7 }}
            >
              {t('explore.featuredSpotlight').toUpperCase()}
            </AppText>
          </View>
        ) : null}
        <SalonCard
          variant={isSpotlight ? 'editorial' : 'list'}
          branchId={item.id}
          businessName={item.business_name}
          branchName={item.branch_name}
          address={item.address}
          coverImageUrl={item.cover_image_url}
          businessLogo={item.business_logo}
          distanceKm={item.distance_km}
          activeBarbersCount={item.active_barbers_count}
          activeBarbersLabel={t('home.barbersCount', { count: item.active_barbers_count })}
          services={item.services}
          startingPriceLabel={
            minPrice !== null
              ? t('explore.fromPrice', { price: formatCurrency(minPrice) })
              : undefined
          }
          isFavourite={isFav}
          onToggleFavourite={() =>
            toggleFavMutation.mutate({
              type: 'SALON',
              targetId: item.id,
              isFav,
            })
          }
          onPress={() =>
            navigation.navigate('Booking', {
              branchId: item.id,
              branchName: item.branch_name,
              businessName: item.business_name,
              address: item.address,
              phone: item.phone,
              coverImageUrl: item.cover_image_url ?? item.business_logo,
              workingHours: item.working_hours,
            })
          }
        />
      </View>
    );
  };

  return (
    <Screen scroll={false}>
      <View style={styles.container}>
        <ScreenHeader title={t('explore.title')} subtitle={t('explore.placeholder')} />

        <SearchInput
          placeholder={t('explore.searchPlaceholder')}
          value={searchText}
          onChangeText={(txt) => {
            setSearchText(txt);
            if (!txt) setActiveCategory('all');
          }}
          onClear={() => {
            setSearchText('');
            setDebouncedQuery('');
            setActiveCategory('all');
          }}
        />

        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterStrip}
          >
            {categoryItems.map((cat) => {
              const selected =
                cat.key === 'all'
                  ? activeCategory === 'all' && !debouncedQuery
                  : activeCategory === cat.key;
              return (
                <Pressable
                  key={cat.key}
                  onPress={() => handleCategorySelect(cat.key, cat.keyword)}
                  style={[
                    styles.photoFilterPill,
                    {
                      backgroundColor: selected ? colors.primary : colors.surface,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppImage
                    source={cat.image}
                    borderRadius={14}
                    style={styles.photoFilterThumb}
                  />
                  <AppText
                    variant="bodyBold"
                    style={{
                      fontSize: 13,
                      color: selected ? colors.onPrimary : colors.text,
                    }}
                  >
                    {cat.label}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {!salonsQuery.isLoading && !salonsQuery.isError ? (
          <View style={styles.resultsBar}>
            <AppText variant="label" style={{ color: colors.textSecondary }}>
              {debouncedQuery
                ? t('explore.resultsFor', { query: debouncedQuery, count: salons.length })
                : t('explore.nearbyCount', { count: salons.length })}
            </AppText>
            {debouncedQuery ? (
              <Pressable
                onPress={() => {
                  setSearchText('');
                  setDebouncedQuery('');
                  setActiveCategory('all');
                }}
                hitSlop={8}
              >
                <AppText variant="label" style={{ color: colors.primary }}>
                  {t('explore.clearSearch')}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {salonsQuery.isError ? (
          <ErrorState
            title={t('common.error.generic')}
            description={t('common.error.network')}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void salonsQuery.refetch();
            }}
          />
        ) : (
          <FlatList
            data={salons}
            keyExtractor={(item) => item.id}
            renderItem={renderSalonCard}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={salonsQuery.isRefetching}
                onRefresh={() => {
                  void salonsQuery.refetch();
                }}
                tintColor={colors.primary}
              />
            }
            ListEmptyComponent={
              salonsQuery.isLoading ? (
                <View style={styles.skeletonWrap}>
                  <SkeletonCard />
                  <SkeletonCard />
                  <SkeletonCard />
                </View>
              ) : (
                <EmptyState
                  icon="search-outline"
                  title={t('explore.empty')}
                  description={t('explore.emptySub')}
                  actionLabel={debouncedQuery ? t('explore.clearSearch') : undefined}
                  onActionPress={
                    debouncedQuery
                      ? () => {
                          setSearchText('');
                          setDebouncedQuery('');
                          setActiveCategory('all');
                        }
                      : undefined
                  }
                />
              )
            }
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: spacing.md,
  },
  filterStrip: {
    gap: spacing.sm,
    paddingVertical: 2,
  },
  photoFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: 5,
    paddingRight: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  photoFilterThumb: {
    width: 28,
    height: 28,
  },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  spotlightWrap: {
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  spotlightLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  listContent: {
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  skeletonWrap: {
    gap: spacing.md,
  },
});
