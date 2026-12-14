import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { bookee, refreshBookeeAccessToken, registerBookeePushDevice, useBookeeSession } from '../api/bookee';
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
  const accessToken = useBookeeSession((state) => state.tokens?.accessToken);
  const hasSession = Boolean(accessToken);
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

  const socketRef = useRef<WebSocket | undefined>(undefined);
  const branchIdRef = useRef(branchId);
  branchIdRef.current = branchId;

  useEffect(() => {
    if (!accessToken) return;
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: 'auth', token: accessToken }));
      } catch {
        // Reconnect path will pick up the latest token if the socket closed mid-send.
      }
    }
  }, [accessToken]);

  useEffect(() => {
    if (!hasSession || !signedIn) return;
    let disconnected = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const pendingEvents = new Set<string>();

    const revalidate = (events?: ReadonlySet<string>) => {
      const full = !events || events.size === 0;
      const needsFloor = full || events.has('queue.changed') || events.has('appointments.changed') ||
        events.has('shift.changed') || events.has('cashier.changed');
      const needsCustomer = full || events.has('queue.changed') || events.has('appointments.changed');
      const needsBranch = full || events.has('queue.changed') || events.has('appointments.changed') ||
        events.has('shift.changed') || events.has('cashier.changed');
      const needsMoney = Boolean(events && (events.has('cashier.changed') || events.has('queue.changed') || events.has('appointments.changed')));

      if (branchId && needsFloor) void loadFloor(branchId).catch((error: unknown) => {
        if (staffRole && error instanceof ApiError && ['STAFF_WORK_BRANCH_ONLY', 'BRANCH_ACCESS_DENIED'].includes(error.code)) {
          void refreshWorkspace().catch(() => {});
        }
      });
      if (customerBranchId && needsBranch) void loadBranch(customerBranchId).catch(() => {});
      else if (showFavourites && (full || events?.has('shift.changed'))) void loadFavouriteBarbers().catch(() => {});
      if (needsCustomer) {
        void loadCustomerBookings(false).catch(() => {});
        void refreshBookeeReviews();
      }
      if (needsMoney) void refreshBookeeMoney();
    };

    const scheduleFlush = (eventType: string) => {
      pendingEvents.add(eventType);
      if (debounce) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        const batch = new Set(pendingEvents);
        pendingEvents.clear();
        revalidate(batch);
      }, 250);
    };

    function connect(overrideToken?: string) {
      if (Platform.OS === 'web' || disconnected) return;
      const token = overrideToken ?? useBookeeSession.getState().tokens?.accessToken;
      if (!token) return;
      const base = BOOKEE_API_URL.replace(/^http/, 'ws');
      const socket = new AuthenticatedSocket(`${base}/realtime${branchId ? '?branchId=' + branchId : ''}`, [],
        { headers: { Authorization: `Bearer ${token}` } });
      socketRef.current = socket;
      socket.onmessage = (message) => {
        try {
          const parsed = JSON.parse(String(message.data)) as { type?: string };
          if (!parsed.type || parsed.type === 'connected' || parsed.type === 'authenticated') return;
          scheduleFlush(parsed.type);
        } catch {
          scheduleFlush('queue.changed');
        }
      };
      socket.onclose = (event) => {
        if (socketRef.current === socket) socketRef.current = undefined;
        if (disconnected) return;
        const delay = event.code === 1008 ? 2_000 : 10_000;
        retry = setTimeout(() => {
          if (disconnected) return;
          if (event.code === 1008) {
            void refreshBookeeAccessToken().then((fresh) => {
              if (!disconnected && fresh) connect(fresh);
            });
          } else {
            connect();
          }
        }, delay);
      };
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
      socketRef.current?.close();
      socketRef.current = undefined;
      clearTimeout(retry);
      clearTimeout(debounce);
      clearInterval(timer);
      appState.remove();
    };
  }, [hasSession, signedIn, userId, branchId, staffRole, customerBranchId, showFavourites]);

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
        if (branchIdRef.current) void loadFloor(branchIdRef.current).catch(() => {});
        void loadCustomerBookings(false).catch(() => {});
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
