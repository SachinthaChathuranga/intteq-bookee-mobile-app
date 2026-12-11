import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { bookee, registerBookeePushDevice, useBookeeSession } from '../api/bookee';
import { ApiError } from '../api/client';
import { refreshBookeeMoney, refreshBookeeReviews } from '../api/queries';
import { APP_NAME } from '../config/app';
import { BOOKEE_API_URL } from '../config/api';
import { loadBranch, loadCustomerBookings, loadFavouriteBarbers, loadFloor, refreshWorkspace } from '../features/salon/bookeeWorkspace';
import { getStaffWorkspaceBranch } from '../features/salon/staffScheduling';
import { useInteractiveStore } from '../store/interactiveStore';
import { useSettingsStore } from '../store/settingsStore';

const AuthenticatedSocket = WebSocket as unknown as new (
  url: string, protocols?: string[], options?: { headers: Record<string, string> },
) => WebSocket;

let foregroundFloorCount = 0;
export function watchForegroundFloor() {
  foregroundFloorCount++;
  return () => { foregroundFloorCount--; };
}

export function BookeeWorkspaceSync() {
  const session = useBookeeSession((state) => state.tokens);
  const signedIn = useInteractiveStore((state) => state.authStage === 'signedIn');
  const staffBranch = useInteractiveStore(getStaffWorkspaceBranch);
  const owner = useInteractiveStore((state) => state.role === 'owner');
  const ownerBranchId = useInteractiveStore((state) => state.ownerBranchDetailId ??
    (state.ownerDeskBranchId !== 'ALL' ? state.ownerDeskBranchId : state.branches.find((branch) => branch.ownerId === state.currentUser.id)?.id));
  const branchId = owner ? ownerBranchId : staffBranch?.id;
  const staffRole = useInteractiveStore((state) => state.role === 'manager' || state.role === 'barber' || state.role === 'receptionist');
  const userId = useInteractiveStore((state) => state.currentUser.id);
  const customerBranchId = useInteractiveStore((state) => state.role === 'customer' && (state.bookingOverlayOpen || state.portfolioOverlayOpen)
    ? state.bookingFlow.branchId : undefined);
  const showFavourites = useInteractiveStore((state) => state.role === 'customer' && state.customerTab === 'profile');

  useEffect(() => {
    if (!session || !signedIn) return;
    let socket: WebSocket | undefined;
    let disconnected = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const revalidate = () => {
      if (branchId) void loadFloor(branchId).catch((error: unknown) => {
        if (staffRole && error instanceof ApiError && ['STAFF_WORK_BRANCH_ONLY', 'BRANCH_ACCESS_DENIED'].includes(error.code)) {
          void refreshWorkspace().catch(() => {});
        }
      });
      if (customerBranchId) void loadBranch(customerBranchId).catch(() => {});
      else if (showFavourites) void loadFavouriteBarbers().catch(() => {});
      void loadCustomerBookings().catch(() => {});
      void refreshBookeeReviews();
    };
    function connect() {
      if (Platform.OS === 'web' || disconnected) return;
      const base = BOOKEE_API_URL.replace(/^http/, 'ws');
      socket = new AuthenticatedSocket(`${base}/realtime${branchId ? '?branchId=' + branchId : ''}`, [],
        { headers: { Authorization: `Bearer ${session!.accessToken}` } });
      socket.onmessage = () => {
        revalidate();
        void refreshBookeeMoney();
      };
      socket.onclose = () => { if (!disconnected) retry = setTimeout(connect, 15_000); };
    }
    revalidate();
    connect();
    const timer = setInterval(() => { if (AppState.currentState === 'active' || Platform.OS === 'web') revalidate(); }, 30_000);
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      if (staffRole && !branchId) void refreshWorkspace().catch(() => {});
      revalidate();
    });
    return () => {
      disconnected = true;
      socket?.close();
      clearTimeout(retry);
      clearInterval(timer);
      appState.remove();
    };
  }, [session, signedIn, branchId, staffRole, customerBranchId, showFavourites]);

  useEffect(() => {
    const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    const platform = Platform.OS;
    if (!signedIn || !projectId || (platform !== 'ios' && platform !== 'android')) return;
    let active = true;
    let removeResponse: (() => void) | undefined;
    void (async () => {
      const notifications = await import('expo-notifications');
      if (!active) return;
      notifications.setNotificationHandler({ handleNotification: async (notice) => {
        const floorAlert = notice.request.content.data?.type === 'booking-request' && foregroundFloorCount > 0;
        return { shouldShowBanner: !floorAlert, shouldShowList: true, shouldPlaySound: !floorAlert, shouldSetBadge: false };
      } });
      const response = notifications.addNotificationResponseReceivedListener((event) => {
        const id = event.notification.request.content.data?.notificationId;
        if (typeof id === 'string') void bookee(`/notifications/${id}/read`, 'PUT').catch(() => {});
        void loadCustomerBookings().catch(() => {});
      });
      removeResponse = () => response.remove();
      if (platform === 'android') {
        await notifications.setNotificationChannelAsync('default', { name: APP_NAME, importance: notifications.AndroidImportance.DEFAULT });
      }
      const permissions = await notifications.getPermissionsAsync();
      const allowed = permissions.granted || (await notifications.requestPermissionsAsync()).granted;
      if (!active || !allowed) return;
      const { data } = await notifications.getExpoPushTokenAsync({ projectId });
      if (active) await registerBookeePushDevice(data, platform);
    })().catch(() => {});
    return () => { active = false; removeResponse?.(); };
  }, [signedIn, userId]);

  useEffect(() => {
    if (!signedIn) return;
    return useSettingsStore.subscribe((current, previous) => {
      if ((current.language !== previous.language && current.language) || current.theme !== previous.theme) {
        void bookee('/profile', 'PATCH', { language: current.language ?? undefined, theme: current.theme }).catch(() => {});
      }
    });
  }, [signedIn, userId]);

  return null;
}
