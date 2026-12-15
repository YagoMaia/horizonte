import { createEmptyBackupEnvelope } from '@/lib/backupSchema';
import { computeSyncMerge } from './mergeBackup';

function seedEnvelope(balance: number, cardBalance = 0) {
  const env = createEmptyBackupEnvelope();
  env.data.accounts = [
    { id: 'nu', name: 'NuConta', balance, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    {
      id: 'nu-card',
      name: 'Cartão Nubank',
      balance: cardBalance,
      type: 'cartao_credito',
      color: '#820AD1',
      icon: 'card',
      closingDay: 15,
      dueDay: 22,
    },
  ];
  return env;
}

describe('computeSyncMerge', () => {
  it('merges a new street expense from Mobile onto reconciled Desktop balance without corrupting credit card balance', () => {
    const desktop = seedEnvelope(61.74);
    desktop.data.transactions = [
      {
        id: 'tx-shared',
        description: 'Salário',
        amount: 3000,
        type: 'receita',
        date: '2026-12-05T12:00:00',
        accountId: 'nu',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
      {
        id: 'tx-desktop-only',
        description: 'Gasolina OFX',
        amount: 50,
        type: 'despesa',
        date: '2026-12-14T12:00:00',
        accountId: 'nu',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
    ];

    const mobile = seedEnvelope(130.19);
    mobile.data.transactions = [
      desktop.data.transactions[0],
      {
        id: 'tx-mobile-lunch',
        description: 'Almoço rua',
        amount: 25,
        type: 'despesa',
        date: '2026-12-15T12:00:00',
        accountId: 'nu',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
      {
        id: 'tx-mobile-card',
        description: 'Farmácia cartão',
        amount: 40,
        type: 'despesa',
        date: '2026-12-15T12:00:00',
        accountId: 'nu-card',
        paymentMethod: 'credito',
        paid: false,
        recurrence: 'unica',
      },
    ];

    const { mergedEnvelope, preview } = computeSyncMerge(desktop, mobile, {
      mode: 'smart_merge',
      conflictPolicy: 'prefer_desktop',
      lastSyncedTxIds: ['tx-shared'],
    });

    expect(preview.addedFromMobileCount).toBe(2);
    expect(preview.addedFromDesktopCount).toBe(1);
    expect(preview.conflicts).toHaveLength(0);
    expect(mergedEnvelope.data.transactions).toHaveLength(4);
    // Desktop balance 61.74 - 25.00 mobile debit lunch = 36.74
    expect(mergedEnvelope.data.accounts.find((a) => a.id === 'nu')?.balance).toBe(36.74);
    // Credit card balance invariant: NEVER touched!
    expect(mergedEnvelope.data.accounts.find((a) => a.id === 'nu-card')?.balance).toBe(0);
  });

  it('respects deletions made on Desktop since last sync instead of resurrecting deleted items', () => {
    const desktop = seedEnvelope(100);
    desktop.data.transactions = [];

    const mobile = seedEnvelope(100);
    mobile.data.transactions = [
      {
        id: 'tx-vivo-deleted-on-pc',
        description: 'Conta Vivo (6/6)',
        amount: 64,
        type: 'despesa',
        date: '2026-12-01T12:00:00',
        accountId: 'nu-card',
        paymentMethod: 'credito',
        paid: false,
        recurrence: 'unica',
      },
    ];

    const { mergedEnvelope, preview } = computeSyncMerge(desktop, mobile, {
      mode: 'smart_merge',
      lastSyncedTxIds: ['tx-vivo-deleted-on-pc'],
    });

    expect(preview.deletedOnDesktopCount).toBe(1);
    expect(preview.addedFromMobileCount).toBe(0);
    expect(mergedEnvelope.data.transactions).toHaveLength(0);
  });

  it('detects conflicts on same transaction ID and applies chosen conflict policy', () => {
    const desktop = seedEnvelope(200);
    desktop.data.transactions = [
      {
        id: 'tx-gpt',
        description: 'GPT',
        amount: 107.53,
        type: 'despesa',
        date: '2026-12-11T12:00:00',
        accountId: 'nu-card',
        paymentMethod: 'credito',
        paid: false,
        recurrence: 'unica',
      },
    ];

    const mobile = seedEnvelope(200);
    mobile.data.transactions = [
      { ...desktop.data.transactions[0], amount: 99.9 },
    ];

    const resDesktop = computeSyncMerge(desktop, mobile, {
      mode: 'smart_merge',
      conflictPolicy: 'prefer_desktop',
    });
    expect(resDesktop.preview.conflicts).toHaveLength(1);
    expect(resDesktop.mergedEnvelope.data.transactions[0].amount).toBe(107.53);

    const resMobile = computeSyncMerge(desktop, mobile, {
      mode: 'smart_merge',
      conflictPolicy: 'prefer_mobile',
    });
    expect(resMobile.mergedEnvelope.data.transactions[0].amount).toBe(99.9);
  });

  it('supports desktop_to_mobile and mobile_to_desktop authoritative modes', () => {
    const desktop = seedEnvelope(61.74);
    const mobile = seedEnvelope(500);

    const pull = computeSyncMerge(desktop, mobile, { mode: 'desktop_to_mobile' });
    expect(pull.mergedEnvelope.data.accounts[0].balance).toBe(61.74);

    const push = computeSyncMerge(desktop, mobile, { mode: 'mobile_to_desktop' });
    expect(push.mergedEnvelope.data.accounts[0].balance).toBe(500);
  });
});
