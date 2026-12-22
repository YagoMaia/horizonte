import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Colors } from '@/constants/theme';
import { CartaoScreen } from '@/components/screens/CartaoScreen';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';
import { Account, Transaction } from '@/constants/types';

jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));
jest.mock('@/lib/exportUtils', () => ({
  convertTransactionsToCSV: jest.fn(() => ''),
  exportCSV: jest.fn(async () => {}),
}));

const now = new Date();
const purchaseIso = now.toISOString();

const accounts: Account[] = [
  { id: 'bank-1', name: 'NuConta', type: 'corrente', balance: 3000, icon: 'wallet-outline', color: '#820AD1' },
  {
    id: 'card-1',
    name: 'Cartão Nu',
    type: 'cartao_credito',
    balance: 0,
    creditLimit: 5000,
    closingDay: 8,
    dueDay: 15,
    icon: 'card-outline',
    color: '#292520',
  },
];

const transactions: Transaction[] = [
  {
    id: 'tx-card-1',
    description: 'Monitor Ultrawide',
    amount: 420,
    type: 'despesa',
    date: purchaseIso,
    accountId: 'card-1',
    paid: false,
    recurrence: 'unica',
    paymentMethod: 'credito',
    installmentNumber: 3,
    totalInstallments: 6,
  },
];

const mockStore = {
  accounts,
  transactions,
  transactionIndexes: buildTransactionIndexes(transactions),
  payCreditCardInvoice: jest.fn(async () => {}),
  anticipateCreditCardPayment: jest.fn(async () => {}),
  addTransaction: jest.fn(async () => {}),
  updateTransaction: jest.fn(async () => {}),
  deleteTransaction: jest.fn(async () => {}),
  deleteMultipleTransactions: jest.fn(async () => {}),
};

jest.mock('@/context/StoreContext', () => ({ useStoreContext: () => mockStore }));

test('shows full closing/due billing cycle, uses icon-based status pills, and disables removeClippedSubviews', () => {
  const view = render(<CartaoScreen initialCardId="card-1" />);

  expect(screen.getByText(/Fecha dia 8 · Vence dia 15/)).toBeTruthy();
  expect(screen.queryByText(/[✅⬜🔓🔮📋🎉]/)).toBeNull();
  expect(screen.getByText('Antecipar')).toBeTruthy();
  expect(screen.getByText(/Pagar fatura/i)).toBeTruthy();
  expect(screen.getByText('Em aberto')).toBeTruthy();

  const flatList = view.UNSAFE_getByType(require('react-native').FlatList);
  expect(flatList.props.removeClippedSubviews).toBe(false);
});
