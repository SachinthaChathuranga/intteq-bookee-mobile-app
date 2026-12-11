import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { getBranchBookingRequests, getStaffWorkspaceBranch, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import type { StaffTabParams } from '../../navigation/workspaces/StaffWorkspaceTabs';
import { useInteractiveStore } from '../../store/interactiveStore';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, ListItem, radius, spacing } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';

type SettingsProps = CompositeScreenProps<
  BottomTabScreenProps<StaffTabParams, 'Settings'>,
  NativeStackScreenProps<InteractiveStackParams>
>;

export function StaffWorkspaceSettings({ navigation }: SettingsProps) {
  const t = useT();
  const { colors } = useTheme();
  const role = useInteractiveStore((state) => state.role);
  const currentUser = useInteractiveStore((state) => state.currentUser);
  const member = useInteractiveStore(getStaffWorkspaceMember);
  const branch = useInteractiveStore(getStaffWorkspaceBranch);
  const bookings = useInteractiveStore((state) => state.bookings);
  const switchRole = useInteractiveStore((state) => state.switchRole);
  const signOut = useInteractiveStore((state) => state.signOutToAuth);
  const branchId = branch?.id;
  const pending = branchId
    ? getBranchBookingRequests(bookings, branchId, getLocalTodayIso(), role, member)
        .filter((booking) => booking.status === 'PENDING').length
    : 0;
  const noBranch = branchId ? undefined : t('barber.noBranchAssigned');
  const icon = (name: keyof typeof Ionicons.glyphMap) => (
    <View style={[styles.iconTile, { backgroundColor: colors.primaryLight }]}>
      <Ionicons name={name} size={18} color={colors.primary} />
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <AppText variant="heading2">{t('nav.settings')}</AppText>
      <Card padding="sm">
        <ListItem title={t('ui.account.editProfile')} leading={icon('person-outline')}
          onPress={() => navigation.push('EditProfile')} />
        <ListItem
          title={t('ui.payroll.requests')}
          subtitle={noBranch ?? (pending > 0 ? t('ui.payroll.pendingCount', { count: pending }) : undefined)}
          leading={icon('notifications-outline')}
          onPress={branchId ? () => navigation.push('Requests', { branchId }) : undefined}
        />
        <ListItem
          title={t('ui.payroll.myEarnings')}
          leading={icon('wallet-outline')}
          onPress={member ? () => navigation.push('MyEarnings') : undefined}
        />
        <ListItem
          title={t('ui.expenses.title')}
          subtitle={noBranch}
          leading={icon('receipt-outline')}
          onPress={branchId ? () => navigation.push('Expenses', { branchId }) : undefined}
        />
      </Card>
      <Card padding="sm">
        <ListItem
          title={t('ui.header.switchToCustomer')}
          leading={icon('swap-horizontal-outline')}
          onPress={() => switchRole('customer')}
        />
        {role === 'barber' && currentUser.accountRole === 'OWNER' && (
          <ListItem title={t('ui.owner.backToOwner')} leading={icon('briefcase-outline')} onPress={() => switchRole('owner')} />
        )}
        {role === 'barber' && member?.role === 'RECEPTIONIST' && (
          <ListItem title={t('ui.header.receptionTitle')} leading={icon('arrow-back-outline')} onPress={() => switchRole('receptionist')} />
        )}
        <ListItem
          title={t('ui.header.signOut')}
          leading={icon('log-out-outline')}
          onPress={signOut}
          showChevron={false}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  iconTile: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
