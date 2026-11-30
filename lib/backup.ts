import AsyncStorage from '@react-native-async-storage/async-storage';

// Scheduling identifiers belong to this device and are never transported.
export const BACKUP_FIELDS: Record<string, string> = {
  accounts: 'accounts', transactions: 'transactions', savingsGoals: 'savings_goals',
  trips: 'trips', activeAccounts: 'active_accounts', activeGoals: 'active_goals',
  monthlyBudgets: 'monthly_budgets', showPending: 'show_pending',
  recurringExpenses: 'recurring_expenses', budgetAllocation: 'budget_allocation',
  recurringOverrides: 'recurring_overrides', viewMode: 'view_mode',
  themeMode: 'theme_mode', primaryColor: 'primary_color', planning: 'planning', tags: 'tags',
};
export const backupKey = (field: string) => `@horizonte:${BACKUP_FIELDS[field]}`;
const record = (value: any): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: any) => typeof value === 'number' && Number.isFinite(value);
const text = (value: any) => typeof value === 'string';
const date = (value: any) => text(value) && Number.isFinite(Date.parse(value));
const list = (value: any, check: (entry: any) => boolean) => Array.isArray(value) && value.every(check);
const entity = (value: any) => record(value) && text(value.id) && value.id.length > 0;
const named = (value: any) => entity(value) && text(value.name);
const moneyMap = (value: any) => record(value) && Object.values(value).every(v => finite(v) && v >= 0);
const validators: Record<string, (value: any) => boolean> = {
  accounts: v => list(v, a => named(a) && finite(a.balance) &&
    ['corrente', 'poupanca', 'investimento', 'carteira', 'cartao_credito'].includes(a.type)),
  transactions: v => list(v, t => entity(t) && text(t.description) && finite(t.amount) && t.amount >= 0 &&
    date(t.date) && text(t.accountId) && ['receita', 'despesa', 'transferencia'].includes(t.type) && typeof t.paid === 'boolean'),
  savingsGoals: v => record(v) && list(v.goals, g => named(g) && finite(g.targetAmount) && finite(g.accumulatedAmount) && date(g.createdAt)) &&
    list(v.deposits, d => entity(d) && text(d.goalId) && finite(d.amount) && date(d.date)) &&
    (v.recurrences === undefined || list(v.recurrences, r => entity(r) && text(r.goalId) && text(r.accountId) && finite(r.amount) &&
      Number.isInteger(r.dayOfMonth) && r.dayOfMonth >= 1 && r.dayOfMonth <= 28 && date(r.startDate) && typeof r.active === 'boolean')),
  trips: v => list(v, t => named(t) && date(t.startDate) && date(t.endDate) && (t.budget === undefined || finite(t.budget))),
  activeAccounts: v => list(v, text), activeGoals: v => list(v, text), tags: v => Array.isArray(v),
  monthlyBudgets: moneyMap, showPending: v => typeof v === 'boolean',
  recurringExpenses: v => list(v, e => named(e) && finite(e.amount) && typeof e.active === 'boolean' &&
    ['fixo', 'variavel', 'investimento', 'outros', 'ignorado'].includes(e.category)),
  budgetAllocation: v => moneyMap(v) && ['fixo', 'variavel', 'investimento', 'outros'].every(k => finite(v[k])),
  recurringOverrides: v => record(v) && Object.values(v).every(c => ['fixo', 'variavel', 'investimento', 'outros', 'ignorado'].includes(c)),
  viewMode: v => ['list', 'grid', 'chart'].includes(v), themeMode: v => ['light', 'dark', 'system'].includes(v),
  primaryColor: v => text(v) && /^#[\da-f]{6}$/i.test(v),
  planning: v => record(v) && finite(v.minimumReserve) && v.minimumReserve >= 0 && typeof v.alertsEnabled === 'boolean' &&
    Number.isInteger(v.leadDays) && v.leadDays >= 1 && v.leadDays <= 30,
};

export function validateBackup(input: unknown): Record<string, any> {
  if (!record(input) || (input.version !== undefined && !['1.0', '1.1', '2.0'].includes(input.version)))
    throw new Error('Versão de backup não suportada.');
  const data = input.data ?? input;
  if (!record(data) || !validators.accounts(data.accounts) || !validators.transactions(data.transactions))
    throw new Error('Contas ou lançamentos inválidos no backup.');
  for (const field of Object.keys(BACKUP_FIELDS)) {
    if (data[field] != null && !validators[field](data[field])) throw new Error(`Dados inválidos no backup: ${field}.`);
  }
  return Object.fromEntries(Object.keys(BACKUP_FIELDS).map(field => [field, data[field] ?? null]));
}

export async function createBackup() {
  const fields = Object.keys(BACKUP_FIELDS);
  const entries = await AsyncStorage.multiGet(fields.map(backupKey));
  const data = Object.fromEntries(fields.map((field, i) => [field, entries[i][1] === null ? null :
    ['viewMode', 'themeMode', 'primaryColor'].includes(field) ? entries[i][1] : JSON.parse(entries[i][1]!)]));
  data.accounts ??= []; data.transactions ??= [];
  return { version: '2.0', timestamp: new Date().toISOString(), data: validateBackup({ data }) };
}

export async function restoreBackup(input: unknown) {
  const data = validateBackup(input);
  const keys = Object.keys(BACKUP_FIELDS).map(backupKey);
  const previous = await AsyncStorage.multiGet(keys);
  const writes: [string, string][] = [], removals: string[] = [];
  for (const field of Object.keys(BACKUP_FIELDS)) {
    if (data[field] === null) removals.push(backupKey(field));
    else writes.push([backupKey(field), ['viewMode', 'themeMode', 'primaryColor'].includes(field) ? data[field] : JSON.stringify(data[field])]);
  }
  try {
    if (writes.length > 0) await AsyncStorage.multiSet(writes);
    if (removals.length > 0) await AsyncStorage.multiRemove(removals);
  } catch (error) {
    // Restore the previous snapshot on a recoverable storage failure.
    const prevWrites = previous.filter((entry): entry is [string, string] => entry[1] !== null);
    const prevRemovals = previous.filter(([, value]) => value === null).map(([key]) => key);
    if (prevWrites.length > 0) await AsyncStorage.multiSet(prevWrites);
    if (prevRemovals.length > 0) await AsyncStorage.multiRemove(prevRemovals);
    throw error;
  }
}
