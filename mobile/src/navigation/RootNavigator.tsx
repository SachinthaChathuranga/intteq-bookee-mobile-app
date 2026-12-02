import { useEffect } from 'react';
import { useBonusSettingsStore } from '../features/salon/bonusSettingsStore';
import { InteractiveNavigator } from './InteractiveNavigator';
import { SplashScreen } from '../screens/SplashScreen';
import { useSettingsStore } from '../store/settingsStore';

export function RootNavigator() {
  const bonusSettingsHydrated = useBonusSettingsStore((s) => s.hydrated);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  useEffect(() => {
    if (hydrated && language === null) {
      setLanguage('en');
    }
  }, [hydrated, language, setLanguage]);

  if (!hydrated || !bonusSettingsHydrated) return <SplashScreen />;

  return <InteractiveNavigator />;
}
