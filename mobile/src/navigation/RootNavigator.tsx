import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useBonusSettingsStore } from '../features/salon/bonusSettingsStore';
import { detectDeviceLanguage } from '../i18n';
import { InteractiveNavigator } from './InteractiveNavigator';
import { SplashScreen } from '../screens/SplashScreen';
import { restoreDemoAuth, useMockAppStore } from '../store/mockAppStore';
import { useSettingsStore } from '../store/settingsStore';

export function RootNavigator() {
  const bonusSettingsHydrated = useBonusSettingsStore((s) => s.hydrated);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const demoSession = useMockAppStore((state) => state.demoSession);
  const renewDemoSession = useMockAppStore((state) => state.renewDemoSession);
  const [demoReady, setDemoReady] = useState(false);

  useEffect(() => {
    if (hydrated && language === null) {
      setLanguage(detectDeviceLanguage());
    }
  }, [hydrated, language, setLanguage]);

  useEffect(() => {
    let active = true;
    const ready = () => { if (active) setDemoReady(true); };
    void restoreDemoAuth().then(ready, ready);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!demoSession) return;
    const timer = setTimeout(renewDemoSession, Math.max(0, demoSession.expiresAt - Date.now()));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') renewDemoSession();
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [demoSession, renewDemoSession]);

  if (!hydrated || !bonusSettingsHydrated || !demoReady) return <SplashScreen />;

  return <InteractiveNavigator />;
}
