import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

export function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timeout);
      const current = new Date();
      setNow(current);
      timeout = setTimeout(update, 60_000 - current.getTime() % 60_000);
    };
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, []);

  return now;
}
