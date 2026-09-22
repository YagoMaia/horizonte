import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

const startOfDay = () => { const date = new Date(); date.setHours(0, 0, 0, 0); return date.getTime(); };
export function useToday() {
  const [timestamp, setTimestamp] = useState(startOfDay);
  useEffect(() => {
    const update = () => setTimestamp(startOfDay());
    const timer = setInterval(update, 60000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return useMemo(() => new Date(timestamp), [timestamp]);
}
