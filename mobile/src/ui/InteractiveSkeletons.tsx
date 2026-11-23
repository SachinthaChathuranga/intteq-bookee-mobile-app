import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Skeleton } from './Skeleton';
import { radius, spacing } from './tokens';

/** Skeleton placeholder matching a Salon Explore Card (144px cover + footer). */
export function SalonCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.salonCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Skeleton width="100%" height={144} borderRadius={0} />
      <View style={styles.salonFooter}>
        <View style={styles.row}>
          <Skeleton width={28} height={28} borderRadius={14} />
          <Skeleton width={28} height={28} borderRadius={14} />
          <Skeleton width={120} height={14} borderRadius={radius.sm} />
        </View>
        <Skeleton width={88} height={30} borderRadius={radius.md} />
      </View>
    </View>
  );
}

/** Skeleton placeholder matching Owner Dashboard KPI + Quick Actions + Feed. */
export function DashboardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.stack}>
      <View style={styles.grid2}>
        <Skeleton style={styles.flex} height={52} borderRadius={radius.md} />
        <Skeleton style={styles.flex} height={52} borderRadius={radius.md} />
      </View>
      <View style={[styles.kpiCard, { backgroundColor: colors.ink }]}>
        <View style={styles.rowBetween}>
          <Skeleton width={90} height={12} />
          <Skeleton width={110} height={18} borderRadius={radius.full} />
        </View>
        <Skeleton width={160} height={32} />
        <View style={styles.grid2}>
          <Skeleton style={styles.flex} height={54} borderRadius={radius.md} />
          <Skeleton style={styles.flex} height={54} borderRadius={radius.md} />
        </View>
      </View>
      <Skeleton width="100%" height={46} borderRadius={radius.lg} />
      <View style={styles.grid2}>
        <Skeleton style={styles.flex} height={64} borderRadius={radius.md} />
        <Skeleton style={styles.flex} height={64} borderRadius={radius.md} />
        <Skeleton style={styles.flex} height={64} borderRadius={radius.md} />
      </View>
      <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Skeleton width="45%" height={14} />
        <Skeleton width="100%" height={36} borderRadius={radius.sm} />
        <Skeleton width="100%" height={36} borderRadius={radius.sm} />
      </View>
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
    borderRadius: radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  salonFooter: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kpiCard: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  box: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
});
