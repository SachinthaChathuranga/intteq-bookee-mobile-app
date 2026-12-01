import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable, getBookingIsoDate } from '../../utils/reportDates';

export function OwnerBarberDetailModal({ barberId, onClose }: { barberId: string | null; onClose: () => void }) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const staff = useMockAppStore((s) => s.staff);
  const branches = useMockAppStore((s) => s.branches);
  const bookings = useMockAppStore((s) => s.bookings);
  const payouts = useMockAppStore((s) => s.barberPayouts);
  const recordPayout = useMockAppStore((s) => s.recordBarberPayout);
  const barber = staff.find((member) => member.id === barberId);
  if (!barber) return null;
  const completed = bookings.filter((booking) => booking.barberId === barber.id && booking.status === 'COMPLETED');
  const dates = [...new Set(completed.map(getBookingIsoDate))].sort((a, b) => b.localeCompare(a));
  const today = getLocalTodayIso();
  const todayCompleted = completed.filter((booking) => getBookingIsoDate(booking) === today);
  const todayGross = todayCompleted.reduce((sum, booking) => sum + booking.amount, 0);
  const todayEarned = barber.commissionType === 'PERCENT'
    ? Math.round(todayGross * barber.commissionValue / 100)
    : todayCompleted.length * barber.commissionValue;
  const paid = payouts.filter((payout) => payout.barberId === barber.id && payout.date === today).reduce((sum, payout) => sum + payout.amount, 0);
  const due = Math.max(0, todayEarned - paid);
  const locations = [...new Set(bookings.filter((booking) => booking.barberId === barber.id).map((booking) => booking.branchId))];
  const markPaid = (date: string, amount: number, branchId: string) => {
    recordPayout({ barberId: barber.id, branchId, amount, type: 'DAILY', date });
    haptics.success();
    showToast({ title: t('ui.owner.payoutRecorded', { amount: formatCurrency(amount) }), tone: 'success' });
  };

  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.back')} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text} /></Pressable>
        <View style={styles.flex}><AppText variant="heading3">{barber.name}</AppText><AppText variant="caption">{t('ui.owner.barberHistory')}</AppText></View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText variant="caption">{t('ui.owner.todayEarnings')}</AppText>
          <AppText variant="heading1">{formatCurrency(todayEarned)}</AppText>
          <View style={[styles.line, { borderTopColor: colors.divider }]}><AppText variant="caption">{t('ui.owner.ownerPaid')}</AppText><AppText variant="bodyBold">{formatCurrency(paid)}</AppText></View>
          <View style={styles.line}><AppText variant="bodyBold">{t('ui.owner.remainingPayment')}</AppText><AppText variant="heading3">{formatCurrency(due)}</AppText></View>
          {due > 0 && todayCompleted[0] ? <Pressable onPress={() => markPaid(today, due, todayCompleted[0]!.branchId)} style={[styles.pay, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('ui.owner.markPaid', { amount: formatCurrency(due) })}</AppText></Pressable> : <AppText variant="caption" style={{ color: colors.textSecondary }}>{t('ui.owner.fullyPaid')}</AppText>}
        </View>
        <View style={styles.section}>
          <AppText variant="heading3">{t('ui.owner.workLocations')}</AppText>
          <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {locations.length ? locations.map((id) => <AppText key={id} variant="bodyBold">{branches.find((branch) => branch.id === id)?.name ?? t('ui.header.unassigned')}</AppText>) : <AppText variant="caption">{t('ui.owner.noWorkHistory')}</AppText>}
          </View>
        </View>
        <View style={styles.section}>
          <AppText variant="heading3">{t('ui.owner.dayByDay')}</AppText>
          {dates.length ? dates.map((date) => {
            const dayBookings = completed.filter((booking) => getBookingIsoDate(booking) === date);
            const gross = dayBookings.reduce((sum, booking) => sum + booking.amount, 0);
            const duration = dayBookings.reduce((sum, booking) => sum + booking.duration, 0);
            const earned = barber.commissionType === 'PERCENT' ? Math.round(gross * barber.commissionValue / 100) : dayBookings.length * barber.commissionValue;
            const dayPaid = payouts.filter((payout) => payout.barberId === barber.id && payout.date === date).reduce((sum, payout) => sum + payout.amount, 0);
            const dayDue = Math.max(0, earned - dayPaid);
            return <View key={date} style={[styles.day, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.line}><AppText variant="bodyBold">{formatIsoDateReadable(date)}</AppText><AppText variant="bodyBold">{formatCurrency(earned)}</AppText></View>
              <AppText variant="caption">{t('ui.owner.dayWorkSummary', { count: dayBookings.length, minutes: duration })}</AppText>
              <View style={styles.line}><AppText variant="caption">{t('ui.owner.ownerPaid')}</AppText><AppText variant="bodyBold">{formatCurrency(dayPaid)}</AppText></View>
              <View style={styles.line}><AppText variant="caption">{t('ui.owner.remainingPayment')}</AppText><AppText variant="bodyBold">{formatCurrency(dayDue)}</AppText></View>
              {dayDue > 0 && date !== today && dayBookings[0] ? <Pressable onPress={() => markPaid(date, dayDue, dayBookings[0]!.branchId)} style={[styles.pay, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('ui.owner.markPaid', { amount: formatCurrency(dayDue) })}</AppText></Pressable> : null}
              {dayBookings.map((booking) => <View key={booking.id} style={[styles.booking, { borderTopColor: colors.divider }]}>
                <View style={styles.flex}><AppText variant="bodyBold" style={{ fontSize: 12 }}>{booking.customerName}</AppText><AppText variant="caption" numberOfLines={2}>{booking.serviceNames.join(' + ')}</AppText></View>
                <View style={styles.right}><AppText variant="caption">{booking.timeSlot}</AppText><AppText variant="bodyBold" style={{ fontSize: 12 }}>{formatCurrency(booking.amount)}</AppText></View>
              </View>)}
            </View>;
          }) : <AppText variant="caption">{t('ui.owner.noWorkHistory')}</AppText>}
        </View>
      </ScrollView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, header: { minHeight: 64, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, gap: spacing.sm }, back: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }, content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.xl }, summary: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.sm }, line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }, pay: { minHeight: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm }, section: { gap: spacing.sm }, day: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.sm }, booking: { flexDirection: 'row', gap: spacing.sm, borderTopWidth: 1, paddingTop: spacing.sm }, right: { alignItems: 'flex-end', gap: 3 },
});
