import { analyzePlan, PlanningDay, projectionReminderDate, scenarioTransactions } from './planning';
const day = (balance: number, index: number): PlanningDay => ({ fullDate: new Date(2026, 0, index).toISOString(),
  balance, income: 0, expense: 0, transferOut: 0, creditExpense: 0, dailyPlan: 0 });
test('spending limit honors every day, not only final balance or average', () => {
  const result = analyzePlan([day(600, 1), day(200, 2), day(2000, 3)], 100, new Date(2026, 0, 1));
  expect(result.available).toBe(100);
  expect(result.daily).toBe(50);
});
test('critical date and largest causes exclude past days and income', () => {
  const result = analyzePlan([day(-9999, 1), { ...day(50, 2), creditExpense: 500, dailyPlan: 20, income: 300 }], 100, new Date(2026, 0, 2));
  expect(result.available).toBe(0); expect(result.daily).toBe(0);
  expect(result.critical?.fullDate).toBe(day(50, 2).fullDate);
  expect(result.drivers[0]).toEqual({ label: 'Faturas', amount: 500 });
});
test('empty projections offer no additional spending', () => {
  expect(analyzePlan([], 0, new Date())).toMatchObject({ daily: 0, available: 0, critical: null, days: 0 });
});
test('scenario splits exact cents and clamps monthly dates without drifting', () => {
  const txs = scenarioTransactions({ type: 'despesa', amount: 100, installments: 3, date: '2026-01-31', accountId: 'bank', paymentMethod: 'debito' });
  expect(txs.map(t => t.amount)).toEqual([33.34, 33.33, 33.33]);
  expect(txs.map(t => t.date.slice(0, 10))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
});
test.each(['2026-02-30', '2026-13-01', 'wrong'])('rejects invalid scenario date %s', date => {
  expect(() => scenarioTransactions({ type: 'receita', amount: 100, installments: 1, date, accountId: 'bank', paymentMethod: 'debito' })).toThrow();
});
test('reminder uses calendar days and delivers soon if advance date has passed', () => {
  expect(projectionReminderDate(new Date(2026, 0, 10).toISOString(), 3, new Date(2026, 0, 1))).toEqual(new Date(2026, 0, 7, 9));
  const now = new Date(2026, 0, 9, 10);
  expect(projectionReminderDate(new Date(2026, 0, 10).toISOString(), 3, now).getTime()).toBe(now.getTime() + 60000);
});
