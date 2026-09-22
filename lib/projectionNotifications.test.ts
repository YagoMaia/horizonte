import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { analyzePlan, DEFAULT_PLANNING } from './planning';
import { clearProjectionNotification, reconcileProjectionNotification } from './projectionNotifications';
const settings = { ...DEFAULT_PLANNING, alertsEnabled: true };
const today = new Date(2026, 0, 1);
const plan = analyzePlan([{ fullDate: new Date(2026, 0, 10).toISOString(), balance: -100,
  income: 0, expense: 100, creditExpense: 0, transferOut: 0, dailyPlan: 0 }], 0, today);
beforeEach(async () => {
  await clearProjectionNotification(); await AsyncStorage.clear(); jest.clearAllMocks();
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
});
afterEach(() => jest.restoreAllMocks());
test('repeated reconciliation does not duplicate reminders, including concurrent updates', async () => {
  await Promise.all([reconcileProjectionNotification(plan, settings), reconcileProjectionNotification(plan, settings)]);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});
test('changed forecast replaces reminder and resolved risk cancels it', async () => {
  await reconcileProjectionNotification(plan, settings);
  await reconcileProjectionNotification(plan, { ...settings, leadDays: 5 });
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
  await reconcileProjectionNotification({ ...plan, critical: null }, settings);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(2);
});
test('disabled alerts cancel the old reminder; denied permission never schedules', async () => {
  await reconcileProjectionNotification(plan, settings);
  await reconcileProjectionNotification(plan, { ...settings, alertsEnabled: false });
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
  await reconcileProjectionNotification(plan, settings);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});
