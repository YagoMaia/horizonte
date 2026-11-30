import { Transaction } from '@/constants/types'
import { buildTransactionIndexes } from './transactionIndexes'

const makeTransaction = (index: number): Transaction => ({
  id: String(index),
  description: `Lançamento ${index}`,
  amount: index + 1,
  type: index % 7 === 0 ? 'transferencia' : index % 2 === 0 ? 'receita' : 'despesa',
  date: `2026-${String((index % 5) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`,
  accountId: `account-${index % 4}`,
  recurrence: 'unica',
  paid: index % 3 !== 0,
  paymentMethod: index % 4 === 0 ? 'credito' : 'debito',
})

describe('buildTransactionIndexes', () => {
  it('indexes a representative five-month history in one pass', () => {
    const transactions = Array.from({ length: 500 }, (_, index) => makeTransaction(index))
    const startedAt = performance.now()
    const indexes = buildTransactionIndexes(transactions)
    const elapsed = performance.now() - startedAt

    expect(Array.from(indexes.byMonth.values()).flat()).toHaveLength(500)
    expect(indexes.byMonth.get('2026-01')).toHaveLength(100)
    expect(indexes.byAccount.get('account-0')).toHaveLength(125)
    expect(indexes.creditByCard.get('account-0')).toHaveLength(125)
    expect(indexes.reportingTransactions.every(tx => tx.paid && tx.type !== 'transferencia')).toBe(true)
    expect(elapsed).toBeLessThan(250)
  })

  it('excludes credit card invoice payments and anticipations from reportingTransactions', () => {
    const transactions: Transaction[] = [
      {
        id: '1',
        description: 'Supermercado',
        amount: 200,
        type: 'despesa',
        date: '2026-04-10T12:00:00.000Z',
        accountId: 'card-1',
        recurrence: 'unica',
        paid: true,
        paymentMethod: 'credito',
      },
      {
        id: '2',
        description: 'Pagamento Fatura - Nubank',
        amount: 200,
        type: 'despesa',
        date: '2026-04-15T12:00:00.000Z',
        accountId: 'bank-1',
        recurrence: 'unica',
        paid: true,
        paymentMethod: 'debito',
      },
      {
        id: '3',
        description: 'Antecipação - Nubank',
        amount: 50,
        type: 'despesa',
        date: '2026-04-12T12:00:00.000Z',
        accountId: 'bank-1',
        recurrence: 'unica',
        paid: true,
        paymentMethod: 'debito',
      },
      {
        id: '4',
        description: 'Pagamento Antecipado',
        amount: 50,
        type: 'receita',
        date: '2026-04-12T12:00:00.000Z',
        accountId: 'card-1',
        recurrence: 'unica',
        paid: true,
        paymentMethod: 'credito',
      },
    ]

    const indexes = buildTransactionIndexes(transactions)
    expect(indexes.reportingTransactions.map(t => t.id)).toEqual(['1'])
  })
})
