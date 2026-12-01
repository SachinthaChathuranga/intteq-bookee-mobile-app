import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { haptics, radius, spacing, useToast } from '../../ui';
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
  const { colors } = useTheme();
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

  return <View style={styles.list}>
    <View style={styles.intro}>
      <AppText variant="heading2">{t('ui.owner.branchOverviewTitle')}</AppText>
      <AppText variant="caption">{t('ui.owner.branchOverviewSub')}</AppText>
    </View>
    {branches.map((branch) => {
      const open = branchOpenNow(branch, now);
      const todayBookings = bookings.filter((b) => b.branchId === branch.id && getBookingIsoDate(b) === today && b.status !== 'CANCELLED');
      const income = todayBookings.filter((b) => b.status === 'COMPLETED').reduce((sum, b) => sum + b.amount, 0);
      const activeBarbers = staff.filter((s) => s.role === 'BARBER' && s.assignedBranchId === branch.id).length;
      const pending = bookings.filter((b) => b.branchId === branch.id && ['PENDING', 'SUGGESTED', 'APPROVED', 'IN_CHAIR'].includes(b.status) && getBookingIsoDate(b) >= today).length;
      const toggle = () => {
        haptics.selection();
        const result = setOpen(branch.id, !open);
        if (!result.ok) showToast({ title: t('ui.owner.closeBlocked', { count: result.pendingCount }), tone: 'warning' });
        else showToast({ title: t(open ? 'ui.owner.manuallyClosed' : 'ui.owner.manuallyOpened'), tone: 'success' });
      };
      return <Pressable key={branch.id} onPress={() => onOpenBranch(branch.id)} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.top}>
          <View style={styles.nameBlock}>
            <AppText variant="heading3" numberOfLines={1}>{branch.name}</AppText>
            <AppText variant="caption" numberOfLines={1}>{branch.area}</AppText>
          </View>
          <View style={[styles.status, { backgroundColor: open ? colors.successLight : colors.surfaceMuted }]}>
            <View style={[styles.dot, { backgroundColor: open ? colors.success : colors.textMuted }]} />
            <AppText variant="label" style={{ color: open ? colors.success : colors.textSecondary, fontSize: 11 }}>{t(open ? 'ui.status.openToday' : 'ui.status.closedToday')}</AppText>
          </View>
        </View>
        <AppText variant="caption" style={{ color: colors.textMuted, fontSize: 11 }}>{t('ui.owner.scheduledHours', { hours: branch.openHours })}</AppText>
        <View style={[styles.metrics, { borderTopColor: colors.divider, borderBottomColor: colors.divider }]}>
          <Metric label={t('ui.owner.totalIncome')} value={formatCurrency(income)} />
          <Metric label={t('ui.owner.totalBookings')} value={String(todayBookings.length)} />
          <Metric label={t('ui.owner.activeBarbers')} value={String(activeBarbers)} />
        </View>
        {pending > 0 && open ? <AppText variant="caption" style={{ color: colors.textSecondary }}>{t('ui.owner.activeBookingNotice', { count: pending })}</AppText> : null}
        <View style={styles.actions}>
          <Pressable onPress={(event) => { event.stopPropagation(); onOpenBranch(branch.id); }} style={[styles.mainAction, { backgroundColor: colors.primary }]}>
            <AppText variant="label" style={{ color: colors.onPrimary }}>{t('ui.owner.openBranch')}</AppText>
            <Ionicons name="arrow-forward" size={15} color={colors.onPrimary} />
          </Pressable>
          <Pressable onPress={(event) => { event.stopPropagation(); toggle(); }} style={[styles.outlineAction, { borderColor: colors.border }]}>
            <AppText variant="label" style={{ color: colors.text }}>{t(open ? 'ui.owner.closeBranch' : 'ui.owner.openBranchNow')}</AppText>
          </Pressable>
        </View>
        <Pressable onPress={(event) => { event.stopPropagation(); onAssignBarbers(branch.id); }} style={[styles.assignAction, { borderColor: colors.border }]}>
          <Ionicons name="person-add-outline" size={16} color={colors.text} />
          <AppText variant="label">{t('ui.owner.assignBarbersShort')}</AppText>
        </Pressable>
      </Pressable>;
    })}
  </View>;
}

function Metric({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return <View style={styles.metric}><AppText variant="caption" style={{ color: colors.textMuted, fontSize: 10 }} numberOfLines={2}>{label}</AppText><AppText variant="heading3" style={{ fontSize: 16 }} numberOfLines={1}>{value}</AppText></View>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.md }, intro: { gap: 4, marginBottom: spacing.xs }, card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md }, top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }, nameBlock: { flex: 1, gap: 3 }, status: { borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 5 }, dot: { width: 6, height: 6, borderRadius: 3 }, metrics: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: spacing.md, gap: spacing.sm }, metric: { flex: 1, gap: 6 }, actions: { flexDirection: 'row', gap: spacing.sm }, mainAction: { flex: 1, minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, outlineAction: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, assignAction: { minHeight: 44, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
});
