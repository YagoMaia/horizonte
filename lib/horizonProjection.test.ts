import { projectHorizon, ProjectionInput } from './horizonProjection';
import { buildTransactionIndexes } from './transactionIndexes';
import { Account, Transaction } from '@/constants/types';
import { scenarioTransactions } from './planning';
const bank: Account = { id: 'bank', name: 'Banco', type: 'corrente', balance: 1000, icon: 'wallet', color: '#fff' };
const card: Account = { ...bank, id: 'card', type: 'cartao_credito', name: 'Cartão', closingDay: 20, dueDay: 28 };
const tx = (values: Partial<Transaction>): Transaction => ({ id: 'tx', accountId: 'bank', type: 'despesa',
  amount: 100, date: '2026-01-20T12:00:00', description: 'Compra', paid: false, recurrence: 'unica', ...values });
function project(transactions: Transaction[] = [], overrides: Partial<ProjectionInput> = {}) {
  return projectHorizon({ transactions, transactionIndexes: buildTransactionIndexes(transactions), accounts: [bank],
    selectedAccountIds: ['bank'], activeGoalIdSet: new Set(), activeBalance: 1000, year: 2026, month: 0,
    startOfToday: new Date(2026, 0, 15), getEffectiveBudget: () => 0, ...overrides }).resultsMap;
}
test('carries balances through month and year boundaries', () => {
  const result = project([tx({ date: '2026-12-31T12:00:00' }), tx({ id: 'income', type: 'receita', amount: 500, date: '2027-01-01T12:00:00' })]);
  expect(result['2026-11'][30].balance).toBe(900);
  expect(result['2027-0'][0].balance).toBe(1400);
});
test('undoes paid transactions before replaying; a paid future transaction is counted once', () => {
  const result = project([tx({ paid: true }), tx({ id: 'past', paid: true, amount: 50, date: '2026-01-10T12:00:00' })], { activeBalance: 850 });
  expect(result['2026-0'][0].balance).toBe(1000);
  expect(result['2026-0'][14].balance).toBe(950);
  expect(result['2026-0'][19].balance).toBe(850);
});
test('transfers inside selected accounts and active goals are neutral', () => {
  const result = project([
    tx({ type: 'transferencia', targetAccountId: 'bank2' }),
    tx({ id: 'goal', type: 'transferencia', targetAccountId: 'goal_reserve', paid: true }),
    tx({ id: 'withdraw', type: 'transferencia', accountId: 'goal_reserve', targetAccountId: 'bank' }),
  ], { accounts: [bank, { ...bank, id: 'bank2' }], selectedAccountIds: ['bank', 'bank2'], activeGoalIdSet: new Set(['reserve']), activeBalance: 1500 });
  expect(result['2026-0'][19].balance).toBe(1500);
});
test('transfers crossing selected liquidity boundary include active goals', () => {
  const result = project([
    tx({ type: 'transferencia', accountId: 'outside', targetAccountId: 'goal_reserve', amount: 300 }),
    tx({ id: 'out', type: 'transferencia', accountId: 'goal_reserve', targetAccountId: 'outside', amount: 200 }),
    tx({ id: 'cashout', type: 'transferencia', targetAccountId: 'outside', amount: 50 }),
  ], { activeGoalIdSet: new Set(['reserve']) });
  expect(result['2026-0'][19]).toMatchObject({ balance: 1050, income: 300, transferOut: 250 });
});
test('paid transfer to active goal from outside is undone and replayed once', () => {
  const result = project([tx({ type: 'transferencia', accountId: 'outside', targetAccountId: 'goal_reserve', paid: true })],
    { activeGoalIdSet: new Set(['reserve']), activeBalance: 1100 });
  expect(result['2026-0'][0].balance).toBe(1000);
  expect(result['2026-0'][19].balance).toBe(1100);
});
test('unpaid card purchase affects due date, not purchase date; closing day moves invoice', () => {
  const result = project([tx({ accountId: 'card', paymentMethod: 'credito', date: '2026-01-19T12:00:00' }),
    tx({ id: 'closing', accountId: 'card', paymentMethod: 'credito', date: '2026-01-20T12:00:00', amount: 200 })], { accounts: [bank, card] });
  expect(result['2026-0'][19].balance).toBe(1000);
  expect(result['2026-0'][27]).toMatchObject({ balance: 900, creditExpense: 100 });
  expect(result['2026-1'][27]).toMatchObject({ balance: 700, creditExpense: 200 });
});
test('paid card purchases and their cash payment are not counted twice', () => {
  const result = project([tx({ accountId: 'card', paymentMethod: 'credito', paid: true }),
    tx({ id: 'payment', paid: true, date: '2026-01-28T12:00:00' })], { accounts: [bank, card], activeBalance: 900 });
  expect(result['2026-0'][27]).toMatchObject({ balance: 900, creditExpense: 0 });
});
test('clamps invoice due day to February instead of losing the bill', () => {
  const result = project([tx({ accountId: 'card', paymentMethod: 'credito', date: '2026-02-10T12:00:00' })],
    { accounts: [bank, { ...card, dueDay: 31 }] });
  expect(result['2026-1'][27]).toMatchObject({ creditExpense: 100, balance: 900 });
});
test('daily plan subtracts the remaining budget across this month and the full next month', () => {
  const result = project([], { getEffectiveBudget: () => 310 });
  expect(result['2026-0'][30].balance).toBeCloseTo(690, 8);
  expect(result['2026-1'][27].balance).toBeCloseTo(380, 8);
});
test('scenario purchase uses real invoice rules and leaves the original projection intact', () => {
  const real = [tx({ amount: 50 })];
  const original = JSON.stringify(real);
  const baseline = project(real, { accounts: [bank, card] });
  const scenario = scenarioTransactions({ type: 'despesa', amount: 100, installments: 3,
    date: '2026-01-19', accountId: 'card', paymentMethod: 'credito' });
  const simulated = project([...real, ...scenario], { accounts: [bank, card] });
  expect(simulated['2026-0'][27].balance).toBeCloseTo(baseline['2026-0'][27].balance - 33.34);
  expect(simulated['2026-2'][27].balance).toBeCloseTo(baseline['2026-2'][27].balance - 100);
  expect(JSON.stringify(real)).toBe(original);
  expect(project(real, { accounts: [bank, card] })).toEqual(baseline);
});
