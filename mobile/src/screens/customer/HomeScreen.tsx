import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  addCustomerFavourite,
  fetchBarbers,
  fetchCustomerActiveQueue,
  fetchCustomerAppointments,
  fetchCustomerFavourites,
  fetchSalons,
  removeCustomerFavourite,
  type FeaturedBarber,
  type SalonSearchResult,
} from '../../api/customer';
import { useQueueSocket } from '../../api/socket';
import { AppText } from '../../components/AppText';
import { appConfig } from '../../config/app';
import { useT } from '../../i18n';
import type { CustomerStackParamList, CustomerTabParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/authStore';
import { pickDefaultWorkspace, useWorkspaceStore } from '../../store/workspaceStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppImage,
  Avatar,
  BarberCard,
  Card,
  CATEGORY_IMAGES,
  EmptyState,
  getShadow,
  HERO_PROMO_IMAGE,
  IconButton,
  lightImpact,
  radius,
  resolveSalonCoverSource,
  SalonCard,
  Screen,
  SearchInput,
  SectionHeader,
  selectionFeedback,
  SkeletonCard,
  spacing,
} from '../../ui';
import { formatCurrency } from '../../utils/format';

type Props = CompositeScreenProps<
  BottomTabScreenProps<CustomerTabParamList, 'HomeTab'>,
  NativeStackScreenProps<CustomerStackParamList>
>;

type FilterType = 'all' | 'haircut' | 'beard' | 'kids';

export function HomeScreen({ navigation }: Props) {
  const t = useT();
  const { colors, gradients } = useTheme();
  const user = useAuthStore((s) => s.user);
  const roles = useAuthStore((s) => s.roles);
  const setActiveWorkspace = useWorkspaceStore((s) => s.setActiveWorkspace);
  const dashboardWorkspace = pickDefaultWorkspace(roles);
  const queryClient = useQueryClient();

  const [searchText, setSearchText] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<FilterType>('all');

  const pulseAnim = useRef(new Animated.Value(1)).current;

  const salonsQuery = useQuery({
    queryKey: ['salons', ''],
    queryFn: () => fetchSalons({ query: undefined }),
  });

  const barbersQuery = useQuery({
    queryKey: ['barbers'],
    queryFn: () => fetchBarbers(),
  });

  const activeQueueQuery = useQuery({
    queryKey: ['customer-active-queue'],
    queryFn: fetchCustomerActiveQueue,
  });

  const appointmentsQuery = useQuery({
    queryKey: ['customer-appointments'],
    queryFn: fetchCustomerAppointments,
  });

  const favouritesQuery = useQuery({
    queryKey: ['customer-favourites'],
    queryFn: fetchCustomerFavourites,
  });

  useQueueSocket(activeQueueQuery.data?.branch_id);

  useEffect(() => {
    if (!activeQueueQuery.data) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.35,
          duration: 850,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 850,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [activeQueueQuery.data, pulseAnim]);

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

  const favBarberIds = useMemo(() => {
    const list = favouritesQuery.data ?? [];
    return new Set(list.filter((f) => f.type === 'BARBER').map((f) => f.target_id));
  }, [favouritesQuery.data]);

  const salons = salonsQuery.data?.salons ?? [];
  const barbers = barbersQuery.data?.barbers ?? [];

  const sortedSalons = useMemo(() => {
    return [...salons].sort((a, b) => {
      const aFav = favSalonIds.has(a.id) ? 1 : 0;
      const bFav = favSalonIds.has(b.id) ? 1 : 0;
      return bFav - aFav;
    });
  }, [salons, favSalonIds]);

  const sortedBarbers = useMemo(() => {
    return [...barbers].sort((a, b) => {
      const aFav = favBarberIds.has(a.id) ? 1 : 0;
      const bFav = favBarberIds.has(b.id) ? 1 : 0;
      return bFav - aFav;
    });
  }, [barbers, favBarberIds]);

  const featuredSalons = useMemo(() => sortedSalons.slice(0, 4), [sortedSalons]);

  const nextAppointment = useMemo(() => {
    const list = appointmentsQuery.data?.appointments ?? [];
    const now = Date.now();
    return list
      .filter(
        (a) =>
          (a.status === 'BOOKED' || a.status === 'CONFIRMED' || a.status === 'RESCHEDULED') &&
          new Date(a.start_at).getTime() >= now - 3600000,
      )
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())[0];
  }, [appointmentsQuery.data]);

  const serviceCategories = useMemo(
    () => [
      {
        key: 'all' as FilterType,
        label: t('explore.filterAll'),
        image: CATEGORY_IMAGES.all,
        query: undefined,
      },
      {
        key: 'haircut' as FilterType,
        label: t('explore.filterHaircut'),
        image: CATEGORY_IMAGES.haircut,
        query: 'Haircut',
      },
      {
        key: 'beard' as FilterType,
        label: t('explore.filterBeard'),
        image: CATEGORY_IMAGES.beard,
        query: 'Beard',
      },
      {
        key: 'kids' as FilterType,
        label: t('explore.filterKids'),
        image: CATEGORY_IMAGES.kids,
        query: 'Kids',
      },
    ],
    [t],
  );

  const handleSearchSubmit = () => {
    const q = searchText.trim();
    navigation.navigate('ExploreTab', q ? { initialQuery: q } : undefined);
  };

  const handleFilterPress = (filter: FilterType, queryStr?: string) => {
    selectionFeedback();
    setSelectedFilter(filter);
    if (queryStr) {
      navigation.navigate('ExploreTab', { initialQuery: queryStr });
    }
  };

  const openSalonBooking = (salon: SalonSearchResult, preselectedBarber?: FeaturedBarber) => {
    navigation.navigate('Booking', {
      branchId: salon.id,
      branchName: salon.branch_name,
      businessName: salon.business_name,
      address: salon.address,
      phone: salon.phone,
      coverImageUrl: salon.cover_image_url ?? salon.business_logo,
      workingHours: salon.working_hours,
      preselectedBarberId: preselectedBarber?.id,
      preselectedBarberName: preselectedBarber?.name || undefined,
    });
  };

  const handleRefresh = () => {
    void Promise.all([
      salonsQuery.refetch(),
      barbersQuery.refetch(),
      activeQueueQuery.refetch(),
      appointmentsQuery.refetch(),
      favouritesQuery.refetch(),
    ]);
  };

  const isRefreshing =
    salonsQuery.isRefetching ||
    barbersQuery.isRefetching ||
    activeQueueQuery.isRefetching;

  const activeQueue = activeQueueQuery.data;

  return (
    <Screen scroll={false} padded={false}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {/* Top Greeting Bar */}
        <View style={styles.topHeader}>
          <Pressable
            onPress={() => navigation.navigate('ProfileTab')}
            style={styles.userRow}
          >
            <Avatar
              name={user?.name ?? appConfig.name}
              uri={user?.avatar_url}
              size="md"
              status="online"
            />
            <View style={styles.greetingTextCol}>
              <AppText
                variant="label"
                style={{ color: colors.primary, letterSpacing: 1.1, fontSize: 11 }}
              >
                {appConfig.name.toUpperCase()}
              </AppText>
              <AppText variant="heading2" numberOfLines={1}>
                {t('home.welcome', { name: user?.name ?? '' })}
              </AppText>
            </View>
          </Pressable>
          <View style={styles.headerActions}>
            {dashboardWorkspace ? (
              <IconButton
                icon="briefcase-outline"
                variant="primary"
                onPress={() => {
                  lightImpact();
                  setActiveWorkspace(dashboardWorkspace);
                }}
                accessibilityLabel={t('home.goToDashboard')}
              />
            ) : null}
            <IconButton
              icon="calendar-outline"
              variant="surface"
              onPress={() => navigation.navigate('AppointmentsTab')}
              accessibilityLabel={t('nav.appointments')}
              badgeCount={nextAppointment ? 1 : undefined}
            />
          </View>
        </View>

        {/* Active Live Queue Banner */}
        {activeQueue ? (
          <View style={styles.paddedSection}>
            <Pressable
              onPress={() => {
                lightImpact();
                navigation.navigate('CustomerWait');
              }}
              style={[
                styles.liveQueueBanner,
                getShadow(colors, 'lg'),
                {
                  backgroundColor:
                    activeQueue.status === 'CALLED' ? colors.warning : colors.ink,
                  experimental_backgroundImage:
                    activeQueue.status === 'CALLED' ? undefined : gradients.ink,
                },
              ]}
            >
              <View style={styles.liveQueueTop}>
                <View style={styles.livePulseRow}>
                  <Animated.View
                    style={[
                      styles.whiteDot,
                      {
                        backgroundColor:
                          activeQueue.status === 'CALLED' ? colors.onPrimary : colors.success,
                        transform: [{ scale: pulseAnim }],
                      },
                    ]}
                  />
                  <AppText
                    variant="label"
                    style={{ color: colors.onInk, letterSpacing: 0.7 }}
                  >
                    {activeQueue.status === 'CALLED'
                      ? t('waitScreen.statusCalled')
                      : t('waitScreen.inQueueCardTitle')}
                  </AppText>
                </View>
                {activeQueue.token_number ? (
                  <View style={[styles.tokenPill, { backgroundColor: colors.glass }]}>
                    <AppText variant="label" style={{ color: colors.onInk }}>
                      #{activeQueue.token_number}
                    </AppText>
                  </View>
                ) : null}
              </View>

              <View style={styles.liveQueueMain}>
                <View style={{ flex: 1, gap: 3 }}>
                  <AppText
                    variant="largeHeading"
                    style={{ color: colors.onInk, fontWeight: '800' }}
                  >
                    {t('waitScreen.position', { position: activeQueue.position })}
                  </AppText>
                  <AppText
                    variant="bodySmall"
                    style={{ color: colors.onInkMuted }}
                    numberOfLines={1}
                  >
                    {activeQueue.business_name} • {activeQueue.branch_name}
                  </AppText>
                </View>
                <View style={[styles.liveQueueCtaPill, { backgroundColor: colors.primary }]}>
                  <AppText variant="label" style={{ color: colors.onPrimary }}>
                    {t('waitScreen.inQueueCardView')}
                  </AppText>
                  <Ionicons name="arrow-forward" size={14} color={colors.onPrimary} />
                </View>
              </View>

              <View style={[styles.liveQueueMetaBar, { borderTopColor: colors.inkBorder }]}>
                <View style={styles.inlineIconText}>
                  <Ionicons name="people-outline" size={14} color={colors.onInkMuted} />
                  <AppText variant="caption" style={{ color: colors.onInk }}>
                    {activeQueue.people_ahead === 0
                      ? t('waitScreen.youAreNext')
                      : t('waitScreen.peopleAhead', { count: activeQueue.people_ahead })}
                  </AppText>
                </View>
                <View style={styles.inlineIconText}>
                  <Ionicons name="time-outline" size={14} color={colors.onInkMuted} />
                  <AppText variant="caption" style={{ color: colors.onInk }}>
                    {t('waitScreen.estimatedWait', {
                      minutes: activeQueue.estimated_wait_minutes,
                    })}
                  </AppText>
                </View>
              </View>
            </Pressable>
          </View>
        ) : null}

        {/* Editorial Promotional Hero Banner + Discovery Search */}
        <View style={styles.paddedSection}>
          <View style={[styles.heroCardWrap, getShadow(colors, 'md')]}>
            <AppImage
              source={HERO_PROMO_IMAGE}
              scrim="strong"
              borderRadius={radius.xxl}
              style={styles.heroBannerImage}
            >
              <View style={styles.heroTopRow}>
                <View style={[styles.heroBadgePill, { backgroundColor: colors.glass }]}>
                  <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
                  <AppText
                    variant="label"
                    style={{ color: colors.onGlass, fontSize: 11, letterSpacing: 0.8 }}
                  >
                    {t('home.heroEyebrow')}
                  </AppText>
                </View>
                <View style={[styles.heroBadgePill, { backgroundColor: colors.glass }]}>
                  <Ionicons name="flash" size={12} color={colors.accent} />
                  <AppText variant="label" style={{ color: colors.onGlass, fontSize: 11 }}>
                    {t('home.liveQueueReady')}
                  </AppText>
                </View>
              </View>

              <View style={styles.heroBottomTextWrap}>
                <AppText
                  variant="heading1"
                  style={{ color: colors.onGlass, fontWeight: '800', lineHeight: 30 }}
                >
                  {t('home.findSalonTitle')}
                </AppText>
                <AppText
                  variant="bodySmall"
                  style={{ color: colors.onGlassMuted }}
                  numberOfLines={2}
                >
                  {t('home.findSalonSubtitle')}
                </AppText>
              </View>
            </AppImage>

            <View style={[styles.searchDock, { backgroundColor: colors.surface }]}>
              <SearchInput
                placeholder={t('explore.searchPlaceholder')}
                value={searchText}
                onChangeText={setSearchText}
                onSubmitEditing={handleSearchSubmit}
                onClear={() => setSearchText('')}
              />
            </View>
          </View>
        </View>

        {/* Visual Service Categories (Photography Tiles) */}
        <View style={styles.sectionBlock}>
          <View style={styles.paddedHeader}>
            <SectionHeader
              title={t('home.serviceCategories')}
              actionLabel={t('home.heroCta')}
              onActionPress={() => navigation.navigate('ExploreTab')}
            />
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.horizontalList}
          >
            {serviceCategories.map((cat) => {
              const isSelected = selectedFilter === cat.key;
              return (
                <Pressable
                  key={cat.key}
                  onPress={() => handleFilterPress(cat.key, cat.query)}
                  style={[
                    styles.categoryTile,
                    getShadow(colors, 'sm'),
                    isSelected && {
                      borderColor: colors.primary,
                      borderWidth: 2,
                    },
                  ]}
                >
                  <AppImage
                    source={cat.image}
                    scrim="bottom"
                    borderRadius={radius.lg}
                    style={styles.categoryTileImage}
                  >
                    <View style={styles.categoryTileTop}>
                      {isSelected ? (
                        <View style={[styles.categoryCheckDot, { backgroundColor: colors.primary }]}>
                          <Ionicons name="checkmark" size={12} color={colors.onPrimary} />
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.categoryTileBottom}>
                      <AppText
                        variant="bodyBold"
                        numberOfLines={1}
                        style={{ color: colors.onGlass, fontSize: 14, fontWeight: '700' }}
                      >
                        {cat.label}
                      </AppText>
                      <AppText
                        variant="caption"
                        numberOfLines={1}
                        style={{ color: colors.onGlassMuted, fontSize: 11 }}
                      >
                        {t('home.categoryServicesSub')}
                      </AppText>
                    </View>
                  </AppImage>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Next Upcoming Appointment Summary */}
        {nextAppointment ? (
          <View style={styles.paddedSection}>
            <SectionHeader
              title={t('home.upcomingAppointment')}
              actionLabel={t('common.viewAll')}
              onActionPress={() => navigation.navigate('AppointmentsTab')}
            />
            <Card
              variant="elevated"
              padding="md"
              onPress={() => navigation.navigate('AppointmentsTab')}
              style={{ marginTop: spacing.xs }}
            >
              <View style={styles.rowBetween}>
                <View style={styles.rowCenter}>
                  <AppImage
                    source={
                      resolveSalonCoverSource({
                        coverImageUrl: nextAppointment.branch_cover_image_url,
                        seed: nextAppointment.branch_id,
                      }).primary
                    }
                    fallbackSeed={nextAppointment.branch_id}
                    borderRadius={radius.md}
                    style={styles.upcomingThumb}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <AppText variant="bodyBold" numberOfLines={1}>
                      {nextAppointment.business_name} • {nextAppointment.branch_name}
                    </AppText>
                    <View style={styles.inlineIconText}>
                      <Ionicons name="calendar-outline" size={13} color={colors.primary} />
                      <AppText variant="caption" style={{ color: colors.textSecondary }}>
                        {new Date(nextAppointment.start_at).toLocaleDateString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        •{' '}
                        {new Date(nextAppointment.start_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </AppText>
                    </View>
                  </View>
                </View>
                <View style={[styles.upcomingChevronBox, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                </View>
              </View>
            </Card>
          </View>
        ) : null}

        {/* Featured Salons Carousel */}
        {featuredSalons.length > 0 ? (
          <View style={styles.sectionBlock}>
            <View style={styles.paddedHeader}>
              <SectionHeader
                title={t('home.featuredSalons')}
                actionLabel={t('home.quickExplore')}
                onActionPress={() => navigation.navigate('ExploreTab')}
              />
            </View>
            <FlatList
              data={featuredSalons}
              keyExtractor={(item) => `featured-${item.id}`}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}
              renderItem={({ item }) => {
                const isFav = favSalonIds.has(item.id);
                const minPrice =
                  item.services.length > 0
                    ? Math.min(...item.services.map((s) => s.price))
                    : null;
                return (
                  <SalonCard
                    variant="featured"
                    branchId={item.id}
                    businessName={item.business_name}
                    branchName={item.branch_name}
                    address={item.address}
                    coverImageUrl={item.cover_image_url}
                    businessLogo={item.business_logo}
                    activeBarbersCount={item.active_barbers_count}
                    activeBarbersLabel={t('home.barbersCount', {
                      count: item.active_barbers_count,
                    })}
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
                    onPress={() => openSalonBooking(item)}
                  />
                );
              }}
            />
          </View>
        ) : null}

        {/* Available Barbers Carousel (Real API Data Only) */}
        {sortedBarbers.length > 0 ? (
          <View style={styles.sectionBlock}>
            <View style={styles.paddedHeader}>
              <SectionHeader title={t('home.availableBarbers')} />
            </View>
            <FlatList
              data={sortedBarbers}
              keyExtractor={(item) => `barber-${item.id}`}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}
              renderItem={({ item }) => {
                const isFav = favBarberIds.has(item.id);
                return (
                  <BarberCard
                    layout="vertical"
                    name={item.name || t('term.barber')}
                    subtitle={item.business_name}
                    avatarUrl={item.avatar_url}
                    rating={item.avg_rating}
                    ratingCount={item.rating_count}
                    isOnline
                    isFavourite={isFav}
                    onToggleFavourite={() =>
                      toggleFavMutation.mutate({
                        type: 'BARBER',
                        targetId: item.id,
                        isFav,
                      })
                    }
                    onPress={() => {
                      const matchingSalon = salons.find((s) => s.id === item.branch_id);
                      if (matchingSalon) {
                        openSalonBooking(matchingSalon, item);
                      } else {
                        navigation.navigate('Booking', {
                          branchId: item.branch_id,
                          branchName: item.branch_name,
                          businessName: item.business_name,
                          preselectedBarberId: item.id,
                          preselectedBarberName: item.name || undefined,
                        });
                      }
                    }}
                  />
                );
              }}
            />
          </View>
        ) : null}

        {/* All Salons Vertical List */}
        <View style={styles.paddedSection}>
          <SectionHeader
            title={t('home.allSalons')}
            actionLabel={t('common.viewAll')}
            onActionPress={() => navigation.navigate('ExploreTab')}
          />

          <View style={styles.verticalList}>
            {salonsQuery.isLoading ? (
              <>
                <SkeletonCard />
                <SkeletonCard />
              </>
            ) : sortedSalons.length === 0 ? (
              <EmptyState
                icon="storefront-outline"
                title={t('explore.empty')}
                description={t('explore.emptySub')}
              />
            ) : (
              sortedSalons.map((salon) => {
                const isFav = favSalonIds.has(salon.id);
                const minPrice =
                  salon.services.length > 0
                    ? Math.min(...salon.services.map((s) => s.price))
                    : null;

                return (
                  <SalonCard
                    key={salon.id}
                    branchId={salon.id}
                    businessName={salon.business_name}
                    branchName={salon.branch_name}
                    address={salon.address}
                    coverImageUrl={salon.cover_image_url}
                    businessLogo={salon.business_logo}
                    activeBarbersCount={salon.active_barbers_count}
                    activeBarbersLabel={t('home.barbersCount', {
                      count: salon.active_barbers_count,
                    })}
                    services={salon.services}
                    startingPriceLabel={
                      minPrice !== null
                        ? t('explore.fromPrice', { price: formatCurrency(minPrice) })
                        : undefined
                    }
                    isFavourite={isFav}
                    onToggleFavourite={() =>
                      toggleFavMutation.mutate({
                        type: 'SALON',
                        targetId: salon.id,
                        isFav,
                      })
                    }
                    onPress={() => openSalonBooking(salon)}
                  />
                );
              })
            )}
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: spacing.xxl,
    gap: spacing.xl,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  greetingTextCol: {
    flex: 1,
    gap: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  paddedSection: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  sectionBlock: {
    gap: spacing.md,
  },
  paddedHeader: {
    paddingHorizontal: spacing.lg,
  },
  horizontalList: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  verticalList: {
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  heroCardWrap: {
    borderRadius: radius.xxl,
    overflow: 'hidden',
  },
  heroBannerImage: {
    width: '100%',
    height: 196,
    justifyContent: 'space-between',
    padding: spacing.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroBottomTextWrap: {
    gap: 4,
  },
  searchDock: {
    padding: spacing.md,
  },
  categoryTile: {
    width: 126,
    height: 152,
    borderRadius: radius.lg + 2,
    overflow: 'hidden',
  },
  categoryTileImage: {
    width: '100%',
    height: '100%',
    justifyContent: 'space-between',
    padding: spacing.sm + 2,
  },
  categoryTileTop: {
    alignItems: 'flex-end',
  },
  categoryCheckDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryTileBottom: {
    gap: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  upcomingThumb: {
    width: 52,
    height: 52,
  },
  upcomingChevronBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveQueueBanner: {
    borderRadius: radius.xxl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  liveQueueTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  livePulseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  whiteDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tokenPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  liveQueueMain: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  liveQueueCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  liveQueueMetaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlineIconText: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
