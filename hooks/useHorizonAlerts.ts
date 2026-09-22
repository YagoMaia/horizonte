import { useEffect, useMemo } from 'react';
import { SavingsGoal } from '@/constants/types';
import { useStore } from './useStore';
import { usePlanningSettings } from './usePlanningSettings';
import { useToday } from './useToday';
import { projectHorizon } from '@/lib/horizonProjection';
import { selectHorizonDays } from '@/lib/horizonChart';
import { analyzePlan } from '@/lib/planning';
import { reconcileProjectionNotification } from '@/lib/projectionNotifications';

export function useHorizonAlerts(store: ReturnType<typeof useStore>, goals: SavingsGoal[], goalsLoading: boolean) {
  const { settings, activeGoalIds, ready } = usePlanningSettings();
  const today = useToday();
  const plan = useMemo(() => {
    if (!ready || store.loading || goalsLoading) return null;
    const selected = store.activeAccountsConfigured ? store.activeAccountIds : store.accounts.map(a => a.id);
    const activeBalance = store.accounts.filter(a => selected.includes(a.id) && a.type !== 'cartao_credito').reduce((sum, a) => sum + a.balance, 0) +
      goals.filter(g => activeGoalIds.includes(g.id)).reduce((sum, g) => sum + g.accumulatedAmount, 0);
    const { resultsMap } = projectHorizon({ accounts: store.accounts, transactions: store.transactions,
      transactionIndexes: store.transactionIndexes, activeBalance, selectedAccountIds: selected,
      activeGoalIdSet: new Set(activeGoalIds), startOfToday: today, year: today.getFullYear(), month: today.getMonth(),
      getEffectiveBudget: store.getEffectiveBudget });
    return analyzePlan(selectHorizonDays(resultsMap, today, 90), settings.minimumReserve, today);
  }, [ready, store.loading, goalsLoading, store.accounts, store.transactions, store.transactionIndexes,
    store.activeAccountIds, store.activeAccountsConfigured, store.getEffectiveBudget, goals, activeGoalIds, settings.minimumReserve, today]);
  useEffect(() => {
    if (plan) void reconcileProjectionNotification(plan, settings).catch(error => console.error('Erro no alerta de projeção:', error));
  }, [plan, settings]);
}
