import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createEmptyBackupEnvelope } from '@/lib/backupSchema';
import { FileStore } from '@/lib/desktop/fileStore';
import { createHorizonteHandlers } from './handlers';

describe('horizonte-mcp handlers (E2E against FileStore)', () => {
  let tempDir: string;
  let store: FileStore;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'horizonte-mcp-test-'));
    store = new FileStore(tempDir);
    const seed = createEmptyBackupEnvelope();
    seed.data.accounts = [
      { id: 'nu-bank', name: 'NuConta', balance: 2500, type: 'corrente', color: '#820AD1', icon: 'wallet' },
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
    seed.data.planning = { minimumReserve: 1500, alertsEnabled: false, leadDays: 3 };
    await store.writeDb(seed);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('executes full agent workflow: inbox -> parse Nubank -> propose batch -> apply -> rollback', async () => {
    const handlers = createHorizonteHandlers(store);

    // 1. Drop a Nubank CSV in inbox/
    const csvPath = path.join(store.inboxDir, 'fatura-nov.csv');
    fs.writeFileSync(
      csvPath,
      `date,title,amount\n2026-11-03,Amazon - Parcela 2/4,300.00\n2026-11-05,Supermercado,450.00\n`,
      'utf8',
    );

    const inbox = await handlers.listInboxFiles();
    expect(inbox.files).toHaveLength(1);
    expect(inbox.files[0].fileName).toBe('fatura-nov.csv');

    // 2. Parse & auto-propose import batch
    const parsedRes = await handlers.parseNubankFile({
      inboxFileName: 'fatura-nov.csv',
      targetAccountId: 'nu-card',
      proposeImportBatch: true,
      createMissingFutureInstallments: true,
    });
    expect(parsedRes.reconciliation?.missingInHorizonteCount).toBe(2);
    expect(parsedRes.proposedBatch).toBeDefined();

    // 3. Apply batch via MCP (creates snapshot automatically)
    const applied = await handlers.applyReviewBatch({ batchId: parsedRes.proposedBatch!.id });
    expect(applied.batch.status).toBe('applied');
    expect(applied.snapshotId).toBeDefined();

    const overviewAfter = await handlers.getOverview();
    // 3 installments (2/4, 3/4, 4/4) + 1 Supermercado = 4 transactions; credit card balance MUST remain 0
    expect(overviewAfter.transactionsCount).toBe(4);
    expect(overviewAfter.accounts.find((a) => a.id === 'nu-card')?.balance).toBe(0);

    // 4. Rollback snapshot restores clean state (0 transactions)
    await handlers.rollbackSnapshot(applied.snapshotId!);
    const overviewRestored = await handlers.getOverview();
    expect(overviewRestored.transactionsCount).toBe(0);
  });

  it('analyzes gaps and simulates scenarios without mutating persisted data', async () => {
    const handlers = createHorizonteHandlers(store);

    const gaps = await handlers.analyzeGaps({
      realBalancesByAccountId: { 'nu-bank': 2000 },
      referenceDate: '2026-11-10',
    });
    expect(gaps.gaps.some((g) => g.type === 'balance_gap')).toBe(true);

    const sim = await handlers.simulateScenario({
      type: 'despesa',
      amount: 1200,
      date: '2026-11-12',
      installments: 2,
      accountId: 'nu-card',
      paymentMethod: 'credito',
      referenceDate: '2026-11-10',
    });
    expect(sim.generatedInstallments).toBe(2);
    expect(sim.deltaMinimumBalance).toBeLessThan(0);

    // Verify zero transactions were written by simulation
    const overview = await handlers.getOverview();
    expect(overview.transactionsCount).toBe(0);
  });

  it('exports and re-imports Backup JSON v2.0 compatible with Android', async () => {
    const handlers = createHorizonteHandlers(store);
    const backupFile = path.join(tempDir, 'android-backup.json');

    const exp = await handlers.backupV2({ action: 'export', filePath: backupFile });
    expect(fs.existsSync(exp.exportedTo!)).toBe(true);

    // Mutate DB and re-import backup
    const proposed = await handlers.proposeChanges({
      title: 'Ajuste teste',
      summary: 'Teste',
      actions: [
        {
          type: 'adjust_balance',
          summary: 'Ajustar para 5000',
          rationale: 'Teste',
          payload: { accountId: 'nu-bank', targetBalance: 5000 },
        },
      ],
    });
    await handlers.applyReviewBatch({ batchId: proposed.id });
    expect((await handlers.getOverview()).totalCashBalance).toBe(5000);

    await handlers.backupV2({ action: 'import', filePath: backupFile });
    expect((await handlers.getOverview()).totalCashBalance).toBe(2500);
  });
});
