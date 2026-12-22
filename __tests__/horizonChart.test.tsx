import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Colors, contrastRatio } from '@/constants/theme';
import { HorizonProjectionChart } from '@/components/HorizonProjectionChart';

jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));

test('allows choosing a period and opening the selected day', () => {
  const days = [
    { fullDate: new Date(2026, 11, 31).toISOString(), balance: 100 },
    { fullDate: new Date(2027, 0, 1).toISOString(), balance: -50 },
  ];
  const onPeriodChange = jest.fn();
  const onOpenDay = jest.fn();
  render(<HorizonProjectionChart days={days} period={30} onPeriodChange={onPeriodChange} onOpenDay={onOpenDay} />);
  fireEvent.press(screen.getByRole('button', { name: '90 dias' }));
  expect(onPeriodChange).toHaveBeenCalledWith(90);
  fireEvent.press(screen.getByLabelText('Próximo dia'));
  fireEvent.press(screen.getByText('Ver lançamentos'));
  expect(onOpenDay).toHaveBeenCalledWith(days[1]);
  fireEvent(screen.getByTestId('horizon-chart-touch'), 'touchEnd', { nativeEvent: { locationX: 64 } });
  fireEvent.press(screen.getByText('Ver lançamentos'));
  expect(onOpenDay).toHaveBeenLastCalledWith(days[0]);
  expect(screen.getByText('Menor saldo previsto')).toBeTruthy();
});

test('renders zero balances and recovers selection after changing the period data', () => {
  const props = { period: 30, onPeriodChange: jest.fn(), onOpenDay: jest.fn() };
  const first = { fullDate: new Date(2026, 8, 21).toISOString(), balance: 0 };
  const next = { fullDate: new Date(2026, 9, 1).toISOString(), balance: 0 };
  const result = render(<HorizonProjectionChart {...props} days={[first]} />);
  result.rerender(<HorizonProjectionChart {...props} days={[next]} />);
  fireEvent.press(screen.getByText('Ver lançamentos'));
  expect(props.onOpenDay).toHaveBeenCalledWith(next);
  result.rerender(<HorizonProjectionChart {...props} days={[]} />);
  expect(screen.getByText('Sem dados para este período.')).toBeTruthy();
});

test('uses high-contrast primaryForeground on active period button and primaryText on action link in light mode', () => {
  const days = [{ fullDate: new Date(2026, 11, 31).toISOString(), balance: 250 }];
  render(<HorizonProjectionChart days={days} period={30} onPeriodChange={jest.fn()} onOpenDay={jest.fn()} />);
  const activeLabel = screen.getByText('30 dias');
  expect(activeLabel.props.style.color).toBe(Colors.light.primaryForeground);
  expect(contrastRatio(activeLabel.props.style.color, Colors.light.primary)).toBeGreaterThanOrEqual(4.5);
  const openLink = screen.getByText('Ver lançamentos');
  expect(openLink.props.style.color).toBe(Colors.light.primaryText);
  expect(contrastRatio(openLink.props.style.color, Colors.light.card)).toBeGreaterThanOrEqual(4.5);
});

test('shows minimum reserve reference, reserve status badge, and daily plan chip when provided', () => {
  const days = [
    { fullDate: new Date(2026, 10, 5).toISOString(), balance: 2100 },
    { fullDate: new Date(2026, 10, 15).toISOString(), balance: 900 },
  ];
  render(
    <HorizonProjectionChart
      days={days}
      period={30}
      minimumReserve={1500}
      dailyPlan={80}
      onPeriodChange={jest.fn()}
      onOpenDay={jest.fn()}
    />
  );
  expect(screen.getByText(/Mínimo:/)).toBeTruthy();
  expect(screen.getByText(/Reserva mínima/)).toBeTruthy();
  expect(screen.getByText(/Meta:.*\/dia/)).toBeTruthy();
  expect(screen.getByText('Acima da reserva')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Próximo dia'));
  expect(screen.getByText('Abaixo da reserva')).toBeTruthy();
});
