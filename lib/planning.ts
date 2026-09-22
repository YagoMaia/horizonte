import { Transaction } from '@/constants/types';

export interface PlanningSettings { minimumReserve: number; alertsEnabled: boolean; leadDays: number }
export const DEFAULT_PLANNING: PlanningSettings = { minimumReserve: 0, alertsEnabled: false, leadDays: 3 };
export interface Scenario {
  type: 'receita' | 'despesa'; amount: number; date: string;
  installments: number; accountId: string; paymentMethod: 'debito' | 'credito';
}
export function scenarioTransactions(scenario: Scenario): Transaction[] {
  const { amount, installments, date } = scenario;
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(installments) || installments < 1 || installments > 120)
    throw new Error('Informe um valor positivo e entre 1 e 120 parcelas.');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('Use a data no formato AAAA-MM-DD.');
  const [year, month, day] = match.slice(1).map(Number);
  const start = new Date(year, month - 1, day, 12);
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day)
    throw new Error('Informe uma data válida.');
  const cents = Math.round(amount * 100);
  if (cents < installments) throw new Error('Cada parcela deve ter pelo menos um centavo.');
  return Array.from({ length: installments }, (_, i) => {
    const target = new Date(year, month - 1 + i, 1, 12);
    target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
    return { id: `scenario-${i}`, description: `Simulação (${i + 1}/${installments})`,
      amount: (Math.floor(cents / installments) + (i < cents % installments ? 1 : 0)) / 100,
      type: scenario.type, date: `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}T12:00:00`,
      accountId: scenario.accountId, paymentMethod: scenario.paymentMethod, paid: false, recurrence: 'unica' };
  });
}

export interface PlanningDay {
  fullDate: string; balance: number; dailyPlan: number;
  income: number; expense: number; transferOut: number; creditExpense: number;
  cashOutflows?: { label: string; amount: number }[];
}
export function analyzePlan(days: PlanningDay[], reserve: number, today: Date) {
  const start = new Date(today); start.setHours(0, 0, 0, 0);
  const future = days.filter(d => new Date(d.fullDate) >= start)
    .sort((a, b) => new Date(a.fullDate).getTime() - new Date(b.fullDate).getTime());
  // Additional spending, beyond all expenses and the daily plan already projected.
  const minimum = future.length ? Math.min(...future.map(d => d.balance)) : 0;
  const available = future.length ? Math.max(0, Math.floor((minimum - reserve) * 100) / 100) : 0;
  const daily = future.length ? Math.max(0, Math.floor(Math.min(...future.map((d, i) =>
    (d.balance - reserve) / (i + 1))) * 100) / 100) : 0;
  const critical = future.find(d => d.balance < reserve) ?? null;
  const throughCritical = critical ? future.filter(d => d.fullDate <= critical.fullDate) : [];
  let drivers = [
    { label: 'Despesas', amount: throughCritical.reduce((s, d) => s + d.expense, 0) },
    { label: 'Faturas', amount: throughCritical.reduce((s, d) => s + d.creditExpense, 0) },
    { label: 'Transferências de saída', amount: throughCritical.reduce((s, d) => s + d.transferOut, 0) },
    { label: 'Gasto diário planejado', amount: throughCritical.reduce((s, d) => s + d.dailyPlan, 0) },
  ].filter(d => d.amount > 0).sort((a, b) => b.amount - a.amount);
  if (throughCritical.some(d => d.cashOutflows)) {
    const totals = new Map<string, number>();
    throughCritical.forEach(d => {
      d.cashOutflows?.forEach(item => totals.set(item.label, (totals.get(item.label) ?? 0) + item.amount));
      if (d.dailyPlan > 0) totals.set('Gasto diário planejado', (totals.get('Gasto diário planejado') ?? 0) + d.dailyPlan);
    });
    drivers = [...totals].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  }
  return { available, daily, critical, drivers, minimum, days: future.length };
}

export function projectionReminderDate(criticalDate: string, leadDays: number, now: Date): Date {
  const date = new Date(criticalDate);
  date.setDate(date.getDate() - leadDays); date.setHours(9, 0, 0, 0);
  return date > now ? date : new Date(now.getTime() + 60000);
}
