import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Skeleton } from './Skeleton';
import { getShadow, radius, spacing } from './tokens';

/** Skeleton placeholder matching the image, title, metadata, and team rows. */
export function SalonCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.salonCard, { backgroundColor: colors.surface, borderColor: colors.border }, getShadow(colors)]}>
      <Skeleton height={144} borderRadius={radius.lg} />
      <View style={styles.salonFooter}>
        <Skeleton width="56%" height={24} />
        <Skeleton width="42%" height={18} />
        <View style={[styles.team, { borderTopColor: colors.border }]}>
          <Skeleton width="65%" height={24} borderRadius={radius.full} />
        </View>
      </View>
    </View>
  );
}

/** Skeleton placeholder matching the owner income summary and branch cards. */
export function DashboardSkeleton() {
  const { colors, gradients } = useTheme();
  return (
    <View style={styles.stack}>
      <View style={[styles.kpiCard, { backgroundColor: colors.ink, experimental_backgroundImage: gradients.ink }]}>
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Skeleton width="45%" height={13} style={{ backgroundColor: colors.inkBorder }} />
            <Skeleton width="66%" height={24} style={{ backgroundColor: colors.inkBorder, marginTop: spacing.sm }} />
          </View>
          <Skeleton width={44} height={44} borderRadius={radius.md} style={{ backgroundColor: colors.inkBorder }} />
        </View>
        <View style={[styles.team, { borderTopColor: colors.inkBorder }]}>
          <Skeleton width="65%" height={15} style={{ backgroundColor: colors.inkBorder }} />
        </View>
      </View>
      <View style={styles.rowBetween}>
        <View style={styles.stack}>
          <Skeleton width={190} height={20} />
          <Skeleton width={250} height={11} />
        </View>
      </View>
      {[0, 1, 2].map((key) => (
        <View key={key} style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View style={styles.row}>
              <Skeleton width={42} height={42} borderRadius={radius.md} />
              <View style={{ gap: 7 }}>
                <Skeleton width={130} height={15} />
                <Skeleton width={100} height={10} />
              </View>
            </View>
            <Skeleton width={18} height={18} />
          </View>
          <Skeleton width={66} height={18} borderRadius={radius.full} />
          <View style={styles.grid2}>
            {[0, 1, 2].map((metric) => <Skeleton key={metric} style={styles.flex} height={58} borderRadius={radius.md} />)}
          </View>
          <View style={styles.grid2}>
            <Skeleton style={styles.flex} height={42} borderRadius={radius.md} />
            <Skeleton style={styles.flex} height={42} borderRadius={radius.md} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Skeleton placeholder matching Floor Desk / Barber Chair cards. */
export function ChairDeskSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.stack}>
      <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <Skeleton width={120} height={14} />
          <Skeleton width={96} height={30} borderRadius={radius.md} />
        </View>
        <Skeleton width="100%" height={44} borderRadius={radius.md} />
      </View>
      {[0, 1].map((k) => (
        <View
          key={k}
          style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.row}>
              <Skeleton width={36} height={36} borderRadius={radius.md} />
              <View style={{ gap: 6 }}>
                <Skeleton width={120} height={14} />
                <Skeleton width={90} height={11} />
              </View>
            </View>
            <Skeleton width={70} height={22} borderRadius={radius.full} />
          </View>
          <Skeleton width="100%" height={84} borderRadius={radius.md} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid2: { flexDirection: 'row', gap: spacing.sm },
  salonCard: {
    borderRadius: radius.xxl,
    borderWidth: 1,
    padding: spacing.sm,
  },
  salonFooter: {
    padding: spacing.sm,
    gap: spacing.sm,
  },
  team: { paddingTop: spacing.sm, borderTopWidth: 1 },
  kpiCard: {
    borderRadius: radius.xxl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  box: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
});
