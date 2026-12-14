import * as fs from 'fs';
import * as path from 'path';
import { validateBackup } from '@/lib/backupSchema';
import { FileStore } from '@/lib/desktop/fileStore';
import type { ReviewAction, ReviewBatch } from '@/lib/desktop/types';
import { projectHorizon } from '@/lib/horizonProjection';
import { parseNubankContent } from '@/lib/importers/nubank';
import { analyzePlan, DEFAULT_PLANNING, scenarioTransactions, type Scenario } from '@/lib/planning';
import {
  analyzeFinancialGaps,
  applyReviewBatchToDb,
  buildImportReviewBatch,
  reconcileWithNubank,
  simulateReviewBatchImpact,
} from '@/lib/reconciliation/gapAnalyzer';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';

function makeBatchId() {
  return `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeActionId(idx: number) {
  return `act_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createHorizonteHandlers(store: FileStore) {
  return {
    async getOverview() {
      const [db, state, info] = await Promise.all([
        store.readDb(),
        store.readDesktopState(),
        store.getInfo(),
      ]);

      const cashAccounts = db.data.accounts.filter((a) => a.type !== 'cartao_credito');
      const creditCards = db.data.accounts.filter((a) => a.type === 'cartao_credito');
      const totalCashBalance = Math.round(cashAccounts.reduce((s, a) => s + a.balance, 0) * 100) / 100;

      const unpaidCardTotals: Record<string, number> = {};
      for (const tx of db.data.transactions) {
        if (!tx.paid && tx.paymentMethod === 'credito') {
          const sign = tx.type === 'receita' ? -1 : 1;
          unpaidCardTotals[tx.accountId] =
            Math.round(((unpaidCardTotals[tx.accountId] ?? 0) + tx.amount * sign) * 100) / 100;
        }
      }

      return {
        dataDir: info.dataDir,
        inboxDir: info.inboxDir,
        dbTimestamp: db.timestamp,
        snapshotCount: info.snapshotCount,
        pendingReviewBatches: state.reviewBatches.filter((b) => b.status === 'pending').length,
        totalCashBalance,
        accounts: db.data.accounts.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          balance: a.balance,
          closingDay: a.closingDay,
          dueDay: a.dueDay,
          creditLimit: a.creditLimit,
          unpaidCreditTotal: a.type === 'cartao_credito' ? (unpaidCardTotals[a.id] ?? 0) : undefined,
        })),
        goalsCount: db.data.savingsGoals?.goals.length ?? 0,
        goalsTotalSaved:
          Math.round(
            (db.data.savingsGoals?.goals.reduce((s, g) => s + g.accumulatedAmount, 0) ?? 0) * 100,
          ) / 100,
        tripsCount: db.data.trips?.length ?? 0,
        transactionsCount: db.data.transactions.length,
        creditCardCount: creditCards.length,
        planning: db.data.planning ?? DEFAULT_PLANNING,
      };
    },

    async queryTransactions(filters: {
      accountId?: string;
      startDate?: string;
      endDate?: string;
      type?: 'receita' | 'despesa' | 'transferencia';
      paymentMethod?: 'debito' | 'credito';
      paid?: boolean;
      search?: string;
      minAmount?: number;
      maxAmount?: number;
      limit?: number;
    }) {
      const db = await store.readDb();
      const searchLower = filters.search?.trim().toLowerCase();
      const filtered = db.data.transactions
        .filter((tx) => {
          if (filters.accountId && tx.accountId !== filters.accountId) return false;
          const ymd = tx.date.slice(0, 10);
          if (filters.startDate && ymd < filters.startDate) return false;
          if (filters.endDate && ymd > filters.endDate) return false;
          if (filters.type && tx.type !== filters.type) return false;
          if (filters.paymentMethod && tx.paymentMethod !== filters.paymentMethod) return false;
          if (filters.paid !== undefined && tx.paid !== filters.paid) return false;
          if (filters.minAmount !== undefined && tx.amount < filters.minAmount) return false;
          if (filters.maxAmount !== undefined && tx.amount > filters.maxAmount) return false;
          if (
            searchLower &&
            !tx.description.toLowerCase().includes(searchLower) &&
            !(tx.notes ?? '').toLowerCase().includes(searchLower)
          ) {
            return false;
          }
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date));

      const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
      return {
        totalMatched: filtered.length,
        returned: Math.min(filtered.length, limit),
        transactions: filtered.slice(0, limit),
      };
    },

    async getProjection(params: { days?: number; referenceDate?: string }) {
      const db = await store.readDb();
      const today = params.referenceDate ? new Date(`${params.referenceDate}T12:00:00`) : new Date();
      const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const horizonDays = Math.min(Math.max(params.days ?? 90, 7), 180);

      const activeAccountIds =
        db.data.activeAccounts && db.data.activeAccounts.length > 0
          ? db.data.activeAccounts
          : db.data.accounts.filter((a) => a.type !== 'cartao_credito').map((a) => a.id);
      const activeGoalIdSet = new Set(db.data.activeGoals ?? []);
      const goals = db.data.savingsGoals?.goals ?? [];

      const activeBalance =
        db.data.accounts
          .filter((a) => activeAccountIds.includes(a.id) && a.type !== 'cartao_credito')
          .reduce((s, a) => s + a.balance, 0) +
        goals.filter((g) => activeGoalIdSet.has(g.id)).reduce((s, g) => s + g.accumulatedAmount, 0);

      const budgets = db.data.monthlyBudgets ?? {};
      const indexes = buildTransactionIndexes(db.data.transactions);
      const proj = projectHorizon({
        transactions: db.data.transactions,
        transactionIndexes: indexes,
        accounts: db.data.accounts,
        selectedAccountIds: activeAccountIds,
        activeGoalIdSet,
        activeBalance,
        year: startOfToday.getFullYear(),
        month: startOfToday.getMonth(),
        startOfToday,
        getEffectiveBudget: (y, m) => budgets[`${y}-${String(m + 1).padStart(2, '0')}`] ?? 0,
      });

      const futureDays = Object.values(proj.resultsMap)
        .flat()
        .filter((d) => {
          const dt = new Date(d.fullDate);
          const diff = Math.floor((dt.getTime() - startOfToday.getTime()) / 86_400_000);
          return diff >= 0 && diff < horizonDays;
        })
        .sort((a, b) => a.fullDate.localeCompare(b.fullDate));

      const reserve = db.data.planning?.minimumReserve ?? DEFAULT_PLANNING.minimumReserve;
      const plan = analyzePlan(futureDays, reserve, startOfToday);

      return {
        referenceDate: startOfToday.toISOString().slice(0, 10),
        horizonDays: futureDays.length,
        activeBalance: Math.round(activeBalance * 100) / 100,
        minimumReserve: reserve,
        availableToday: plan.available,
        availableDaily: plan.daily,
        minimumBalance: Math.round(plan.minimum * 100) / 100,
        criticalDate: plan.critical?.fullDate?.slice(0, 10) ?? null,
        drivers: plan.drivers,
        dailyTimeline: futureDays.map((d) => ({
          date: d.fullDate.slice(0, 10),
          balance: Math.round(d.balance * 100) / 100,
          income: Math.round(d.income * 100) / 100,
          expense: Math.round(d.expense * 100) / 100,
          creditExpense: Math.round(d.creditExpense * 100) / 100,
          dailyPlan: Math.round(d.dailyPlan * 100) / 100,
        })),
      };
    },

    async simulateScenario(scenario: Scenario & { referenceDate?: string }) {
      const db = await store.readDb();
      const today = scenario.referenceDate ? new Date(`${scenario.referenceDate}T12:00:00`) : new Date();
      const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const simulatedTxs = scenarioTransactions(scenario);

      const run = (txs: typeof db.data.transactions) => {
        const activeAccountIds =
          db.data.activeAccounts && db.data.activeAccounts.length > 0
            ? db.data.activeAccounts
            : db.data.accounts.filter((a) => a.type !== 'cartao_credito').map((a) => a.id);
        const activeGoalIdSet = new Set(db.data.activeGoals ?? []);
        const goals = db.data.savingsGoals?.goals ?? [];
        const activeBalance =
          db.data.accounts
            .filter((a) => activeAccountIds.includes(a.id) && a.type !== 'cartao_credito')
            .reduce((s, a) => s + a.balance, 0) +
          goals.filter((g) => activeGoalIdSet.has(g.id)).reduce((s, g) => s + g.accumulatedAmount, 0);
        const budgets = db.data.monthlyBudgets ?? {};
        const proj = projectHorizon({
          transactions: txs,
          transactionIndexes: buildTransactionIndexes(txs),
          accounts: db.data.accounts,
          selectedAccountIds: activeAccountIds,
          activeGoalIdSet,
          activeBalance,
          year: startOfToday.getFullYear(),
          month: startOfToday.getMonth(),
          startOfToday,
          getEffectiveBudget: (y, m) => budgets[`${y}-${String(m + 1).padStart(2, '0')}`] ?? 0,
        });
        const futureDays = Object.values(proj.resultsMap)
          .flat()
          .filter((d) => {
            const dt = new Date(d.fullDate);
            const diff = Math.floor((dt.getTime() - startOfToday.getTime()) / 86_400_000);
            return diff >= 0 && diff < 90;
          });
        const reserve = db.data.planning?.minimumReserve ?? DEFAULT_PLANNING.minimumReserve;
        return analyzePlan(futureDays, reserve, startOfToday);
      };

      const base = run(db.data.transactions);
      const after = run([...db.data.transactions, ...simulatedTxs]);

      return {
        generatedInstallments: simulatedTxs.length,
        original: {
          minimumBalance: Math.round(base.minimum * 100) / 100,
          criticalDate: base.critical?.fullDate?.slice(0, 10) ?? null,
          availableToday: base.available,
        },
        simulated: {
          minimumBalance: Math.round(after.minimum * 100) / 100,
          criticalDate: after.critical?.fullDate?.slice(0, 10) ?? null,
          availableToday: after.available,
        },
        deltaMinimumBalance: Math.round((after.minimum - base.minimum) * 100) / 100,
      };
    },

    async listInboxFiles() {
      const files = await store.listInboxFiles();
      return { inboxDir: store.inboxDir, files };
    },

    async parseNubankFile(params: {
      filePath?: string;
      inboxFileName?: string;
      content?: string;
      fileName?: string;
      targetAccountId?: string;
      proposeImportBatch?: boolean;
      createMissingFutureInstallments?: boolean;
    }) {
      let rawContent = params.content;
      let resolvedName = params.fileName;

      if (!rawContent && params.inboxFileName) {
        const file = store.readInboxFile(params.inboxFileName);
        rawContent = file.content;
        resolvedName = file.fileName;
      } else if (!rawContent && params.filePath) {
        if (!fs.existsSync(params.filePath)) {
          throw new Error(`Arquivo não encontrado: ${params.filePath}`);
        }
        rawContent = fs.readFileSync(params.filePath, 'utf8');
        resolvedName = resolvedName ?? path.basename(params.filePath);
      }

      if (!rawContent) {
        throw new Error('Informe filePath, inboxFileName ou content.');
      }

      const parsed = parseNubankContent(rawContent, resolvedName);
      if (!params.targetAccountId) {
        return { parsed };
      }

      const [db, state] = await Promise.all([store.readDb(), store.readDesktopState()]);
      const reconciliation = reconcileWithNubank(db.data, state, parsed, params.targetAccountId);

      let proposedBatch: ReviewBatch | undefined;
      if (params.proposeImportBatch && reconciliation.missingInHorizonte.length > 0) {
        proposedBatch = buildImportReviewBatch(db.data, state, reconciliation, {
          createMissingFutureInstallments: params.createMissingFutureInstallments ?? true,
        });
        state.reviewBatches.unshift(proposedBatch);
        await store.writeDesktopState(state);
      }

      return {
        parsed: {
          format: parsed.format,
          fileName: parsed.fileName,
          statementBalance: parsed.statementBalance,
          statementBalanceDate: parsed.statementBalanceDate,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          totalRows: parsed.transactions.length,
          warnings: parsed.warnings,
        },
        reconciliation: {
          targetAccountId: reconciliation.targetAccountId,
          alreadyImportedCount: reconciliation.alreadyImported.length,
          matchedExistingCount: reconciliation.matchedExisting.length,
          missingInHorizonteCount: reconciliation.missingInHorizonte.length,
          possibleDuplicatesCount: reconciliation.possibleDuplicates.length,
          missingInBankCount: reconciliation.missingInBank.length,
          skippedInvoicePaymentsCount: reconciliation.skippedInvoicePayments.length,
          missingInHorizonte: reconciliation.missingInHorizonte,
          possibleDuplicates: reconciliation.possibleDuplicates.map((d) => ({
            parsed: d.parsed,
            candidateTxId: d.candidateTx.id,
            candidateDescription: d.candidateTx.description,
            candidateDate: d.candidateTx.date,
            reason: d.reason,
          })),
          missingInBank: reconciliation.missingInBank.map((t) => ({
            id: t.id,
            date: t.date,
            description: t.description,
            amount: t.amount,
            paid: t.paid,
          })),
        },
        proposedBatch,
      };
    },

    async analyzeGaps(params?: {
      realBalancesByAccountId?: Record<string, number>;
      nubankFilePath?: string;
      nubankInboxFileName?: string;
      targetAccountId?: string;
      referenceDate?: string;
    }) {
      const [db, state] = await Promise.all([store.readDb(), store.readDesktopState()]);
      let reconciliation;
      if ((params?.nubankFilePath || params?.nubankInboxFileName) && params?.targetAccountId) {
        const content = params.nubankInboxFileName
          ? store.readInboxFile(params.nubankInboxFileName).content
          : fs.readFileSync(params.nubankFilePath!, 'utf8');
        const fileName = params.nubankInboxFileName ?? path.basename(params.nubankFilePath!);
        const parsed = parseNubankContent(content, fileName);
        reconciliation = reconcileWithNubank(db.data, state, parsed, params.targetAccountId);
      }

      const today = params?.referenceDate ? new Date(`${params.referenceDate}T12:00:00`) : new Date();
      return analyzeFinancialGaps(db.data, state, {
        today,
        realBalancesByAccountId: params?.realBalancesByAccountId,
        reconciliation,
      });
    },

    async proposeChanges(params: {
      title: string;
      summary: string;
      actions: (Omit<ReviewAction, 'id'> & { id?: string })[];
    }) {
      const [db, state] = await Promise.all([store.readDb(), store.readDesktopState()]);
      const batch: ReviewBatch = {
        id: makeBatchId(),
        title: params.title,
        summary: params.summary,
        source: 'mcp',
        createdAt: new Date().toISOString(),
        status: 'pending',
        actions: params.actions.map((a, idx) => ({
          ...a,
          id: a.id || makeActionId(idx),
        })),
      };
      batch.impact = simulateReviewBatchImpact(db.data, state, batch);
      state.reviewBatches.unshift(batch);
      await store.writeDesktopState(state);
      return batch;
    },

    async listReviewBatches(status?: 'pending' | 'applied' | 'rejected') {
      const state = await store.readDesktopState();
      const batches = status
        ? state.reviewBatches.filter((b) => b.status === status)
        : state.reviewBatches;
      return { total: batches.length, batches };
    },

    async applyReviewBatch(params: { batchId: string; selectedActionIds?: string[] }) {
      const { result, snapshotId } = await store.mutateAll(
        (db, state) => {
          const idx = state.reviewBatches.findIndex((b) => b.id === params.batchId);
          if (idx < 0) {
            throw new Error(`Lote de revisão não encontrado: ${params.batchId}`);
          }
          const batch = state.reviewBatches[idx];
          if (batch.status !== 'pending') {
            throw new Error(`Lote ${params.batchId} já está com status "${batch.status}".`);
          }

          const { nextDb, nextDesktopState, appliedActionIds, counts } = applyReviewBatchToDb(
            db.data,
            state,
            batch,
            params.selectedActionIds,
          );

          const updatedBatch: ReviewBatch = {
            ...batch,
            status: 'applied',
            appliedAt: new Date().toISOString(),
            appliedActionIds,
          };
          nextDesktopState.reviewBatches[idx] = updatedBatch;

          return {
            db: { version: '2.0', timestamp: new Date().toISOString(), data: nextDb },
            state: nextDesktopState,
            result: { batch: updatedBatch, counts },
          };
        },
        `apply-${params.batchId}`,
      );

      // Persist snapshot reference on the applied batch
      if (snapshotId) {
        const state = await store.readDesktopState();
        const b = state.reviewBatches.find((item) => item.id === params.batchId);
        if (b) {
          b.snapshotIdBeforeApply = snapshotId;
          await store.writeDesktopState(state);
        }
      }

      return { ...result, snapshotId };
    },

    async rejectReviewBatch(batchId: string) {
      const state = await store.readDesktopState();
      const batch = state.reviewBatches.find((b) => b.id === batchId);
      if (!batch) throw new Error(`Lote não encontrado: ${batchId}`);
      batch.status = 'rejected';
      batch.rejectedAt = new Date().toISOString();
      await store.writeDesktopState(state);
      return batch;
    },

    async rollbackSnapshot(snapshotId?: string) {
      const snapshots = await store.listSnapshots();
      if (!snapshotId) {
        return { snapshots };
      }
      await store.rollbackSnapshot(snapshotId);
      return { restoredSnapshotId: snapshotId };
    },

    async backupV2(params: { action: 'export' | 'import'; filePath: string }) {
      if (params.action === 'export') {
        const db = await store.readDb();
        fs.mkdirSync(path.dirname(params.filePath), { recursive: true });
        fs.writeFileSync(params.filePath, JSON.stringify(db, null, 2), 'utf8');
        return { exportedTo: params.filePath, transactionsCount: db.data.transactions.length };
      }
      if (!fs.existsSync(params.filePath)) {
        throw new Error(`Arquivo de backup não encontrado: ${params.filePath}`);
      }
      const raw = JSON.parse(fs.readFileSync(params.filePath, 'utf8'));
      const data = validateBackup(raw);
      const snap = await store.createSnapshot('before-backup-import');
      await store.writeDb({ version: '2.0', timestamp: new Date().toISOString(), data });
      return {
        importedFrom: params.filePath,
        snapshotIdBeforeImport: snap.id,
        accountsCount: data.accounts.length,
        transactionsCount: data.transactions.length,
      };
    },
  };
}
