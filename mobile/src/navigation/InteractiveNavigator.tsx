import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { InteractiveAppShell } from '../screens/interactive/InteractiveAppShell';
import { EditAccountProfileScreen } from '../screens/interactive/EditAccountProfileScreen';
import { AccountDeletionReview } from '../screens/interactive/AccountDeletionReview';
import { OwnerBonusSettingsScreen } from '../screens/interactive/OwnerBonusSettingsScreen';
import { OwnerMonthlyFinancesScreen } from '../screens/interactive/OwnerMonthlyFinancesScreen';
import { OwnerBranchAnalyticsScreen } from '../screens/interactive/OwnerBranchAnalyticsModal';
import { OwnerBranchSummaryScreen } from '../screens/interactive/OwnerBranchSummaryScreen';
import { OwnerBranchServiceLogScreen } from '../screens/interactive/OwnerBranchServiceLogScreen';
import { OwnerExpensesScreen } from '../screens/interactive/OwnerExpensesModal';
import { OwnerBarberHistoryScreen, PastStaffPayScreen, StaffEarningsScreen } from '../screens/interactive/OwnerBarberDetailModal';
import { StaffBranchAssignmentScreen } from '../screens/interactive/StaffBranchAssignmentScreen';
import { StaffWorkspacesView } from '../screens/interactive/StaffWorkspacesView';
import { useInteractiveStore } from '../store/interactiveStore';
import { useTheme } from '../theme/ThemeProvider';

export type InteractiveStackParams = {
  Home: undefined;
  EditProfile: undefined;
  AccountDeletionReview: undefined;
  BranchAnalytics: { branchId: string };
  BranchSummary: { branchId: string; startIso: string; endIso: string };
  BranchServiceLog: { branchId: string; startIso: string; endIso: string };
  Expenses: { branchId: string; date?: string };
  StaffHistory: { staffId: string; branchId?: string };
  StaffDetails: { staffId: string };
  StaffBranches: { staffId: string };
  BonusSettings: undefined;
  MonthlyFinances: undefined;
  MyEarnings: undefined;
  PastStaffPay: { staffId?: string; branchId?: string };
  Requests: { branchId: string };
  Services: undefined;
  Branches: undefined;
};

const Stack = createNativeStackNavigator<InteractiveStackParams>();

export function InteractiveNavigator() {
  const { colors } = useTheme();
  const role = useInteractiveStore((s) => s.role);
  const signedIn = useInteractiveStore((s) => s.authStage === 'signedIn');
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="Home" component={InteractiveAppShell} />
      <Stack.Screen name="AccountDeletionReview">
        {({ navigation }) => <AccountDeletionReview onClose={navigation.goBack} />}
      </Stack.Screen>
      {signedIn && <Stack.Screen name="EditProfile" component={EditAccountProfileScreen} />}
      {signedIn && role === 'owner' && (
        <Stack.Group>
          <Stack.Screen name="BranchAnalytics" component={OwnerBranchAnalyticsScreen} />
          <Stack.Screen name="BranchServiceLog" component={OwnerBranchServiceLogScreen} />
          <Stack.Screen name="StaffDetails">
            {({ route }) => <StaffWorkspacesView page="staff" detailStaffId={route.params.staffId} />}
          </Stack.Screen>
          <Stack.Screen name="StaffBranches" component={StaffBranchAssignmentScreen} />
          <Stack.Screen name="BonusSettings" component={OwnerBonusSettingsScreen} />
          <Stack.Screen name="MonthlyFinances" component={OwnerMonthlyFinancesScreen} />
          <Stack.Screen name="Services">{() => <StaffWorkspacesView page="services" />}</Stack.Screen>
          <Stack.Screen name="Branches">{() => <StaffWorkspacesView page="branches" />}</Stack.Screen>
        </Stack.Group>
      )}
      {signedIn && (role === 'owner' || role === 'manager') && (
        <Stack.Group>
          <Stack.Screen name="BranchSummary" component={OwnerBranchSummaryScreen} />
          <Stack.Screen name="StaffHistory" component={OwnerBarberHistoryScreen} />
        </Stack.Group>
      )}
      {signedIn && (role === 'barber' || role === 'receptionist' || role === 'manager') && (
        <Stack.Screen name="MyEarnings" component={StaffEarningsScreen} />
      )}
      {signedIn && role !== 'customer' && role !== 'superAdmin' && (
        <Stack.Group>
          <Stack.Screen name="PastStaffPay" component={PastStaffPayScreen} />
          <Stack.Screen name="Expenses" component={OwnerExpensesScreen} />
          <Stack.Screen name="Requests">
            {({ route }) => <StaffWorkspacesView page="requests" requestBranchId={route.params.branchId} />}
          </Stack.Screen>
        </Stack.Group>
      )}
    </Stack.Navigator>
  );
}
