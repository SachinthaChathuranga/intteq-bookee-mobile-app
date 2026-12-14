import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { canTakeBookings, getManagedBranchIds, isOwnedBranch } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { type StaffMember } from '../../store/mockAppStore';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Button, Card, radius, spacing, useToast } from '../../ui';
import { StaffIdentity, WorkspacePage } from './OwnerBarberDetailModal';

type Props = NativeStackScreenProps<InteractiveStackParams, 'StaffBranches'>;

export function StaffBranchAssignmentScreen({ route, navigation }: Props) {
  const t = useT();
  const member = useInteractiveStore((state) => state.role === 'owner'
    ? state.staff.find((item) => item.id === route.params.staffId && (!item.ownerId || item.ownerId === state.currentUser.id))
    : undefined);
  return (
    <WorkspacePage title={t('ui.sheet.assignBranchForStaff', { name: member?.name ?? '' })} onBack={navigation.goBack}>
      {member && <BranchChoices key={member.id} member={member} onSave={navigation.goBack} />}
    </WorkspacePage>
  );
}

function BranchChoices({ member, onSave }: { member: StaffMember; onSave: () => void }) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const ownerId = useInteractiveStore((state) => state.currentUser.id);
  const branches = useInteractiveStore((state) => state.branches).filter((branch) => !branch.archived && isOwnedBranch(branch, ownerId));
  const assignOne = useInteractiveStore((state) => state.assignStaffBranch);
  const assignMany = useInteractiveStore((state) => state.assignManagerBranches);
  const enableOwnerBarber = useInteractiveStore((state) => state.enableOwnerBarber);
  const multiple = member.role === 'MANAGER';
  const [selected, setSelected] = useState<string[]>(() =>
    multiple ? getManagedBranchIds(member) : member.assignedBranchId ? [member.assignedBranchId] : []);
  const [primary, setPrimary] = useState(member.assignedBranchId);
  const [worksAsBarber, setWorksAsBarber] = useState(() => canTakeBookings(member));
  const [saving, setSaving] = useState(false);
  const workingBranch = primary && selected.includes(primary) ? primary : selected[0] ?? null;
  const options = multiple ? branches : [...branches, { id: null, name: t('ui.sheet.unassignToday'), area: '' }];

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card><StaffIdentity member={member} /></Card>
      <AppText variant="caption">{t(multiple ? 'ui.team.selectManagedBranches' : 'ui.team.selectWorkingBranch')}</AppText>
      {options.map((branch) => {
        const { id } = branch;
        const active = id ? selected.includes(id) : !selected.length;
        return <Pressable key={id ?? 'unassigned'} accessibilityRole={multiple ? 'checkbox' : 'radio'}
          accessibilityState={{ checked: active }} onPress={() => {
            if (!id) setSelected([]);
            else if (multiple) setSelected((previous) => active ? previous.filter((item) => item !== id) : [...previous, id]);
            else setSelected([id]);
          }} style={({ pressed }) => [styles.choice, {
            backgroundColor: active || pressed ? colors.primaryLight : colors.surface,
            borderColor: active ? colors.primaryBorder : colors.border,
          }]}>
          <View style={styles.flex}>
            <AppText variant="bodyBold">{branch.name}</AppText>
            {!!branch.area && <AppText variant="caption">{branch.area}</AppText>}
          </View>
          <Ionicons color={active ? colors.primary : colors.textMuted} size={20} name={multiple
            ? (active ? 'checkbox' : 'square-outline') : (active ? 'radio-button-on' : 'radio-button-off')} />
        </Pressable>;
      })}
      {multiple && selected.length > 0 && <>
        <AppText variant="caption">{t('ui.team.selectWorkingBranchAsBarber')}</AppText>
        {branches.filter((branch) => selected.includes(branch.id)).map((branch) => {
          const checked = branch.id === workingBranch;
          return <Pressable key={branch.id} accessibilityRole="radio" accessibilityState={{ checked }}
            onPress={() => setPrimary(branch.id)} style={({ pressed }) => [styles.choice, {
              backgroundColor: checked || pressed ? colors.primaryLight : colors.surface,
              borderColor: checked ? colors.primaryBorder : colors.border,
            }]}>
            <AppText variant="bodyBold" style={styles.flex}>{branch.name}</AppText>
            <Ionicons color={checked ? colors.primary : colors.textMuted} size={20}
              name={checked ? 'radio-button-on' : 'radio-button-off'} />
          </Pressable>;
        })}
        <View style={[styles.choice, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText variant="bodyBold" style={styles.flex}>{t('ui.owner.workAsBarber')}</AppText>
          <Switch accessibilityLabel={t('ui.owner.workAsBarber')} value={worksAsBarber} onValueChange={setWorksAsBarber}
            trackColor={{ false: colors.border, true: colors.primary }} />
        </View>
      </>}
      <Button label={t('common.save')} leftIcon="checkmark-outline" loading={saving} disabled={saving} onPress={async () => {
        if (saving) return;
        setSaving(true);
        try {
          const saved = multiple ? await assignMany(member.id, selected, workingBranch, worksAsBarber)
            : member.userId === ownerId && workingBranch ? await enableOwnerBarber(workingBranch, false)
              : await assignOne(member.id, workingBranch);
          if (!saved) {
            showToast({ title: t('ui.payroll.moveBlocked'), tone: 'warning' });
            return;
          }
          showToast({ title: t('ui.team.assignmentsSaved'), tone: 'success' });
          onSave();
        } finally {
          setSaving(false);
        }
      }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  choice: { minHeight: 52, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
});
