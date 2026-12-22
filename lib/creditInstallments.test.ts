import { Transaction } from '@/constants/types';
import { getInvoiceForTx } from './utils';
import {
  buildCreditCardInstallments,
  getTransactionFamily,
  inferInstallmentsFromDescription,
  isTransactionPartOfFamily,
  normalizeLegacyInstallments,
  stripInstallmentSuffix,
} from './creditInstallments';

describe('creditInstallments', () => {
  const baseTx = {
    description: 'Supermercado',
    type: 'despesa' as const,
    accountId: 'card-1',
  };

  test('stripInstallmentSuffix removes trailing (x/y) suffix only', () => {
    expect(stripInstallmentSuffix('Notebook (1/12)')).toBe('Notebook');
    expect(stripInstallmentSuffix('Supermercado')).toBe('Supermercado');
  });

  test('creates a single cash credit transaction without groupId when installmentsCount is 1', () => {
    const result = buildCreditCardInstallments({
      baseTx: { ...baseTx, description: 'Mouse (1/3)' },
      totalAmount: 150,
      installmentsCount: 1,
      purchaseDate: new Date(2026, 4, 10, 12, 0, 0),
      closingDay: 25,
      dueDay: 5,
      baseId: '1000',
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: '1000',
      groupId: undefined,
      groupIndex: undefined,
      installmentNumber: 1,
      totalInstallments: 1,
      description: 'Mouse',
      amount: 150,
      paymentMethod: 'credito',
      recurrence: 'unica',
      paid: false,
    });
  });

  test('ignores baseTx.paid=true for a new 1x credit purchase unless existingPaidByIndex is provided', () => {
    const newSingle = buildCreditCardInstallments({
      baseTx: { ...baseTx, paid: true },
      totalAmount: 89.9,
      installmentsCount: 1,
      purchaseDate: new Date(2026, 4, 10, 12, 0, 0),
      closingDay: 25,
      dueDay: 5,
      baseId: '1001',
    });

    expect(newSingle).toHaveLength(1);
    expect(newSingle[0].paid).toBe(false);

    const preservedPaid = buildCreditCardInstallments({
      baseTx: { ...baseTx, paid: false },
      totalAmount: 89.9,
      installmentsCount: 1,
      purchaseDate: new Date(2026, 4, 10, 12, 0, 0),
      closingDay: 25,
      dueDay: 5,
      baseId: '1002',
      existingPaidByIndex: new Map([[0, true]]),
    });

    expect(preservedPaid[0].paid).toBe(true);
  });

  test('splits a credit purchase into N installments with sequential dates and metadata', () => {
    const result = buildCreditCardInstallments({
      baseTx,
      totalAmount: 300,
      installmentsCount: 3,
      purchaseDate: new Date(2026, 0, 31, 12, 0, 0), // Jan 31
      closingDay: 25,
      dueDay: 5,
      baseId: '2000',
    });

    expect(result).toHaveLength(3);
    expect(result.map((t) => t.id)).toEqual(['2000-0', '2000-1', '2000-2']);
    expect(result.map((t) => t.description)).toEqual([
      'Supermercado (1/3)',
      'Supermercado (2/3)',
      'Supermercado (3/3)',
    ]);
    expect(result.map((t) => t.installmentNumber)).toEqual([1, 2, 3]);
    expect(result.every((t) => t.totalInstallments === 3 && t.groupId === '2000')).toBe(true);
    expect(result.every((t) => t.amount === 100)).toBe(true);

    // Clamps day 31 to Feb 28 in non-leap year 2026
    const febDate = new Date(result[1].date);
    expect(febDate.getMonth()).toBe(1);
    expect(febDate.getDate()).toBe(28);
  });

  test('isTransactionPartOfFamily returns false for legacy 1x credit purchase with groupId', () => {
    const legacySingle: Transaction = {
      id: '999-0',
      groupId: '999',
      groupIndex: 0,
      description: 'Café',
      amount: 20,
      type: 'despesa',
      date: new Date().toISOString(),
      accountId: 'card-1',
      recurrence: 'unica',
      paid: false,
      paymentMethod: 'credito',
      totalInstallments: 1,
    };

    expect(getTransactionFamily(legacySingle, [legacySingle])).toHaveLength(1);
    expect(isTransactionPartOfFamily(legacySingle, [legacySingle])).toBe(false);
  });

  test('isTransactionPartOfFamily returns true when multiple installments share a group', () => {
    const txs = buildCreditCardInstallments({
      baseTx,
      totalAmount: 200,
      installmentsCount: 2,
      purchaseDate: new Date(2026, 3, 10, 12, 0, 0),
      closingDay: 25,
      dueDay: 5,
      baseId: '3000',
    });

    expect(isTransactionPartOfFamily(txs[0], txs)).toBe(true);
    expect(isTransactionPartOfFamily(txs[1], txs)).toBe(true);
  });

  test('preserves exact cents across installments without floating point drift', () => {
    const txs = buildCreditCardInstallments({
      baseTx,
      totalAmount: 100,
      installmentsCount: 3,
      purchaseDate: new Date(2026, 3, 10, 12, 0, 0),
      closingDay: 25,
      dueDay: 5,
      baseId: '4000',
    });

    expect(txs.map((t) => t.amount)).toEqual([33.34, 33.33, 33.33]);
    const total = txs.reduce((sum, t) => sum + Math.round(t.amount * 100), 0);
    expect(total).toBe(10000);
  });

  test('avoids invoice collision in short months when closingDay is 30 and purchase is Jan 31', () => {
    const card = { closingDay: 30, dueDay: 5 };
    const txs = buildCreditCardInstallments({
      baseTx,
      totalAmount: 300,
      installmentsCount: 3,
      purchaseDate: new Date(2026, 0, 31, 12, 0, 0), // Jan 31 >= closingDay 30
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      baseId: '5000',
    });

    const invoiceValues = txs.map((t) => getInvoiceForTx(t.date, card).value);
    expect(new Set(invoiceValues).size).toBe(3);
    expect(invoiceValues[0]).toBeLessThan(invoiceValues[1]);
    expect(invoiceValues[1]).toBeLessThan(invoiceValues[2]);
  });

  test('normalizeLegacyInstallments infers totalInstallments and installmentNumber for legacy families', () => {
    const legacy: Transaction[] = [0, 1, 2].map((i) => ({
      id: `9000-${i}`,
      groupId: '9000',
      groupIndex: i,
      description: `Notebook (${i + 1}/3)`,
      amount: 100,
      type: 'despesa',
      date: new Date(2026, 1 + i, 10, 12, 0, 0).toISOString(),
      accountId: 'card-1',
      recurrence: 'unica',
      paid: false,
      paymentMethod: 'credito',
    }));

    const normalized = normalizeLegacyInstallments(legacy);
    expect(normalized.map((t) => t.totalInstallments)).toEqual([3, 3, 3]);
    expect(normalized.map((t) => t.installmentNumber)).toEqual([1, 2, 3]);
    expect(inferInstallmentsFromDescription('Notebook (2/3)')).toBe(3);
    expect(inferInstallmentsFromDescription('Supermercado')).toBeUndefined();
  });
});
