import { Account, Transaction } from '@/constants/types';
import { TransactionIndexes } from './transactionIndexes';
import { horizonChartStart } from './horizonChart';
import { PlanningDay } from './planning';

export type ProjectionTransaction = Transaction & { isVirtual?: boolean };
export interface ProjectionDay extends PlanningDay {
  day: number; weekDay: string; isPast: boolean; isToday: boolean;
  transactions: ProjectionTransaction[];
  cashOutflows: { label: string; amount: number }[];
}

export interface ProjectionInput {
  transactions: Transaction[];
  transactionIndexes: TransactionIndexes;
  accounts: Account[];
  selectedAccountIds: string[];
  activeGoalIdSet: Set<string>;
  activeBalance: number;
  year: number;
  month: number;
  startOfToday: Date;
  getEffectiveBudget: (year: number, month: number) => number;
}
const WEEK_DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
const getWeekDay = (year: number, month: number, day: number) => WEEK_DAYS[new Date(year, month, day).getDay()];

export function projectHorizon({ transactions, transactionIndexes, accounts, selectedAccountIds,
  activeGoalIdSet, activeBalance, year, month, startOfToday, getEffectiveBudget }: ProjectionInput) {
    const isPast =
      year < startOfToday.getFullYear() ||
      (year === startOfToday.getFullYear() && month < startOfToday.getMonth());
    const startYear = isPast ? year : startOfToday.getFullYear();
    const startMonth = isPast ? month : startOfToday.getMonth();

    // 1. Descobre o saldo exato no início do mês de partida (desfazendo o futuro)
    // Consideramos apenas as contas ativas no planejamento
    let openingBalance = activeBalance;
    
    // Transações já pagas que aconteceram do início do mês de partida até hoje
    // Precisamos retroceder o saldo até o dia 01 do mês de partida
    // IDs de contas ativas que NÃO são cartão de crédito (afetam o saldo real)
    const activeCashAccountIds = new Set(
      accounts
        .filter(a => selectedAccountIds.includes(a.id) && a.type !== 'cartao_credito')
        .map(a => a.id)
    );

    const startMonthStr = String(startMonth + 1).padStart(2, '0');
    const startMonthPrefix = `${startYear}-${startMonthStr}`;

    const txsToUndo = transactions.filter((tx) => {
      if (!tx.paid || !tx.date) return false;
      // Transações de cartão de crédito não afetam o saldo das contas bancárias diretamente.
      // O impacto no caixa vem das faturas virtuais (creditExpense) ou do pagamento da fatura (paymentMethod='debito').
      if (tx.paymentMethod === 'credito') return false;
      return tx.date >= startMonthPrefix;
    });

    const isLiquid = (id?: string) => !!id && (activeCashAccountIds.has(id) ||
      (id.startsWith('goal_') && activeGoalIdSet.has(id.slice(5))));
    const transferEffect = (tx: Transaction) => tx.amount *
      (Number(isLiquid(tx.targetAccountId || tx.toAccountId)) - Number(isLiquid(tx.accountId)));
    txsToUndo.forEach(tx => {
      if (tx.type === 'transferencia') openingBalance -= transferEffect(tx);
      else if (isLiquid(tx.accountId)) openingBalance -= tx.type === 'receita' ? tx.amount : -tx.amount;
    });

    let runningBalance = openingBalance;
    const resultsMap: Record<string, ProjectionDay[]> = {};
    let firstNegDate: string | null = null;

    let simYear = startYear;
    let simMonth = startMonth;

    // Alvo final: até o fim do próximo ano (máximo 1 ano à frente do ano atual)
    const horizonEnd = new Date(startOfToday.getFullYear() + 1, 11, 31);
    
    // Alvo visual: O mês que o utilizador escolheu + 2 meses para a frente (para encher a grelha)
    let visualEndYear = year;
    let visualEndMonth = month + 2;
    if (visualEndMonth > 11) {
      visualEndMonth -= 12;
      visualEndYear++;
    }

    const visualEndDate = new Date(visualEndYear, visualEndMonth, 31);
    const chartEndDate = horizonChartStart(year, month, startOfToday);
    chartEndDate.setDate(chartEndDate.getDate() + 89);
    const calculationEndDate = new Date(Math.max(visualEndDate.getTime(), horizonEnd.getTime(), chartEndDate.getTime()));

    // Faturas virtuais usam o índice compartilhado; o agrupamento por dia já veio do store.
    const virtualInvoiceTxs: Record<string, ProjectionTransaction[]> = {};
    const txsByMonthAndDay = transactionIndexes.byMonthAndDay;

    accounts.filter(a => a.type === 'cartao_credito').forEach(card => {
      const closingDay = card.closingDay || 25;
      const dueDay = card.dueDay || 5;
      
      const cardUnpaidTxs = (transactionIndexes.creditByCard.get(card.id) ?? [])
        .filter(tx => !tx.paid);
      
      const invoiceTotals: Record<string, number> = {};
      
      cardUnpaidTxs.forEach(tx => {
        if (!tx.date) return;
        const y = parseInt(tx.date.substring(0, 4), 10);
        const mStr = parseInt(tx.date.substring(5, 7), 10);
        const d = parseInt(tx.date.substring(8, 10), 10);
        
        let m = mStr;
        let invoiceY = y;
        if (d >= closingDay) m += 1;
        if (dueDay < closingDay) m += 1;
        while (m > 12) { m -= 12; invoiceY += 1; }
        
        const invoiceMonth = m - 1;
        const invoiceDay = Math.min(dueDay, getDaysInMonth(invoiceY, invoiceMonth));
        const dateKey = `${invoiceY}-${invoiceMonth}-${invoiceDay}`;
        
        invoiceTotals[dateKey] = (invoiceTotals[dateKey] || 0) + (tx.type === 'receita' ? -tx.amount : tx.amount);
      });
      
      Object.entries(invoiceTotals).forEach(([dateKey, amount]) => {
        if (amount > 0) {
          if (!virtualInvoiceTxs[dateKey]) virtualInvoiceTxs[dateKey] = [];
          const [y, m, d] = dateKey.split('-').map(Number);
          virtualInvoiceTxs[dateKey].push({
            id: `virtual-invoice-${card.id}-${dateKey}`,
            description: `Fatura ${card.name}`,
            amount: amount,
            type: 'despesa',
            date: new Date(y, m, d).toISOString(),
            accountId: card.id,
            paymentMethod: 'debito', // Para não ser filtrado no effectiveDayTxs
            paid: false,
            recurrence: 'unica',
            isVirtual: true, // Tag para identificar que impacta o caixa independente da conta
          });
        }
      });
    });

    // 2. Roda a fita do tempo
    while (new Date(simYear, simMonth, 1) <= calculationEndDate) {
      const simDaysCount = getDaysInMonth(simYear, simMonth);
      const simBudget = getEffectiveBudget(simYear, simMonth);
      const monthKey = `${simYear}-${simMonth}`;
      const monthDays = [];

      const searchPrefix = `${simYear}-${String(simMonth + 1).padStart(2, '0')}`;
      const txsByDay = txsByMonthAndDay.get(searchPrefix);

      let accumulatedMonthlyExpense = 0;
      let frozenFutureDailyPlan = 0;

      for (let d = 1; d <= simDaysCount; d++) {
        const dbTxs = txsByDay?.get(d) || [];
        const vTxs = virtualInvoiceTxs[`${simYear}-${simMonth}-${d}`] || [];
        const dayTxs: ProjectionTransaction[] = [...dbTxs, ...vTxs];
        
        const effectiveDayTxs = dayTxs.filter(tx => tx.paymentMethod !== 'credito');

        const income = effectiveDayTxs.reduce((sum, tx) => sum +
          (tx.type === 'transferencia' ? Math.max(0, transferEffect(tx)) :
            tx.type === 'receita' && isLiquid(tx.accountId) ? tx.amount : 0), 0);
        const expense = effectiveDayTxs.reduce((sum, tx) => sum +
          (!tx.isVirtual && tx.type === 'despesa' && isLiquid(tx.accountId) ? tx.amount : 0), 0);
        const transferOut = effectiveDayTxs.reduce((sum, tx) => sum +
          (tx.type === 'transferencia' ? Math.max(0, -transferEffect(tx)) : 0), 0);

        // Faturas de cartão de crédito (transações virtuais de fatura)
        const creditExpense = effectiveDayTxs
          .filter((t) => t.isVirtual && t.type === 'despesa')
          .reduce((s, t) => s + t.amount, 0);

        const dayDate = new Date(simYear, simMonth, d);
        const isDayPast =
          dayDate <
          new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate());
        const isDayToday =
          d === startOfToday.getDate() &&
          simMonth === startOfToday.getMonth() &&
          simYear === startOfToday.getFullYear();

        if (isDayPast) accumulatedMonthlyExpense += expense;

        let dailyPlan = 0;
        if (simBudget > 0) {
          if (isDayPast || isDayToday) {
            const remainingBudget = simBudget - accumulatedMonthlyExpense;
            const remainingDays = simDaysCount - d + 1;
            dailyPlan =
              remainingBudget > 0 ? remainingBudget / remainingDays : 0;
            if (isDayToday) frozenFutureDailyPlan = dailyPlan;
          } else {
            const isFutureMonthSim =
              simMonth > startOfToday.getMonth() || simYear > startOfToday.getFullYear();
            dailyPlan = isFutureMonthSim
              ? simBudget / simDaysCount
              : frozenFutureDailyPlan;
          }
        }

        const dayNet = income - expense - transferOut - creditExpense;
        if (isDayPast) {
          runningBalance += dayNet;
        } else {
          runningBalance += dayNet - dailyPlan;
        }

        if (runningBalance < 0 && !firstNegDate && !isDayPast && dayDate <= horizonEnd) {
          firstNegDate = dayDate.toISOString();
        }

        monthDays.push({
          day: d,
          weekDay: getWeekDay(simYear, simMonth, d),
          income,
          expense,
          transferOut,
          creditExpense,
          dailyPlan,
          balance: runningBalance,
          isPast: isDayPast,
          isToday: isDayToday,
          fullDate: dayDate.toISOString(),
          transactions: dayTxs,
          cashOutflows: effectiveDayTxs.map(tx => ({ label: tx.description,
            amount: tx.type === 'transferencia' ? Math.max(0, -transferEffect(tx)) :
              tx.type === 'despesa' && (tx.isVirtual || isLiquid(tx.accountId)) ? tx.amount : 0,
          })).filter(item => item.amount > 0),
        });
      }

      resultsMap[monthKey] = monthDays;
      simMonth++;
      if (simMonth > 11) {
        simMonth = 0;
        simYear++;
      }
    }

    return { resultsMap, firstNegativeDate: firstNegDate };
}
