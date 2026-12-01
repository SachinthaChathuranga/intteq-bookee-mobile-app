import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useMockAppStore, type DateFilterKey, type StaffMember } from '../../store/mockAppStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BottomSheet, haptics, radius, spacing, useToast } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { bookingMatchesDateFilter, getDateFilterMeta } from '../../utils/reportDates';
import { OwnerBarberDetailModal } from './OwnerBarberDetailModal';

interface Props {
  branchId: string | null;
  onClose: () => void;
  onAssignBarbers: (branchId: string) => void;
  onOpenExpenses: (branchId: string) => void;
}

function earnedFor(barber: StaffMember, gross: number, count: number) {
  return barber.commissionType === 'PERCENT'
    ? Math.round(gross * barber.commissionValue / 100)
    : count * barber.commissionValue;
}

export function OwnerBranchAnalyticsModal({ branchId, onClose, onAssignBarbers, onOpenExpenses }: Props) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const branch = useMockAppStore((s) => s.branches.find((item) => item.id === branchId));
  const staff = useMockAppStore((s) => s.staff);
  const bookings = useMockAppStore((s) => s.bookings);
  const payouts = useMockAppStore((s) => s.barberPayouts);
  const [dateKey, setDateKey] = useState<DateFilterKey>('TODAY');
  const [customDate, setCustomDate] = useState(getLocalTodayIso());
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [selectedBarberId, setSelectedBarberId] = useState<string | null>(null);
  useEffect(() => {
    if (branchId) setDateKey('TODAY');
  }, [branchId]);
  const meta = getDateFilterMeta(dateKey, t);
  const branchBookings = useMemo(() => bookings.filter(
    (booking) => booking.branchId === branchId && booking.status !== 'CANCELLED' && bookingMatchesDateFilter(booking, dateKey, t),
  ), [bookings, branchId, dateKey, t]);
  const completed = branchBookings.filter((booking) => booking.status === 'COMPLETED');
  const income = completed.reduce((sum, booking) => sum + booking.amount, 0);
  const barbers = staff.filter((member) => member.role === 'BARBER' && member.assignedBranchId === branchId);
  if (!branch) return null;

  return <>
    <Modal visible={!selectedBarberId} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.back')} style={styles.iconButton}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </Pressable>
          <View style={styles.flex}>
            <AppText variant="heading3" numberOfLines={1}>{branch.name}</AppText>
            <AppText variant="caption" numberOfLines={1}>{branch.area}</AppText>
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Pressable onPress={() => setDateSheetOpen(true)} style={[styles.datePicker, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.dateLeft}>
              <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
              <View>
                <AppText variant="caption">{t('ui.owner.selectDateTitle')}</AppText>
                <AppText variant="bodyBold">{meta.rangeLabel}</AppText>
              </View>
            </View>
            <Ionicons name="chevron-down" size={17} color={colors.textSecondary} />
          </Pressable>
          <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <AppText variant="caption">{t('ui.owner.branchIncome')}</AppText>
            <AppText variant="heading1">{formatCurrency(income)}</AppText>
            <View style={[styles.metrics, { borderTopColor: colors.divider }]}>
              <Metric label={t('ui.owner.totalBookings')} value={String(branchBookings.length)} />
              <Metric label={t('ui.owner.completedServices')} value={String(completed.length)} />
              <Metric label={t('ui.owner.activeBarbers')} value={String(barbers.length)} />
            </View>
          </View>
          <Pressable onPress={() => onOpenExpenses(branch.id)} style={[styles.action, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Ionicons name="receipt-outline" size={18} color={colors.text} />
            <AppText variant="bodyBold" style={styles.flex}>{t('ui.expenses.title')}</AppText>
            <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
          </Pressable>
          <View style={styles.section}>
            <AppText variant="heading3">{t('ui.owner.barberPerformance')}</AppText>
            <AppText variant="caption">{t('ui.owner.barberPerformanceSub')}</AppText>
            <Pressable onPress={() => onAssignBarbers(branch.id)} style={[styles.assign, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Ionicons name="person-add-outline" size={17} color={colors.text} />
              <AppText variant="bodyBold">{t('ui.owner.assignBarbersShort')}</AppText>
            </Pressable>
          </View>
          {barbers.map((barber) => {
            const work = branchBookings.filter((booking) => booking.barberId === barber.id);
            const done = work.filter((booking) => booking.status === 'COMPLETED');
            const gross = done.reduce((sum, booking) => sum + booking.amount, 0);
            const earned = earnedFor(barber, gross, done.length);
            const paid = payouts.filter((payout) => payout.barberId === barber.id && payout.branchId === branch.id && payout.date >= meta.startIso && payout.date <= meta.endIso).reduce((sum, payout) => sum + payout.amount, 0);
            return <Pressable key={barber.id} onPress={() => { haptics.light(); setSelectedBarberId(barber.id); }} style={[styles.barber, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.person}>
                <View style={[styles.avatar, { backgroundColor: colors.surfaceMuted }]}><AppText variant="bodyBold">{barber.name.charAt(0)}</AppText></View>
                <View style={styles.flex}><AppText variant="bodyBold">{barber.name}</AppText><AppText variant="caption">{barber.specialty}</AppText></View>
                <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
              </View>
              <View style={[styles.metrics, { borderTopColor: colors.divider }]}>
                <Metric label={t('ui.owner.incomeShort')} value={formatCurrency(gross)} />
                <Metric label={t('ui.owner.bookingsShort')} value={String(work.length)} />
                <Metric label={t('ui.owner.balanceShort')} value={formatCurrency(Math.max(0, earned - paid))} />
              </View>
            </Pressable>;
          })}
        </ScrollView>
        <BottomSheet visible={dateSheetOpen} onClose={() => setDateSheetOpen(false)} title={t('ui.owner.selectDateTitle')} subtitle={t('ui.owner.selectDateSub')}>
          <View style={styles.options}>
            {(['TODAY', 'YESTERDAY', 'WEEK', 'MONTH'] as DateFilterKey[]).map((key) => <Pressable key={key} onPress={() => { haptics.selection(); setDateKey(key); setDateSheetOpen(false); }} style={[styles.option, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <View><AppText variant="bodyBold">{getDateFilterMeta(key, t).titleLabel}</AppText><AppText variant="caption">{getDateFilterMeta(key, t).rangeLabel}</AppText></View>
              {dateKey === key ? <Ionicons name="checkmark" size={19} color={colors.primary} /> : null}
            </Pressable>)}
            <AppText variant="label">{t('ui.owner.customDate')}</AppText>
            <View style={styles.customRow}>
              <TextInput value={customDate} onChangeText={setCustomDate} placeholder={t('ui.owner.datePlaceholder')} placeholderTextColor={colors.placeholder} style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]} />
              <Pressable onPress={() => {
                const valid = /^\d{4}-\d{2}-\d{2}$/.test(customDate) && !Number.isNaN(Date.parse(customDate)) && new Date(customDate).toISOString().slice(0, 10) === customDate;
                if (!valid) { showToast({ title: t('ui.owner.invalidDate'), tone: 'warning' }); return; }
                setDateKey(customDate); setDateSheetOpen(false);
              }} style={[styles.apply, { backgroundColor: colors.primary }]}><AppText variant="label" style={{ color: colors.onPrimary }}>{t('common.apply')}</AppText></Pressable>
            </View>
          </View>
        </BottomSheet>
      </View>
    </Modal>
    <OwnerBarberDetailModal barberId={selectedBarberId} onClose={() => setSelectedBarberId(null)} />
  </>;
}

function Metric({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return <View style={styles.metric}><AppText variant="caption" style={{ color: colors.textMuted, fontSize: 10 }} numberOfLines={2}>{label}</AppText><AppText variant="bodyBold" numberOfLines={1}>{value}</AppText></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, header: { minHeight: 64, borderBottomWidth: 1, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, iconButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }, datePicker: { borderWidth: 1, borderRadius: radius.md, minHeight: 58, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, dateLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summary: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }, metrics: { flexDirection: 'row', borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.sm }, metric: { flex: 1, gap: 4 },
  action: { borderWidth: 1, borderRadius: radius.md, minHeight: 52, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, section: { gap: 4, marginTop: spacing.sm }, assign: { minHeight: 46, borderWidth: 1, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  barber: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md }, person: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, avatar: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  options: { gap: spacing.sm }, option: { minHeight: 54, borderRadius: radius.md, borderWidth: 1, padding: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, customRow: { flexDirection: 'row', gap: spacing.sm }, input: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: spacing.md }, apply: { minWidth: 76, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
