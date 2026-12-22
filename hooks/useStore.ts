import { BACKUP_FIELDS, backupKey, createBackup, restoreBackup } from '@/lib/backup';
import { emitAppEvent } from '@/lib/appEvents';
import { clearProjectionNotification } from '@/lib/projectionNotifications';
// hooks/useStore.ts
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import AsyncStorage from '@/lib/storage';
import { Transaction, Account, RecurringExpense, BudgetAllocation, RecurringExpenseCategory } from '@/constants/types';
import { buildTransactionIndexes } from '@/lib/transactionIndexes';
import {
  buildCreditCardInstallments,
  getTransactionBaseId,
  getTransactionFamily,
  normalizeLegacyInstallments,
  stripInstallmentSuffix,
} from '@/lib/creditInstallments';
import { 
  cancelAllNotifications,
  clearNotificationRegistry,
  reconcileNotifications,
  registerForPushNotificationsAsync,
} from '@/lib/notifications';

const STORAGE_KEYS = {
  TRANSACTIONS: '@horizonte:transactions',
  ACCOUNTS: '@horizonte:accounts',
  ACTIVE_ACCOUNTS: '@horizonte:active_accounts',
  MONTHLY_BUDGETS: '@horizonte:monthly_budgets',
  SHOW_PENDING: '@horizonte:show_pending',
  RECURRING_EXPENSES: '@horizonte:recurring_expenses',
  BUDGET_ALLOCATION: '@horizonte:budget_allocation',
  RECURRING_OVERRIDES: '@horizonte:recurring_overrides', // categorias dos itens auto-detectados
};

const DEFAULT_BUDGET_ALLOCATION: BudgetAllocation = {
  investimento: 50,
  fixo: 25,
  variavel: 15,
  outros: 10,
};

export function useStore() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccountIds, setActiveAccountIdsState] = useState<string[]>([]);
  const [activeAccountsConfigured, setActiveAccountsConfigured] = useState(false);
  const [monthlyBudgets, setMonthlyBudgets] = useState<Record<string, number>>({});
  const [showPending, setShowPendingState] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>([]);
  const [budgetAllocation, setBudgetAllocationState] = useState<BudgetAllocation>(DEFAULT_BUDGET_ALLOCATION);
  // Record<groupId, categoria> — sobrescreve a classificação automática
  const [recurringOverrides, setRecurringOverrides] = useState<Record<string, RecurringExpenseCategory>>({});

  // Refs sincronizadas evitam stale closures em operações enfileiradas no writeLock
  const transactionsRef = useRef<Transaction[]>(transactions);
  const accountsRef = useRef<Account[]>(accounts);
  transactionsRef.current = transactions;
  accountsRef.current = accounts;

  // Mutex para serializar operações de escrita e evitar race conditions
  const writeLock = useRef<Promise<void>>(Promise.resolve());

  const withWriteLock = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const currentLock = writeLock.current;
    let resolve: () => void;
    writeLock.current = new Promise<void>((r) => { resolve = r; });
    return currentLock.then(fn).finally(() => resolve!());
  }, []);

  // --- MÉTODOS DE SALVAMENTO (Devem vir antes de serem usados em outros callbacks) ---
  
  const saveTransactions = useCallback(async (data: Transaction[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(data));
      transactionsRef.current = data;
      setTransactions(data);
    } catch (e) {
      console.error('Erro ao salvar transações:', e);
      throw e;
    }
  }, []);

  const persistAccounts = useCallback(async (data: Account[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(data));
      accountsRef.current = data;
      setAccounts(data);
    } catch (e) {
      console.error('Erro ao salvar contas:', e);
      throw e;
    }
  }, []);

  // Operações de conta também entram na fila de escrita para não concorrerem
  // com lançamentos que atualizam saldo e transações ao mesmo tempo.
  const saveAccounts = useCallback(
    (data: Account[]) => withWriteLock(() => persistAccounts(data)),
    [persistAccounts, withWriteLock],
  );

  // Grava transações e contas em uma única operação de armazenamento.
  const saveTransactionsAndAccounts = useCallback(async (txData: Transaction[], accData: Account[]) => {
    try {
      await AsyncStorage.multiSet([
        [STORAGE_KEYS.TRANSACTIONS, JSON.stringify(txData)],
        [STORAGE_KEYS.ACCOUNTS, JSON.stringify(accData)],
      ]);
      transactionsRef.current = txData;
      accountsRef.current = accData;
      setTransactions(txData);
      setAccounts(accData);
    } catch (e) {
      console.error('Erro ao salvar dados:', e);
      throw e;
    }
  }, []);

  // --- MÉTODOS DE PROCESSAMENTO ---

  const autoProcessOverdueTransactions = useCallback(async (currentTransactions: Transaction[], currentAccounts: Account[]) => {
    const today = new Date();
    today.setHours(23, 59, 59, 999); 

    let hasChanges = false;
    
    // Converte para Record (Dicionário) para busca e atualização O(1)
    const accountsMap: Record<string, Account> = {};
    for (const acc of currentAccounts) {
      accountsMap[acc.id] = { ...acc };
    }

    const updatedTransactions = currentTransactions.map(tx => {
      const txDate = new Date(tx.date);
      const isOverdue = txDate <= today;
      
      const targetAccount = accountsMap[tx.accountId];
      const isCreditCard =
        targetAccount?.type === 'cartao_credito' || tx.paymentMethod === 'credito';

      if (!tx.paid && !isCreditCard && isOverdue) {
        if (tx.reminderEnabled) {
          return tx;
        }
        hasChanges = true;
        
        if (targetAccount) {
          const delta = tx.type === 'receita' ? tx.amount : -tx.amount;
          targetAccount.balance += delta;
        }
        
        if (tx.type === 'transferencia' && tx.targetAccountId && accountsMap[tx.targetAccountId]) {
          accountsMap[tx.targetAccountId].balance += tx.amount;
        }

        return { ...tx, paid: true };
      }
      return tx;
    });

    if (hasChanges) {
      const updatedAccounts = Object.values(accountsMap);
      await saveTransactionsAndAccounts(updatedTransactions, updatedAccounts);
    }
  }, [saveTransactionsAndAccounts]);

  const loadData = useCallback(async () => {
    try {
      const [txRaw, accRaw, activeAccountsRaw, budgetsRaw, showPendingRaw, recurringExpensesRaw, budgetAllocationRaw, overridesRaw] =
        await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.TRANSACTIONS),
          AsyncStorage.getItem(STORAGE_KEYS.ACCOUNTS),
          AsyncStorage.getItem(STORAGE_KEYS.ACTIVE_ACCOUNTS),
          AsyncStorage.getItem(STORAGE_KEYS.MONTHLY_BUDGETS),
          AsyncStorage.getItem(STORAGE_KEYS.SHOW_PENDING),
          AsyncStorage.getItem(STORAGE_KEYS.RECURRING_EXPENSES),
          AsyncStorage.getItem(STORAGE_KEYS.BUDGET_ALLOCATION),
          AsyncStorage.getItem(STORAGE_KEYS.RECURRING_OVERRIDES),
        ]);

      const loadedTransactions = normalizeLegacyInstallments(txRaw ? JSON.parse(txRaw) : []);
      const loadedAccounts = accRaw ? JSON.parse(accRaw) : [];

      transactionsRef.current = loadedTransactions;
      accountsRef.current = loadedAccounts;
      setTransactions(loadedTransactions);
      setAccounts(loadedAccounts);
      if (activeAccountsRaw !== null) {
        try {
          const parsedActiveIds = JSON.parse(activeAccountsRaw);
          const availableAccountIds = new Set(loadedAccounts.map((account: Account) => account.id));
          const validActiveIds = Array.isArray(parsedActiveIds)
            ? parsedActiveIds.filter((id): id is string => typeof id === 'string' && availableAccountIds.has(id))
            : null;

          if (validActiveIds) {
            setActiveAccountIdsState(validActiveIds);
            setActiveAccountsConfigured(true);
          } else {
            setActiveAccountIdsState(loadedAccounts.map((account: Account) => account.id));
            setActiveAccountsConfigured(false);
          }
        } catch {
          setActiveAccountIdsState(loadedAccounts.map((account: Account) => account.id));
          setActiveAccountsConfigured(false);
        }
      } else {
        // Instalações antigas ainda não têm essa preferência. Mantemos o
        // comportamento anterior: todas as contas começam selecionadas.
        setActiveAccountIdsState(loadedAccounts.map((account: Account) => account.id));
        setActiveAccountsConfigured(false);
      }
      setMonthlyBudgets(budgetsRaw ? JSON.parse(budgetsRaw) : {});
      setRecurringExpenses(recurringExpensesRaw ? JSON.parse(recurringExpensesRaw) : []);
      setBudgetAllocationState(budgetAllocationRaw ? JSON.parse(budgetAllocationRaw) : DEFAULT_BUDGET_ALLOCATION);
      setRecurringOverrides(overridesRaw ? JSON.parse(overridesRaw) : {});

      if (showPendingRaw !== null) {
        setShowPendingState(JSON.parse(showPendingRaw));
      }

      await autoProcessOverdueTransactions(loadedTransactions, loadedAccounts);
    } catch (e) {
      console.error("Erro ao carregar dados:", e);
    } finally {
      setLoading(false);
    }
  }, [autoProcessOverdueTransactions]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const notificationSignature = useMemo(() => {
    const cards = accounts
      .filter((account) => account.type === 'cartao_credito')
      .map((account) => ({
        id: account.id,
        name: account.name,
        closingDay: account.closingDay,
        dueDay: account.dueDay,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    const reminders = transactions
      .filter((transaction) => transaction.reminderEnabled && !transaction.paid)
      .map((transaction) => ({
        id: transaction.id,
        date: transaction.date,
        description: transaction.description,
        amount: transaction.amount,
        reminderEnabled: transaction.reminderEnabled,
        paid: transaction.paid,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    return JSON.stringify({ cards, reminders });
  }, [accounts, transactions]);

  const notificationsInitialized = useRef(false);

  useEffect(() => {
    if (loading) return;

    let cancelled = false;
    const syncNotifications = async () => {
      if (!notificationsInitialized.current) {
        await registerForPushNotificationsAsync();
        notificationsInitialized.current = true;
      }

      if (!cancelled) {
        await reconcileNotifications(accounts, transactions);
      }
    };

    syncNotifications().catch((error) => {
      console.error('Erro ao sincronizar notificações:', error);
    });

    return () => {
      cancelled = true;
    };
  }, [loading, notificationSignature]);

  // --- DEMAIS MÉTODOS ---

  const setShowPending = useCallback(async (value: boolean) => {
    await AsyncStorage.setItem(
      STORAGE_KEYS.SHOW_PENDING,
      JSON.stringify(value),
    );
    setShowPendingState(value);
  }, []);

  const saveActiveAccountIds = useCallback(
    (ids: string[]) => withWriteLock(async () => {
      await AsyncStorage.setItem(
        STORAGE_KEYS.ACTIVE_ACCOUNTS,
        JSON.stringify(ids),
      );
      setActiveAccountIdsState(ids);
      setActiveAccountsConfigured(true);
    }),
    [withWriteLock],
  );

  const exportBackup = useCallback(() => withWriteLock(createBackup), [withWriteLock]);
  const restoreFromBackup = useCallback((input: unknown) => withWriteLock(async () => {
    await restoreBackup(input);
    try {
      await clearProjectionNotification();
      await cancelAllNotifications();
      await clearNotificationRegistry();
    } catch (error) {
      console.error('Dados restaurados; falha ao limpar notificações antigas:', error);
    } finally {
      emitAppEvent('restored');
    }
  }), [withWriteLock]);

  const clearAllData = useCallback(
    () => withWriteLock(async () => {
      await clearProjectionNotification();
      await cancelAllNotifications();
      await clearNotificationRegistry();
      const allKeys = Object.keys(BACKUP_FIELDS).map(backupKey);
      if (allKeys.length > 0) {
        await AsyncStorage.multiRemove(allKeys);
      }
      transactionsRef.current = [];
      accountsRef.current = [];
      setTransactions([]);
      setAccounts([]);
      setActiveAccountIdsState([]);
      setActiveAccountsConfigured(false);
      setMonthlyBudgets({});
      setShowPendingState(true);
      setRecurringExpenses([]);
      setBudgetAllocationState(DEFAULT_BUDGET_ALLOCATION);
      setRecurringOverrides({});
      emitAppEvent('restored');
    }),
    [withWriteLock],
  );

  // --- CRUD: GASTOS RECORRENTES ---

  const saveRecurringExpenses = useCallback(async (data: RecurringExpense[]) => {
    await AsyncStorage.setItem(STORAGE_KEYS.RECURRING_EXPENSES, JSON.stringify(data));
    setRecurringExpenses(data);
  }, []);

  const addRecurringExpense = useCallback(async (expense: Omit<RecurringExpense, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const newExpense: RecurringExpense = {
      ...expense,
      id: Date.now().toString(),
      createdAt: now,
      updatedAt: now,
    };
    const updated = [...recurringExpenses, newExpense];
    await saveRecurringExpenses(updated);
    return newExpense;
  }, [recurringExpenses, saveRecurringExpenses]);

  const updateRecurringExpense = useCallback(async (expense: RecurringExpense) => {
    const updated = recurringExpenses.map((e) =>
      e.id === expense.id ? { ...expense, updatedAt: new Date().toISOString() } : e
    );
    await saveRecurringExpenses(updated);
  }, [recurringExpenses, saveRecurringExpenses]);

  const deleteRecurringExpense = useCallback(async (id: string) => {
    const updated = recurringExpenses.filter((e) => e.id !== id);
    await saveRecurringExpenses(updated);
  }, [recurringExpenses, saveRecurringExpenses]);

  // --- ALOCAÇÃO ORÇAMENTÁRIA ---

  const saveBudgetAllocation = useCallback(async (allocation: BudgetAllocation) => {
    await AsyncStorage.setItem(STORAGE_KEYS.BUDGET_ALLOCATION, JSON.stringify(allocation));
    setBudgetAllocationState(allocation);
  }, []);

  // --- OVERRIDE DE CATEGORIA DE RECORRÊNCIA AUTO-DETECTADA ---

  const saveRecurringOverride = useCallback(async (groupId: string, category: RecurringExpenseCategory) => {
    const updated = { ...recurringOverrides, [groupId]: category };
    await AsyncStorage.setItem(STORAGE_KEYS.RECURRING_OVERRIDES, JSON.stringify(updated));
    setRecurringOverrides(updated);
  }, [recurringOverrides]);

  const addTransaction = useCallback(
    (tx: any) => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      const newTransactions: Transaction[] = [];
      let updatedAccounts = currentAccounts;

      const targetAccount = updatedAccounts.find((a) => a.id === tx.accountId);
      const isCreditCard = targetAccount?.type === 'cartao_credito';
      const finalizedTxMethod = isCreditCard
        ? 'credito'
        : tx.paymentMethod || 'debito';
      const isCreditTx = isCreditCard || finalizedTxMethod === 'credito';

      const closingDay = targetAccount?.closingDay || 25;
      const dueDay = targetAccount?.dueDay || 5;

      if (isCreditCard && (!tx.recurrence || tx.recurrence === 'unica')) {
        const baseDate = new Date(tx.date);
        const installmentsCount =
          tx.totalInstallments && tx.totalInstallments > 1
            ? tx.totalInstallments
            : 1;
        const baseId = Date.now().toString();
        const generated = buildCreditCardInstallments({
          baseTx: { ...tx, paid: false },
          totalAmount: tx.amount,
          installmentsCount,
          purchaseDate: baseDate,
          closingDay,
          dueDay,
          baseId,
        });
        newTransactions.push(...generated);
      }
      else if (tx.recurrence === 'mensal' || tx.recurrence === 'anual' || tx.recurrence === 'semanal' || tx.recurrence === 'diaria' || tx.recurrence === 'quinto_dia_util') {
        const baseId = Date.now().toString();
        const baseDate = new Date(tx.date);

        const maxRecurrences = tx.calculatedRecurrenceCount || 24;
        const today = new Date();
        today.setHours(23, 59, 59, 999);

        for (let i = 0; i < maxRecurrences; i++) {
          let currentDate = new Date(baseDate);

          if (tx.recurrence === 'mensal') {
            const totalMonths = baseDate.getMonth() + i;
            const targetYear = baseDate.getFullYear() + Math.floor(totalMonths / 12);
            const targetMonth = ((totalMonths % 12) + 12) % 12;
            const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
            currentDate = new Date(
              targetYear,
              targetMonth,
              Math.min(baseDate.getDate(), maxDay),
              baseDate.getHours(),
              baseDate.getMinutes(),
              baseDate.getSeconds(),
            );
          } else if (tx.recurrence === 'anual') {
            const targetYear = baseDate.getFullYear() + i;
            const targetMonth = baseDate.getMonth();
            const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
            currentDate = new Date(
              targetYear,
              targetMonth,
              Math.min(baseDate.getDate(), maxDay),
              baseDate.getHours(),
              baseDate.getMinutes(),
              baseDate.getSeconds(),
            );
          } else if (tx.recurrence === 'semanal') {
            currentDate.setDate(baseDate.getDate() + (i * 7));
          } else if (tx.recurrence === 'diaria') {
            currentDate.setDate(baseDate.getDate() + i);
          } else if (tx.recurrence === 'quinto_dia_util') {
            // Calcula mês/ano corretamente para recorrências que cruzam virada de ano
            const totalMonths = baseDate.getMonth() + i;
            const targetYear = baseDate.getFullYear() + Math.floor(totalMonths / 12);
            const targetMonth = totalMonths % 12;
            
            let businessDaysCount = 0;
            let day = 1;
            while (businessDaysCount < 5) {
              const d = new Date(targetYear, targetMonth, day);
              const dayOfWeek = d.getDay();
              if (dayOfWeek !== 0 && dayOfWeek !== 6) { 
                businessDaysCount++;
              }
              if (businessDaysCount < 5) day++;
            }
            currentDate = new Date(targetYear, targetMonth, day, 12, 0, 0);
          }

          const isFuture = currentDate > today;
          const isPaid = !isCreditTx && (i === 0 ? tx.paid : false) && !isFuture;

          newTransactions.push({
            ...tx,
            id: `${baseId}-${i}`,
            groupId: baseId,
            groupIndex: i,
            date: currentDate.toISOString(),
            paid: isPaid,
            paymentMethod: finalizedTxMethod,
          });

          if (isPaid) {
            updatedAccounts = updatedAccounts.map((acc) => {
              if (acc.id === tx.accountId && acc.type !== 'cartao_credito') {
                const delta = tx.type === 'receita' ? tx.amount : -tx.amount;
                return { ...acc, balance: acc.balance + delta };
              }
              if (
                tx.type === 'transferencia' &&
                acc.id === tx.targetAccountId &&
                acc.type !== 'cartao_credito'
              ) {
                return { ...acc, balance: acc.balance + tx.amount };
              }
              return acc;
            });
          }
        }
      }
      else {
        const today = new Date();
        today.setHours(23, 59, 59, 999);
        const txDate = new Date(tx.date);
        const isFuture = txDate > today;
        const finalizedPaid = !isCreditTx && tx.paid && !isFuture;

        const newTx: Transaction = {
          ...tx,
          id: Date.now().toString(),
          paymentMethod: finalizedTxMethod,
          paid: finalizedPaid,
        };
        newTransactions.push(newTx);

        if (finalizedPaid) {
          updatedAccounts = updatedAccounts.map((acc) => {
            if (acc.id === tx.accountId && acc.type !== 'cartao_credito') {
              const delta = tx.type === 'receita' ? tx.amount : -tx.amount;
              return { ...acc, balance: acc.balance + delta };
            }
            if (
              tx.type === 'transferencia' &&
              acc.id === tx.targetAccountId &&
              acc.type !== 'cartao_credito'
            ) {
              return { ...acc, balance: acc.balance + tx.amount };
            }
            return acc;
          });
        }
      }

      const updated = [...newTransactions, ...currentTransactions];
      if (updatedAccounts === currentAccounts) {
        await saveTransactions(updated);
      } else {
        await saveTransactionsAndAccounts(updated, updatedAccounts);
      }

      return newTransactions[0];
    }),
    [transactions, accounts, saveTransactions, saveTransactionsAndAccounts, withWriteLock],
  );

  const deleteTransaction = useCallback(
    (id: string, mode: 'single' | 'future' | 'all' = 'single') => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      const targetTx = currentTransactions.find((t) => t.id === id);
      if (!targetTx) return;

      let idsToDelete = [id];
      const familyTxs = getTransactionFamily(targetTx, currentTransactions);
      const isPartOfFamily = familyTxs.length > 1;

      if (isPartOfFamily && mode !== 'single') {
        if (mode === 'all') {
          idsToDelete = familyTxs.map((t) => t.id);
        } else if (mode === 'future') {
          const targetTime = new Date(targetTx.date).getTime();
          const futureTxs = familyTxs.filter(
            (t) => new Date(t.date).getTime() >= targetTime,
          );
          idsToDelete = futureTxs.map((t) => t.id);
        }
      }

      const updated = currentTransactions.filter((t) => !idsToDelete.includes(t.id));
      let updatedAccounts = [...currentAccounts];
      const txsToDelete = currentTransactions.filter((t) =>
        idsToDelete.includes(t.id),
      );

      txsToDelete.forEach((deletedTx) => {
        if (deletedTx.paid) {
          updatedAccounts = updatedAccounts.map((acc) => {
            if (acc.id === deletedTx.accountId && acc.type !== 'cartao_credito') {
              const delta =
                deletedTx.type === 'receita'
                  ? -deletedTx.amount
                  : deletedTx.amount;
              return { ...acc, balance: acc.balance + delta };
            }
            if (
              deletedTx.type === 'transferencia' &&
              acc.id === deletedTx.targetAccountId &&
              acc.type !== 'cartao_credito'
            ) {
              return { ...acc, balance: acc.balance - deletedTx.amount };
            }
            return acc;
          });
        }
      });

      await saveTransactionsAndAccounts(updated, updatedAccounts);
    }),
    [transactions, accounts, saveTransactionsAndAccounts, withWriteLock],
  );

  const updateTransaction = useCallback(
    (
      updatedTx: Transaction,
      mode: 'single' | 'future' | 'all' = 'single',
    ) => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      const oldTx = currentTransactions.find((t) => t.id === updatedTx.id);
      if (!oldTx) return;

      let updatedAccounts = [...currentAccounts];

      const targetAccount = currentAccounts.find((a) => a.id === updatedTx.accountId);
      const isCreditCard = targetAccount?.type === 'cartao_credito';
      const closingDay = targetAccount?.closingDay || 25;
      const dueDay = targetAccount?.dueDay || 5;

      const revertBalance = (tx: Transaction) => {
        if (!tx.paid) return;
        updatedAccounts = updatedAccounts.map((acc) => {
          if (acc.id === tx.accountId && acc.type !== 'cartao_credito') {
            const delta = tx.type === 'receita' ? -tx.amount : tx.amount;
            return { ...acc, balance: acc.balance + delta };
          }
          if (
            tx.type === 'transferencia' &&
            acc.id === tx.targetAccountId &&
            acc.type !== 'cartao_credito'
          ) {
            return { ...acc, balance: acc.balance - tx.amount };
          }
          return acc;
        });
      };

      const applyBalance = (tx: Transaction) => {
        const today = new Date();
        today.setHours(23, 59, 59, 999);
        const txDate = new Date(tx.date);
        if (!tx.paid || txDate > today) return;
        
        updatedAccounts = updatedAccounts.map((acc) => {
          if (acc.id === tx.accountId && acc.type !== 'cartao_credito') {
            const delta = tx.type === 'receita' ? tx.amount : -tx.amount;
            return { ...acc, balance: acc.balance + delta };
          }
          if (
            tx.type === 'transferencia' &&
            acc.id === tx.targetAccountId &&
            acc.type !== 'cartao_credito'
          ) {
            return { ...acc, balance: acc.balance + tx.amount };
          }
          return acc;
        });
      };

      let finalTransactions = [...currentTransactions];
      const familyTxs = getTransactionFamily(oldTx, currentTransactions);
      const isPartOfFamily = familyTxs.length > 1;
      const oldInstallmentsCount =
        oldTx.totalInstallments ||
        (isPartOfFamily && oldTx.paymentMethod === 'credito' && oldTx.recurrence === 'unica'
          ? familyTxs.length
          : 1);
      const requestedInstallments =
        isCreditCard && (!updatedTx.recurrence || updatedTx.recurrence === 'unica')
          ? Math.max(1, updatedTx.totalInstallments || 1)
          : 1;
      // Re-parcelar uma família existente exige mode === 'all'; edições 'single'/'future'
      // nunca devem destruir ou substituir as demais parcelas da família.
      const isReinstallment =
        isCreditCard &&
        (!updatedTx.recurrence || updatedTx.recurrence === 'unica') &&
        requestedInstallments !== oldInstallmentsCount &&
        (!isPartOfFamily || mode === 'all');

      if (isReinstallment) {
        const existingFamily = familyTxs.length > 0 ? familyTxs : [oldTx];
        const existingIds = new Set(existingFamily.map((t) => t.id));
        const existingPaidByIndex = new Map<number, boolean>();

        existingFamily.forEach((tx, idx) => {
          revertBalance(tx);
          if (oldTx.paymentMethod === 'credito') {
            existingPaidByIndex.set(tx.groupIndex ?? idx, tx.paid);
          }
        });

        const baseId = getTransactionBaseId(oldTx) ?? oldTx.id;
        const rebuilt = buildCreditCardInstallments({
          baseTx: {
            ...updatedTx,
            description: stripInstallmentSuffix(updatedTx.description),
          },
          totalAmount: updatedTx.amount,
          installmentsCount: requestedInstallments,
          purchaseDate: new Date(updatedTx.date),
          closingDay,
          dueDay,
          baseId,
          singleId: oldTx.id,
          existingPaidByIndex,
        });

        finalTransactions = [
          ...rebuilt,
          ...finalTransactions.filter((t) => !existingIds.has(t.id)),
        ];
      } else if (isPartOfFamily && mode !== 'single') {
        const targetTime = new Date(oldTx.date).getTime();

        const txsToMutate =
          mode === 'all'
            ? familyTxs
            : familyTxs.filter((t) => new Date(t.date).getTime() >= targetTime);

        const oldDate = new Date(oldTx.date);
        const newDateBase = new Date(updatedTx.date);

        const cleanDescription = updatedTx.description.replace(/\s\(\d+\/\d+\)$/, "");

        txsToMutate.forEach((mutantOld) => {
          revertBalance(mutantOld);
          let newMutantDate = new Date(mutantOld.date);

          if (isCreditCard && mutantOld.groupIndex !== undefined) {
            const editedIndex = oldTx.groupIndex ?? 0;
            const monthOffset = mutantOld.groupIndex - editedIndex;
            if (monthOffset === 0) {
              newMutantDate = new Date(newDateBase);
            } else {
              const totalMonths = newDateBase.getMonth() + monthOffset;
              const targetYear = newDateBase.getFullYear() + Math.floor(totalMonths / 12);
              const targetMonth = ((totalMonths % 12) + 12) % 12;
              const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
              const safeDay = Math.min(newDateBase.getDate(), maxDay);
              newMutantDate = new Date(targetYear, targetMonth, safeDay, 12, 0, 0);
            }
          } else if (oldDate.getDate() !== newDateBase.getDate()) {
            const maxDay = new Date(
              newMutantDate.getFullYear(),
              newMutantDate.getMonth() + 1,
              0,
            ).getDate();
            newMutantDate.setDate(Math.min(newDateBase.getDate(), maxDay));
          }

          const oldSuffixMatch = mutantOld.description.match(/\s\(\d+\/\d+\)$/);
          const oldSuffix = oldSuffixMatch ? oldSuffixMatch[0] : '';

          const mutantWasCreditCard =
            mutantOld.paymentMethod === 'credito' ||
            currentAccounts.find((a) => a.id === mutantOld.accountId)?.type === 'cartao_credito';
          const nextPaid = isCreditCard
            ? (mutantWasCreditCard
                ? (mutantOld.id === oldTx.id ? updatedTx.paid : mutantOld.paid)
                : false)
            : (mutantOld.id === oldTx.id ? updatedTx.paid : mutantOld.paid);

          const mutantNew: Transaction = {
            ...mutantOld,
            amount: updatedTx.amount,
            description: `${cleanDescription}${oldSuffix}`,
            accountId: updatedTx.accountId,
            targetAccountId: updatedTx.targetAccountId,
            type: updatedTx.type,
            paymentMethod: isCreditCard ? 'credito' : updatedTx.paymentMethod || 'debito',
            notes: updatedTx.notes,
            tripId: updatedTx.tripId,
            reminderEnabled: updatedTx.reminderEnabled,
            paid: nextPaid,
            date: newMutantDate.toISOString(),
          };

          applyBalance(mutantNew);

          finalTransactions = finalTransactions.map((t) =>
            t.id === mutantNew.id ? mutantNew : t,
          );
        });
      } else {
        revertBalance(oldTx);
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);
        const isFutureTx = new Date(updatedTx.date) > todayEnd;
        const oldAccount = currentAccounts.find((a) => a.id === oldTx.accountId);
        const wasCreditCard =
          oldTx.paymentMethod === 'credito' || oldAccount?.type === 'cartao_credito';
        const normalizedPaid = isCreditCard
          ? (wasCreditCard ? updatedTx.paid : false)
          : updatedTx.paid && !isFutureTx;
        const detachedTx = {
          ...updatedTx,
          paymentMethod: isCreditCard ? 'credito' : updatedTx.paymentMethod || 'debito',
          paid: normalizedPaid,
          groupId: undefined,
        };
        applyBalance(detachedTx);

        finalTransactions = finalTransactions.map((t) =>
          t.id === updatedTx.id ? detachedTx : t,
        );
      }

      await saveTransactionsAndAccounts(finalTransactions, updatedAccounts);

    }),
    [transactions, accounts, saveTransactionsAndAccounts, withWriteLock],
  );

  const getEffectiveBudget = useCallback(
    (year: number, month: number) => {
      const currentKey = `${year}-${String(month).padStart(2, '0')}`;
      if (monthlyBudgets[currentKey]) return monthlyBudgets[currentKey];

      const sortedKeys = Object.keys(monthlyBudgets).sort().reverse();
      for (const key of sortedKeys) {
        if (key < currentKey) return monthlyBudgets[key];
      }

      return 0;
    },
    [monthlyBudgets],
  );

  const saveMonthlyBudget = useCallback(
    async (year: number, month: number, value: number) => {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      const updatedBudgets = { ...monthlyBudgets, [key]: value };

      setMonthlyBudgets(updatedBudgets);
      await AsyncStorage.setItem(
        STORAGE_KEYS.MONTHLY_BUDGETS,
        JSON.stringify(updatedBudgets),
      );
    },
    [monthlyBudgets],
  );

  const totalBalance = useMemo(() => accounts.reduce((sum, a) => {
    if (a.type === 'cartao_credito') {
      return sum;
    }
    return sum + a.balance;
  }, 0), [accounts]);

  const { monthlyIncome, monthlyExpense } = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const currentMonthPrefix = `${year}-${month}`;

    let income = 0;
    let expense = 0;

    for (let i = 0; i < transactions.length; i++) {
      const t = transactions[i];
      if (!t.paid || !t.date || !t.date.startsWith(currentMonthPrefix)) continue;
      if (t.type === 'receita') {
        income += t.amount;
      } else if (t.type === 'despesa') {
        expense += t.amount;
      }
    }

    return { monthlyIncome: income, monthlyExpense: expense };
  }, [transactions]);

  const transactionIndexes = useMemo(
    () => buildTransactionIndexes(transactions),
    [transactions],
  );

  const payCreditCardInvoice = useCallback(
    (
      creditCardId: string,
      sourceAccountId: string,
      targetMonth: number,
      targetYear: number,
    ) => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      const cardAccount = currentAccounts.find((a) => a.id === creditCardId);
      if (!cardAccount || cardAccount.type !== 'cartao_credito') return;

      const invoiceTxs = currentTransactions.filter((tx) => {
        if (
          tx.accountId !== creditCardId ||
          tx.paymentMethod !== 'credito' ||
          tx.paid
        )
          return false;

        const closingDay = cardAccount.closingDay || 25;
        const dueDay = cardAccount.dueDay || 5;
        const d = new Date(tx.date);

        let m = d.getMonth() + 1;
        let y = d.getFullYear();

        if (d.getDate() >= closingDay) m += 1;
        if (dueDay < closingDay) m += 1;

        while (m > 12) {
          m -= 12;
          y += 1;
        }

        return (m - 1) === targetMonth && y === targetYear;
      });

      if (invoiceTxs.length === 0) return;

      const invoiceTotal = invoiceTxs.reduce(
        (sum, tx) => sum + (tx.type === 'receita' ? -tx.amount : tx.amount),
        0,
      );

      const invoiceTxIds = invoiceTxs.map((t) => t.id);
      const updatedTransactions = currentTransactions.map((tx) => {
        if (invoiceTxIds.includes(tx.id)) {
          return { ...tx, paid: true };
        }
        return tx;
      });

      const paymentTx: Transaction = {
        id: Date.now().toString(),
        description: `Pagamento Fatura - ${cardAccount.name}`,
        amount: invoiceTotal,
        type: 'despesa',
        date: new Date().toISOString(),
        accountId: sourceAccountId,
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      };

      const finalTransactions = [paymentTx, ...updatedTransactions];

      const updatedAccounts = currentAccounts.map((acc) => {
        if (acc.id === sourceAccountId) {
          return { ...acc, balance: acc.balance - invoiceTotal };
        }
        return acc;
      });

      await saveTransactionsAndAccounts(finalTransactions, updatedAccounts);
    }),
    [transactions, accounts, saveTransactionsAndAccounts, withWriteLock],
  );

  const anticipateCreditCardPayment = useCallback(
    (
      creditCardId: string,
      sourceAccountId: string,
      amount: number,
      targetMonth: number,
      targetYear: number,
    ) => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      const cardAccount = currentAccounts.find((a) => a.id === creditCardId);
      if (!cardAccount) return;

      const baseId = Date.now().toString();

      const paymentTx: Transaction = {
        id: `${baseId}-out`,
        description: `Antecipação - ${cardAccount.name}`,
        amount: amount,
        type: 'despesa',
        date: new Date().toISOString(),
        accountId: sourceAccountId,
        paymentMethod: 'debito',
        paid: true, 
        recurrence: 'unica',
      };

      const closingDay = cardAccount.closingDay || 25;
      const dueDay = cardAccount.dueDay || 5;
      
      const monthOffset = (dueDay < closingDay ? 1 : 0);
      const creditTxDate = new Date(targetYear, targetMonth - monthOffset, 1, 12, 0, 0);

      const creditTx: Transaction = {
        id: `${baseId}-in`,
        description: `Pagamento Antecipado`,
        amount: amount,
        type: 'receita',
        date: creditTxDate.toISOString(), 
        accountId: creditCardId,
        paymentMethod: 'credito',
        paid: false, 
        recurrence: 'unica',
      };

      const finalTransactions = [paymentTx, creditTx, ...currentTransactions];

      const updatedAccounts = currentAccounts.map((acc) => {
        if (acc.id === sourceAccountId) {
          return { ...acc, balance: acc.balance - amount };
        }
        return acc;
      });

      await saveTransactionsAndAccounts(finalTransactions, updatedAccounts);
    }),
    [transactions, accounts, saveTransactionsAndAccounts, withWriteLock]
  );

  const deleteMultipleTransactions = useCallback(
    (txIds: string[]) => withWriteLock(async () => {
      const currentTransactions = transactionsRef.current;
      const currentAccounts = accountsRef.current;
      let idsToRemove = new Set<string>();

      txIds.forEach((id) => {
        const targetTx = currentTransactions.find((t) => t.id === id);
        if (!targetTx) return;

        idsToRemove.add(id);
        const familyTxs = getTransactionFamily(targetTx, currentTransactions);
        if (familyTxs.length > 1) {
          familyTxs.forEach((t) => idsToRemove.add(t.id));
        }
      });

      const finalIdsToRemove = Array.from(idsToRemove);

      const updated = currentTransactions.filter((t) => !finalIdsToRemove.includes(t.id));
      let updatedAccounts = [...currentAccounts];
      const txsToDelete = currentTransactions.filter((t) => finalIdsToRemove.includes(t.id));

      txsToDelete.forEach((deletedTx) => {
        if (deletedTx.paid) {
          updatedAccounts = updatedAccounts.map((acc) => {
            if (acc.id === deletedTx.accountId && acc.type !== 'cartao_credito') {
              const delta = deletedTx.type === 'receita' ? -deletedTx.amount : deletedTx.amount;
              return { ...acc, balance: acc.balance + delta };
            }
            if (
              deletedTx.type === 'transferencia' &&
              acc.id === deletedTx.targetAccountId &&
              acc.type !== 'cartao_credito'
            ) {
              return { ...acc, balance: acc.balance - deletedTx.amount };
            }
            return acc;
          });
        }
      });

      await saveTransactionsAndAccounts(updated, updatedAccounts);
    }),
    [transactions, accounts, saveTransactionsAndAccounts, withWriteLock],
  );

  // Atualiza os metadados de uma conta e, opcionalmente, registra o ajuste de
  // saldo na mesma gravação. Isso evita duas gravações e não perde as mudanças
  // de nome, tipo, cor ou limite durante o ajuste.
  const saveAccountChange = useCallback(
    (
      data: Account[],
      adjustment?: {
        accountId: string;
        amount: number;
        type: 'receita' | 'despesa';
        description?: string;
      },
    ) => withWriteLock(async () => {
      const targetAccount = adjustment
        ? data.find((account) => account.id === adjustment.accountId)
        : undefined;
      if (!adjustment || adjustment.amount <= 0 || targetAccount?.type === 'cartao_credito') {
        await persistAccounts(data);
        return;
      }

      const adjustmentTransaction: Transaction = {
        id: Date.now().toString(),
        description: adjustment.description || 'Ajuste de Saldo',
        amount: adjustment.amount,
        type: adjustment.type,
        date: new Date().toISOString(),
        accountId: adjustment.accountId,
        paid: true,
        recurrence: 'unica',
        paymentMethod: 'debito',
      };

      const delta = adjustment.type === 'receita'
        ? adjustment.amount
        : -adjustment.amount;
      const finalAccounts = data.map((account) =>
        account.id === adjustment.accountId
          ? { ...account, balance: account.balance + delta }
          : account,
      );

      await saveTransactionsAndAccounts(
        [adjustmentTransaction, ...transactionsRef.current],
        finalAccounts,
      );
    }),
    [persistAccounts, saveTransactionsAndAccounts, transactions, withWriteLock],
  );

  return useMemo(
    () => ({
      transactions,
      transactionIndexes,
      accounts,
      activeAccountIds,
      activeAccountsConfigured,
      saveActiveAccountIds,
      monthlyBudgets,
      getEffectiveBudget,
      saveMonthlyBudget,
      showPending,
      setShowPending,
      loading,
      totalBalance,
      monthlyIncome,
      monthlyExpense,
      addTransaction,
      deleteTransaction,
      updateTransaction,
      saveAccounts,
      saveAccountChange,
      clearAllData,
      restoreFromBackup,
      exportBackup,
      payCreditCardInvoice,
      anticipateCreditCardPayment,
      deleteMultipleTransactions,
      // Orçamento
      recurringExpenses,
      addRecurringExpense,
      updateRecurringExpense,
      deleteRecurringExpense,
      budgetAllocation,
      saveBudgetAllocation,
      recurringOverrides,
      saveRecurringOverride,
    }),
    [
      transactions,
      transactionIndexes,
      accounts,
      activeAccountIds,
      activeAccountsConfigured,
      saveActiveAccountIds,
      monthlyBudgets,
      getEffectiveBudget,
      saveMonthlyBudget,
      showPending,
      setShowPending,
      loading,
      totalBalance,
      monthlyIncome,
      monthlyExpense,
      addTransaction,
      deleteTransaction,
      updateTransaction,
      saveAccounts,
      saveAccountChange,
      clearAllData,
      restoreFromBackup,
      exportBackup,
      payCreditCardInvoice,
      anticipateCreditCardPayment,
      deleteMultipleTransactions,
      recurringExpenses,
      addRecurringExpense,
      updateRecurringExpense,
      deleteRecurringExpense,
      budgetAllocation,
      saveBudgetAllocation,
      recurringOverrides,
      saveRecurringOverride,
    ],
  );
}
