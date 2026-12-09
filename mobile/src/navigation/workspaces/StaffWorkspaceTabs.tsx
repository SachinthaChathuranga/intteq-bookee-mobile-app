import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useT } from '../../i18n';
import { StaffWorkspaceSettings } from '../../screens/interactive/StaffWorkspaceSettings';
import { StaffWorkspacesView } from '../../screens/interactive/StaffWorkspacesView';
import { useTheme } from '../../theme/ThemeProvider';

export type StaffTabParams = {
  Dashboard: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<StaffTabParams>();

function StaffDashboard() {
  return <StaffWorkspacesView />;
}

export function StaffWorkspaceTabs() {
  const t = useT();
  const { colors } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.tabBar, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons
            name={route.name === 'Dashboard'
              ? (focused ? 'grid' : 'grid-outline')
              : (focused ? 'settings' : 'settings-outline')}
            size={size}
            color={color}
          />
        ),
      })}
    >
      <Tab.Screen name="Dashboard" component={StaffDashboard} options={{ title: t('nav.dashboard') }} />
      <Tab.Screen name="Settings" component={StaffWorkspaceSettings} options={{ title: t('nav.settings') }} />
    </Tab.Navigator>
  );
}
