import type { Account, Transaction } from '@/constants/types';
import {
  type BackupDataV2,
  type BackupEnvelopeV2,
  validateBackup,
} from '@/lib/backupSchema';
import { recalculateAccumulated } from '@/lib/goalUtils';
import type { ConflictPolicy, SyncConflictItem, SyncMode, SyncPreview } from './types';

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function totalCashBalance(data: BackupDataV2): number {
  return roundMoney(
    data.accounts
      .filter((a) => a.type !== 'cartao_credito')
      .reduce((sum, a) => sum + a.balance, 0),
  );
}

function txSignature(tx: Transaction): string {
  return JSON.stringify({
    description: tx.description,
    amount: roundMoney(tx.amount),
    type: tx.type,
    date: tx.date.slice(0, 10),
    accountId: tx.accountId,
    targetAccountId: tx.targetAccountId ?? tx.toAccountId ?? null,
    paymentMethod: tx.paymentMethod ?? 'debito',
    paid: tx.paid,
    installmentNumber: tx.installmentNumber ?? null,
    totalInstallments: tx.totalInstallments ?? null,
    tripId: tx.tripId ?? null,
  });
}

function formatTxShort(tx: Transaction): string {
  const sign = tx.type === 'receita' ? '+' : '-';
  return `${tx.date.slice(0, 10)} · ${sign}R$ ${tx.amount.toFixed(2)} · ${tx.description || '(sem descrição)'} · ${tx.paid ? 'pago' : 'pendente'}`;
}

function adjustBalanceForTx(accounts: Account[], tx: Transaction, multiplier: 1 | -1) {
  const src = accounts.find((a) => a.id === tx.accountId);
  const isCredit = src?.type === 'cartao_credito' || tx.paymentMethod === 'credito';
  if (!tx.paid || isCredit) return;

  if (tx.type === 'transferencia') {
    if (src && src.type !== 'cartao_credito') {
      src.balance = roundMoney(src.balance - tx.amount * multiplier);
    }
    const targetId = tx.targetAccountId || tx.toAccountId;
    const dst = accounts.find((a) => a.id === targetId);
    if (dst && dst.type !== 'cartao_credito') {
      dst.balance = roundMoney(dst.balance + tx.amount * multiplier);
    }
    return;
  }

  if (src && src.type !== 'cartao_credito') {
    const delta = tx.type === 'receita' ? tx.amount : -tx.amount;
    src.balance = roundMoney(src.balance + delta * multiplier);
  }
}

function syncGoalDepositForTx(data: BackupDataV2, tx: Transaction) {
  if (!tx.paid || tx.type !== 'transferencia' || !data.savingsGoals) return;
  if (tx.targetAccountId?.startsWith('goal_')) {
    const goalId = tx.targetAccountId.slice(5);
    const depId = `tx_${tx.id}`;
    if (!data.savingsGoals.deposits.some((d) => d.id === depId)) {
      data.savingsGoals.deposits.push({
        id: depId,
        goalId,
        amount: tx.amount,
        date: tx.date,
        accountId: tx.accountId,
        source: 'manual',
      });
    }
    const goal = data.savingsGoals.goals.find((g) => g.id === goalId);
    if (goal) {
      goal.accumulatedAmount = recalculateAccumulated(
        data.savingsGoals.deposits.filter((d) => d.goalId === goalId),
      );
    }
  } else if (tx.accountId.startsWith('goal_')) {
    const goalId = tx.accountId.slice(5);
    const depId = `tx_withdraw_${tx.id}`;
    if (!data.savingsGoals.deposits.some((d) => d.id === depId)) {
      data.savingsGoals.deposits.push({
        id: depId,
        goalId,
        amount: -tx.amount,
        date: tx.date,
        accountId: tx.targetAccountId,
        source: 'manual',
      });
    }
    const goal = data.savingsGoals.goals.find((g) => g.id === goalId);
    if (goal) {
      goal.accumulatedAmount = recalculateAccumulated(
        data.savingsGoals.deposits.filter((d) => d.goalId === goalId),
      );
    }
  }
}

export function computeSyncMerge(
  desktopEnvelope: BackupEnvelopeV2,
  mobileEnvelope: BackupEnvelopeV2,
  options: {
    mode: SyncMode;
    conflictPolicy?: ConflictPolicy;
    lastSyncedTxIds?: string[];
  },
): { mergedEnvelope: BackupEnvelopeV2; preview: SyncPreview } {
  const desktopData = validateBackup(desktopEnvelope);
  const mobileData = validateBackup(mobileEnvelope);
  const conflictPolicy: ConflictPolicy = options.conflictPolicy ?? 'prefer_desktop';
  const lastSyncedSet = new Set(options.lastSyncedTxIds ?? []);

  const desktopCashBefore = totalCashBalance(desktopData);
  const mobileCashBefore = totalCashBalance(mobileData);

  // Mode 1: Desktop -> Mobile (authoritative Desktop snapshot)
  if (options.mode === 'desktop_to_mobile') {
    const desktopIds = new Set(desktopData.transactions.map((t) => t.id));
    const mobileIds = new Set(mobileData.transactions.map((t) => t.id));
    const addedFromDesktopCount = desktopData.transactions.filter((t) => !mobileIds.has(t.id)).length;
    const deletedOnDesktopCount = mobileData.transactions.filter((t) => !desktopIds.has(t.id)).length;
    const mergedEnvelope: BackupEnvelopeV2 = {
      version: '2.0',
      timestamp: new Date().toISOString(),
      data: clone(desktopData),
    };
    return {
      mergedEnvelope,
      preview: {
        mode: options.mode,
        conflictPolicy,
        desktopTxCount: desktopData.transactions.length,
        mobileTxCount: mobileData.transactions.length,
        mergedTxCount: mergedEnvelope.data.transactions.length,
        addedFromMobileCount: 0,
        addedFromDesktopCount,
        deletedOnDesktopCount,
        deletedOnMobileCount: 0,
        conflicts: [],
        desktopCashBalanceBefore: desktopCashBefore,
        mobileCashBalanceBefore: mobileCashBefore,
        mergedCashBalance: desktopCashBefore,
      },
    };
  }

  // Mode 2: Mobile -> Desktop (authoritative Mobile snapshot)
  if (options.mode === 'mobile_to_desktop') {
    const desktopIds = new Set(desktopData.transactions.map((t) => t.id));
    const mobileIds = new Set(mobileData.transactions.map((t) => t.id));
    const addedFromMobileCount = mobileData.transactions.filter((t) => !desktopIds.has(t.id)).length;
    const deletedOnMobileCount = desktopData.transactions.filter((t) => !mobileIds.has(t.id)).length;
    const mergedEnvelope: BackupEnvelopeV2 = {
      version: '2.0',
      timestamp: new Date().toISOString(),
      data: clone(mobileData),
    };
    return {
      mergedEnvelope,
      preview: {
        mode: options.mode,
        conflictPolicy,
        desktopTxCount: desktopData.transactions.length,
        mobileTxCount: mobileData.transactions.length,
        mergedTxCount: mergedEnvelope.data.transactions.length,
        addedFromMobileCount,
        addedFromDesktopCount: 0,
        deletedOnDesktopCount: 0,
        deletedOnMobileCount,
        conflicts: [],
        desktopCashBalanceBefore: desktopCashBefore,
        mobileCashBalanceBefore: mobileCashBefore,
        mergedCashBalance: mobileCashBefore,
      },
    };
  }

  // Mode 3: Smart Merge (Desktop as reconciled base + incremental new/edited items from Mobile)
  const merged = clone(desktopData);
  const desktopTxMap = new Map(desktopData.transactions.map((t) => [t.id, t]));
  const mobileTxMap = new Map(mobileData.transactions.map((t) => [t.id, t]));

  // Union new accounts created only on Mobile
  const mergedAccountIds = new Set(merged.accounts.map((a) => a.id));
  for (const mobAcc of mobileData.accounts) {
    if (!mergedAccountIds.has(mobAcc.id)) {
      merged.accounts.push(clone(mobAcc));
      mergedAccountIds.add(mobAcc.id);
    }
  }

  // Union new goals / deposits / recurrences created only on Mobile
  if (mobileData.savingsGoals) {
    merged.savingsGoals ??= { goals: [], deposits: [], recurrences: [] };
    const goalIds = new Set(merged.savingsGoals.goals.map((g) => g.id));
    for (const g of mobileData.savingsGoals.goals) {
      if (!goalIds.has(g.id)) {
        merged.savingsGoals.goals.push(clone(g));
        goalIds.add(g.id);
      }
    }
    const depIds = new Set(merged.savingsGoals.deposits.map((d) => d.id));
    for (const d of mobileData.savingsGoals.deposits) {
      if (!depIds.has(d.id)) {
        merged.savingsGoals.deposits.push(clone(d));
        depIds.add(d.id);
      }
    }
  }

  // Union new trips created only on Mobile
  if (mobileData.trips && mobileData.trips.length > 0) {
    merged.trips ??= [];
    const tripIds = new Set(merged.trips.map((t) => t.id));
    for (const tr of mobileData.trips) {
      if (!tripIds.has(tr.id)) {
        merged.trips.push(clone(tr));
        tripIds.add(tr.id);
      }
    }
  }

  let addedFromMobileCount = 0;
  let addedFromDesktopCount = 0;
  let deletedOnDesktopCount = 0;
  let deletedOnMobileCount = 0;
  const conflicts: SyncConflictItem[] = [];

  // 1. Inspect transactions present on Desktop
  for (const dTx of desktopData.transactions) {
    const mTx = mobileTxMap.get(dTx.id);
    if (!mTx) {
      if (lastSyncedSet.has(dTx.id)) {
        // Existed at last sync, deleted on Mobile -> remove from merged and reverse cash delta
        const idx = merged.transactions.findIndex((t) => t.id === dTx.id);
        if (idx >= 0) {
          merged.transactions.splice(idx, 1);
          adjustBalanceForTx(merged.accounts, dTx, -1);
          deletedOnMobileCount++;
        }
      } else {
        // New on Desktop since last sync -> kept in merged
        addedFromDesktopCount++;
      }
      continue;
    }

    // Present on both sides -> check for divergence
    if (txSignature(dTx) !== txSignature(mTx)) {
      conflicts.push({
        transactionId: dTx.id,
        description: dTx.description || mTx.description || '(sem descrição)',
        desktopSummary: formatTxShort(dTx),
        mobileSummary: formatTxShort(mTx),
      });
      if (conflictPolicy === 'prefer_mobile') {
        const idx = merged.transactions.findIndex((t) => t.id === dTx.id);
        if (idx >= 0) {
          adjustBalanceForTx(merged.accounts, dTx, -1);
          merged.transactions[idx] = clone(mTx);
          adjustBalanceForTx(merged.accounts, mTx, 1);
          syncGoalDepositForTx(merged, mTx);
        }
      }
    }
  }

  // 2. Inspect transactions present ONLY on Mobile
  for (const mTx of mobileData.transactions) {
    if (desktopTxMap.has(mTx.id)) continue;
    if (lastSyncedSet.has(mTx.id)) {
      // Existed at last sync and was deliberately deleted on Desktop -> do NOT resurrect
      deletedOnDesktopCount++;
      continue;
    }
    // Truly new transaction created on Mobile!
    merged.transactions.push(clone(mTx));
    adjustBalanceForTx(merged.accounts, mTx, 1);
    syncGoalDepositForTx(merged, mTx);
    addedFromMobileCount++;
  }

  const validatedMerged = validateBackup({ version: '2.0', data: merged });
  const mergedEnvelope: BackupEnvelopeV2 = {
    version: '2.0',
    timestamp: new Date().toISOString(),
    data: validatedMerged,
  };

  return {
    mergedEnvelope,
    preview: {
      mode: options.mode,
      conflictPolicy,
      desktopTxCount: desktopData.transactions.length,
      mobileTxCount: mobileData.transactions.length,
      mergedTxCount: validatedMerged.transactions.length,
      addedFromMobileCount,
      addedFromDesktopCount,
      deletedOnDesktopCount,
      deletedOnMobileCount,
      conflicts,
      desktopCashBalanceBefore: desktopCashBefore,
      mobileCashBalanceBefore: mobileCashBefore,
      mergedCashBalance: totalCashBalance(validatedMerged),
    },
  };
}
