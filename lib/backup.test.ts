import AsyncStorage from '@react-native-async-storage/async-storage';
import { backupKey, BACKUP_FIELDS, createBackup, restoreBackup, validateBackup } from './backup';
const accounts = [{ id: 'a', name: 'Conta', type: 'corrente', balance: 100 }];
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });
test('round trips every persisted domain and preference without device notification identifiers', async () => {
  const data = { accounts, transactions: [], savingsGoals: { goals: [], deposits: [], recurrences: [] },
    trips: [{ id: 'trip', name: 'Viagem', startDate: '2026-01-01', endDate: '2026-01-10' }],
    activeAccounts: [], activeGoals: ['reserve'], monthlyBudgets: { '2026-0': 500 }, showPending: false,
    recurringExpenses: [], budgetAllocation: { investimento: 50, fixo: 25, variavel: 15, outros: 10 },
    recurringOverrides: { test: 'fixo' }, viewMode: 'chart', themeMode: 'dark', primaryColor: '#E64A19',
    planning: { minimumReserve: 200, alertsEnabled: true, leadDays: 3 }, tags: [] };
  await restoreBackup({ version: '2.0', data });
  await AsyncStorage.setItem('@horizonte:notification_registry', 'device-specific');
  const backup = await createBackup();
  expect(backup.data).toEqual(data);
  expect(Object.keys(backup.data).length).toBe(Object.keys(BACKUP_FIELDS).length);
  expect(JSON.stringify(backup)).not.toContain('device-specific');
  await AsyncStorage.clear(); await restoreBackup(backup);
  expect((await createBackup()).data).toEqual(data);
});
test('legacy backup clears absent settings and trips instead of mixing old and restored data', async () => {
  await AsyncStorage.setItem(backupKey('trips'), '[{"id":"stale"}]');
  await AsyncStorage.setItem(backupKey('activeAccounts'), '["stale"]');
  await restoreBackup({ accounts, transactions: [] });
  expect(await AsyncStorage.getItem(backupKey('trips'))).toBeNull();
  expect(await AsyncStorage.getItem(backupKey('activeAccounts'))).toBeNull();
  expect(JSON.parse((await AsyncStorage.getItem(backupKey('accounts')))!)).toEqual(accounts);
});
test.each([
  { version: '9.0', data: { accounts, transactions: [] } },
  { accounts, transactions: [{ id: 'broken' }] },
  { accounts, transactions: [], trips: 'broken' },
  { accounts, transactions: [], planning: { minimumReserve: -1 } },
])('rejects invalid data before any mutation', async input => {
  expect(() => validateBackup(input)).toThrow();
  await expect(restoreBackup(input)).rejects.toThrow();
  expect(AsyncStorage.multiSet).not.toHaveBeenCalled();
});
test('restores the old snapshot after a partial write failure', async () => {
  await AsyncStorage.setItem(backupKey('accounts'), JSON.stringify(accounts));
  const original = AsyncStorage.multiSet as jest.Mock;
  original.mockRejectedValueOnce(new Error('storage full'));
  await expect(restoreBackup({ accounts: [], transactions: [] })).rejects.toThrow('storage full');
  expect(JSON.parse((await AsyncStorage.getItem(backupKey('accounts')))!)).toEqual(accounts);
  expect(await AsyncStorage.getItem(backupKey('transactions'))).toBeNull();
});
