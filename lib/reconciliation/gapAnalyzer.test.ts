import { createEmptyBackupData } from '@/lib/backupSchema';
import type { DesktopState, ReviewBatch } from '@/lib/desktop/types';
import { parseNubankContent } from '@/lib/importers/nubank';
import {
  analyzeFinancialGaps,
  applyReviewBatchToDb,
  buildImportReviewBatch,
  reconcileWithNubank,
  simulateReviewBatchImpact,
} from './gapAnalyzer';

function makeEmptyDesktopState(): DesktopState {
  return {
    version: '1.0',
    importedFiles: [],
    externalTxMap: {},
    reviewBatches: [],
  };
}

describe('Gap Analyzer & Reconciliation Engine', () => {
  it('reconciles Nubank CSV against Horizonte transactions and avoids duplicates', () => {
    const db = createEmptyBackupData();
    db.accounts = [
      { id: 'nu-bank', name: 'NuConta', balance: 4000, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    db.transactions = [
      {
        id: 'tx-existing-sal',
        description: 'Transferência recebida pelo Pix - Empresa ACME',
        amount: 6200,
        type: 'receita',
        date: '2026-11-05T12:00:00',
        accountId: 'nu-bank',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
      {
        id: 'tx-only-horizonte',
        description: 'Café Esquina',
        amount: 19.5,
        type: 'despesa',
        date: '2026-11-06T12:00:00',
        accountId: 'nu-bank',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
    ];

    const csv = `Data,Valor,Identificador,Descrição
05/11/2026,6200.00,uuid-sal-001,Transferência recebida pelo Pix - Empresa ACME
08/11/2026,-1850.00,uuid-alu-002,Transferência enviada pelo Pix - Imobiliária Central
`;
    const parsed = parseNubankContent(csv, 'nuconta.csv');
    const recon = reconcileWithNubank(db, makeEmptyDesktopState(), parsed, 'nu-bank');

    expect(recon.matchedExisting).toHaveLength(1);
    expect(recon.matchedExisting[0].existingTxId).toBe('tx-existing-sal');
    expect(recon.missingInHorizonte).toHaveLength(1);
    expect(recon.missingInHorizonte[0].amount).toBe(1850);
    expect(recon.missingInBank).toHaveLength(1);
    expect(recon.missingInBank[0].id).toBe('tx-only-horizonte');
  });

  it('detects all key financial gaps: balance drift, overdue unpaid, missing future installments, double-counted invoice, and goal sync gap', () => {
    const db = createEmptyBackupData();
    db.accounts = [
      { id: 'nu-bank', name: 'NuConta', balance: 2000, type: 'corrente', color: '#820AD1', icon: 'wallet' },
      {
        id: 'nu-card',
        name: 'Cartão Nubank',
        balance: 0,
        type: 'cartao_credito',
        color: '#820AD1',
        icon: 'card',
        closingDay: 8,
        dueDay: 15,
      },
    ];
    db.transactions = [
      // Overdue unpaid debit expense
      {
        id: 'tx-overdue',
        description: 'Conta de Luz',
        amount: 250,
        type: 'despesa',
        date: '2026-11-02T12:00:00',
        accountId: 'nu-bank',
        paymentMethod: 'debito',
        paid: false,
        recurrence: 'unica',
      },
      // Incomplete credit installment (3/6 with no 4/6..6/6)
      {
        id: 'tx-inst-3',
        description: 'Monitor Ultrawide (3/6)',
        amount: 420,
        type: 'despesa',
        date: '2026-11-05T12:00:00',
        accountId: 'nu-card',
        paymentMethod: 'credito',
        paid: false,
        recurrence: 'unica',
        installmentNumber: 3,
        totalInstallments: 6,
      },
      // Double-counted invoice payment (wrong label, doesn't start with "Pagamento Fatura")
      {
        id: 'tx-double-inv',
        description: 'Pagamento de fatura Nubank',
        amount: 1200,
        type: 'despesa',
        date: '2026-11-10T12:00:00',
        accountId: 'nu-bank',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
      // Paid transfer to goal with missing GoalDeposit tx_<id>
      {
        id: 'tx-goal-1',
        description: 'Aporte Reserva',
        amount: 600,
        type: 'transferencia',
        date: '2026-11-10T12:00:00',
        accountId: 'nu-bank',
        targetAccountId: 'goal_g1',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
    ];
    db.savingsGoals = {
      goals: [
        {
          id: 'g1',
          name: 'Reserva',
          targetAmount: 10000,
          accumulatedAmount: 0,
          deadline: null,
          icon: 'flag',
          color: '#28734F',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      deposits: [],
      recurrences: [],
    };
    db.planning = { minimumReserve: 2500, alertsEnabled: false, leadDays: 3 };

    const report = analyzeFinancialGaps(db, makeEmptyDesktopState(), {
      today: new Date(2026, 10, 14),
      realBalancesByAccountId: { 'nu-bank': 1750 },
    });

    const types = new Set(report.gaps.map((g) => g.type));
    expect(types.has('balance_gap')).toBe(true);
    expect(types.has('overdue_unpaid')).toBe(true);
    expect(types.has('missing_future_installments')).toBe(true);
    expect(types.has('double_counted_invoice')).toBe(true);
    expect(types.has('goal_sync_gap')).toBe(true);
    expect(types.has('projection_risk')).toBe(true);

    const balanceGap = report.gaps.find((g) => g.type === 'balance_gap')!;
    expect(balanceGap.details.diff).toBe(-250);
    expect(balanceGap.details.explainedByOverdue).toBe(true);
  });

  it('applies review batches respecting credit-card balance invariant and computes impact preview', () => {
    const db = createEmptyBackupData();
    db.accounts = [
      { id: 'nu-bank', name: 'NuConta', balance: 3000, type: 'corrente', color: '#820AD1', icon: 'wallet' },
      {
        id: 'nu-card',
        name: 'Cartão Nubank',
        balance: 0,
        type: 'cartao_credito',
        color: '#820AD1',
        icon: 'card',
        closingDay: 8,
        dueDay: 15,
      },
    ];

    const cardCsv = `date,title,amount
2026-11-03,Amazon - Parcela 3/5,200.00
2026-11-04,Padaria,50.00
`;
    const parsed = parseNubankContent(cardCsv, 'fatura-nov.csv');
    const recon = reconcileWithNubank(db, makeEmptyDesktopState(), parsed, 'nu-card');
    const batch = buildImportReviewBatch(db, makeEmptyDesktopState(), recon, {
      title: 'Importação Fatura Nubank Nov/26',
      createMissingFutureInstallments: true,
      today: new Date(2026, 10, 10),
    });

    expect(batch.actions.length).toBeGreaterThanOrEqual(2);
    expect(batch.impact).toBeDefined();

    const { nextDb, nextDesktopState } = applyReviewBatchToDb(db, makeEmptyDesktopState(), batch);

    // Invariant: credit card account.balance MUST stay 0!
    const card = nextDb.accounts.find((a) => a.id === 'nu-card')!;
    expect(card.balance).toBe(0);

    // Padaria + Amazon 3/5 + future 4/5 and 5/5 should exist
    expect(nextDb.transactions.length).toBe(4);
    expect(Object.keys(nextDesktopState.externalTxMap).length).toBeGreaterThanOrEqual(2);

    // Re-reconciling the exact same CSV is 100% idempotent
    const reconAgain = reconcileWithNubank(nextDb, nextDesktopState, parsed, 'nu-card');
    expect(reconAgain.missingInHorizonte).toHaveLength(0);
    expect(reconAgain.alreadyImported).toHaveLength(2);
  });

  it('creates an auditable Ajuste de Saldo transaction on adjust_balance action', () => {
    const db = createEmptyBackupData();
    db.accounts = [
      { id: 'nu-bank', name: 'NuConta', balance: 1000, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    const batch: ReviewBatch = {
      id: 'batch-adj',
      title: 'Ajuste de saldo NuConta',
      summary: 'Alinhar com extrato real',
      source: 'mcp',
      createdAt: new Date().toISOString(),
      status: 'pending',
      actions: [
        {
          id: 'act-1',
          type: 'adjust_balance',
          summary: 'Ajustar saldo NuConta para R$ 1.250,00',
          rationale: 'Saldo real do extrato OFX',
          payload: { accountId: 'nu-bank', targetBalance: 1250 },
        },
      ],
    };

    const impact = simulateReviewBatchImpact(db, makeEmptyDesktopState(), batch, new Date(2026, 10, 10));
    expect(impact.balanceBefore).toBe(1000);
    expect(impact.balanceAfter).toBe(1250);
    expect(impact.balanceDelta).toBe(250);

    const { nextDb } = applyReviewBatchToDb(db, makeEmptyDesktopState(), batch);
    expect(nextDb.accounts[0].balance).toBe(1250);
    expect(nextDb.transactions).toHaveLength(1);
    expect(nextDb.transactions[0].description).toContain('Ajuste de Saldo');
    expect(nextDb.transactions[0].type).toBe('receita');
    expect(nextDb.transactions[0].amount).toBe(250);
  });
});
