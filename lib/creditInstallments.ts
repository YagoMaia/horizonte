import { Transaction } from '@/constants/types';

export function stripInstallmentSuffix(description: string): string {
  return description.replace(/\s\(\d+\/\d+\)$/, '');
}

export function inferInstallmentsFromDescription(description: string): number | undefined {
  const match = description.match(/\((\d+)\/(\d+)\)$/);
  if (!match) return undefined;
  const total = Number(match[2]);
  return Number.isInteger(total) && total > 1 ? total : undefined;
}

/**
 * Normaliza transações legadas de cartão de crédito que foram criadas sem
 * `totalInstallments` / `installmentNumber`, derivando os valores do tamanho
 * real da família (ou do sufixo `(x/y)` na descrição) sem perder dados.
 */
export function normalizeLegacyInstallments(transactions: Transaction[]): Transaction[] {
  const families = new Map<string, Transaction[]>();

  for (const tx of transactions) {
    if (tx.paymentMethod !== 'credito' || (tx.recurrence && tx.recurrence !== 'unica')) {
      continue;
    }
    const baseId = getTransactionBaseId(tx);
    if (!baseId) continue;
    const list = families.get(baseId);
    if (list) list.push(tx);
    else families.set(baseId, [tx]);
  }

  const normalizedById = new Map<string, { installmentNumber: number; totalInstallments: number }>();

  for (const family of families.values()) {
    if (family.length <= 1) continue;
    const sorted = [...family].sort((a, b) => {
      if (a.groupIndex !== undefined && b.groupIndex !== undefined) {
        return a.groupIndex - b.groupIndex;
      }
      return a.date.localeCompare(b.date);
    });
    const total = sorted.length;
    sorted.forEach((tx, index) => {
      normalizedById.set(tx.id, {
        installmentNumber: tx.installmentNumber ?? (tx.groupIndex !== undefined ? tx.groupIndex + 1 : index + 1),
        totalInstallments: tx.totalInstallments ?? total,
      });
    });
  }

  return transactions.map((tx) => {
    const inferred = normalizedById.get(tx.id);
    if (inferred) {
      if (
        tx.totalInstallments === inferred.totalInstallments &&
        tx.installmentNumber === inferred.installmentNumber
      ) {
        return tx;
      }
      return {
        ...tx,
        installmentNumber: inferred.installmentNumber,
        totalInstallments: inferred.totalInstallments,
      };
    }

    if (
      tx.paymentMethod === 'credito' &&
      (!tx.recurrence || tx.recurrence === 'unica') &&
      tx.totalInstallments === undefined
    ) {
      const fromDesc = inferInstallmentsFromDescription(tx.description);
      if (fromDesc) {
        return { ...tx, totalInstallments: fromDesc };
      }
    }

    return tx;
  });
}

export function getTransactionBaseId(tx: Pick<Transaction, 'id' | 'groupId'>): string | null {
  if (tx.groupId) return tx.groupId;
  if (tx.id.includes('-')) return tx.id.split('-')[0];
  return null;
}

export function getTransactionFamily(
  tx: Pick<Transaction, 'id' | 'groupId'>,
  transactions: Transaction[],
): Transaction[] {
  const baseId = getTransactionBaseId(tx);
  if (!baseId) {
    const exact = transactions.find((t) => t.id === tx.id);
    return exact ? [exact] : [];
  }

  return transactions.filter(
    (t) => t.groupId === baseId || t.id.startsWith(`${baseId}-`),
  );
}

/**
 * Uma transação só pertence a uma "família" (parcelamento 2x+ ou recorrência)
 * quando há mais de uma ocorrência vinculada ao mesmo grupo.
 * Compras à vista (1x) legadas que receberam `groupId` / `id: baseId-0`
 * não são tratadas como família.
 */
export function isTransactionPartOfFamily(
  tx: Pick<Transaction, 'id' | 'groupId'>,
  transactions: Transaction[],
): boolean {
  return getTransactionFamily(tx, transactions).length > 1;
}

export interface BuildCreditInstallmentsParams {
  baseTx: Omit<Transaction, 'id' | 'date' | 'amount' | 'description' | 'paid' | 'paymentMethod' | 'recurrence'> & {
    description: string;
    paid?: boolean;
  };
  totalAmount: number;
  installmentsCount: number;
  purchaseDate: Date;
  closingDay: number;
  dueDay: number;
  baseId: string;
  singleId?: string;
  existingPaidByIndex?: Map<number, boolean>;
}

export function buildCreditCardInstallments({
  baseTx,
  totalAmount,
  installmentsCount,
  purchaseDate,
  closingDay,
  dueDay,
  baseId,
  singleId,
  existingPaidByIndex,
}: BuildCreditInstallmentsParams): Transaction[] {
  const normalizedCount = Math.max(1, Math.floor(installmentsCount || 1));
  const cleanDescription = stripInstallmentSuffix(baseTx.description);

  if (normalizedCount === 1) {
    return [
      {
        ...baseTx,
        id: singleId ?? baseId,
        groupId: undefined,
        groupIndex: undefined,
        installmentNumber: 1,
        totalInstallments: 1,
        description: cleanDescription,
        amount: totalAmount,
        date: purchaseDate.toISOString(),
        // Compras novas no crédito nascem em aberto; apenas re-parcelamentos de
        // compras já existentes preservam o status via existingPaidByIndex (issue #3).
        paid: existingPaidByIndex?.get(0) ?? false,
        paymentMethod: 'credito',
        recurrence: 'unica',
      },
    ];
  }

  const totalCents = Math.round(totalAmount * 100);
  const baseCents = Math.floor(totalCents / normalizedCount);
  const remainderCents = totalCents % normalizedCount;
  const purchaseDay = purchaseDate.getDate();

  let baseM = purchaseDate.getMonth() + 1;
  const baseY = purchaseDate.getFullYear();
  if (purchaseDay >= closingDay) baseM += 1;
  if (dueDay < closingDay) baseM += 1;

  const result: Transaction[] = [];

  for (let i = 0; i < normalizedCount; i++) {
    let currentDate: Date;

    if (i === 0) {
      currentDate = new Date(purchaseDate);
    } else {
      const targetInvM = baseM + i;
      const monthForDate =
        targetInvM - (dueDay < closingDay ? 1 : 0) - (purchaseDay >= closingDay ? 1 : 0);

      const targetYear = baseY + Math.floor((monthForDate - 1) / 12);
      const targetMonth = (((monthForDate - 1) % 12) + 12) % 12;

      const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
      const safeDay = Math.min(purchaseDay, maxDay);

      // Se a compra original ocorreu após o fechamento mas o mês alvo é curto
      // (ex.: fev com closingDay 30), safeDay < closingDay cairia na fatura anterior.
      // Avançar para o dia 1 do mês seguinte preserva a sequência de faturas.
      if (purchaseDay >= closingDay && safeDay < closingDay) {
        currentDate = new Date(targetYear, targetMonth + 1, 1, 12, 0, 0);
      } else {
        currentDate = new Date(targetYear, targetMonth, safeDay, 12, 0, 0);
      }
    }

    const installmentAmount = (baseCents + (i < remainderCents ? 1 : 0)) / 100;

    result.push({
      ...baseTx,
      id: `${baseId}-${i}`,
      groupId: baseId,
      groupIndex: i,
      installmentNumber: i + 1,
      totalInstallments: normalizedCount,
      description: `${cleanDescription} (${i + 1}/${normalizedCount})`,
      amount: installmentAmount,
      date: currentDate.toISOString(),
      paid: existingPaidByIndex?.get(i) ?? false,
      paymentMethod: 'credito',
      recurrence: 'unica',
    });
  }

  return result;
}
