import { useBookeeReports } from '../../features/salon/bookeeMoney';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMinuteClock } from '../../hooks/useMinuteClock';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { type SalonBranch } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, getShadow, haptics, radius, spacing, StatusDotLabel } from '../../ui';
import { canTakeBookings, isOwnedBranch } from '../../features/salon/staffScheduling';
import { branchOpenNow } from '../../utils/branchHours';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { getBookingIsoDate } from '../../utils/reportDates';

interface Props {
  onOpenBranch: (branchId: string) => void;
  onAssignBarbers: (branchId: string) => void;
}

export function OwnerDashboardCards({ onOpenBranch, onAssignBarbers }: Props) {
  const t = useT();
  const { colors, gradients } = useTheme();
  const ownerId = useInteractiveStore((s) => s.currentUser.id);
  const branches = useInteractiveStore((s) => s.branches).filter((branch) => isOwnedBranch(branch, ownerId));
  const staff = useInteractiveStore((s) => s.staff);
  const bookings = useInteractiveStore((s) => s.bookings);
  const now = useMinuteClock();
  const today = getLocalTodayIso(now);
  const report = useBookeeReports(today, today);
  const allTodayBookings = bookings.filter((booking) => getBookingIsoDate(booking) === today && booking.status !== 'CANCELLED' && branches.some((branch) => branch.id === booking.branchId));
  const allIncome = report.data?.daily.reduce((total, row) => total + row.income, 0) ?? allTodayBookings.filter((booking) => booking.status === 'COMPLETED').reduce((sum, booking) => sum + booking.amount, 0);
  const allBarbers = staff.filter((member) => canTakeBookings(member) && branches.some((branch) => branch.id === member.assignedBranchId)).length;

  return <View style={styles.list}>
    <Card variant="ink" style={styles.hero}>
      <View style={styles.top}>
        <View style={styles.nameBlock}>
          <AppText variant="caption" style={{ color: colors.onInkMuted }}>{t('ui.owner.totalIncome')}</AppText>
          <AppText variant="heading1" style={[styles.heroValue, { color: colors.onInk }]}>{formatCurrency(allIncome)}</AppText>
        </View>
        <View style={[styles.heroIcon, { backgroundColor: colors.inkSubtle, borderColor: colors.highlightBorder }]}>
          <Ionicons name="wallet-outline" size={21} color={colors.onInk} />
        </View>
      </View>
      <View style={[styles.heroMeta, { borderTopColor: colors.inkBorder }]}>
        <View style={styles.heroStat}>
          <Ionicons name="calendar-outline" size={14} color={colors.onInkMuted} />
          <AppText variant="caption" style={{ color: colors.onInk }}>{t('ui.owner.bookingsValue', { count: report.data?.daily.reduce((total, row) => total + row.bookingCount, 0) ?? allTodayBookings.length })}</AppText>
        </View>
        <View style={styles.heroStat}>
          <Ionicons name="people-outline" size={15} color={colors.onInkMuted} />
          <AppText variant="caption" style={{ color: colors.onInk }}>{t('ui.owner.activeBarbers')} · {allBarbers}</AppText>
        </View>
      </View>
    </Card>
    <AppText variant="heading2" style={styles.overviewTitle}>{t('ui.owner.branchOverviewTitle')}</AppText>
    {branches.map((branch) => {
      const open = branchOpenNow(branch, now);
      const todayBookings = bookings.filter((booking) => booking.branchId === branch.id && getBookingIsoDate(booking) === today && booking.status !== 'CANCELLED');
      const row = report.data?.daily.find((item) => item.branchId === branch.id);
      const income = row?.income ?? todayBookings.filter((booking) => booking.status === 'COMPLETED').reduce((sum, booking) => sum + booking.amount, 0);
      const activeBarbers = staff.filter((member) => canTakeBookings(member) && member.assignedBranchId === branch.id).length;
      return <View key={branch.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, experimental_backgroundImage: gradients.card }, getShadow(colors, 'sm')]}>
        <Pressable accessibilityRole="button" onPress={() => onOpenBranch(branch.id)}
          style={({ pressed }) => [styles.cardContent, pressed && { backgroundColor: colors.primaryLight }]}>
          <View style={styles.branchHeader}>
            <AppText variant="heading3" style={styles.branchName} numberOfLines={2}>{branch.name}</AppText>
            <StatusDotLabel label={t(branch.archived ? 'ui.audit.archived' : open ? 'ui.status.openToday' : 'ui.status.closedToday')}
              tone={branch.archived ? 'muted' : open ? 'success' : 'danger'} size="xs" />
          </View>
          <View style={styles.metrics}>
            <Metric label={t('ui.owner.totalIncome')} value={formatCurrency(income)} emphasis />
            {/* <Metric label={t('ui.owner.totalBookings')} value={String(todayBookings.length)} /> */}
            <Metric label={t('ui.owner.activeBarbers')} value={String(activeBarbers)} />
          </View>
          {!branch.archived && branch.onlineBookingsPaused && (
            <StatusDotLabel label={t('ui.owner.onlineBookingsPaused')} tone="warning" size="xs" />
          )}
        </Pressable>
        {!branch.archived && <View style={styles.footer}>
          <Pressable accessibilityRole="button" onPress={() => onAssignBarbers(branch.id)}
            style={({ pressed }) => [styles.footerAction, { backgroundColor: pressed ? colors.primaryLight : colors.surface, borderColor: colors.primaryBorder }]}>
            <Ionicons name="person-add-outline" size={15} color={colors.primary} />
            <AppText variant="label" tone="primary" style={styles.actionLabel}>{t('ui.owner.assignBarbersShort')}</AppText>
          </Pressable>
        </View>}
      </View>;
    })}
  </View>;
}

export function OnlineBookingsButton({ branch }: { branch: SalonBranch }) {
  const t = useT();
  const { colors } = useTheme();
  const setPaused = useInteractiveStore((state) => state.setOnlineBookingsPaused);
  const paused = branch.onlineBookingsPaused === true;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        void setPaused(branch.id, !paused);
      }}
      style={({ pressed }) => [styles.footerAction, {
        backgroundColor: paused || pressed ? colors.primaryLight : colors.surface,
        borderColor: colors.primaryBorder,
      }]}
    >
      <Ionicons name={paused ? 'play-outline' : 'pause-outline'} size={15} color={colors.primary} />
      <AppText variant="label" tone="primary" style={styles.actionLabel}>
        {t(paused ? 'ui.owner.resumeOnlineBookings' : 'ui.owner.pauseOnlineBookings')}
      </AppText>
    </Pressable>
  );
}

function Metric({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  const { colors } = useTheme();
  return <View style={[styles.metric, emphasis && styles.incomeMetric, { backgroundColor: emphasis ? colors.primaryLight : colors.surfaceMuted }]}>
    <AppText variant="caption" numberOfLines={2} style={{ color: colors.textSecondary, fontSize: 11 }}>{label}</AppText>
    <AppText variant="bodyBold" tone={emphasis ? 'primary' : 'default'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontVariant: ['tabular-nums'], fontSize: 14, textAlign: 'right' }}>{value}</AppText>
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  hero: { borderRadius: radius.xxl, gap: spacing.xs },
  heroValue: { fontVariant: ['tabular-nums'], fontSize: 28 },
  heroIcon: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  heroMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1 },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  overviewTitle: { marginVertical: spacing.xs },
  card: { borderWidth: 1, borderRadius: radius.xl },
  cardContent: { padding: spacing.lg, gap: spacing.md, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  branchHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  branchName: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  nameBlock: { flex: 1, gap: 3 },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  metric: { flex: 1, minHeight: 58, padding: spacing.sm, borderRadius: radius.md, gap: 4 },
  incomeMetric: { flex: 1.3 },
  footer: { flexDirection: 'row', paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  footerAction: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 5 },
  actionLabel: { flexShrink: 1, textAlign: 'center', fontSize: 11, lineHeight: 15 },
});
