import { reportBookings, useBookeeReports } from '../../features/salon/bookeeMoney';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlatList, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { getBranchReportBookings } from '../../features/salon/branchReports';
import { formatWorkDuration, summarizeWorkDuration } from '../../features/salon/payroll';
import { isOwnedBranch } from '../../features/salon/staffScheduling';
import { useStaffHistoryName } from '../../features/salon/useStaffHistoryName';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { type SalonBooking } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, spacing } from '../../ui';
import { formatMinutesToTimeSlot, readTimedSlot } from '../../utils/bookingSlots';
import { formatCurrency } from '../../utils/format';
import { formatIsoDateReadable, formatIsoDateShort, getBookingIsoDate } from '../../utils/reportDates';
import { WorkspacePage } from './OwnerBarberDetailModal';

function serviceTime(booking: SalonBooking) {
  const timestamp = booking.startedAt ?? booking.completedAt;
  if (timestamp !== undefined && Number.isFinite(timestamp)) {
    const date = new Date(timestamp);
    return date.getHours() * 60 + date.getMinutes();
  }
  return readTimedSlot(booking.timeSlot) ?? null;
}

export function OwnerBranchServiceLogScreen({ route, navigation }: NativeStackScreenProps<InteractiveStackParams, 'BranchServiceLog'>) {
  const { branchId, startIso, endIso } = route.params;
  const t = useT();
  const { colors } = useTheme();
  const branch = useInteractiveStore((state) => state.role === 'owner'
    ? state.branches.find((item) => item.id === branchId && isOwnedBranch(item, state.currentUser.id)) : undefined);
  const bookings = useInteractiveStore((state) => state.bookings);
  const staffHistoryName = useStaffHistoryName();
  const title = t('ui.owner.serviceLog');
  const report = useBookeeReports(startIso, endIso, branchId, Boolean(branch));
  if (!branch) return <WorkspacePage title={title} onBack={navigation.goBack}>{null}</WorkspacePage>;
  const isRange = startIso !== endIso;
  const periodLabel = isRange
    ? t('ui.date.rangeFromTo', { from: formatIsoDateReadable(startIso), to: formatIsoDateReadable(endIso) })
    : formatIsoDateReadable(startIso);
  const rows = (report.data ? reportBookings(report.data) : getBranchReportBookings(bookings, { branchId, startIso, endIso }))
    .filter((booking) => booking.status === 'COMPLETED')
    .map((booking) => ({ booking, date: getBookingIsoDate(booking), time: serviceTime(booking) }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? 1440) - (b.time ?? 1440));

  return (
    <WorkspacePage title={title} onBack={navigation.goBack}>
      <FlatList
        data={rows}
        keyExtractor={({ booking }) => booking.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={(
          <View style={styles.header}>
            <Card variant="ink" padding="md">
              <AppText variant="bodyBold" style={{ color: colors.onInk }}>{branch.name}</AppText>
              <AppText variant="caption" style={{ color: colors.onInkMuted }}>{periodLabel}</AppText>
            </Card>
            <View style={[styles.row, { backgroundColor: colors.surfaceMuted }]}>
              <AppText variant="caption" style={styles.timeCell}>{t('ui.owner.serviceLogTime')}</AppText>
              <AppText variant="caption" style={styles.staffCell}>{t('ui.owner.serviceLogStaff')}</AppText>
              <AppText variant="caption" style={styles.numberCell}>{t('ui.expenses.amount')}</AppText>
              <AppText variant="caption" style={styles.numberCell}>{t('ui.payroll.workDuration')}</AppText>
            </View>
          </View>
        )}
        ListEmptyComponent={<Card><AppText variant="caption">{t(report.isError ? 'ui.expenses.saveUnavailable' : report.isLoading ? 'app.loading' : 'ui.owner.noWorkHistory')}</AppText></Card>}
        ItemSeparatorComponent={() => <View style={[styles.divider, { backgroundColor: colors.divider }]} />}
        renderItem={({ item: { booking, date, time } }) => (
          <View style={[styles.row, { backgroundColor: colors.surface }]}>
            <View style={styles.timeCell}>
              <AppText variant="bodySmall">{time === null ? t('ui.payroll.workDurationUnavailable') : formatMinutesToTimeSlot(time)}</AppText>
              {isRange && <AppText variant="caption">{formatIsoDateShort(date)}</AppText>}
            </View>
            <View style={styles.staffCell}>
              <AppText variant="bodyBold">{staffHistoryName(booking.barberId) ?? booking.historicalBarberName ?? t('ui.owner.formerStaff')}</AppText>
              <AppText variant="caption" numberOfLines={2}>{booking.serviceNames.join(' · ')}</AppText>
              {booking.priceAdjustment && <AppText variant="caption" tone="secondary">{t('ui.booking.priceAdjustmentLog', {
                amount: formatCurrency(booking.priceAdjustment.originalAmount),
                name: booking.priceAdjustment.changedBy.name,
                reason: booking.priceAdjustment.reason,
              })}</AppText>}
            </View>
            <AppText variant="bodySmall" style={styles.numberCell}>{formatCurrency(booking.amount)}</AppText>
            <AppText variant="bodySmall" style={styles.numberCell}>{formatWorkDuration(summarizeWorkDuration([booking]), t)}</AppText>
          </View>
        )}
      />
    </WorkspacePage>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm },
  timeCell: { flex: 1, minWidth: 0 },
  staffCell: { flex: 1.5, minWidth: 0 },
  numberCell: { flex: 1, minWidth: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  divider: { height: StyleSheet.hairlineWidth },
});
