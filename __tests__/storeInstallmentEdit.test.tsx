import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { render, waitFor } from '@testing-library/react-native'
import { StoreProvider, useStoreContext } from '@/context/StoreContext'
import { Transaction } from '@/constants/types'

/**
 * Regressão para o fluxo de re-parcelamento introduzido em hooks/useStore.ts
 * (updateTransaction). Transações de cartão criadas por versões anteriores do
 * app não possuem `totalInstallments`, e por isso `originalInstallments` no
 * modal é 1 enquanto `oldInstallmentsCount` no store é o tamanho da família.
 */

const CARD = {
  id: 'card-1',
  name: 'Cartão Legado',
  type: 'cartao_credito' as const,
  balance: 0,
  color: '#388E3C',
  icon: 'card',
  closingDay: 25,
  dueDay: 5,
  creditLimit: 5000,
}

// Família de 3 parcelas criada pelo código antigo: sem totalInstallments.
const legacyFamily: Transaction[] = [0, 1, 2].map((i) => ({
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
}))

function useStoreProbe() {
  const captured: { store: ReturnType<typeof useStoreContext> | null } = { store: null }

  function Probe() {
    const store = useStoreContext()
    if (!store.loading) captured.store = store
    return null
  }

  return { captured, Probe }
}

async function seed() {
  await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify(legacyFamily))
  await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([CARD]))
}

describe('updateTransaction with credit card installments', () => {
  beforeEach(async () => {
    await seed()
  })

  it('keeps a legacy installment family intact when the installment count is not edited', async () => {
    const { captured, Probe } = useStoreProbe()
    render(
      <StoreProvider>
        <Probe />
      </StoreProvider>
    )

    await waitFor(() => expect(captured.store).not.toBeNull())
    const store = captured.store!

    // O modal sempre envia totalInstallments = 1 quando o seletor não foi alterado.
    await store.updateTransaction(
      {
        ...legacyFamily[0],
        description: 'Notebook (1/3)',
        amount: 100,
        totalInstallments: 1,
      },
      'single',
    )

    const stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    const cardTotal = stored
      .filter((t) => t.accountId === 'card-1')
      .reduce((sum, t) => sum + Math.round(t.amount * 100), 0)

    expect(stored.filter((t) => t.accountId === 'card-1')).toHaveLength(3)
    expect(cardTotal).toBe(30000)
  })

  it('preserves the total when a legacy family is re-split into a different number of installments', async () => {
    const { captured, Probe } = useStoreProbe()
    render(
      <StoreProvider>
        <Probe />
      </StoreProvider>
    )

    await waitFor(() => expect(captured.store).not.toBeNull())
    const store = captured.store!

    await store.updateTransaction(
      {
        ...legacyFamily[0],
        description: 'Notebook',
        amount: 300,
        totalInstallments: 2,
      },
      'all',
    )

    const stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    const cardTotal = stored
      .filter((t) => t.accountId === 'card-1')
      .reduce((sum, t) => sum + Math.round(t.amount * 100), 0)

    expect(cardTotal).toBe(30000)
  })

  it('re-splits a 1x credit purchase into 3x and collapses 3x back to 1x', async () => {
    const singleCredit: Transaction = {
      id: '7000',
      description: 'Fone',
      amount: 300,
      type: 'despesa',
      date: new Date(2026, 3, 10, 12, 0, 0).toISOString(),
      accountId: 'card-1',
      recurrence: 'unica',
      paid: false,
      paymentMethod: 'credito',
      totalInstallments: 1,
      installmentNumber: 1,
    }
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([singleCredit]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([CARD]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.updateTransaction({ ...singleCredit, totalInstallments: 3 }, 'all')
    let stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    expect(stored).toHaveLength(3)
    expect(stored.every((t) => t.amount === 100 && t.totalInstallments === 3)).toBe(true)

    await captured.store!.updateTransaction({ ...stored[0], amount: 300, totalInstallments: 1 }, 'all')
    stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    expect(stored).toHaveLength(1)
    expect(stored[0].amount).toBe(300)
    expect(stored[0].totalInstallments).toBe(1)
  })

  it('never mutates credit card balance when deleting paid credit transactions', async () => {
    const paidCardTx: Transaction = {
      ...legacyFamily[0],
      paid: true,
    }
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([paidCardTx]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([CARD]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.deleteTransaction(paidCardTx.id, 'single')
    const storedAccounts = JSON.parse((await AsyncStorage.getItem('@horizonte:accounts'))!)
    expect(storedAccounts[0].balance).toBe(0)
  })

  it('clamps monthly recurrence dates on Jan 31 to Feb 28 instead of rolling into March', async () => {
    const bankAccount = {
      id: 'bank-1',
      name: 'Corrente',
      type: 'corrente' as const,
      balance: 1000,
      color: '#1976D2',
      icon: 'wallet',
    }
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([bankAccount]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.addTransaction({
      description: 'Assinatura',
      amount: 50,
      type: 'despesa',
      date: new Date(2026, 0, 31, 12, 0, 0).toISOString(),
      accountId: 'bank-1',
      recurrence: 'mensal',
      calculatedRecurrenceCount: 2,
      paid: false,
      paymentMethod: 'debito',
    })

    const stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    const febTx = stored.find((t) => t.groupIndex === 1)!
    const febDate = new Date(febTx.date)
    expect(febDate.getMonth()).toBe(1)
    expect(febDate.getDate()).toBe(28)
  })

  it('forces future non-credit transaction edits to remain unpaid without debiting balance', async () => {
    const bankAccount = {
      id: 'bank-1',
      name: 'Corrente',
      type: 'corrente' as const,
      balance: 1000,
      color: '#1976D2',
      icon: 'wallet',
    }
    const futureDate = new Date()
    futureDate.setFullYear(futureDate.getFullYear() + 1)
    const futureTx: Transaction = {
      id: 'future-1',
      description: 'IPVA',
      amount: 200,
      type: 'despesa',
      date: futureDate.toISOString(),
      accountId: 'bank-1',
      recurrence: 'unica',
      paid: false,
      paymentMethod: 'debito',
    }
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([futureTx]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([bankAccount]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.updateTransaction({ ...futureTx, paid: true }, 'single')
    const storedTxs = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    const storedAccounts = JSON.parse((await AsyncStorage.getItem('@horizonte:accounts'))!)
    expect(storedTxs[0].paid).toBe(false)
    expect(storedAccounts[0].balance).toBe(1000)
  })

  it('ignores balance adjustments on credit card accounts in saveAccountChange', async () => {
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([CARD]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.saveAccountChange([CARD], {
      accountId: CARD.id,
      amount: 500,
      type: 'despesa',
      description: 'Ajuste de Saldo',
    })

    const storedAccounts = JSON.parse((await AsyncStorage.getItem('@horizonte:accounts'))!)
    const storedTxs = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!)
    expect(storedAccounts[0].balance).toBe(0)
    expect(storedTxs).toHaveLength(0)
  })

  it('always creates new 1x and recurring credit card purchases as unpaid even if caller passes paid=true', async () => {
    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([CARD]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    const todayIso = new Date().toISOString()

    await captured.store!.addTransaction({
      description: 'Almoço no crédito',
      amount: 45,
      type: 'despesa',
      date: todayIso,
      accountId: CARD.id,
      recurrence: 'unica',
      totalInstallments: 1,
      paid: true,
      paymentMethod: 'credito',
    })

    await captured.store!.addTransaction({
      description: 'Streaming Mensal',
      amount: 39.9,
      type: 'despesa',
      date: todayIso,
      accountId: CARD.id,
      recurrence: 'mensal',
      calculatedRecurrenceCount: 2,
      paid: true,
      paymentMethod: 'credito',
    })

    const stored = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    expect(stored).toHaveLength(3)
    expect(stored.every((tx) => tx.paymentMethod === 'credito')).toBe(true)
    expect(stored.every((tx) => tx.paid === false)).toBe(true)
  })

  it('resets paid to false when moving a paid bank transaction to a credit card, while preserving paid on existing credit transactions', async () => {
    const bankAccount = {
      id: 'bank-1',
      name: 'Corrente',
      type: 'corrente' as const,
      balance: 900,
      color: '#1976D2',
      icon: 'wallet',
    }
    const debitTx: Transaction = {
      id: 'debit-1',
      description: 'Compra lançada errado no débito',
      amount: 100,
      type: 'despesa',
      date: new Date().toISOString(),
      accountId: bankAccount.id,
      recurrence: 'unica',
      paid: true,
      paymentMethod: 'debito',
    }
    const paidCardTx: Transaction = {
      id: 'card-paid-1',
      description: 'Fatura antiga paga',
      amount: 80,
      type: 'despesa',
      date: new Date(2026, 0, 10, 12, 0, 0).toISOString(),
      accountId: CARD.id,
      recurrence: 'unica',
      paid: true,
      paymentMethod: 'credito',
      totalInstallments: 1,
      installmentNumber: 1,
    }

    await AsyncStorage.setItem('@horizonte:transactions', JSON.stringify([debitTx, paidCardTx]))
    await AsyncStorage.setItem('@horizonte:accounts', JSON.stringify([bankAccount, CARD]))

    const { captured, Probe } = useStoreProbe()
    render(<StoreProvider><Probe /></StoreProvider>)
    await waitFor(() => expect(captured.store).not.toBeNull())

    await captured.store!.updateTransaction(
      {
        ...debitTx,
        accountId: CARD.id,
        paymentMethod: 'credito',
        paid: true,
      },
      'single',
    )

    await captured.store!.updateTransaction(
      {
        ...paidCardTx,
        description: 'Fatura antiga paga (editada)',
      },
      'single',
    )

    const storedTxs = JSON.parse((await AsyncStorage.getItem('@horizonte:transactions'))!) as Transaction[]
    const storedAccounts = JSON.parse((await AsyncStorage.getItem('@horizonte:accounts'))!)
    const movedTx = storedTxs.find((t) => t.id === 'debit-1')!
    const keptPaidCardTx = storedTxs.find((t) => t.id === 'card-paid-1')!
    const updatedBank = storedAccounts.find((a: any) => a.id === bankAccount.id)

    expect(movedTx.paid).toBe(false)
    expect(movedTx.paymentMethod).toBe('credito')
    expect(updatedBank.balance).toBe(1000)
    expect(keptPaidCardTx.paid).toBe(true)
  })
})
