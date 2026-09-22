import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyzePlan, PlanningSettings, projectionReminderDate } from './planning';
import { formatCurrency } from './utils';

const KEY = '@horizonte:projection_notification';
let queue = Promise.resolve();
export async function requestProjectionPermission() {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('projection', {
    name: 'Alertas do Horizonte', importance: Notifications.AndroidImportance.DEFAULT,
  });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
  return permission.granted;
}

export function reconcileProjectionNotification(plan: ReturnType<typeof analyzePlan>, settings: PlanningSettings) {
  const run = async () => {
    if (Platform.OS === 'web') return;
    const raw = await AsyncStorage.getItem(KEY);
    const previous: { id: string; signature: string } | null = raw ? JSON.parse(raw) : null;
    const critical = settings.alertsEnabled ? plan.critical : null;
    const signature = critical ? JSON.stringify({ date: critical.fullDate, reserve: settings.minimumReserve,
      lead: settings.leadDays, balance: Math.round(critical.balance * 100), drivers: plan.drivers.slice(0, 2) }) : '';
    const allowed = critical ? (await Notifications.getPermissionsAsync()).granted : false;
    if (previous?.signature === signature && allowed) return;
    if (previous) {
      await Notifications.cancelScheduledNotificationAsync(previous.id);
      await AsyncStorage.removeItem(KEY);
    }
    if (!critical || !allowed) return;
    const date = projectionReminderDate(critical.fullDate, settings.leadDays, new Date());
    const causes = plan.drivers.slice(0, 2).map(d => `${d.label}: ${formatCurrency(d.amount)}`).join('; ');
    const id = await Notifications.scheduleNotificationAsync({
      content: { title: 'Atenção ao saldo previsto',
        body: `Em ${new Date(critical.fullDate).toLocaleDateString('pt-BR')}, saldo de ${formatCurrency(critical.balance)}, abaixo da reserva de ${formatCurrency(settings.minimumReserve)}. ${causes}`,
        data: { screen: 'horizonte', criticalDate: critical.fullDate } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: 'projection' },
    });
    await AsyncStorage.setItem(KEY, JSON.stringify({ id, signature }));
  };
  const task = queue.then(run, run); queue = task.catch(() => {}); return task;
}

export async function clearProjectionNotification() {
  await queue;
  const raw = await AsyncStorage.getItem(KEY);
  if (raw && Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(JSON.parse(raw).id);
  await AsyncStorage.removeItem(KEY);
}
