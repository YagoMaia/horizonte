import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HorizonteScreen } from '@/components/screens/HorizonteScreen';
import { Colors } from '@/constants/theme';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';

const mockStore = {
  accounts: [{ id: 'bank', name: 'Conta', type: 'corrente', balance: 2000 }],
  transactions: [], transactionIndexes: buildTransactionIndexes([]),
  activeAccountIds: ['bank'], activeAccountsConfigured: true,
  saveActiveAccountIds: jest.fn(async () => {}), saveMonthlyBudget: jest.fn(async () => {}), getEffectiveBudget: () => 0,
};
jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));
jest.mock('@/context/StoreContext', () => ({ useStoreContext: () => mockStore }));
jest.mock('@/hooks/useSavingsGoals', () => ({ useSavingsGoals: () => ({ goals: [] }) }));
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });

test('available balance stays visible while the remaining summary expands and collapses', async () => {
  render(<HorizonteScreen />);
  await act(async () => {});
  expect(screen.getByLabelText('Ver mapa de saldos')).toBeTruthy();
  expect(screen.queryByText('Entradas')).toBeNull();
  expect(screen.queryByText('Projeção Fim')).toBeNull();
  expect(screen.getByText(/Saldo Disponível/)).toBeTruthy();
  expect(screen.getByLabelText('Mostrar resumo').props.accessibilityState.expanded).toBe(false);
  fireEvent.press(screen.getByLabelText('Mostrar resumo'));
  expect(screen.getByText('Entradas')).toBeTruthy();
  expect(screen.getByText('Saídas')).toBeTruthy();
  expect(screen.getByText('Projeção Fim')).toBeTruthy();
  expect(screen.getByText(/Saldo Disponível/)).toBeTruthy();
  expect(screen.getByText('Meta Diária Hoje')).toBeTruthy();
  expect(screen.getByLabelText('Ocultar resumo').props.accessibilityState.expanded).toBe(true);
  fireEvent.press(screen.getByLabelText('Ocultar resumo'));
  expect(screen.queryByText('Entradas')).toBeNull();
  expect(screen.queryByText('Projeção Fim')).toBeNull();
  expect(screen.getByText(/Saldo Disponível/)).toBeTruthy();
  expect(screen.queryByText('Meta Diária Hoje')).toBeNull();
  fireEvent.press(screen.getByLabelText('Ver mapa de saldos'));
  fireEvent.press(screen.getByLabelText('Ver gráfico de saldos'));
  fireEvent.press(screen.getByLabelText('Ver lista de saldos'));
  expect(screen.getByLabelText('Ver mapa de saldos')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Ver mapa de saldos'));
  fireEvent.press(screen.getByLabelText('Ver gráfico de saldos'));
  fireEvent.press(screen.getByText('60 dias'));
  fireEvent.press(screen.getByText('Ver lançamentos'));
  expect(screen.getByText('Detalhes do Dia')).toBeTruthy();
  expect(screen.getByText('Nenhuma movimentação neste dia.')).toBeTruthy();
}, 30000);

test('restored account and budget configuration remains available while the summary is hidden', async () => {
  const today = new Date();
  render(<HorizonteScreen />);
  await act(async () => {});
  fireEvent.press(screen.getByLabelText('Configurar projeção'));
  fireEvent.press(screen.getByText('Conta'));
  await waitFor(() => expect(mockStore.saveActiveAccountIds).toHaveBeenCalledWith([]));
  fireEvent.changeText(screen.getByPlaceholderText('0,00'), '310');
  fireEvent.press(screen.getByText('Salvar Configurações'));
  await waitFor(() => expect(mockStore.saveMonthlyBudget).toHaveBeenCalledWith(today.getFullYear(), today.getMonth(), 310));
});

test('renders list column headers, Planejado label instead of M, heatmap legend, and quick Simular access when collapsed', async () => {
  mockStore.getEffectiveBudget = () => 600;
  try {
    render(<HorizonteScreen />);
    await act(async () => {});

    // List headers & Planejado label
    expect(screen.getByText('Dia')).toBeTruthy();
    expect(screen.getByText('Movimentações')).toBeTruthy();
    expect(screen.getByText('Saldo previsto')).toBeTruthy();
    expect(screen.getAllByText('Planejado').length).toBeGreaterThan(0);
    expect(screen.queryByText('M')).toBeNull();

    // Quick Simular access while summary is collapsed
    expect(screen.getByLabelText('Mostrar resumo').props.accessibilityState.expanded).toBe(false);
    fireEvent.press(screen.getByRole('button', { name: 'Simular' }));
    expect(screen.getByText('Simular cenário')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Fechar'));

    // Heatmap legend
    fireEvent.press(screen.getByLabelText('Ver mapa de saldos'));
    expect(screen.getByText(/Sadio/)).toBeTruthy();
    expect(screen.getByText(/Atenção/)).toBeTruthy();
    expect(screen.getByText(/Negativo/)).toBeTruthy();
  } finally {
    mockStore.getEffectiveBudget = () => 0;
  }
});
