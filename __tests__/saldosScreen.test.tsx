import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Colors } from '@/constants/theme';
import { SaldosScreen } from '@/components/screens/SaldosScreen';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';
import { Account, Transaction } from '@/constants/types';

jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  return {
    Swipeable: React.forwardRef(({ children }: { children: React.ReactNode }, _ref: unknown) => children),
  };
});
jest.mock('expo-file-system', () => ({ cacheDirectory: '/tmp/' }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => false) }));

const now = new Date();
const currentIso = new Date(now.getFullYear(), now.getMonth(), 10, 12, 0, 0).toISOString();

const accounts: Account[] = [
  { id: 'acc-1', name: 'NuConta', type: 'corrente', balance: 1500, icon: 'wallet-outline', color: '#820AD1' },
  { id: 'card-1', name: 'Cartão Nu', type: 'cartao_credito', balance: 0, creditLimit: 5000, closingDay: 8, dueDay: 15, icon: 'card-outline', color: '#292520' },
];

const transactions: Transaction[] = [
  {
    id: 'tx-debit',
    description: 'Mercado Débito',
    amount: 120,
    type: 'despesa',
    date: currentIso,
    accountId: 'acc-1',
    paid: true,
    recurrence: 'unica',
    paymentMethod: 'debito',
  },
  {
    id: 'tx-credit',
    description: 'Notebook Crédito',
    amount: 580,
    type: 'despesa',
    date: currentIso,
    accountId: 'card-1',
    paid: false,
    recurrence: 'unica',
    paymentMethod: 'credito',
  },
];

const mockStore = {
  accounts,
  transactions,
  transactionIndexes: buildTransactionIndexes(transactions),
  totalBalance: 1500,
  activeAccountIds: ['acc-1'],
  activeAccountsConfigured: true,
  addTransaction: jest.fn(async () => {}),
  updateTransaction: jest.fn(async () => {}),
  deleteTransaction: jest.fn(async () => {}),
  loading: false,
};

jest.mock('@/context/StoreContext', () => ({ useStoreContext: () => mockStore }));

const mockGoalsBridge = {
  goals: [],
  deposits: [],
  addDeposit: jest.fn(async () => ({}) as any),
  deleteDeposit: jest.fn(async () => {}),
};

test('switches between Débito, Crédito, and Todos via inline quick-filter pills', () => {
  render(<SaldosScreen savingsGoals={mockGoalsBridge} />);

  // Defaults to Débito
  expect(screen.getByRole('button', { name: 'Débito' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Mercado Débito')).toBeTruthy();
  expect(screen.queryByText('Notebook Crédito')).toBeNull();

  // Tap Crédito inline without opening modal
  fireEvent.press(screen.getByRole('button', { name: 'Crédito' }));
  expect(screen.getByRole('button', { name: 'Crédito' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Notebook Crédito')).toBeTruthy();
  expect(screen.queryByText('Mercado Débito')).toBeNull();

  // Tap Todos inline
  fireEvent.press(screen.getByRole('button', { name: 'Todos' }));
  expect(screen.getByRole('button', { name: 'Todos' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Mercado Débito')).toBeTruthy();
  expect(screen.getByText('Notebook Crédito')).toBeTruthy();
  expect(screen.getByText('Em aberto')).toBeTruthy();
  expect(screen.getByText('Conta')).toBeTruthy();
  expect(screen.getByText('Cartão')).toBeTruthy();
});

test('passes all monthly transactions directly to FlatList without mid-scroll 20-item slicing', () => {
  const manyTransactions: Transaction[] = Array.from({ length: 30 }, (_, idx) => ({
    id: `tx-many-${idx}`,
    description: `Despesa ${idx + 1}`,
    amount: 10 + idx,
    type: 'despesa',
    date: currentIso,
    accountId: 'acc-1',
    paid: true,
    recurrence: 'unica',
    paymentMethod: 'debito',
  }));
  const prevTxs = mockStore.transactions;
  const prevIdx = mockStore.transactionIndexes;
  mockStore.transactions = manyTransactions;
  mockStore.transactionIndexes = buildTransactionIndexes(manyTransactions);
  try {
    const view = render(<SaldosScreen savingsGoals={mockGoalsBridge} />);
    const flatList = view.UNSAFE_getByType(require('react-native').FlatList);
    expect(flatList.props.data).toHaveLength(30);
    expect(flatList.props.removeClippedSubviews).toBe(false);
  } finally {
    mockStore.transactions = prevTxs;
    mockStore.transactionIndexes = prevIdx;
  }
});
