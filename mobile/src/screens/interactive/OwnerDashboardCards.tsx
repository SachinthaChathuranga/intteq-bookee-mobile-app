import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, getShadow, haptics, radius, spacing, StatusDotLabel, useToast } from '../../ui';
import { canTakeBookings } from '../../features/salon/staffScheduling';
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
  const { showToast } = useToast();
  const branches = useMockAppStore((s) => s.branches);
  const staff = useMockAppStore((s) => s.staff);
  const bookings = useMockAppStore((s) => s.bookings);
  const setOpen = useMockAppStore((s) => s.setBranchOpenStatus);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const today = getLocalTodayIso();
  const allTodayBookings = bookings.filter((booking) => getBookingIsoDate(booking) === today && booking.status !== 'CANCELLED' && branches.some((branch) => branch.id === booking.branchId));
  const allIncome = allTodayBookings.filter((booking) => booking.status === 'COMPLETED').reduce((sum, booking) => sum + booking.amount, 0);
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
          <AppText variant="caption" style={{ color: colors.onInk }}>{t('ui.owner.bookingsValue', { count: allTodayBookings.length })}</AppText>
        </View>
        <View style={styles.heroStat}>
          <Ionicons name="people-outline" size={15} color={colors.onInkMuted} />
          <AppText variant="caption" style={{ color: colors.onInk }}>{t('ui.owner.activeBarbers')} · {allBarbers}</AppText>
        </View>
      </View>
    </Card>
    <View style={styles.intro}>
      <AppText variant="heading2">{t('ui.owner.branchOverviewTitle')}</AppText>
      <AppText variant="caption">{t('ui.owner.branchOverviewSub')}</AppText>
    </View>
    {branches.map((branch) => {
      const open = branchOpenNow(branch, now);
      const todayBookings = bookings.filter((booking) => booking.branchId === branch.id && getBookingIsoDate(booking) === today && booking.status !== 'CANCELLED');
      const income = todayBookings.filter((booking) => booking.status === 'COMPLETED').reduce((sum, booking) => sum + booking.amount, 0);
      const activeBarbers = staff.filter((member) => canTakeBookings(member) && member.assignedBranchId === branch.id).length;
      const pending = bookings.filter((booking) => booking.branchId === branch.id && ['PENDING', 'SUGGESTED', 'APPROVED', 'IN_CHAIR'].includes(booking.status) && getBookingIsoDate(booking) >= today).length;
      const toggle = () => {
        haptics.selection();
        const result = setOpen(branch.id, !open);
        showToast(result.ok
          ? { title: t(open ? 'ui.owner.manuallyClosed' : 'ui.owner.manuallyOpened'), tone: 'success' }
          : { title: t('ui.owner.closeBlocked', { count: result.pendingCount }), tone: 'warning' });
      };
      return <View key={branch.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, experimental_backgroundImage: gradients.card }, getShadow(colors, 'sm')]}>
        <Pressable accessibilityRole="button" onPress={() => onOpenBranch(branch.id)}
          style={({ pressed }) => [styles.cardContent, pressed && { backgroundColor: colors.primaryLight }]}>
          <View style={styles.branchHeader}>
            <View style={[styles.branchIcon, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}>
              <Ionicons name="storefront-outline" size={19} color={colors.primary} />
            </View>
            <View style={styles.nameBlock}>
              <AppText variant="heading3" numberOfLines={2}>{branch.name}</AppText>
              <AppText variant="caption" tone="secondary" numberOfLines={2}>{branch.area} · {branch.openHours}</AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </View>
          <StatusDotLabel label={t(open ? 'ui.status.openToday' : 'ui.status.closedToday')} tone={open ? 'success' : 'danger'} size="xs" />
          <View style={styles.metrics}>
            <Metric label={t('ui.owner.totalIncome')} value={formatCurrency(income)} emphasis />
            <Metric label={t('ui.owner.totalBookings')} value={String(todayBookings.length)} />
            <Metric label={t('ui.owner.activeBarbers')} value={String(activeBarbers)} />
          </View>
          {pending > 0 && open ? <AppText variant="caption" style={{ color: colors.warning, fontSize: 11 }}>{t('ui.owner.activeBookingNotice', { count: pending })}</AppText> : null}
        </Pressable>
        <View style={styles.footer}>
          <Pressable accessibilityRole="button" onPress={toggle}
            style={({ pressed }) => [styles.footerAction, { backgroundColor: open ? colors.dangerLight : colors.successLight, borderColor: open ? colors.dangerBorder : colors.successBorder, opacity: pressed ? 0.75 : 1 }]}>
            <Ionicons name={open ? 'lock-closed-outline' : 'lock-open-outline'} size={15} color={open ? colors.danger : colors.success} />
            <AppText variant="label" style={[styles.actionLabel, { color: open ? colors.danger : colors.success }]}>{t(open ? 'ui.owner.closeBranch' : 'ui.owner.openBranchNow')}</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => onAssignBarbers(branch.id)}
            style={({ pressed }) => [styles.footerAction, { backgroundColor: pressed ? colors.primaryLight : colors.surface, borderColor: colors.primaryBorder }]}>
            <Ionicons name="person-add-outline" size={15} color={colors.primary} />
            <AppText variant="label" tone="primary" style={styles.actionLabel}>{t('ui.owner.assignBarbersShort')}</AppText>
          </Pressable>
        </View>
      </View>;
    })}
  </View>;
}

function Metric({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  const { colors } = useTheme();
  return <View style={[styles.metric, emphasis && styles.incomeMetric, { backgroundColor: emphasis ? colors.primaryLight : colors.surfaceMuted }]}>
    <AppText variant="caption" numberOfLines={2} style={{ color: colors.textSecondary, fontSize: 11 }}>{label}</AppText>
    <AppText variant="bodyBold" tone={emphasis ? 'primary' : 'default'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontVariant: ['tabular-nums'], fontSize: 14 }}>{value}</AppText>
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  hero: { borderRadius: radius.xxl, gap: spacing.xs },
  heroValue: { fontVariant: ['tabular-nums'], fontSize: 28 },
  heroIcon: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  heroMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1 },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  intro: { gap: 4, marginTop: spacing.xs, marginBottom: spacing.xs },
  card: { borderWidth: 1, borderRadius: radius.xl },
  cardContent: { padding: spacing.lg, gap: spacing.md, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  branchHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  branchIcon: { width: 42, height: 42, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  nameBlock: { flex: 1, gap: 3 },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  metric: { flex: 1, minHeight: 58, padding: spacing.sm, borderRadius: radius.md, gap: 4 },
  incomeMetric: { flex: 1.3 },
  footer: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  footerAction: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 5 },
  actionLabel: { flexShrink: 1, textAlign: 'center', fontSize: 11, lineHeight: 15 },
});
