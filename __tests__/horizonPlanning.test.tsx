import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HorizonPlanning } from '@/components/HorizonPlanning';
import { Colors } from '@/constants/theme';
import { PlanningDay } from '@/lib/planning';
jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));
const today = new Date(2026, 0, 15);
const days: PlanningDay[] = [{ fullDate: today.toISOString(), balance: 1000, income: 0, expense: 0, transferOut: 0, creditExpense: 0, dailyPlan: 0 }];
const account = { id: 'bank', name: 'Conta', type: 'corrente' as const, balance: 1000, icon: 'wallet', color: '#fff' };
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });
test('creates a temporary scenario without persisting any transaction', async () => {
  const onScenario = jest.fn();
  render(<HorizonPlanning accounts={[account]} selectedAccountIds={['bank']} baseDays={days} simulatedDays={days}
    scenario={[]} onScenario={onScenario} today={today} />);
  await waitFor(() => expect(AsyncStorage.multiGet).toHaveBeenCalled());
  fireEvent.press(screen.getByRole('button', { name: 'Simular' }));
  fireEvent.changeText(screen.getByLabelText('Valor total (R$)'), '100,00');
  fireEvent.changeText(screen.getByLabelText('Número de parcelas'), '3');
  fireEvent.press(screen.getByRole('button', { name: 'Aplicar simulação' }));
  expect(onScenario).toHaveBeenCalledTimes(1);
  expect(onScenario.mock.calls[0][0]).toHaveLength(3);
  expect(onScenario.mock.calls[0][0][0]).toMatchObject({ amount: 33.34, paid: false });
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});
test('invalid input keeps simulation closed to changes and shows a correction', async () => {
  const onScenario = jest.fn();
  render(<HorizonPlanning accounts={[account]} selectedAccountIds={['bank']} baseDays={days} simulatedDays={days}
    scenario={[]} onScenario={onScenario} today={today} />);
  await waitFor(() => expect(AsyncStorage.multiGet).toHaveBeenCalled());
  fireEvent.press(screen.getByRole('button', { name: 'Simular' }));
  fireEvent.changeText(screen.getByLabelText('Valor total (R$)'), '-10');
  fireEvent.press(screen.getByRole('button', { name: 'Aplicar simulação' }));
  expect(screen.getByText('Informe um valor positivo e entre 1 e 120 parcelas.')).toBeTruthy();
  expect(onScenario).not.toHaveBeenCalled();
});
test('persists reserve settings independently of the scenario', async () => {
  render(<HorizonPlanning accounts={[account]} selectedAccountIds={['bank']} baseDays={days} simulatedDays={days}
    scenario={[]} onScenario={jest.fn()} today={today} />);
  await waitFor(() => expect(AsyncStorage.multiGet).toHaveBeenCalled());
  fireEvent.press(screen.getByRole('button', { name: 'Planejamento' }));
  fireEvent.changeText(screen.getByLabelText('Reserva mínima (R$)'), '250');
  await act(async () => { fireEvent.press(screen.getByText('Salvar planejamento')); });
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('@horizonte:planning', JSON.stringify({ minimumReserve: 250, leadDays: 3, alertsEnabled: false }));
}, 15000);

test('keeps planning and simulation forms separate and restores the active scenario for editing', async () => {
  const scenario = [{ id: 'scenario-0', description: 'Simulação', amount: 123.45, type: 'receita' as const,
    date: '2026-02-15T12:00:00', accountId: 'bank', paid: false, recurrence: 'unica' as const }];
  const onScenario = jest.fn();
  render(<HorizonPlanning accounts={[account]} selectedAccountIds={['bank']} baseDays={days} simulatedDays={days}
    scenario={scenario} onScenario={onScenario} today={today} />);
  await waitFor(() => expect(AsyncStorage.multiGet).toHaveBeenCalled());
  expect(screen.queryByText('Gasto adicional')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Editar simulação' }));
  expect(screen.queryByLabelText('Reserva mínima (R$)')).toBeNull();
  expect(screen.getByLabelText('Valor total (R$)').props.value).toBe('123,45');
  expect(screen.getByLabelText('Data (AAAA-MM-DD)').props.value).toBe('2026-02-15');
  expect(screen.getByRole('radio', { name: 'Receita' }).props.accessibilityState.checked).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Aplicar simulação' }));
  expect(onScenario.mock.calls[0][0][0]).toMatchObject({ amount: 123.45, type: 'receita', date: '2026-02-15T12:00:00' });
});

test('opens the comparison on demand and can end the scenario', async () => {
  const scenario = [{ id: 'scenario-0', description: 'Simulação', amount: 100, type: 'despesa' as const,
    date: '2026-01-15T12:00:00', accountId: 'bank', paid: false, recurrence: 'unica' as const }];
  const onScenario = jest.fn();
  render(<HorizonPlanning accounts={[account]} selectedAccountIds={['bank']} baseDays={days} simulatedDays={days}
    scenario={scenario} onScenario={onScenario} today={today} />);
  await waitFor(() => expect(AsyncStorage.multiGet).toHaveBeenCalled());
  expect(screen.queryByText('Menor saldo')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Comparar simulação' }));
  expect(screen.getByText('Menor saldo')).toBeTruthy();
  fireEvent.press(screen.getByText('Encerrar simulação'));
  expect(onScenario).toHaveBeenCalledWith([]);
});
