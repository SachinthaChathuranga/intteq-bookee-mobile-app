import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { restoreBookeeSession, useBookeeSession } from '../api/bookee';
import { refreshWorkspace, resetWorkspace } from '../features/salon/bookeeWorkspace';
import { useBonusSettingsStore } from '../features/salon/bonusSettingsStore';
import { detectDeviceLanguage } from '../i18n';
import { InteractiveNavigator } from './InteractiveNavigator';
import { SplashScreen } from '../screens/SplashScreen';
import { restoreDemoAuth, useMockAppStore } from '../store/mockAppStore';
import { useInteractiveMode } from '../store/interactiveStore';
import { useSettingsStore } from '../store/settingsStore';
import { BookeeWorkspaceSync } from './BookeeWorkspaceSync';

export function RootNavigator() {
  const bonusSettingsHydrated = useBonusSettingsStore((s) => s.hydrated);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const demo = useInteractiveMode((state) => state.demo);
  const demoSession = useMockAppStore((state) => state.demoSession);
  const renewDemoSession = useMockAppStore((state) => state.renewDemoSession);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (hydrated && language === null) setLanguage(detectDeviceLanguage());
  }, [hydrated, language, setLanguage]);

  useEffect(() => {
    let active = true;
    const unsubscribe = useBookeeSession.subscribe((state, previous) => {
      if (previous.tokens && !state.tokens) resetWorkspace();
    });
    void Promise.all([restoreDemoAuth(), restoreBookeeSession()]).then(async ([, restored]) => {
      if (restored) await refreshWorkspace(true);
    }).catch(() => resetWorkspace()).finally(() => { if (active) setReady(true); });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!demo || !demoSession) return;
    const timer = setTimeout(renewDemoSession, Math.max(0, demoSession.expiresAt - Date.now()));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') renewDemoSession();
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [demo, demoSession, renewDemoSession]);

  if (!hydrated || !bonusSettingsHydrated || !ready) return <SplashScreen />;
  return <>{!demo && <BookeeWorkspaceSync />}<InteractiveNavigator key={demo ? 'demo' : 'live'} /></>;
}
