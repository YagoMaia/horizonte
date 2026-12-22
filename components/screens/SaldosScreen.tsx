// components/screens/SaldosScreen.tsx
import React, { useMemo, useState, useRef, useCallback } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  ScrollView,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useTheme } from '@/hooks/useTheme';
import {
  calculateCreditCardInvoice,
  formatCurrency,
  formatDateShort,
  getTransactionVisuals,
} from '@/lib/utils';
import { useStoreContext } from '@/context/StoreContext';
import { ThemeColors } from '@/constants/theme';
import { Transaction, Account, TransactionType } from '@/constants/types';
import { TransactionDetailModal } from '../TransactionDetailModal';
import { AddTransactionModal } from '../AddTransactionModal';
import { Swipeable } from 'react-native-gesture-handler';
import { RecurrenceActionModal } from '../RecurrenceActionModal';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { isTransactionPartOfFamily } from '@/lib/creditInstallments';
import { SearchBar } from '../SearchBar';
import { useTransactionSearch } from '@/hooks/useTransactionSearch';
import { useSavingsGoals } from '@/hooks/useSavingsGoals';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];
const EMPTY_TRANSACTIONS: Transaction[] = [];

interface SaldosTransactionRowProps {
  tx: Transaction;
  sourceName: string;
  destName: string;
  colors: ThemeColors;
  onSelect: (tx: Transaction) => void;
  onDeletePrompt: (txId: string) => void;
  onRegisterRef: (txId: string, ref: Swipeable | null) => void;
  onSwipeOpen: (txId: string) => void;
}

const SaldosTransactionRow = React.memo(function SaldosTransactionRow({
  tx,
  sourceName,
  destName,
  colors,
  onSelect,
  onDeletePrompt,
  onRegisterRef,
  onSwipeOpen,
}: SaldosTransactionRowProps) {
  const visuals = getTransactionVisuals(tx.type, colors);
  const isCredit = tx.paymentMethod === 'credito';

  const handleRef = useCallback(
    (ref: Swipeable | null) => onRegisterRef(tx.id, ref),
    [onRegisterRef, tx.id],
  );

  const handleRightActions = useCallback(
    () => (
      <TouchableOpacity
        style={[styles.hiddenAction, styles.hiddenActionRight, { backgroundColor: colors.destructive }]}
        onPress={() => onDeletePrompt(tx.id)}
      >
        <Ionicons name='trash-outline' size={22} color='#FFF' />
        <Text style={styles.hiddenActionText}>Excluir</Text>
      </TouchableOpacity>
    ),
    [colors.destructive, onDeletePrompt, tx.id],
  );

  const handleWillOpen = useCallback(() => onSwipeOpen(tx.id), [onSwipeOpen, tx.id]);
  const handlePress = useCallback(() => onSelect(tx), [onSelect, tx]);

  return (
    <View style={styles.txRowWrapper}>
      <Swipeable
        ref={handleRef}
        renderRightActions={handleRightActions}
        onSwipeableWillOpen={handleWillOpen}
      >
        <TouchableOpacity
          style={[styles.txItem, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={handlePress}
          activeOpacity={0.78}
        >
          <View style={[styles.txIcon, { backgroundColor: visuals.bgColor }]}>
            <Ionicons name={visuals.icon as any} size={19} color={visuals.color} />
          </View>
          <View style={styles.txInfo}>
            <View style={styles.txTitleRow}>
              <Text style={[styles.txDesc, { color: colors.foreground }]} numberOfLines={1}>
                {tx.description}
              </Text>
              {isCredit && (
                <View
                  style={[
                    styles.txStatusPill,
                    { backgroundColor: tx.paid ? colors.successLight : colors.warningLight },
                  ]}
                >
                  <Text
                    style={[
                      styles.txStatusPillText,
                      { color: tx.paid ? colors.success : colors.warning },
                    ]}
                  >
                    {tx.paid ? 'Pago' : 'Em aberto'}
                  </Text>
                </View>
              )}
            </View>
            <Text style={[styles.txMetaText, { color: colors.mutedForeground }]} numberOfLines={1}>
              {formatDateShort(tx.date)} • {sourceName}
              {destName ? ` ➔ ${destName}` : ''}
            </Text>
          </View>
          <Text style={[styles.txAmount, { color: visuals.color }]}>
            {visuals.prefix}{formatCurrency(tx.amount)}
          </Text>
        </TouchableOpacity>
      </Swipeable>
    </View>
  );
});

type SaldosGoalsBridge = Pick<
  ReturnType<typeof useSavingsGoals>,
  'goals' | 'deposits' | 'addDeposit' | 'deleteDeposit'
>;

interface SaldosScreenProps {
  onOpenCreditCard?: (card: Account) => void;
  savingsGoals?: SaldosGoalsBridge;
}

export function SaldosScreen({ onOpenCreditCard, savingsGoals }: SaldosScreenProps) {
  if (savingsGoals) {
    return (
      <SaldosScreenContent
        onOpenCreditCard={onOpenCreditCard}
        savingsGoals={savingsGoals}
      />
    );
  }
  return <SaldosScreenWithGoals onOpenCreditCard={onOpenCreditCard} />;
}

function SaldosScreenWithGoals({ onOpenCreditCard }: { onOpenCreditCard?: (card: Account) => void }) {
  const savingsGoals = useSavingsGoals();
  return (
    <SaldosScreenContent
      onOpenCreditCard={onOpenCreditCard}
      savingsGoals={savingsGoals}
    />
  );
}

function SaldosScreenContent({
  onOpenCreditCard,
  savingsGoals,
}: {
  onOpenCreditCard?: (card: Account) => void;
  savingsGoals: SaldosGoalsBridge;
}) {
  const { colors } = useTheme();
  const {
    accounts,
    transactions,
    transactionIndexes,
    totalBalance,
    activeAccountIds = [],
    activeAccountsConfigured = false,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    loading,
  } = useStoreContext();
  const { goals, addDeposit, deposits, deleteDeposit } = savingsGoals;
  const insets = useSafeAreaInsets();

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [recurrenceDeleteData, setRecurrenceDeleteData] = useState<string | null>(null);
  const [simpleDeleteData, setSimpleDeleteData] = useState<Transaction | null>(null);
  const accountsMap = useMemo(() => {
    const map = new Map<string, Account>();
    accounts.forEach((a) => map.set(a.id, a));
    return map;
  }, [accounts]);

  const { bankAccounts, creditCardAccounts } = useMemo(() => {
    const banks: Account[] = [];
    const cards: Account[] = [];
    for (const acc of accounts) {
      if (acc.type === 'cartao_credito') cards.push(acc);
      else banks.push(acc);
    }
    return { bankAccounts: banks, creditCardAccounts: cards };
  }, [accounts]);

  const goalsMap = useMemo(() => {
    const map = new Map<string, typeof goals[0]>();
    goals.forEach((g) => map.set(g.id, g));
    return map;
  }, [goals]);

  const cardInvoicesMap = useMemo(() => {
    const map = new Map<string, number>();
    accounts.forEach((acc) => {
      if (acc.type === 'cartao_credito') {
        map.set(
          acc.id,
          calculateCreditCardInvoice(acc, transactionIndexes.creditByCard.get(acc.id) ?? EMPTY_TRANSACTIONS),
        );
      }
    });
    return map;
  }, [accounts, transactionIndexes]);

  const customTotalBalance = useMemo(() => {
    if (!activeAccountsConfigured) return totalBalance;
    return accounts.reduce((acc, account) => {
      if (account.type === 'cartao_credito') return acc;
      if (!activeAccountIds.includes(account.id)) return acc;
      return acc + account.balance;
    }, 0);
  }, [accounts, activeAccountIds, activeAccountsConfigured, totalBalance]);
  
  const overduePendingTransactions = useMemo(() => {
    const todayStr = new Date().toISOString().substring(0, 10); // YYYY-MM-DD
    return transactions.filter(tx => 
      !tx.paid && 
      tx.date && tx.date.substring(0, 10) <= todayStr && 
      tx.reminderEnabled
    );
  }, [transactions]);

  // ESTADOS PARA FILTROS
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [filterType, setFilterType] = useState<TransactionType | 'todas'>('todas');
  const [filterAccountId, setFilterAccountId] = useState<string | 'todas'>('todas');
  // Por padrão só mostra débito — crédito fica escondido para o extrato não pesar com faturas
  const [filterPaymentMethod, setFilterPaymentMethod] = useState<'debito' | 'credito' | 'todas'>('debito');

  // ESTADOS PARA NAVEGAÇÃO DE DATA
  const [currentDate, setCurrentDate] = useState(new Date());
  const selectedMonthPrefix = useMemo(
    () => `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`,
    [currentDate],
  );
  const selectedMonthTransactions = useMemo(
    () => transactionIndexes.byMonth.get(selectedMonthPrefix) ?? EMPTY_TRANSACTIONS,
    [transactionIndexes, selectedMonthPrefix],
  );

  // SEARCH HOOK
  const {
    searchTerm,
    setSearchTerm,
    clearSearch,
    isSearchActive,
    displayedResults,
    loadMore: searchLoadMore,
    hasMore: searchHasMore,
  } = useTransactionSearch(selectedMonthTransactions, {
    type: filterType,
    accountId: filterAccountId,
    monthPrefix: selectedMonthPrefix,
    paymentMethod: filterPaymentMethod,
  });

  // filterPaymentMethod 'debito' é o default, não conta como "filtro ativo" pro badge
  const activeFiltersCount =
    (filterType !== 'todas' ? 1 : 0) +
    (filterAccountId !== 'todas' ? 1 : 0) +
    (filterPaymentMethod !== 'debito' ? 1 : 0);

  const rowRefs = React.useRef(new Map<string, Swipeable>()).current;
  const currentlyOpenRowRef = useRef<string | null>(null);

  const closeCurrentlyOpenRow = useCallback(() => {
    if (currentlyOpenRowRef.current && rowRefs.get(currentlyOpenRowRef.current)) {
      rowRefs.get(currentlyOpenRowRef.current)?.close();
    }
  }, [rowRefs]);

  const handleRegisterRowRef = useCallback((txId: string, ref: Swipeable | null) => {
    if (ref) rowRefs.set(txId, ref);
    else rowRefs.delete(txId);
  }, [rowRefs]);

  const handleSwipeOpen = useCallback((txId: string) => {
    if (currentlyOpenRowRef.current && currentlyOpenRowRef.current !== txId) {
      closeCurrentlyOpenRow();
    }
    currentlyOpenRowRef.current = txId;
  }, [closeCurrentlyOpenRow]);

  const changeMonth = useCallback((offset: number) => {
    setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + offset, 1));
  }, []);

  // CÁLCULO DE ENTRADAS E SAÍDAS DO MÊS ATUAL
  const currentMonthStats = useMemo(() => {
    let income = 0;
    let expenseDebit = 0;
    let expenseCredit = 0;

    selectedMonthTransactions.forEach((tx) => {
      if (!tx.date || !tx.date.startsWith(selectedMonthPrefix)) return;

      if (tx.type === 'receita' && tx.paid) {
        income += tx.amount;
      } else if (tx.type === 'despesa') {
        const isInvoicePayment = tx.description.startsWith('Pagamento Fatura -') || tx.description.startsWith('Antecipação -') || tx.description.startsWith('Antecipação Fatura -');

        if (tx.paymentMethod === 'credito') {
          expenseCredit += tx.amount;
        } else if (tx.paid && !isInvoicePayment) {
          expenseDebit += tx.amount;
        }
      }
    });

    return { income, expense: expenseDebit + expenseCredit, expenseDebit, expenseCredit };
  }, [selectedMonthTransactions, selectedMonthPrefix]);

  // MOTOR DE BUSCA ATUALIZADO (Filtro por Mês)
  const displayedTransactions = useMemo(() => {
    return selectedMonthTransactions
      .filter((tx) => {
        // Regra 1: Filtro de Mês e Ano
        if (!tx.date || !tx.date.startsWith(selectedMonthPrefix)) {
          return false;
        }

        // Regra 2: Filtro de Tipo
        if (filterType !== 'todas' && tx.type !== filterType) return false;

        // Regra 3: Filtro de Conta
        if (filterAccountId !== 'todas') {
          if (tx.accountId !== filterAccountId && tx.targetAccountId !== filterAccountId) {
            return false;
          }
        }

        // Regra 4: Filtro de Método de Pagamento
        // 'debito' = exclui transações de crédito (cartão), mostrando só débito/dinheiro
        if (filterPaymentMethod === 'debito') {
          if (tx.paymentMethod === 'credito') return false;
        } else if (filterPaymentMethod === 'credito') {
          if (tx.paymentMethod !== 'credito') return false;
        }

        return true;
      })
      .sort((a, b) => a.date < b.date ? 1 : -1); // Compara strings ISO diretamente
  }, [selectedMonthTransactions, selectedMonthPrefix, filterType, filterAccountId, filterPaymentMethod]);

  React.useEffect(() => {
    closeCurrentlyOpenRow();
  }, [currentDate, filterType, filterAccountId, filterPaymentMethod, closeCurrentlyOpenRow]);

  const clearFilters = () => {
    setFilterType('todas');
    setFilterAccountId('todas');
    setFilterPaymentMethod('debito'); // reseta para o default
  };

  const [exportModalVisible, setExportModalVisible] = useState(false);

  const getMonthExportData = () => {
    const monthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
    const monthEnd = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0, 23, 59, 59);

    const monthTransactions = [...selectedMonthTransactions];

    const receitas = monthTransactions.filter(t => t.type === 'receita');
    const despesas = monthTransactions.filter(t => t.type === 'despesa');
    const transferencias = monthTransactions.filter(t => t.type === 'transferencia');

    const receitasPagas = receitas.filter(t => t.paid);
    const despesasPagas = despesas.filter(t => t.paid);
    const despesasCredito = despesas.filter(t => t.paymentMethod === 'credito');
    const despesasDebito = despesas.filter(t => t.paymentMethod !== 'credito' && t.paid);

    const resolveAccountName = (accountId: string) =>
      accounts.find(a => a.id === accountId)?.name ?? 'Conta removida';

    return {
      monthStart, monthEnd, monthTransactions,
      receitas, despesas, transferencias,
      receitasPagas, despesasPagas, despesasCredito, despesasDebito,
      resolveAccountName,
    };
  };

  const exportAsJson = async () => {
    setExportModalVisible(false);
    try {
      const { monthStart, monthEnd, receitas, despesas, transferencias, receitasPagas, despesasPagas, despesasCredito, despesasDebito, resolveAccountName, monthTransactions } = getMonthExportData();

      const mapTx = (tx: Transaction) => ({
        descricao: tx.description,
        valor: tx.amount,
        data: tx.date,
        conta: resolveAccountName(tx.accountId),
        pago: tx.paid,
        metodo: tx.paymentMethod || 'debito',
      });

      const exportData = {
        mes: MONTHS[currentDate.getMonth()],
        ano: currentDate.getFullYear(),
        periodo: {
          inicio: monthStart.toISOString().split('T')[0],
          fim: monthEnd.toISOString().split('T')[0],
        },
        resumo: {
          totalReceitas: receitasPagas.reduce((s, t) => s + t.amount, 0),
          totalDespesasDebito: despesasDebito.reduce((s, t) => s + t.amount, 0),
          totalDespesasCredito: despesasCredito.reduce((s, t) => s + t.amount, 0),
          totalTransferencias: transferencias.reduce((s, t) => s + t.amount, 0),
          saldoLiquido: receitasPagas.reduce((s, t) => s + t.amount, 0) - despesasPagas.reduce((s, t) => s + t.amount, 0),
          totalTransacoes: monthTransactions.length,
        },
        transacoes: {
          receitas: receitas.map(mapTx),
          despesas: despesas.map(mapTx),
          transferencias: transferencias.map((tx) => ({
            ...mapTx(tx),
            contaDestino: tx.targetAccountId ? resolveAccountName(tx.targetAccountId) : 'N/A',
          })),
        },
      };

      const monthStr = String(currentDate.getMonth() + 1).padStart(2, '0');
      const fileName = `extrato-${currentDate.getFullYear()}-${monthStr}.json`;
      const content = JSON.stringify(exportData, null, 2);

      await shareFile(fileName, content, 'application/json');
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível exportar os dados.');
    }
  };

  const exportAsCsv = async () => {
    setExportModalVisible(false);
    try {
      const { monthTransactions, resolveAccountName } = getMonthExportData();

      const header = 'Data;Descrição;Tipo;Valor;Conta;Conta Destino;Pago;Método\n';
      const rows = monthTransactions
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .map((tx) => {
          const data = tx.date.split('T')[0];
          const desc = tx.description.replace(/;/g, ',');
          const tipo = tx.type;
          const valor = tx.amount.toFixed(2).replace('.', ',');
          const conta = resolveAccountName(tx.accountId);
          const contaDestino = tx.type === 'transferencia' && tx.targetAccountId
            ? resolveAccountName(tx.targetAccountId) : '';
          const pago = tx.paid ? 'Sim' : 'Não';
          const metodo = tx.paymentMethod || 'debito';
          return `${data};${desc};${tipo};${valor};${conta};${contaDestino};${pago};${metodo}`;
        })
        .join('\n');

      const monthStr = String(currentDate.getMonth() + 1).padStart(2, '0');
      const fileName = `extrato-${currentDate.getFullYear()}-${monthStr}.csv`;
      const content = header + rows;

      await shareFile(fileName, content, 'text/csv');
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível exportar os dados.');
    }
  };

  const shareFile = async (fileName: string, content: string, mimeType: string) => {
    if (Platform.OS === 'web') {
      const blob = new Blob([content], { type: mimeType } as any);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } else {
      const filePath = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(filePath, content);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(filePath, { mimeType, dialogTitle: 'Exportar Extrato' });
      } else {
        Alert.alert('Exportado', `Arquivo salvo em: ${filePath}`);
      }
    }
  };

  const handleDeletePrompt = useCallback((txId: string) => {
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) return;
    const isFamily = isTransactionPartOfFamily(tx, transactions);
    if (isFamily) {
      closeCurrentlyOpenRow();
      setRecurrenceDeleteData(txId);
    } else {
      closeCurrentlyOpenRow();
      setSimpleDeleteData(tx);
    }
  }, [transactions, closeCurrentlyOpenRow]);

  const handleSelectTx = useCallback((tx: Transaction) => {
    setSelectedTx(tx);
  }, []);

  const listHeader = useMemo(() => (
    <View style={{ gap: 16, paddingBottom: 8 }}>
      {/* 1. CARD DE SALDO TOTAL */}
      <View style={[styles.balanceCard, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
        <View pointerEvents="none" accessible={false} style={[styles.horizonDisc, { borderColor: colors.heroSurface }]} />
        <View style={styles.balanceTop}>
        <Text style={[styles.balanceLabel, { color: colors.heroMuted }]}>
          Saldo Total {activeAccountsConfigured ? '· Contas do Horizonte' : ''}
        </Text>
        <Text style={[styles.heroMonthBadge, { color: colors.heroAccent }]}>
          {MONTHS[currentDate.getMonth()].slice(0, 3)} {currentDate.getFullYear()}
        </Text>
        </View>
        <Text style={[styles.balanceValue, { color: colors.heroForeground }]} numberOfLines={1} adjustsFontSizeToFit>{formatCurrency(customTotalBalance)}</Text>
        <View style={styles.balanceStatsGrid}>
          <View style={[styles.balanceStatCard, { backgroundColor: colors.heroSurface, borderColor: colors.heroBorder }]}>
            <View style={styles.balanceStatLabel}>
              <Ionicons name='arrow-up-outline' size={13} color={colors.heroSuccess} />
              <Text style={[styles.balanceStatHeading, { color: colors.heroMuted }]}>Entradas</Text>
            </View>
            <Text style={[styles.balanceStatText, { color: colors.heroSuccess }]} numberOfLines={1} adjustsFontSizeToFit>
              +{formatCurrency(currentMonthStats.income)}
            </Text>
          </View>
          <View style={[styles.balanceStatCard, { backgroundColor: colors.heroSurface, borderColor: colors.heroBorder }]}>
            <View style={styles.balanceStatLabel}>
              <Ionicons name='arrow-down-outline' size={13} color={colors.heroAccent} />
              <Text style={[styles.balanceStatHeading, { color: colors.heroMuted }]}>Saídas</Text>
            </View>
            <Text style={[styles.balanceStatText, { color: colors.heroForeground }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatCurrency(currentMonthStats.expense)}
            </Text>
            {(currentMonthStats.expenseCredit > 0 && currentMonthStats.expenseDebit > 0) && (
              <Text style={[styles.balanceStatBreakdown, { color: colors.heroMuted }]} numberOfLines={1}>
                Déb {formatCurrency(currentMonthStats.expenseDebit)} · Créd {formatCurrency(currentMonthStats.expenseCredit)}
              </Text>
            )}
          </View>
        </View>
      </View>

      {/* BANNER DE PENDÊNCIAS */}
      {overduePendingTransactions.length > 0 && (
        <View style={[styles.pendingBanner, { backgroundColor: colors.warning + '20', borderColor: colors.warning }]}>
          <Ionicons name="alert-circle" size={20} color={colors.warning} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.pendingTitle, { color: colors.warning }]}>Lançamentos Atrasados</Text>
            <Text style={[styles.pendingText, { color: colors.foreground }]}>
              Você tem {overduePendingTransactions.length} {overduePendingTransactions.length === 1 ? 'pagamento que não foi confirmado' : 'pagamentos que não foram confirmados'}:
            </Text>
            <View style={{ marginTop: 2 }}>
              {overduePendingTransactions.slice(0, 2).map((tx) => (
                <Text key={tx.id} style={{ fontSize: 12, color: colors.foreground, marginLeft: 4 }}>
                  • {tx.description} ({formatCurrency(tx.amount)})
                </Text>
              ))}
              {overduePendingTransactions.length > 2 && (
                <Text style={{ fontSize: 12, color: colors.mutedForeground, marginLeft: 4, marginTop: 2, fontStyle: 'italic' }}>
                  E mais {overduePendingTransactions.length - 2} {overduePendingTransactions.length - 2 === 1 ? 'lançamento' : 'lançamentos'}...
                </Text>
              )}
            </View>
          </View>
        </View>
      )}

      {/* 2. SEÇÃO DE CONTAS E CARTÕES (separados visualmente no estilo Editorial v2) */}
      <View style={styles.accountsHeaderRow}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Contas e Cartões</Text>
        <Text style={[styles.accountsCountLabel, { color: colors.mutedForeground }]}>
          {bankAccounts.length > 0 && creditCardAccounts.length > 0
            ? `${bankAccounts.length} conta${bankAccounts.length > 1 ? 's' : ''} · ${creditCardAccounts.length} cartão${creditCardAccounts.length > 1 ? 'ões' : ''}`
            : `${accounts.length} ${accounts.length === 1 ? 'conta' : 'contas'}`}
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.accountsRow}>
          {[...bankAccounts, ...creditCardAccounts].map((acc: Account, index: number) => {
            const isCreditCard = acc.type === 'cartao_credito';
            const showGroupDivider =
              isCreditCard && bankAccounts.length > 0 && index === bankAccounts.length;

            // Usa o Map memoizado em vez de recalcular a fatura dentro do render
            const currentInvoice = isCreditCard
              ? (cardInvoicesMap.get(acc.id) ?? 0)
              : 0;

            const mainDisplayValue = isCreditCard ? currentInvoice : acc.balance;

            return (
              <React.Fragment key={acc.id}>
                {showGroupDivider && (
                  <View style={[styles.accountsGroupDivider, { backgroundColor: colors.border }]} />
                )}
                <TouchableOpacity
                  disabled={!isCreditCard || !onOpenCreditCard}
                  onPress={() => onOpenCreditCard?.(acc)}
                  accessibilityRole={isCreditCard && onOpenCreditCard ? 'button' : undefined}
                  accessibilityLabel={isCreditCard && onOpenCreditCard ? `Abrir cartão ${acc.name}` : undefined}
                  accessibilityHint={isCreditCard && onOpenCreditCard ? 'Abre a fatura e os lançamentos deste cartão' : undefined}
                  activeOpacity={0.75}
                  style={[
                    styles.accountCard,
                    {
                      backgroundColor: isCreditCard ? colors.hero : colors.card,
                      borderColor: isCreditCard ? colors.heroBorder : colors.border,
                    },
                  ]}
                >
                  <View style={styles.accountCardTop}>
                    <View
                      style={[
                        styles.accountIcon,
                        { backgroundColor: acc.color + '15' },
                      ]}
                    >
                      <Ionicons
                        name={acc.icon as any}
                        size={18}
                        color={acc.color}
                      />
                    </View>
                    <View
                      style={[
                        styles.accountKindBadge,
                        { backgroundColor: isCreditCard ? colors.primarySoft : colors.secondary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.accountKindText,
                          { color: isCreditCard ? colors.primaryText : colors.mutedForeground },
                        ]}
                      >
                        {isCreditCard ? 'Cartão' : 'Conta'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.accountTextContainer}>
                    <Text
                      style={[
                        styles.accountName,
                        { color: colors.mutedForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {acc.name}
                    </Text>
                    <Text
                      style={[
                        styles.accountBalance,
                        {
                          color: isCreditCard && currentInvoice > 0
                            ? colors.destructive
                            : colors.foreground,
                        },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {formatCurrency(mainDisplayValue)}
                    </Text>

                    {isCreditCard && (
                      <Text
                        style={[
                          styles.secondaryText,
                          { color: colors.mutedForeground, fontSize: 10 },
                        ]}
                        numberOfLines={1}
                      >
                        {acc.dueDay ? `Fatura atual · vence dia ${acc.dueDay}` : 'Fatura atual'}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>

      {/* 3. CABEÇALHO DE LANÇAMENTOS COM O BOTÃO DE FILTRO */}
      <View style={[styles.sectionHeader, { marginTop: 8 }]}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Lançamentos</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={[styles.filterBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setExportModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Exportar lançamentos"
          >
            <Ionicons name='download-outline' size={18} color={colors.foreground} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.filterBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setIsFilterModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Filtrar lançamentos"
          >
            <Ionicons name='options-outline' size={18} color={colors.foreground} />
            {activeFiltersCount > 0 && (
              <View style={[styles.filterBadge, { backgroundColor: colors.primary }]}>
                <Text style={styles.filterBadgeText}>{activeFiltersCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Filtros rápidos inline de método de pagamento */}
      <View style={styles.quickFilterRow}>
        {([
          { value: 'todas', label: 'Todos' },
          { value: 'debito', label: 'Débito' },
          { value: 'credito', label: 'Crédito' },
        ] as const).map((opt) => {
          const isSelected = filterPaymentMethod === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => setFilterPaymentMethod(opt.value)}
              style={[
                styles.quickFilterPill,
                {
                  backgroundColor: isSelected ? colors.primary : colors.card,
                  borderColor: isSelected ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.quickFilterPillText,
                  { color: isSelected ? colors.primaryForeground : colors.foreground },
                ]}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        {filterType !== 'todas' && (
          <TouchableOpacity
            onPress={() => setIsFilterModalOpen(true)}
            style={[styles.activeFilterPill, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}
          >
            <Text style={[styles.activeFilterPillText, { color: colors.primaryText }]}>
              {filterType.charAt(0).toUpperCase() + filterType.slice(1)}
            </Text>
          </TouchableOpacity>
        )}
        {filterAccountId !== 'todas' && (
          <TouchableOpacity
            onPress={() => setIsFilterModalOpen(true)}
            style={[styles.activeFilterPill, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}
          >
            <Text style={[styles.activeFilterPillText, { color: colors.primaryText }]}>
              {accountsMap.get(filterAccountId)?.name ?? 'Conta'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 4. BARRA DE NAVEGAÇÃO DOS MESES (Agora abaixo do botão de filtros) */}
      {isSearchActive ? (
        <View style={[styles.searchModeLabel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="search" size={18} color={colors.primaryText} />
          <Text style={[styles.searchModeLabelText, { color: colors.foreground }]}>
            Resultados da busca
          </Text>
        </View>
      ) : (
        <View style={[styles.dateNavigator, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <TouchableOpacity onPress={() => changeMonth(-1)} style={styles.navArrow}>
            <Ionicons name="chevron-back" size={20} color={colors.primaryText} />
          </TouchableOpacity>

          <View style={styles.dateLabelContainer}>
            <Text style={[styles.monthLabel, { color: colors.foreground }]}>
              {MONTHS[currentDate.getMonth()]}
            </Text>
            <Text style={[styles.yearLabel, { color: colors.mutedForeground }]}>
              {currentDate.getFullYear()}
            </Text>
          </View>

          <TouchableOpacity onPress={() => changeMonth(1)} style={styles.navArrow}>
            <Ionicons name="chevron-forward" size={20} color={colors.primaryText} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  ), [
    colors,
    activeAccountsConfigured,
    customTotalBalance,
    currentMonthStats,
    overduePendingTransactions,
    accounts,
    bankAccounts,
    creditCardAccounts,
    cardInvoicesMap,
    onOpenCreditCard,
    activeFiltersCount,
    filterPaymentMethod,
    filterType,
    filterAccountId,
    accountsMap,
    isSearchActive,
    currentDate,
    changeMonth,
  ]);

  // Durante navegação normal do mês, passamos todos os lançamentos filtrados do mês
  // diretamente para a virtualização nativa do FlatList, evitando recarregamentos no
  // meio do scroll que travavam a inércia e remontavam Swipeables.
  const listData = isSearchActive ? displayedResults : displayedTransactions;

  const renderItem = useCallback(({ item: tx }: { item: Transaction }) => {
    let sourceName = '';
    const account = accountsMap.get(tx.accountId);
    if (account) {
      sourceName = account.name;
    } else if (tx.accountId?.startsWith('goal_')) {
      const goalId = tx.accountId.replace('goal_', '');
      const goal = goalsMap.get(goalId);
      sourceName = goal ? `Meta: ${goal.name}` : 'Meta';
    }

    let destName = '';
    if (tx.type === 'transferencia' && tx.targetAccountId) {
      if (tx.targetAccountId.startsWith('goal_')) {
        const goalId = tx.targetAccountId.replace('goal_', '');
        const goal = goalsMap.get(goalId);
        destName = goal ? `Meta: ${goal.name}` : 'Meta';
      } else {
        const destAcc = accountsMap.get(tx.targetAccountId);
        destName = destAcc ? destAcc.name : 'Conta';
      }
    }

    return (
      <SaldosTransactionRow
        tx={tx}
        sourceName={sourceName}
        destName={destName}
        colors={colors}
        onSelect={handleSelectTx}
        onDeletePrompt={handleDeletePrompt}
        onRegisterRef={handleRegisterRowRef}
        onSwipeOpen={handleSwipeOpen}
      />
    );
  }, [accountsMap, goalsMap, colors, handleSelectTx, handleDeletePrompt, handleRegisterRowRef, handleSwipeOpen]);

  const listFooter = useMemo(() => (
    <View style={styles.listFooter}>
      {isSearchActive && searchHasMore && (
        <TouchableOpacity
          onPress={searchLoadMore}
          accessibilityRole="button"
          style={[styles.loadMoreBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.loadMoreBtnText, { color: colors.primaryText }]}>
            Carregar mais resultados
          </Text>
        </TouchableOpacity>
      )}
    </View>
  ), [isSearchActive, searchHasMore, searchLoadMore, colors.card, colors.border, colors.primaryText]);

  if (loading) return <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}><ActivityIndicator size='large' color={colors.primaryText} /></View>;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {/* SEARCH BAR - Outside FlatList to prevent keyboard dismissal on re-render */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <SearchBar
            value={searchTerm}
            onChangeText={setSearchTerm}
            onClear={clearSearch}
          />
        </View>

        <FlatList
          data={listData}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={listHeader}
          ListFooterComponent={listFooter}
          onEndReached={isSearchActive ? searchLoadMore : undefined}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          initialNumToRender={16}
          maxToRenderPerBatch={12}
          updateCellsBatchingPeriod={30}
          windowSize={9}
          removeClippedSubviews={false}
          ListEmptyComponent={
            <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name={isSearchActive ? 'search-outline' : 'calendar-outline'} size={40} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                {isSearchActive ? 'Nenhuma transação encontrada' : `Nenhum lançamento em ${MONTHS[currentDate.getMonth()]}`}
              </Text>
            </View>
          }
        />
      </View>

      <TransactionDetailModal transaction={isEditing ? null : selectedTx} onClose={() => setSelectedTx(null)} onEdit={() => setIsEditing(true)} goals={goals} />
      {isEditing && selectedTx && (
        <AddTransactionModal 
          visible={isEditing} 
          onClose={() => { setIsEditing(false); setSelectedTx(null); }} 
          onAdd={async (tx) => {
            await addTransaction(tx);
          }} 
          onUpdate={updateTransaction} 
          accounts={accounts} 
          transactionToEdit={selectedTx} 
          goals={goals} 
        />
      )}

      {/* Modal de Filtros (Simplificado sem o switch de previstos) */}
      <Modal
        visible={isFilterModalOpen}
        transparent
        animationType='slide'
        onRequestClose={() => setIsFilterModalOpen(false)}
      >
        <View style={styles.modalOverlayBottom}>
          <View
            style={[
              styles.filterModalContent,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.filterModalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                Filtros
              </Text>
              <TouchableOpacity
                onPress={() => setIsFilterModalOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.background }]}
              >
                <Ionicons name='close' size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: '80%' }}>

              {/* FILTRO POR TIPO */}
              <Text style={[styles.filterGroupLabel, { color: colors.mutedForeground }]}>
                Tipo
              </Text>
              <View style={styles.chipRow}>
                {(['todas', 'receita', 'despesa', 'transferencia'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    style={[
                      styles.chip,
                      {
                        borderColor: colors.border,
                        backgroundColor: filterType === t ? colors.primary : 'transparent',
                      },
                    ]}
                    onPress={() => setFilterType(t)}
                  >
                    <Text style={[styles.chipText, { color: filterType === t ? '#FFF' : colors.foreground }]}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* FILTRO POR MÉTODO DE PAGAMENTO */}
              <Text style={[styles.filterGroupLabel, { color: colors.mutedForeground, marginTop: 20 }]}>
                Método de Pagamento
              </Text>
              <View style={styles.chipRow}>
                {([
                  { value: 'debito', label: 'Só Débito', desc: 'Padrão' },
                  { value: 'credito', label: 'Só Crédito', desc: '' },
                  { value: 'todas', label: 'Todos', desc: '' },
                ] as const).map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    style={[
                      styles.chip,
                      {
                        borderColor: colors.border,
                        backgroundColor: filterPaymentMethod === opt.value ? colors.primary : 'transparent',
                      },
                    ]}
                    onPress={() => setFilterPaymentMethod(opt.value)}
                  >
                    <Text style={[styles.chipText, { color: filterPaymentMethod === opt.value ? '#FFF' : colors.foreground }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* FILTRO POR CONTA */}
              <Text style={[styles.filterGroupLabel, { color: colors.mutedForeground, marginTop: 20 }]}>
                Contas
              </Text>
              <View style={styles.chipRow}>
                <TouchableOpacity
                  style={[
                    styles.chip,
                    {
                      borderColor: colors.border,
                      backgroundColor: filterAccountId === 'todas' ? colors.primary : 'transparent',
                    },
                  ]}
                  onPress={() => setFilterAccountId('todas')}
                >
                  <Text style={[styles.chipText, { color: filterAccountId === 'todas' ? '#FFF' : colors.foreground }]}>
                    Todas
                  </Text>
                </TouchableOpacity>
                {accounts.map((acc) => (
                  <TouchableOpacity
                    key={acc.id}
                    style={[
                      styles.chip,
                      {
                        borderColor: acc.color,
                        backgroundColor: filterAccountId === acc.id ? acc.color : 'transparent',
                      },
                    ]}
                    onPress={() => setFilterAccountId(acc.id)}
                  >
                    <Text style={[styles.chipText, { color: filterAccountId === acc.id ? '#FFF' : acc.color }]}>
                      {acc.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={{ height: 30 }} />
            </ScrollView>

            <TouchableOpacity
              style={[styles.applyBtn, { backgroundColor: colors.foreground }]}
              onPress={() => setIsFilterModalOpen(false)}
            >
              <Text style={[styles.applyBtnText, { color: colors.background }]}>
                Aplicar Filtros
              </Text>
            </TouchableOpacity>

            {activeFiltersCount > 0 && (
              <TouchableOpacity onPress={clearFilters} style={{ marginTop: 15, alignItems: 'center' }}>
                <Text style={{ color: colors.destructive, fontWeight: '600' }}>Limpar Filtros</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      <RecurrenceActionModal visible={!!recurrenceDeleteData} actionType='delete' onClose={() => setRecurrenceDeleteData(null)} onSelect={(mode) => { if (recurrenceDeleteData) deleteTransaction(recurrenceDeleteData, mode); setRecurrenceDeleteData(null); }} />
      
      <ConfirmDeleteModal
        visible={!!simpleDeleteData}
        title="Excluir lançamento?"
        description={`Tem certeza que deseja excluir "${simpleDeleteData?.description}"? Esta ação não pode ser desfeita.`}
        onClose={() => setSimpleDeleteData(null)}
        onConfirm={async () => {
          if (simpleDeleteData) {
            // Se for uma transferência para uma meta, tenta excluir o depósito correspondente
            if (simpleDeleteData.type === 'transferencia' && simpleDeleteData.targetAccountId?.startsWith('goal_')) {
              const goalId = simpleDeleteData.targetAccountId.replace('goal_', '');
              // Encontra um depósito na meta com o mesmo valor e conta origem (usando a aproximação como heurística)
              const matchingDeposit = deposits.find(
                (d) => d.goalId === goalId && d.amount === simpleDeleteData.amount && d.accountId === simpleDeleteData.accountId
              );
              if (matchingDeposit) {
                try {
                  await deleteDeposit(matchingDeposit.id);
                } catch (e) {
                  console.error('Erro ao excluir depósito vinculado à meta:', e);
                }
              }
            }
            deleteTransaction(simpleDeleteData.id, 'single');
            setSimpleDeleteData(null);
          }
        }}
      />

      {/* Modal de Exportação */}
      <Modal
        visible={exportModalVisible}
        transparent
        animationType='fade'
        onRequestClose={() => setExportModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.exportOverlay}
          activeOpacity={1}
          onPress={() => setExportModalVisible(false)}
        >
          <View style={[styles.exportModal, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.exportTitle, { color: colors.foreground }]}>
              Exportar {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
            </Text>
            <Text style={[styles.exportSubtitle, { color: colors.mutedForeground }]}>
              Escolha o formato de exportação
            </Text>

            <TouchableOpacity
              style={[styles.exportOption, { borderColor: colors.border }]}
              onPress={exportAsCsv}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: colors.success + '15' }]}>
                <Ionicons name="grid-outline" size={22} color={colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.exportOptionTitle, { color: colors.foreground }]}>CSV</Text>
                <Text style={[styles.exportOptionDesc, { color: colors.mutedForeground }]}>
                  Para Excel e Google Sheets
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.exportOption, { borderColor: colors.border }]}
              onPress={exportAsJson}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name="code-slash-outline" size={22} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.exportOptionTitle, { color: colors.foreground }]}>JSON</Text>
                <Text style={[styles.exportOptionDesc, { color: colors.mutedForeground }]}>
                  Para análise com Python ou programação
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 20, paddingBottom: 32 },
  listFooter: { paddingTop: 12, paddingBottom: 72, alignItems: 'center' },
  loadMoreBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  loadMoreBtnText: { fontSize: 13, fontWeight: '700' },
  balanceCard: { borderRadius: 22, padding: 22, gap: 8, overflow: 'hidden', borderWidth: 1 },
  balanceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heroMonthBadge: { fontSize: 11, fontWeight: '600' },
  horizonDisc: { position: 'absolute', width: 210, height: 210, borderRadius: 105, borderWidth: 28, right: -70, top: -80 },
  balanceStatLabel: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  balanceLabel: { fontSize: 13, fontWeight: '500' },
  balanceValue: { fontSize: 40, fontWeight: '700', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  balanceStatsGrid: { flexDirection: 'row', gap: 10, marginTop: 10 },
  balanceStatCard: { flex: 1, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
  balanceStatHeading: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.3 },
  balanceStatText: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  balanceStatBreakdown: { fontSize: 10, fontWeight: '500', marginTop: 2 },
  quickFilterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  quickFilterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickFilterPillText: { fontSize: 13, fontWeight: '600' },

  // Estilo do Navegador de Data
  dateNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
  },
  navArrow: { padding: 8 },
  dateLabelContainer: { alignItems: 'center' },
  monthLabel: { fontSize: 16, fontWeight: '700' },
  yearLabel: { fontSize: 12, fontWeight: '500' },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8 },
  filterBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, position: 'relative' },
  filterBadge: { position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFF' },
  filterBadgeText: { color: '#FFF', fontSize: 10, fontWeight: 'bold' },
  sectionTitle: { fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  accountsHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  accountsCountLabel: { fontSize: 12, fontWeight: '500' },
  accountsRow: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  accountsGroupDivider: { width: 1, alignSelf: 'stretch', marginVertical: 14, marginHorizontal: 2 },
  accountCard: { width: 166, borderRadius: 20, padding: 16, borderWidth: 1, minHeight: 128 },
  accountCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  accountKindBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  accountKindText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  accountIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  accountTextContainer: { gap: 3 },
  accountName: { fontSize: 12, fontWeight: '600' },
  accountBalance: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  secondaryText: { fontSize: 10, marginTop: 2 },
  txRowWrapper: { marginBottom: 8 },
  txItem: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12, borderRadius: 16, borderWidth: 1 },
  txIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  txInfo: { flex: 1, gap: 2 },
  txTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  txDesc: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  txStatusPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  txStatusPillText: { fontSize: 10, fontWeight: '700' },
  txMetaText: { fontSize: 12 },
  txAmount: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  emptyState: { alignItems: 'center', padding: 40, gap: 8, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, marginTop: 20 },
  emptyText: { fontSize: 14, textAlign: 'center' },
  modalOverlayBottom: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  filterModalContent: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    padding: 24,
    paddingBottom: 40,
    maxHeight: '90%',
  },
  filterModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700'
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterGroupLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600'
  },
  applyBtn: {
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 10
  },
  applyBtnText: {
    fontSize: 16,
    fontWeight: '700'
  },
  hiddenAction: { justifyContent: 'center', alignItems: 'center', width: 80, marginLeft: 8, borderRadius: 16 },
  hiddenActionRight: {},
  hiddenActionText: { color: '#FFF', fontSize: 10, fontWeight: '700', marginTop: 4 },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
  },
  pendingTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  pendingText: {
    fontSize: 12,
    lineHeight: 16,
  },
  searchModeLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchModeLabelText: {
    fontSize: 16,
    fontWeight: '700',
  },
  exportOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  exportModal: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 24,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
  },
  exportTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  exportSubtitle: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 20,
  },
  exportOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 10,
  },
  exportOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportOptionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  exportOptionDesc: {
    fontSize: 12,
    marginTop: 2,
  },
  activeFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
  },
  activeFilterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  });
