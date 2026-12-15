import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ReconciliationScreen } from '@/components/screens/ReconciliationScreen';
import { Colors } from '@/constants/theme';
import type { DesktopState, HorizonteDesktopBridge, ReviewBatch } from '@/lib/desktop/types';

jest.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ colors: Colors.light, isDark: false, setThemeMode: jest.fn() }),
}));

const mockStore = {
  accounts: [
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
  ],
  transactions: [
    {
      id: 'tx-overdue',
      description: 'Energia atrasada',
      amount: 150,
      type: 'despesa',
      date: '2026-01-05T12:00:00',
      accountId: 'nu-bank',
      paymentMethod: 'debito',
      paid: false,
      recurrence: 'unica',
    },
  ],
  activeAccountIds: ['nu-bank'],
  monthlyBudgets: {},
  showPending: true,
  recurringExpenses: [],
  budgetAllocation: { investimento: 50, fixo: 25, variavel: 15, outros: 10 },
  recurringOverrides: {},
};

jest.mock('@/context/StoreContext', () => ({
  useStoreContext: () => mockStore,
}));

jest.mock('@/hooks/useSavingsGoals', () => ({
  useSavingsGoals: () => ({ goals: [], deposits: [], recurrences: [] }),
}));

jest.mock('@/hooks/usePlanningSettings', () => ({
  usePlanningSettings: () => ({
    settings: { minimumReserve: 500, alertsEnabled: false, leadDays: 3 },
    activeGoalIds: [],
    ready: true,
  }),
}));

const pendingBatch: ReviewBatch = {
  id: 'batch-ai-1',
  title: 'Correção sugerida pela IA',
  summary: 'Marcar conta de energia atrasada como paga',
  source: 'mcp',
  createdAt: '2026-12-14T10:00:00.000Z',
  status: 'pending',
  actions: [
    {
      id: 'act-1',
      type: 'mark_paid',
      summary: 'Marcar "Energia atrasada" (R$ 150,00) como paga',
      rationale: 'Presente no extrato da NuConta.',
      payload: { transactionId: 'tx-overdue' },
    },
  ],
  impact: {
    balanceBefore: 2000,
    balanceAfter: 1850,
    balanceDelta: -150,
    minProjected90dBefore: 1850,
    minProjected90dAfter: 1850,
    criticalDateBefore: null,
    criticalDateAfter: null,
    addedCount: 0,
    updatedCount: 1,
    deletedCount: 0,
  },
};

function installMockDesktopBridge() {
  const desktopState: DesktopState = {
    version: '1.0',
    importedFiles: [],
    externalTxMap: {},
    reviewBatches: [pendingBatch],
  };
  const bridge: HorizonteDesktopBridge = {
    storage: {
      getItem: jest.fn(async () => null),
      setItem: jest.fn(async () => undefined),
      removeItem: jest.fn(async () => undefined),
      multiGet: jest.fn(async () => []),
      multiSet: jest.fn(async () => undefined),
      multiRemove: jest.fn(async () => undefined),
    },
    getInfo: jest.fn(async () => ({
      dataDir: 'C:\\AppData\\Horizonte',
      dbPath: 'C:\\AppData\\Horizonte\\horizonte-db.json',
      inboxDir: 'C:\\AppData\\Horizonte\\inbox',
      snapshotsDir: 'C:\\AppData\\Horizonte\\snapshots',
      snapshotCount: 1,
      pendingBatchCount: 1,
    })),
    getDesktopState: jest.fn(async () => desktopState),
    listInboxFiles: jest.fn(async () => []),
    readInboxFile: jest.fn(),
    pickNubankFiles: jest.fn(async () => []),
    openDataFolder: jest.fn(async () => undefined),
    proposeReviewBatch: jest.fn(async (b) => b),
    applyReviewBatch: jest.fn(async () => ({
      batch: { ...pendingBatch, status: 'applied' as const },
      snapshotId: 'snap-1',
    })),
    rejectReviewBatch: jest.fn(async () => ({ ...pendingBatch, status: 'rejected' as const })),
    listSnapshots: jest.fn(async () => [
      {
        id: 'snap-1',
        fileName: 'snap-1.json',
        reason: 'apply-batch-ai-1',
        createdAt: '2026-12-14T10:05:00.000Z',
        sizeBytes: 1024,
      },
    ]),
    rollbackSnapshot: jest.fn(async () => ({ restoredSnapshotId: 'snap-1' })),
    exportBackupV2: jest.fn(async () => ({ savedPath: null })),
    importBackupV2: jest.fn(async () => ({ imported: false })),
    sync: {
      start: jest.fn(),
      stop: jest.fn(),
      getStatus: jest.fn(),
      revokePairing: jest.fn(),
      onStatusChanged: jest.fn(() => () => undefined),
    },
    onDbChanged: jest.fn(() => () => undefined),
    onReviewChanged: jest.fn(() => () => undefined),
    onInboxChanged: jest.fn(() => () => undefined),
  };
  (global as any).window = (global as any).window ?? {};
  (global as any).window.horizonteDesktop = bridge;
  return bridge;
}

describe('ReconciliationScreen', () => {
  afterEach(() => {
    if ((global as any).window) {
      delete (global as any).window.horizonteDesktop;
    }
    jest.clearAllMocks();
  });

  it('displays live financial gaps and detects balance drift when user enters bank balance', async () => {
    installMockDesktopBridge();
    render(<ReconciliationScreen />);

    await waitFor(() => {
      expect(screen.getByText(/lançamento\(s\) atrasado\(s\) ainda pendente\(s\)/i)).toBeTruthy();
    });

    fireEvent.changeText(screen.getByLabelText('Saldo real NuConta'), '1850');
    expect(screen.getByText(/Divergência de saldo em NuConta/i)).toBeTruthy();
  });

  it('renders pending AI review batch from horizonte-mcp and applies selected actions', async () => {
    const bridge = installMockDesktopBridge();
    render(<ReconciliationScreen />);

    await waitFor(() => {
      expect(screen.getByText(/Revisão IA \(1\)/)).toBeTruthy();
    });

    fireEvent.press(screen.getByText(/Revisão IA \(1\)/));
    expect(screen.getByText('Correção sugerida pela IA')).toBeTruthy();
    expect(screen.getByText(/Marcar "Energia atrasada"/i)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Aplicar selecionados \(1\)/i }));
    });

    expect(bridge.applyReviewBatch).toHaveBeenCalledWith('batch-ai-1', ['act-1']);
  });
});
