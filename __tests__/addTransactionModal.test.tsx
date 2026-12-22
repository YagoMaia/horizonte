import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Colors } from '@/constants/theme';
import { AddTransactionModal } from '@/components/AddTransactionModal';
import { Account, Transaction } from '@/constants/types';

jest.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ colors: Colors.light }) }));

const accounts: Account[] = [
  {
    id: 'bank-1',
    name: 'NuConta',
    type: 'corrente',
    balance: 2000,
    icon: 'wallet-outline',
    color: '#820AD1',
  },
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

describe('AddTransactionModal credit card paid status (issue #3)', () => {
  it('submits paid=false when user starts on a bank account and switches to a credit card', () => {
    const onAdd = jest.fn();
    const onClose = jest.fn();

    render(
      <AddTransactionModal
        visible={true}
        onClose={onClose}
        onAdd={onAdd}
        accounts={accounts}
      />,
    );

    // Seleciona o cartão de crédito depois que o modal abriu com a conta bancária padrão
    fireEvent.press(screen.getByText('Cartão Nu'));
    fireEvent.changeText(screen.getByPlaceholderText('0,00'), '12500');
    fireEvent.changeText(screen.getByPlaceholderText('Ex: Almoço, Uber... (Opcional)'), 'Mercado');
    fireEvent.press(screen.getByText('Salvar'));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'card-1',
        paymentMethod: 'credito',
        paid: false,
        amount: 125,
        description: 'Mercado',
      }),
    );
  });

  it('resets paid=false when editing a paid bank transaction and moving it to a credit card', () => {
    const onUpdate = jest.fn();
    const onClose = jest.fn();

    const paidDebitTx: Transaction = {
      id: 'tx-debit-1',
      description: 'Farmácia',
      amount: 60,
      type: 'despesa',
      date: new Date().toISOString(),
      accountId: 'bank-1',
      recurrence: 'unica',
      paid: true,
      paymentMethod: 'debito',
    };

    render(
      <AddTransactionModal
        visible={true}
        onClose={onClose}
        onAdd={jest.fn()}
        onUpdate={onUpdate}
        accounts={accounts}
        transactionToEdit={paidDebitTx}
      />,
    );

    fireEvent.press(screen.getByText('Cartão Nu'));
    fireEvent.press(screen.getByText('Salvar'));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'tx-debit-1',
        accountId: 'card-1',
        paymentMethod: 'credito',
        paid: false,
      }),
      'single',
    );
  });

  it('preserves paid=true when editing an already paid credit card transaction', () => {
    const onUpdate = jest.fn();
    const onClose = jest.fn();

    const paidCreditTx: Transaction = {
      id: 'tx-credit-paid',
      description: 'Compra antiga',
      amount: 90,
      type: 'despesa',
      date: new Date(2026, 0, 15, 12, 0, 0).toISOString(),
      accountId: 'card-1',
      recurrence: 'unica',
      paid: true,
      paymentMethod: 'credito',
      totalInstallments: 1,
      installmentNumber: 1,
    };

    render(
      <AddTransactionModal
        visible={true}
        onClose={onClose}
        onAdd={jest.fn()}
        onUpdate={onUpdate}
        accounts={accounts}
        transactionToEdit={paidCreditTx}
      />,
    );

    fireEvent.press(screen.getByText('Salvar'));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'tx-credit-paid',
        accountId: 'card-1',
        paymentMethod: 'credito',
        paid: true,
      }),
      'single',
    );
  });

  it('restores paid=true when switching from credit card back to bank account on a new transaction', () => {
    const onAdd = jest.fn();
    const onClose = jest.fn();

    render(
      <AddTransactionModal
        visible={true}
        onClose={onClose}
        onAdd={onAdd}
        accounts={accounts}
        initialAccountId="card-1"
      />,
    );

    fireEvent.press(screen.getByText('NuConta'));
    fireEvent.changeText(screen.getByPlaceholderText('0,00'), '5000');
    fireEvent.press(screen.getByText('Salvar'));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'bank-1',
        paymentMethod: 'debito',
        paid: true,
        amount: 50,
      }),
    );
  });
});
