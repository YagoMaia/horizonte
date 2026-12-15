import React from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '@/constants/theme';
import { GoalsScreen } from '@/components/screens/GoalsScreen';
import { OrcamentoScreen } from '@/components/screens/OrcamentoScreen';
import { NetBalanceChart } from '@/components/screens/reports/NetBalanceChart';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';
import { GoalRecurrence, SavingsGoal, Transaction } from '@/constants/types';

jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));
jest.mock('react-native-chart-kit', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    BarChart: (props: any) => React.createElement(View, { testID: 'mock-bar-chart', ...props }),
  };
});

const now = new Date();
const currentIso = new Date(now.getFullYear(), now.getMonth(), 10, 12, 0, 0).toISOString();

const budgetTxs: Transaction[] = [
  {
    id: 'inc-1',
    description: 'Salário',
    amount: 1000,
    type: 'receita',
    date: currentIso,
    accountId: 'acc-1',
    paid: true,
    recurrence: 'mensal',
    paymentMethod: 'debito',
  },
  {
    id: 'fix-1',
    description: 'Aluguel',
    amount: 450,
    type: 'despesa',
    date: currentIso,
    accountId: 'acc-1',
    paid: true,
    recurrence: 'mensal',
    paymentMethod: 'debito',
  },
  {
    id: 'var-1',
    description: 'Supermercado',
    amount: 100,
    type: 'despesa',
    date: currentIso,
    accountId: 'acc-1',
    paid: true,
    recurrence: 'unica',
    paymentMethod: 'debito',
  },
];

const mockStore = {
  accounts: [{ id: 'acc-1', name: 'NuConta', type: 'corrente' as const, balance: 2000, icon: 'wallet-outline', color: '#820AD1' }],
  transactions: budgetTxs,
  transactionIndexes: buildTransactionIndexes(budgetTxs),
  budgetAllocation: { investimento: 20, fixo: 50, variavel: 20, outros: 10 },
  saveBudgetAllocation: jest.fn(async () => {}),
  monthlyIncome: 1000,
  recurringOverrides: {},
  saveRecurringOverride: jest.fn(async () => {}),
};

jest.mock('@/context/StoreContext', () => ({ useStoreContext: () => mockStore }));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

test('GoalsScreen highlights active monthly recurrence and Alta liquidez · no Horizonte badge', async () => {
  await AsyncStorage.setItem('@horizonte:active_goals', JSON.stringify(['goal-1']));

  const goals: SavingsGoal[] = [
    {
      id: 'goal-1',
      name: 'Reserva de Emergência',
      targetAmount: 24000,
      accumulatedAmount: 18500,
      deadline: null,
      icon: 'shield-checkmark-outline',
      color: '#28734F',
      createdAt: currentIso,
      updatedAt: currentIso,
    },
  ];

  const recurrences: GoalRecurrence[] = [
    {
      id: 'rec-1',
      goalId: 'goal-1',
      amount: 450,
      accountId: 'acc-1',
      dayOfMonth: 10,
      startDate: currentIso,
      active: true,
      createdAt: currentIso,
    },
  ];

  render(
    <GoalsScreen
      goals={goals}
      recurrences={recurrences}
      loading={false}
      error={null}
      onGoalPress={jest.fn()}
      createGoal={jest.fn(async () => goals[0])}
      retry={jest.fn(async () => {})}
    />
  );

  await waitFor(() => expect(screen.getByText('Alta liquidez · no Horizonte')).toBeTruthy());
  expect(screen.getByText(/Aporte mensal.*450,00.*Dia 10/)).toBeTruthy();
});

test('OrcamentoScreen keeps the 4 theoretical buckets with accessible OK / Atenção status pills', () => {
  render(<OrcamentoScreen />);

  expect(screen.getByText('Investimentos')).toBeTruthy();
  expect(screen.getByText('Gastos Fixos')).toBeTruthy();
  expect(screen.getByText('Gastos Variáveis')).toBeTruthy();
  expect(screen.getByText('Outras Demandas')).toBeTruthy();

  // Fixo: 450 / 500 = 90% -> Atenção
  expect(screen.getByText(/90% · Atenção/)).toBeTruthy();
  // Variável: 100 / 200 = 50% -> OK
  expect(screen.getByText(/50% · OK/)).toBeTruthy();
  expect(screen.getAllByText(/Restam/).length).toBeGreaterThan(0);
});

test('NetBalanceChart highlights current month bar and shows variation pill vs previous month', () => {
  render(
    <NetBalanceChart
      monthlyData={[
        { month: '2026-10', label: 'Out', income: 5000, expense: 4000, netBalance: 1000 },
        { month: '2026-11', label: 'Nov', income: 5500, expense: 4000, netBalance: 1500 },
      ]}
    />
  );

  expect(screen.getByText(/\+50% vs mês anterior/)).toBeTruthy();
  const chart = screen.getByTestId('mock-bar-chart');
  const latestBarColorFn = chart.props.data.datasets[0].colors[1];
  expect(latestBarColorFn(1)).toBe(Colors.light.primary);
});
