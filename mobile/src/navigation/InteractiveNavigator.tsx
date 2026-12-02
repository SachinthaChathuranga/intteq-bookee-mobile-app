import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { InteractiveAppShell } from '../screens/interactive/InteractiveAppShell';
import { OwnerBranchAnalyticsScreen } from '../screens/interactive/OwnerBranchAnalyticsModal';
import { OwnerExpensesScreen } from '../screens/interactive/OwnerExpensesModal';
import { OwnerBarberHistoryScreen, OwnerBonusScreen, StaffEarningsScreen } from '../screens/interactive/OwnerBarberDetailModal';
import { StaffWorkspacesView } from '../screens/interactive/StaffWorkspacesView';
import { useMockAppStore } from '../store/mockAppStore';
import { useTheme } from '../theme/ThemeProvider';

export type InteractiveStackParams = {
  Home: undefined;
  BranchAnalytics: { branchId: string };
  Expenses: { branchId: string };
  StaffHistory: { staffId: string };
  MyEarnings: undefined;
  BonusSettings: undefined;
  Requests: { branchId: string };
  Services: undefined;
  Branches: undefined;
};

const Stack = createNativeStackNavigator<InteractiveStackParams>();

export function InteractiveNavigator() {
  const { colors } = useTheme();
  const role = useMockAppStore((s) => s.role);
  const signedIn = useMockAppStore((s) => s.authStage === 'signedIn');
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="Home" component={InteractiveAppShell} />
      {signedIn && role === 'owner' && (
        <Stack.Group>
          <Stack.Screen name="BranchAnalytics" component={OwnerBranchAnalyticsScreen} />
          <Stack.Screen name="StaffHistory" component={OwnerBarberHistoryScreen} />
          <Stack.Screen name="BonusSettings" component={OwnerBonusScreen} />
          <Stack.Screen name="Services">{() => <StaffWorkspacesView page="services" />}</Stack.Screen>
          <Stack.Screen name="Branches">{() => <StaffWorkspacesView page="branches" />}</Stack.Screen>
        </Stack.Group>
      )}
      {signedIn && (role === 'barber' || role === 'receptionist') && (
        <Stack.Screen name="MyEarnings" component={StaffEarningsScreen} />
      )}
      {signedIn && role !== 'customer' && (
        <Stack.Group>
          <Stack.Screen name="Expenses" component={OwnerExpensesScreen} />
          <Stack.Screen name="Requests">
            {({ route }) => <StaffWorkspacesView page="requests" requestBranchId={route.params.branchId} />}
          </Stack.Screen>
        </Stack.Group>
      )}
    </Stack.Navigator>
  );
}
