import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PLANNING, PlanningSettings } from '@/lib/planning';
import { emitAppEvent, subscribeAppEvent } from '@/lib/appEvents';

export function usePlanningSettings() {
  const [settings, setSettings] = useState(DEFAULT_PLANNING);
  const [activeGoalIds, setActiveGoalIds] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const entries = await AsyncStorage.multiGet(['@horizonte:planning', '@horizonte:active_goals']);
        if (!mounted) return;
        setSettings({ ...DEFAULT_PLANNING, ...(entries[0][1] ? JSON.parse(entries[0][1]) : {}) });
        setActiveGoalIds(entries[1][1] ? JSON.parse(entries[1][1]) : []);
        setReady(true);
      } catch (error) { console.error('Erro ao carregar planejamento:', error); }
    };
    void load();
    const unsubscribe = subscribeAppEvent('planning', () => { void load(); });
    return () => { mounted = false; unsubscribe(); };
  }, []);
  const save = async (value: PlanningSettings) => {
    await AsyncStorage.setItem('@horizonte:planning', JSON.stringify(value));
    setSettings(value); emitAppEvent('planning');
  };
  return { settings, save, activeGoalIds, ready };
}
