import type { Account, Transaction } from '@/constants/types';
import type { BackupDataV2 } from '@/lib/backupSchema';
import {
  getTransactionFamily,
  inferInstallmentsFromDescription,
  stripInstallmentSuffix,
} from '@/lib/creditInstallments';
import type {
  DesktopState,
  ReviewAction,
  ReviewBatch,
  ReviewBatchImpact,
} from '@/lib/desktop/types';
import { recalculateAccumulated } from '@/lib/goalUtils';
import { projectHorizon } from '@/lib/horizonProjection';
import {
  normalizeText,
  type NubankParseResult,
  type ParsedBankTransaction,
} from '@/lib/importers/nubank';
import { analyzePlan, DEFAULT_PLANNING } from '@/lib/planning';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';

export interface ReconciliationMatch {
  parsed: ParsedBankTransaction;
  existingTxId: string;
  existingDescription: string;
  matchKind: 'fingerprint' | 'exact' | 'fuzzy';
}

export interface NubankReconciliationResult {
  targetAccountId: string;
  parsed: NubankParseResult;
  alreadyImported: ReconciliationMatch[];
  matchedExisting: ReconciliationMatch[];
  missingInHorizonte: ParsedBankTransaction[];
  possibleDuplicates: { parsed: ParsedBankTransaction; candidateTx: Transaction; reason: string }[];
  missingInBank: Transaction[];
  skippedInvoicePayments: ParsedBankTransaction[];
}

export type GapSeverity = 'high' | 'medium' | 'low';

export type FinancialGapType =
  | 'balance_gap'
  | 'overdue_unpaid'
  | 'missing_future_installments'
  | 'double_counted_invoice'
  | 'goal_sync_gap'
  | 'projection_risk';

export interface FinancialGap {
  id: string;
  type: FinancialGapType;
  severity: GapSeverity;
  title: string;
  explanation: string;
  suggestedAction?: string;
  accountId?: string;
  relatedTransactionIds?: string[];
  details: Record<string, unknown>;
}

export interface GapAnalysisReport {
  generatedAt: string;
  summary: {
    totalGaps: number;
    highCount: number;
    mediumCount: number;
    lowCount: number;
    totalLiquidBalance: number;
    minProjected90d: number;
    criticalDate: string | null;
  };
  gaps: FinancialGap[];
  projection: {
    availableToday: number;
    availableDaily: number;
    minimumBalance: number;
    criticalDate: string | null;
    drivers: { label: string; amount: number }[];
  };
  reconciliation?: NubankReconciliationResult;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function toIsoMidday(yyyyMmDd: string): string {
  return yyyyMmDd.includes('T') ? yyyyMmDd : `${yyyyMmDd}T12:00:00`;
}

function datePart(isoOrYmd: string): string {
  return isoOrYmd.slice(0, 10);
}

function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(toIsoMidday(datePart(dateA))).getTime();
  const b = new Date(toIsoMidday(datePart(dateB))).getTime();
  return Math.round(Math.abs(a - b) / 86_400_000);
}

function tokenSimilarity(a: string, b: string): number {
  const tokA = new Set(normalizeText(a).split(' ').filter((w) => w.length >= 2));
  const tokB = new Set(normalizeText(b).split(' ').filter((w) => w.length >= 2));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let shared = 0;
  tokA.forEach((w) => {
    if (tokB.has(w)) shared++;
  });
  return shared / Math.max(tokA.size, tokB.size);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function addMonthsClamp(yyyyMmDd: string, offsetMonths: number): string {
  const [y, m, d] = yyyyMmDd.slice(0, 10).split('-').map(Number);
  const target = new Date(y, m - 1 + offsetMonths, 1, 12);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function cloneDb(db: BackupDataV2): BackupDataV2 {
  return JSON.parse(JSON.stringify(db));
}

function cloneState(state: DesktopState): DesktopState {
  return JSON.parse(JSON.stringify(state));
}

export function reconcileWithNubank(
  db: BackupDataV2,
  desktopState: DesktopState,
  parsed: NubankParseResult,
  targetAccountId: string,
): NubankReconciliationResult {
  const accountTxs = db.transactions.filter((tx) => tx.accountId === targetAccountId);
  const txById = new Map(db.transactions.map((t) => [t.id, t]));
  const matchedExistingIds = new Set<string>();

  const alreadyImported: ReconciliationMatch[] = [];
  const matchedExisting: ReconciliationMatch[] = [];
  const missingInHorizonte: ParsedBankTransaction[] = [];
  const possibleDuplicates: { parsed: ParsedBankTransaction; candidateTx: Transaction; reason: string }[] = [];
  const skippedInvoicePayments: ParsedBankTransaction[] = [];

  for (const item of parsed.transactions) {
    if (item.skipByDefault && item.kind === 'invoice_payment') {
      skippedInvoicePayments.push(item);
      continue;
    }

    // 1. Check exact fingerprint / externalId in desktopState.externalTxMap
    const mappedId = desktopState.externalTxMap[item.fingerprint];
    if (mappedId && txById.has(mappedId)) {
      const existing = txById.get(mappedId)!;
      matchedExistingIds.add(existing.id);
      alreadyImported.push({
        parsed: item,
        existingTxId: existing.id,
        existingDescription: existing.description,
        matchKind: 'fingerprint',
      });
      continue;
    }

    // 2. Look for existing transactions in the same account with matching amount (cents) & close date
    const itemCents = Math.round(item.amount * 100);
    const candidates = accountTxs.filter((tx) => {
      if (matchedExistingIds.has(tx.id)) return false;
      const txCents = Math.round(tx.amount * 100);
      if (txCents !== itemCents) return false;
      return daysBetween(tx.date, item.date) <= 3;
    });

    if (candidates.length > 0) {
      let best = candidates[0];
      let bestScore = tokenSimilarity(stripInstallmentSuffix(best.description), item.description);
      for (const cand of candidates.slice(1)) {
        const score = tokenSimilarity(stripInstallmentSuffix(cand.description), item.description);
        if (score > bestScore) {
          best = cand;
          bestScore = score;
        }
      }
      const exactDay = datePart(best.date) === item.date;
      if ((exactDay && bestScore >= 0.4) || bestScore >= 0.65) {
        matchedExistingIds.add(best.id);
        matchedExisting.push({
          parsed: item,
          existingTxId: best.id,
          existingDescription: best.description,
          matchKind: exactDay ? 'exact' : 'fuzzy',
        });
      } else {
        possibleDuplicates.push({
          parsed: item,
          candidateTx: best,
          reason: `Mesmo valor (R$ ${item.amount.toFixed(2)}) em ${datePart(best.date)} ("${best.description}"), mas descrição diferente.`,
        });
      }
      continue;
    }

    missingInHorizonte.push(item);
  }

  // Transactions in Horizonte within the statement period that did not match any bank item
  const missingInBank =
    parsed.periodStart && parsed.periodEnd
      ? accountTxs.filter((tx) => {
          if (matchedExistingIds.has(tx.id)) return false;
          const d = datePart(tx.date);
          return d >= parsed.periodStart! && d <= parsed.periodEnd!;
        })
      : [];

  return {
    targetAccountId,
    parsed,
    alreadyImported,
    matchedExisting,
    missingInHorizonte,
    possibleDuplicates,
    missingInBank,
    skippedInvoicePayments,
  };
}

function computeProjectionSummary(db: BackupDataV2, today: Date) {
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const activeAccountIds =
    db.activeAccounts && db.activeAccounts.length > 0
      ? db.activeAccounts
      : db.accounts.filter((a) => a.type !== 'cartao_credito').map((a) => a.id);
  const activeGoalIds = db.activeGoals ?? [];
  const activeGoalIdSet = new Set(activeGoalIds);
  const goals = db.savingsGoals?.goals ?? [];

  const activeBalance =
    db.accounts
      .filter((a) => activeAccountIds.includes(a.id) && a.type !== 'cartao_credito')
      .reduce((sum, a) => sum + a.balance, 0) +
    goals
      .filter((g) => activeGoalIdSet.has(g.id))
      .reduce((sum, g) => sum + g.accumulatedAmount, 0);

  const budgets = db.monthlyBudgets ?? {};
  const getEffectiveBudget = (year: number, month: number) => {
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    return budgets[key] ?? 0;
  };

  const indexes = buildTransactionIndexes(db.transactions);
  const projected = projectHorizon({
    transactions: db.transactions,
    transactionIndexes: indexes,
    accounts: db.accounts,
    selectedAccountIds: activeAccountIds,
    activeGoalIdSet,
    activeBalance,
    year: startOfToday.getFullYear(),
    month: startOfToday.getMonth(),
    startOfToday,
    getEffectiveBudget,
  });

  // Collect next 90 days of PlanningDays from projected.resultsMap
  const futureDays = Object.values(projected.resultsMap)
    .flat()
    .filter((d) => {
      const dt = new Date(d.fullDate);
      const diffDays = Math.floor((dt.getTime() - startOfToday.getTime()) / 86_400_000);
      return diffDays >= 0 && diffDays < 90;
    });

  const reserve = db.planning?.minimumReserve ?? DEFAULT_PLANNING.minimumReserve;
  const plan = analyzePlan(futureDays, reserve, startOfToday);

  return {
    activeBalance: roundMoney(activeBalance),
    availableToday: plan.available,
    availableDaily: plan.daily,
    minimumBalance: roundMoney(plan.minimum),
    criticalDate: plan.critical?.fullDate ? datePart(plan.critical.fullDate) : null,
    drivers: plan.drivers.map((d) => ({ label: d.label, amount: roundMoney(d.amount) })),
    reserve,
  };
}

export function analyzeFinancialGaps(
  db: BackupDataV2,
  desktopState: DesktopState,
  options?: {
    today?: Date;
    realBalancesByAccountId?: Record<string, number>;
    reconciliation?: NubankReconciliationResult;
  },
): GapAnalysisReport {
  const today = options?.today ?? new Date();
  const todayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const gaps: FinancialGap[] = [];
  const accountsById = new Map<string, Account>(db.accounts.map((a) => [a.id, a]));

  // 1. Overdue unpaid transactions (non-credit-card)
  const overdueUnpaid = db.transactions.filter((tx) => {
    if (tx.paid) return false;
    const acc = accountsById.get(tx.accountId);
    if (acc?.type === 'cartao_credito' || tx.paymentMethod === 'credito') return false;
    return datePart(tx.date) <= todayYmd;
  });

  if (overdueUnpaid.length > 0) {
    const netOverdue = roundMoney(
      overdueUnpaid.reduce((sum, tx) => sum + (tx.type === 'receita' ? tx.amount : -tx.amount), 0),
    );
    gaps.push({
      id: 'gap-overdue-unpaid',
      type: 'overdue_unpaid',
      severity: 'medium',
      title: `${overdueUnpaid.length} lançamento(s) atrasado(s) ainda pendente(s)`,
      explanation: `Existem lançamentos com data até ${todayYmd} marcados como não pagos (impacto líquido de R$ ${netOverdue.toFixed(2)}). Eles distorcem o saldo atual e o ponto de partida do Horizonte.`,
      suggestedAction: 'Confirmar quais já foram liquidados no extrato e marcar como pagos (mark_paid).',
      relatedTransactionIds: overdueUnpaid.map((t) => t.id),
      details: { count: overdueUnpaid.length, netImpact: netOverdue },
    });
  }

  // 2. Bank balance drift (from user-provided realBalancesByAccountId or OFX LEDGERBAL)
  const realBalances: Record<string, number> = { ...(options?.realBalancesByAccountId ?? {}) };
  if (
    options?.reconciliation?.parsed.statementBalance !== undefined &&
    realBalances[options.reconciliation.targetAccountId] === undefined
  ) {
    realBalances[options.reconciliation.targetAccountId] = options.reconciliation.parsed.statementBalance;
  }

  for (const [accountId, realBalance] of Object.entries(realBalances)) {
    const acc = accountsById.get(accountId);
    if (!acc || acc.type === 'cartao_credito') continue;
    const diff = roundMoney(realBalance - acc.balance);
    if (Math.abs(diff) >= 0.01) {
      const accountOverdueNet = roundMoney(
        overdueUnpaid
          .filter((t) => t.accountId === accountId)
          .reduce((sum, tx) => sum + (tx.type === 'receita' ? tx.amount : -tx.amount), 0),
      );
      const explainedByOverdue = Math.abs(diff - accountOverdueNet) < 0.01;
      gaps.push({
        id: `gap-balance-${accountId}`,
        type: 'balance_gap',
        severity: Math.abs(diff) >= 100 ? 'high' : 'medium',
        title: `Divergência de saldo em ${acc.name} (${diff > 0 ? '+' : ''}R$ ${diff.toFixed(2)})`,
        explanation: explainedByOverdue
          ? `O saldo real (R$ ${realBalance.toFixed(2)}) difere em R$ ${diff.toFixed(2)} do Horizonte (R$ ${acc.balance.toFixed(2)}), exatamente igual à soma dos lançamentos atrasados pendentes desta conta.`
          : `O saldo real informado (R$ ${realBalance.toFixed(2)}) difere em R$ ${diff.toFixed(2)} do saldo no Horizonte (R$ ${acc.balance.toFixed(2)}). Verifique lançamentos faltantes do extrato ou crie um Ajuste de Saldo.`,
        suggestedAction: explainedByOverdue
          ? 'Marcar os lançamentos pendentes atrasados como pagos.'
          : 'Importar o extrato do período ou aplicar adjust_balance auditável.',
        accountId,
        details: {
          horizonteBalance: acc.balance,
          realBalance,
          diff,
          accountOverdueNet,
          explainedByOverdue,
        },
      });
    }
  }

  // 3. Missing future credit card installments (e.g., 3/6 exists, 4/6..6/6 missing)
  const checkedGroups = new Set<string>();
  for (const tx of db.transactions) {
    if (tx.paymentMethod !== 'credito') continue;
    const total = tx.totalInstallments ?? inferInstallmentsFromDescription(tx.description);
    if (!total || total <= 1) continue;

    const family = getTransactionFamily(tx, db.transactions);
    const familyKey = tx.groupId || `${tx.accountId}:${stripInstallmentSuffix(tx.description)}:${total}`;
    if (checkedGroups.has(familyKey)) continue;
    checkedGroups.add(familyKey);

    const presentNumbers = new Set<number>();
    for (const member of family) {
      if (member.installmentNumber) presentNumbers.add(member.installmentNumber);
      else {
        const m = /\((\d+)\/(\d+)\)$/.exec(member.description);
        if (m) presentNumbers.add(Number(m[1]));
      }
    }
    const maxPresent = Math.max(tx.installmentNumber ?? 1, ...Array.from(presentNumbers));
    const missingFuture: number[] = [];
    for (let n = maxPresent + 1; n <= total; n++) {
      if (!presentNumbers.has(n)) missingFuture.push(n);
    }

    if (missingFuture.length > 0) {
      const baseName = stripInstallmentSuffix(tx.description);
      gaps.push({
        id: `gap-installments-${tx.id}`,
        type: 'missing_future_installments',
        severity: 'high',
        title: `Parcelas futuras ausentes: ${baseName} (${missingFuture.map((n) => `${n}/${total}`).join(', ')})`,
        explanation: `A compra "${baseName}" tem parcela ${maxPresent}/${total} registrada no cartão, mas faltam ${missingFuture.length} parcela(s) futura(s) (total de R$ ${roundMoney(tx.amount * missingFuture.length).toFixed(2)}) na projeção do Horizonte.`,
        suggestedAction: 'Gerar as parcelas futuras restantes com create_installments para corrigir a projeção de faturas.',
        accountId: tx.accountId,
        relatedTransactionIds: family.map((m) => m.id),
        details: {
          baseDescription: baseName,
          installmentAmount: tx.amount,
          maxPresent,
          totalInstallments: total,
          missingFuture,
        },
      });
    }
  }

  // 4. Double-counted invoice payments (debit expense mentioning fatura without official prefix)
  const suspectInvoicePayments = db.transactions.filter((tx) => {
    if (tx.type !== 'despesa' || tx.paymentMethod === 'credito') return false;
    const norm = normalizeText(tx.description);
    const looksLikeInvoice = norm.includes('pagamento') && norm.includes('fatura');
    const usesCanonicalPrefix = tx.description.startsWith('Pagamento Fatura');
    return looksLikeInvoice && !usesCanonicalPrefix;
  });

  if (suspectInvoicePayments.length > 0) {
    const totalSuspect = roundMoney(suspectInvoicePayments.reduce((s, t) => s + t.amount, 0));
    gaps.push({
      id: 'gap-double-counted-invoice',
      type: 'double_counted_invoice',
      severity: 'high',
      title: `${suspectInvoicePayments.length} pagamento(s) de fatura com risco de dupla contagem`,
      explanation: `Encontrada(s) despesa(s) no débito somando R$ ${totalSuspect.toFixed(2)} que parecem pagamento de fatura sem o padrão "Pagamento Fatura - [Cartão]". Isso faz o extrato e relatórios somarem a fatura duas vezes junto com as compras no crédito.`,
      suggestedAction: 'Renomear para "Pagamento Fatura - [Nome do Cartão]" ou conciliar via reconcile_invoice.',
      relatedTransactionIds: suspectInvoicePayments.map((t) => t.id),
      details: { count: suspectInvoicePayments.length, totalAmount: totalSuspect },
    });
  }

  // 5. Goal sync gaps (paid goal transfers missing deterministic tx_<id> / tx_withdraw_<id>)
  const deposits = db.savingsGoals?.deposits ?? [];
  const depositIdSet = new Set(deposits.map((d) => d.id));
  const goalTransfers = db.transactions.filter(
    (tx) =>
      tx.paid &&
      tx.type === 'transferencia' &&
      (tx.targetAccountId?.startsWith('goal_') || tx.accountId.startsWith('goal_')),
  );
  const unsyncedGoalTxIds: string[] = [];
  for (const tx of goalTransfers) {
    const expectedDepositId = tx.targetAccountId?.startsWith('goal_')
      ? `tx_${tx.id}`
      : `tx_withdraw_${tx.id}`;
    if (!depositIdSet.has(expectedDepositId)) {
      unsyncedGoalTxIds.push(tx.id);
    }
  }
  if (unsyncedGoalTxIds.length > 0) {
    gaps.push({
      id: 'gap-goal-sync',
      type: 'goal_sync_gap',
      severity: 'low',
      title: `${unsyncedGoalTxIds.length} transferência(s) de meta fora de sincronia`,
      explanation:
        'Há transferências pagas envolvendo metas sem o depósito determinístico correspondente em savingsGoals. Abrir o app ou aplicar sincronização restaura o saldo da meta.',
      relatedTransactionIds: unsyncedGoalTxIds,
      details: { transactionIds: unsyncedGoalTxIds },
    });
  }

  // 6. 90-day Horizon projection risk
  const projection = computeProjectionSummary(db, today);
  if (projection.criticalDate) {
    const topDriver = projection.drivers[0];
    gaps.push({
      id: 'gap-projection-risk',
      type: 'projection_risk',
      severity: projection.minimumBalance < 0 ? 'high' : 'medium',
      title:
        projection.minimumBalance < 0
          ? `Saldo projetado negativo em ${projection.criticalDate} (mín. R$ ${projection.minimumBalance.toFixed(2)})`
          : `Saldo abaixo da reserva mínima em ${projection.criticalDate}`,
      explanation: `Na projeção de 90 dias, o saldo atinge R$ ${projection.minimumBalance.toFixed(2)} (reserva mínima: R$ ${projection.reserve.toFixed(2)}).${topDriver ? ` Principal pressão até lá: ${topDriver.label} (R$ ${topDriver.amount.toFixed(2)}).` : ''}`,
      suggestedAction: 'Revisar faturas, parcelas ou simular cenários antes de assumir novos gastos.',
      details: {
        criticalDate: projection.criticalDate,
        minimumBalance: projection.minimumBalance,
        reserve: projection.reserve,
        drivers: projection.drivers,
      },
    });
  }

  const highCount = gaps.filter((g) => g.severity === 'high').length;
  const mediumCount = gaps.filter((g) => g.severity === 'medium').length;
  const lowCount = gaps.filter((g) => g.severity === 'low').length;

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      totalGaps: gaps.length,
      highCount,
      mediumCount,
      lowCount,
      totalLiquidBalance: projection.activeBalance,
      minProjected90d: projection.minimumBalance,
      criticalDate: projection.criticalDate,
    },
    gaps,
    projection: {
      availableToday: projection.availableToday,
      availableDaily: projection.availableDaily,
      minimumBalance: projection.minimumBalance,
      criticalDate: projection.criticalDate,
      drivers: projection.drivers,
    },
    reconciliation: options?.reconciliation,
  };
}

export function applyReviewBatchToDb(
  db: BackupDataV2,
  desktopState: DesktopState,
  batch: ReviewBatch,
  selectedActionIds?: string[],
): {
  nextDb: BackupDataV2;
  nextDesktopState: DesktopState;
  appliedActionIds: string[];
  counts: { added: number; updated: number; deleted: number };
} {
  const nextDb = cloneDb(db);
  const nextState = cloneState(desktopState);
  const selectedSet = selectedActionIds ? new Set(selectedActionIds) : null;
  const actionsToApply = batch.actions.filter((a) => !selectedSet || selectedSet.has(a.id));

  let added = 0;
  let updated = 0;
  let deleted = 0;
  const appliedActionIds: string[] = [];

  const getAccount = (id?: string) => nextDb.accounts.find((a) => a.id === id);

  const adjustCashAccountBalance = (accountId: string | undefined, delta: number) => {
    const acc = getAccount(accountId);
    // Guardrail: NEVER mutate account.balance of a credit card account!
    if (!acc || acc.type === 'cartao_credito') return;
    acc.balance = roundMoney(acc.balance + delta);
  };

  const syncGoalDepositForTx = (tx: Transaction) => {
    if (!tx.paid || tx.type !== 'transferencia' || !nextDb.savingsGoals) return;
    if (tx.targetAccountId?.startsWith('goal_')) {
      const goalId = tx.targetAccountId.slice(5);
      const depId = `tx_${tx.id}`;
      if (!nextDb.savingsGoals.deposits.some((d) => d.id === depId)) {
        nextDb.savingsGoals.deposits.push({
          id: depId,
          goalId,
          amount: tx.amount,
          date: tx.date,
          accountId: tx.accountId,
          source: 'manual',
        });
      }
      const goal = nextDb.savingsGoals.goals.find((g) => g.id === goalId);
      if (goal) {
        goal.accumulatedAmount = recalculateAccumulated(
          nextDb.savingsGoals.deposits.filter((d) => d.goalId === goalId),
        );
      }
    } else if (tx.accountId.startsWith('goal_')) {
      const goalId = tx.accountId.slice(5);
      const depId = `tx_withdraw_${tx.id}`;
      if (!nextDb.savingsGoals.deposits.some((d) => d.id === depId)) {
        nextDb.savingsGoals.deposits.push({
          id: depId,
          goalId,
          amount: -tx.amount,
          date: tx.date,
          accountId: tx.targetAccountId,
          source: 'manual',
        });
      }
      const goal = nextDb.savingsGoals.goals.find((g) => g.id === goalId);
      if (goal) {
        goal.accumulatedAmount = recalculateAccumulated(
          nextDb.savingsGoals.deposits.filter((d) => d.goalId === goalId),
        );
      }
    }
  };

  for (const action of actionsToApply) {
    switch (action.type) {
      case 'add_transaction': {
        const txInput = action.payload.transaction;
        if (!txInput) continue;
        const acc = getAccount(txInput.accountId);
        const isCredit = acc?.type === 'cartao_credito' || txInput.paymentMethod === 'credito';
        const newTx: Transaction = {
          ...txInput,
          id: txInput.id || makeId('tx'),
          date: toIsoMidday(txInput.date),
          amount: roundMoney(Math.abs(txInput.amount)),
          paymentMethod: isCredit ? 'credito' : (txInput.paymentMethod ?? 'debito'),
          recurrence: txInput.recurrence ?? 'unica',
        };
        nextDb.transactions.push(newTx);
        if (newTx.paid && !isCredit) {
          const delta = newTx.type === 'receita' ? newTx.amount : -newTx.amount;
          adjustCashAccountBalance(newTx.accountId, delta);
          if (newTx.type === 'transferencia' && newTx.targetAccountId) {
            adjustCashAccountBalance(newTx.targetAccountId, newTx.amount);
          }
        }
        syncGoalDepositForTx(newTx);
        if (action.fingerprint) {
          nextState.externalTxMap[action.fingerprint] = newTx.id;
        }
        added++;
        appliedActionIds.push(action.id);
        break;
      }

      case 'update_transaction': {
        const idx = nextDb.transactions.findIndex((t) => t.id === action.payload.transactionId);
        if (idx < 0 || !action.payload.patch) continue;
        const prev = nextDb.transactions[idx];
        const next: Transaction = { ...prev, ...action.payload.patch };
        nextDb.transactions[idx] = next;
        updated++;
        appliedActionIds.push(action.id);
        break;
      }

      case 'mark_paid': {
        const idx = nextDb.transactions.findIndex((t) => t.id === action.payload.transactionId);
        if (idx < 0) continue;
        const prev = nextDb.transactions[idx];
        if (!prev.paid) {
          const next = { ...prev, paid: true };
          nextDb.transactions[idx] = next;
          const acc = getAccount(next.accountId);
          const isCredit = acc?.type === 'cartao_credito' || next.paymentMethod === 'credito';
          if (!isCredit) {
            const delta = next.type === 'receita' ? next.amount : -next.amount;
            adjustCashAccountBalance(next.accountId, delta);
            if (next.type === 'transferencia' && next.targetAccountId) {
              adjustCashAccountBalance(next.targetAccountId, next.amount);
            }
          }
          syncGoalDepositForTx(next);
          updated++;
        }
        appliedActionIds.push(action.id);
        break;
      }

      case 'delete_transaction': {
        const idx = nextDb.transactions.findIndex((t) => t.id === action.payload.transactionId);
        if (idx < 0) continue;
        const [removed] = nextDb.transactions.splice(idx, 1);
        const acc = getAccount(removed.accountId);
        const isCredit = acc?.type === 'cartao_credito' || removed.paymentMethod === 'credito';
        if (removed.paid && !isCredit) {
          const reverseDelta = removed.type === 'receita' ? -removed.amount : removed.amount;
          adjustCashAccountBalance(removed.accountId, reverseDelta);
          if (removed.type === 'transferencia' && removed.targetAccountId) {
            adjustCashAccountBalance(removed.targetAccountId, -removed.amount);
          }
        }
        deleted++;
        appliedActionIds.push(action.id);
        break;
      }

      case 'create_installments': {
        const {
          accountId,
          description,
          amount,
          date,
          installmentNumber = 1,
          totalInstallments = 2,
          transactionType = 'despesa',
        } = action.payload;
        if (!accountId || !description || !amount || !date) continue;
        const groupId = makeId('inst');
        const baseDesc = stripInstallmentSuffix(description);
        for (let n = installmentNumber; n <= totalInstallments; n++) {
          const offset = n - installmentNumber;
          const instDate = addMonthsClamp(date, offset);
          const newTx: Transaction = {
            id: `${groupId}-${n - 1}`,
            groupId,
            groupIndex: n - 1,
            description: `${baseDesc} (${n}/${totalInstallments})`,
            amount: roundMoney(Math.abs(amount)),
            type: transactionType,
            date: toIsoMidday(instDate),
            accountId,
            paymentMethod: 'credito',
            paid: false,
            recurrence: 'unica',
            installmentNumber: n,
            totalInstallments,
          };
          nextDb.transactions.push(newTx);
          if (n === installmentNumber && action.fingerprint) {
            nextState.externalTxMap[action.fingerprint] = newTx.id;
          }
          added++;
        }
        appliedActionIds.push(action.id);
        break;
      }

      case 'adjust_balance': {
        const { accountId, targetBalance, date } = action.payload;
        const acc = getAccount(accountId);
        if (!acc || acc.type === 'cartao_credito' || targetBalance === undefined) continue;
        const diff = roundMoney(targetBalance - acc.balance);
        if (Math.abs(diff) >= 0.01) {
          acc.balance = roundMoney(targetBalance);
          const adjTx: Transaction = {
            id: makeId('adj'),
            description: `Ajuste de Saldo - ${acc.name}`,
            amount: Math.abs(diff),
            type: diff > 0 ? 'receita' : 'despesa',
            date: toIsoMidday(date ?? new Date().toISOString().slice(0, 10)),
            accountId: acc.id,
            paymentMethod: 'debito',
            paid: true,
            recurrence: 'unica',
            notes: action.rationale,
          };
          nextDb.transactions.push(adjTx);
          added++;
        }
        appliedActionIds.push(action.id);
        break;
      }

      case 'reconcile_invoice': {
        const { cardAccountId, paymentAccountId, invoiceTransactionIds = [], amount, date } = action.payload;
        const card = getAccount(cardAccountId);
        const bank = getAccount(paymentAccountId);
        if (!card || !bank) continue;
        let invoiceSum = 0;
        const idSet = new Set(invoiceTransactionIds);
        nextDb.transactions = nextDb.transactions.map((tx) => {
          if (idSet.has(tx.id) && !tx.paid) {
            invoiceSum += tx.type === 'receita' ? -tx.amount : tx.amount;
            updated++;
            return { ...tx, paid: true };
          }
          return tx;
        });
        const payAmount = roundMoney(amount ?? Math.max(0, invoiceSum));
        if (payAmount > 0) {
          const payTx: Transaction = {
            id: makeId('invpay'),
            description: `Pagamento Fatura - ${card.name}`,
            amount: payAmount,
            type: 'despesa',
            date: toIsoMidday(date ?? new Date().toISOString().slice(0, 10)),
            accountId: bank.id,
            paymentMethod: 'debito',
            paid: true,
            recurrence: 'unica',
          };
          nextDb.transactions.push(payTx);
          adjustCashAccountBalance(bank.id, -payAmount);
          added++;
        }
        appliedActionIds.push(action.id);
        break;
      }
    }
  }

  return {
    nextDb,
    nextDesktopState: nextState,
    appliedActionIds,
    counts: { added, updated, deleted },
  };
}

export function simulateReviewBatchImpact(
  db: BackupDataV2,
  desktopState: DesktopState,
  batch: ReviewBatch,
  today: Date = new Date(),
  selectedActionIds?: string[],
): ReviewBatchImpact {
  const before = computeProjectionSummary(db, today);
  const { nextDb, counts } = applyReviewBatchToDb(db, desktopState, batch, selectedActionIds);
  const after = computeProjectionSummary(nextDb, today);

  return {
    balanceBefore: before.activeBalance,
    balanceAfter: after.activeBalance,
    balanceDelta: roundMoney(after.activeBalance - before.activeBalance),
    minProjected90dBefore: before.minimumBalance,
    minProjected90dAfter: after.minimumBalance,
    criticalDateBefore: before.criticalDate,
    criticalDateAfter: after.criticalDate,
    addedCount: counts.added,
    updatedCount: counts.updated,
    deletedCount: counts.deleted,
  };
}

export function buildImportReviewBatch(
  db: BackupDataV2,
  desktopState: DesktopState,
  recon: NubankReconciliationResult,
  options?: {
    title?: string;
    createMissingFutureInstallments?: boolean;
    today?: Date;
  },
): ReviewBatch {
  const acc = db.accounts.find((a) => a.id === recon.targetAccountId);
  const isCreditCard = acc?.type === 'cartao_credito';
  const actions: ReviewAction[] = [];

  for (const item of recon.missingInHorizonte) {
    if (
      isCreditCard &&
      options?.createMissingFutureInstallments &&
      item.installmentNumber &&
      item.totalInstallments &&
      item.installmentNumber < item.totalInstallments
    ) {
      const remainingCount = item.totalInstallments - item.installmentNumber + 1;
      actions.push({
        id: makeId('act'),
        type: 'create_installments',
        summary: `Importar ${item.description} (${item.installmentNumber}/${item.totalInstallments} até ${item.totalInstallments}/${item.totalInstallments}) · R$ ${item.amount.toFixed(2)}/mês`,
        rationale: `Detectada parcela ${item.installmentNumber}/${item.totalInstallments} na fatura Nubank; gera esta e as ${remainingCount - 1} parcela(s) futura(s) para manter a projeção correta.`,
        fingerprint: item.fingerprint,
        payload: {
          accountId: recon.targetAccountId,
          description: item.description,
          amount: item.amount,
          date: item.date,
          installmentNumber: item.installmentNumber,
          totalInstallments: item.totalInstallments,
          transactionType: item.type,
        },
      });
    } else {
      const desc =
        item.installmentNumber && item.totalInstallments
          ? `${item.description} (${item.installmentNumber}/${item.totalInstallments})`
          : item.description;
      actions.push({
        id: makeId('act'),
        type: 'add_transaction',
        summary: `${item.type === 'receita' ? '+' : '-'}R$ ${item.amount.toFixed(2)} · ${desc} (${item.date})`,
        rationale: `Presente no arquivo Nubank (${recon.parsed.fileName ?? recon.parsed.format}) e ausente no Horizonte.`,
        fingerprint: item.fingerprint,
        payload: {
          transaction: {
            description: desc,
            amount: item.amount,
            type: item.type,
            date: toIsoMidday(item.date),
            accountId: recon.targetAccountId,
            paymentMethod: isCreditCard ? 'credito' : item.paymentMethod,
            paid: !isCreditCard,
            recurrence: 'unica',
            installmentNumber: item.installmentNumber,
            totalInstallments: item.totalInstallments,
            notes: item.notes,
          },
        },
      });
    }
  }

  const batch: ReviewBatch = {
    id: makeId('batch'),
    title: options?.title ?? `Importação Nubank (${recon.parsed.fileName ?? recon.parsed.format})`,
    summary: `${actions.length} lançamento(s) novo(s), ${recon.alreadyImported.length + recon.matchedExisting.length} já conciliado(s), ${recon.possibleDuplicates.length} possível(is) duplicata(s).`,
    source: 'nubank_import',
    createdAt: new Date().toISOString(),
    status: 'pending',
    actions,
  };

  batch.impact = simulateReviewBatchImpact(db, desktopState, batch, options?.today ?? new Date());
  return batch;
}
