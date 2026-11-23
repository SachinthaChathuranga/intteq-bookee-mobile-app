import { useEffect } from 'react';
import { InteractiveAppShell } from '../screens/interactive/InteractiveAppShell';
import { SplashScreen } from '../screens/SplashScreen';
import { useSettingsStore } from '../store/settingsStore';

export function RootNavigator() {
  const hydrated = useSettingsStore((s) => s.hydrated);
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  useEffect(() => {
    if (hydrated && language === null) {
      setLanguage('en');
    }
  }, [hydrated, language, setLanguage]);

  if (!hydrated) return <SplashScreen />;

  return <InteractiveAppShell />;
}
