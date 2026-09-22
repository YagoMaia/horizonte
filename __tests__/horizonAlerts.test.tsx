import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useHorizonAlerts } from '@/hooks/useHorizonAlerts';
import { useStore } from '@/hooks/useStore';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';
import { reconcileProjectionNotification } from '@/lib/projectionNotifications';
import { emitAppEvent } from '@/lib/appEvents';
jest.mock('@/lib/projectionNotifications', () => ({ reconcileProjectionNotification: jest.fn(async () => {}) }));

test('global alerts respond to balances and preferences without mounting the Horizonte screen', async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('@horizonte:planning', JSON.stringify({ minimumReserve: 100, leadDays: 3, alertsEnabled: true }));
  const accounts = [{ id: 'bank', name: 'Banco', type: 'corrente', balance: 50 }];
  const store = { accounts, transactions: [], transactionIndexes: buildTransactionIndexes([]), loading: false,
    activeAccountIds: ['bank'], activeAccountsConfigured: true, getEffectiveBudget: () => 0 } as unknown as ReturnType<typeof useStore>;
  const goals: [] = [];
  const view = renderHook(({ value }) => useHorizonAlerts(value, goals, false), { initialProps: { value: store } });
  await waitFor(() => expect(reconcileProjectionNotification).toHaveBeenLastCalledWith(
    expect.objectContaining({ critical: expect.objectContaining({ balance: 50 }) }), expect.objectContaining({ alertsEnabled: true })));
  const updated = { ...store, accounts: [{ ...store.accounts[0], balance: 200 }] };
  view.rerender({ value: updated });
  await waitFor(() => expect(reconcileProjectionNotification).toHaveBeenLastCalledWith(
    expect.objectContaining({ critical: null }), expect.anything()));
  await act(async () => {
    await AsyncStorage.setItem('@horizonte:planning', JSON.stringify({ minimumReserve: 250, leadDays: 5, alertsEnabled: true }));
    emitAppEvent('planning');
  });
  await waitFor(() => expect(reconcileProjectionNotification).toHaveBeenLastCalledWith(
    expect.objectContaining({ critical: expect.objectContaining({ balance: 200 }) }), expect.objectContaining({ minimumReserve: 250, leadDays: 5 })));
});
