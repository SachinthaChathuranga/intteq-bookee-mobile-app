import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { useT } from '../../i18n';
import { useTheme } from '../../theme/ThemeProvider';
import { Button, Card, SegmentedControl, radius, spacing } from '../../ui';
import { branchWeekdays, formatBranchClockTime, formatBranchHours, type BranchHoursDay } from '../../utils/branchHours';

type TimeField = 'openMinute' | 'closeMinute';

export function BranchHoursEditor({ value, onChange }: {
  value: BranchHoursDay[];
  onChange: (days: BranchHoursDay[]) => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const [selectedDay, setSelectedDay] = useState<(typeof branchWeekdays)[number]>(1);
  const [timeField, setTimeField] = useState<TimeField | null>(null);
  const day = value.find((item) => item.dayOfWeek === selectedDay);
  if (!day) return null;
  const updateDay = (patch: Partial<BranchHoursDay>) =>
    onChange(value.map((item) => item.dayOfWeek === selectedDay ? { ...item, ...patch } : item));

  if (timeField) {
    const label = t(timeField === 'openMinute' ? 'branch.openTime' : 'branch.closeTime');
    return (
      <View style={styles.stack}>
        <AppText variant="bodyBold">{t(`day.${selectedDay}`)} · {label}</AppText>
        <ClockTimePicker value={day[timeField]} onChange={(minute) => updateDay({ [timeField]: minute })} />
        <Button variant="secondary" label={t('common.done')} onPress={() => setTimeField(null)} />
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <View style={styles.weekdays}>
        {branchWeekdays.map((weekday) => (
          <Pressable key={weekday} accessibilityRole="tab" accessibilityState={{ selected: selectedDay === weekday }}
            accessibilityLabel={t(`day.${weekday}`)} onPress={() => setSelectedDay(weekday)}
            style={[styles.dayChip, {
              backgroundColor: weekday === selectedDay ? colors.primaryLight : colors.surfaceMuted,
              borderColor: weekday === selectedDay ? colors.primaryBorder : colors.border,
            }]}>
            <AppText variant="label" tone={weekday === selectedDay ? 'primary' : 'default'}>{t(`day.short.${weekday}`)}</AppText>
          </Pressable>
        ))}
      </View>
      <Card padding="md" style={styles.stack}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="bodyBold">{t(`day.${selectedDay}`)}</AppText>
            <AppText variant="caption" tone={day.isClosed ? 'muted' : 'success'}>{t(day.isClosed ? 'branch.closed' : 'branch.open')}</AppText>
          </View>
          <Switch accessibilityLabel={t('branch.open')} value={!day.isClosed}
            onValueChange={(open) => updateDay({ isClosed: !open })}
            trackColor={{ false: colors.border, true: colors.primary }} />
        </View>
        {!day.isClosed && <>
          <View style={styles.row}>
            {(['openMinute', 'closeMinute'] as const).map((field) => {
              const label = t(field === 'openMinute' ? 'branch.openTime' : 'branch.closeTime');
              const time = formatBranchClockTime(day[field], t);
              return (
                <Pressable key={field} accessibilityRole="button" accessibilityLabel={`${label} ${time}`}
                  onPress={() => setTimeField(field)} style={[styles.timeButton, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
                  <AppText variant="caption" tone="secondary">{label}</AppText>
                  <View style={styles.row}>
                    <Ionicons name="time-outline" size={16} color={colors.primary} />
                    <AppText variant="bodyBold" style={styles.flex}>{time}</AppText>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {day.openMinute === day.closeMinute && <AppText variant="caption" tone="danger">{t('branch.hours.sameTime')}</AppText>}
          {day.closeMinute < day.openMinute && <AppText variant="caption" tone="danger">{t('branch.hours.closeAfterOpen')}</AppText>}
          <Button variant="subtle" size="sm" label={t('branch.hours.applyOpenDays')} disabled={day.closeMinute <= day.openMinute}
            onPress={() => onChange(value.map((item) => item.isClosed ? item
              : { ...item, openMinute: day.openMinute, closeMinute: day.closeMinute }))} />
        </>}
      </Card>
      <AppText variant="caption" tone="secondary">{formatBranchHours({ workingHours: value, openHours: '' }, t)}</AppText>
    </View>
  );
}

const dialSize = 228;
const dialOptionSize = 40;
const dialOffset = 88;

function ClockTimePicker({ value, onChange }: { value: number; onChange: (minute: number) => void }) {
  const t = useT();
  const { colors } = useTheme();
  const [part, setPart] = useState<'HOUR' | 'MINUTE'>('HOUR');
  const hour = Math.floor(value / 60);
  const minute = value % 60;
  const pm = hour >= 12;
  const changeMinute = (newMinute: number) => onChange(hour * 60 + (newMinute + 60) % 60);

  return (
    <View style={styles.stack}>
      <AppText variant="heading3" style={styles.center}>{formatBranchClockTime(value, t)}</AppText>
      <SegmentedControl options={[
        { key: 'HOUR', label: t('branch.hours.hour') },
        { key: 'MINUTE', label: t('branch.hours.minute') },
      ]} value={part} onChange={setPart} />
      <View style={[styles.dial, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
        {Array.from({ length: 12 }, (_, index) => {
          const angle = index * Math.PI / 6;
          const left = dialSize / 2 + Math.sin(angle) * dialOffset - dialOptionSize / 2;
          const top = dialSize / 2 - Math.cos(angle) * dialOffset - dialOptionSize / 2;
          const selected = part === 'HOUR' ? hour % 12 === index : minute === index * 5;
          const label = part === 'HOUR' ? String(index || 12) : String(index * 5).padStart(2, '0');
          return (
            <Pressable key={index} hitSlop={2} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }}
              onPress={() => {
                if (part === 'MINUTE') changeMinute(index * 5);
                else {
                  onChange((index + (pm ? 12 : 0)) * 60 + minute);
                  setPart('MINUTE');
                }
              }}
              style={[styles.dialOption, { left, top, backgroundColor: selected ? colors.primary : colors.transparent }]}>
              <AppText variant="bodyBold" tone={selected ? 'onPrimary' : 'default'}>{label}</AppText>
            </Pressable>
          );
        })}
        <Ionicons name="time-outline" size={28} color={colors.textMuted} />
      </View>
      {part === 'MINUTE' && (
        <View style={styles.row}>
          <Button label={t('branch.hours.minuteLess')} size="sm" fullWidth={false} variant="subtle" onPress={() => changeMinute(minute - 1)} />
          <Button label={t('branch.hours.minuteMore')} size="sm" fullWidth={false} variant="subtle" onPress={() => changeMinute(minute + 1)} />
        </View>
      )}
      <SegmentedControl options={[
        { key: 'AM', label: t('branch.hours.am') },
        { key: 'PM', label: t('branch.hours.pm') },
      ]} value={pm ? 'PM' : 'AM'} onChange={(period) => onChange((hour % 12 + (period === 'PM' ? 12 : 0)) * 60 + minute)} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  weekdays: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  dayChip: { minHeight: 40, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  timeButton: { flex: 1, minWidth: 0, minHeight: 58, gap: spacing.xs, borderWidth: 1, borderRadius: radius.md, padding: spacing.sm },
  dial: { width: dialSize, height: dialSize, borderRadius: dialSize / 2, borderWidth: StyleSheet.hairlineWidth, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  dialOption: { position: 'absolute', width: dialOptionSize, height: dialOptionSize, borderRadius: dialOptionSize / 2, alignItems: 'center', justifyContent: 'center' },
});
