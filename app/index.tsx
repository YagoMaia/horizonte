// app/index.tsx
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native'
import Animated, { FadeInDown, FadeOutDown, useReducedMotion } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useTheme } from '@/hooks/useTheme'
import { useStoreContext } from '@/context/StoreContext'
import { TabType, Account, SavingsGoal, Trip } from '@/constants/types'
import { Layout } from '@/constants/theme'
import { BottomNavigation } from '@/components/BottomNavigation'
import { DesktopSidebar } from '@/components/DesktopSidebar'
import { AnimatedPressable, FadeSlideView, MOTION_DURATION } from '@/components/ui/Motion'
import { AddTransactionModal } from '@/components/AddTransactionModal'
import { SaldosScreen } from '@/components/screens/SaldosScreen'
import { HorizonteScreen } from '@/components/screens/HorizonteScreen'
import { ContasScreen } from '@/components/screens/ContasScreen'
import { MenuScreen } from '@/components/screens/MenuScreen'
import { CartaoScreen } from '@/components/screens/CartaoScreen'
import { GoalsScreen } from '@/components/screens/GoalsScreen'
import { GoalDetailScreen } from '@/components/screens/GoalDetailScreen'
import { ReportsScreen } from '@/components/screens/ReportsScreen'
import { OrcamentoScreen } from '@/components/screens/OrcamentoScreen'
import { ReconciliationScreen } from '@/components/screens/ReconciliationScreen'
import { LanSyncScreen } from '@/components/screens/LanSyncScreen'
import { useSavingsGoals } from '@/hooks/useSavingsGoals'
import { useHorizonAlerts } from '@/hooks/useHorizonAlerts'
import { useTrips } from '@/hooks/useTrips'
import { ViagensScreen } from '@/components/screens/ViagensScreen'
import { TripDetailScreen } from '@/components/screens/TripDetailScreen'
import { TripFormModal } from '@/components/TripFormModal'
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal'
import { useBackNavigation } from '@/hooks/useBackNavigation'
import { subscribeAppEvent } from '@/lib/appEvents'
import { getDesktopBridge } from '@/lib/storage'

export default function HomePage() {
  const { colors, isDark, setThemeMode, isHydrated = true } = useTheme()
  const { width: windowWidth } = useWindowDimensions()
  const isDesktopLayout = windowWidth >= 960
  const [pendingBatchCount, setPendingBatchCount] = useState(0)
  const [inboxPendingCount, setInboxPendingCount] = useState(0)
  const reducedMotion = useReducedMotion()
  const store = useStoreContext()
  const savingsGoalsProps = useSavingsGoals()
  const tripsProps = useTrips()
  useHorizonAlerts(store, savingsGoalsProps.goals, savingsGoalsProps.loading)
  const { goals, deposits, processOverdueRecurrences, syncWithTransactions } = savingsGoalsProps
  const [initialCardId, setInitialCardId] = useState<string | undefined>()
  const [modalVisible, setModalVisible] = useState(false)
  const [tripFormVisible, setTripFormVisible] = useState(false)
  const handleOpenAddModal = useCallback(() => setModalVisible(true), [])
  const handleCloseAddModal = useCallback(() => setModalVisible(false), [])

  // Internal navigation state for "metas" tab (stores selected goal object)
  const [selectedGoal, setSelectedGoal] = useState<SavingsGoal | null>(null)

  // Internal navigation state for "viagens" tab
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null)
  const [tripToEdit, setTripToEdit] = useState<Trip | undefined>()
  const [tripToDelete, setTripToDelete] = useState<Trip | null>(null)

  // Abas em pilha: o botão voltar fecha a tela de detalhe, depois anda pelo
  // histórico de abas e só encerra o app na segunda pressão seguida.
  const closeDetail = useCallback(() => {
    setSelectedGoal(null)
    setSelectedTrip(null)
  }, [])
  const { activeTab, navigate, exitHintVisible } = useBackNavigation({
    hasDetailOpen: !!selectedGoal || !!selectedTrip,
    onCloseDetail: closeDetail,
  })

  // Estado para armazenar valores padrão dinâmicos para o modal
  const [defaultValues, setDefaultValues] = useState<{
    accountId?: string;
    type?: 'despesa' | 'receita' | 'transferencia';
    tripId?: string;
  }>({});

  const navigateTo = useCallback((tab: TabType) => {
    if (tab !== 'cartao') {
      setDefaultValues({});
      setInitialCardId(undefined);
    }
    if (tab !== 'metas') setSelectedGoal(null);
    if (tab !== 'viagens') setSelectedTrip(null);
    navigate(tab);
  }, [navigate]);

  const handleOpenCreditCard = useCallback((card: Account) => {
    if (card.type !== 'cartao_credito') return;
    setInitialCardId(card.id);
    setDefaultValues({ accountId: card.id, type: 'despesa' });
    navigate('cartao');
  }, [navigate]);

  const handleSelectCard = useCallback((card: Account | null) => {
    const newAccountId = card?.id;
    const newType = card ? 'despesa' as const : undefined;

    if (defaultValues.accountId !== newAccountId || defaultValues.type !== newType) {
      if (card) {
        setDefaultValues({ accountId: newAccountId, type: newType });
      } else {
        setDefaultValues({});
      }
    }
  }, [defaultValues.accountId, defaultValues.type]);

  const recurrencesProcessedRef = useRef(false)

  // Live desktop badges for pending AI review batches & unimported inbox files
  useEffect(() => {
    const bridge = getDesktopBridge()
    if (!bridge) return
    let active = true
    const refreshCounts = async () => {
      try {
        const [info, inbox] = await Promise.all([bridge.getInfo(), bridge.listInboxFiles()])
        if (!active) return
        setPendingBatchCount(info.pendingBatchCount)
        setInboxPendingCount(inbox.filter((f) => !f.alreadyImported).length)
      } catch {
        // ignore count refresh failure
      }
    }
    void refreshCounts()
    const unsubReview = subscribeAppEvent('reviewQueue', () => { void refreshCounts() })
    const unsubInbox = bridge.onInboxChanged(() => { void refreshCounts() })
    return () => {
      active = false
      unsubReview()
      unsubInbox()
    }
  }, [])

  // Recorrências vencidas são processadas somente uma vez por carregamento da
  // store e das metas. Alterações comuns de transações não precisam repetir esse trabalho.
  useEffect(() => {
    if (store.loading || savingsGoalsProps.loading || recurrencesProcessedRef.current) return;

    recurrencesProcessedRef.current = true;
    Promise.resolve(processOverdueRecurrences(store.addTransaction)).catch((error) => {
      recurrencesProcessedRef.current = false;
      console.error('Erro ao processar recorrências de metas:', error);
    });
  }, [store.loading, savingsGoalsProps.loading, store.addTransaction, processOverdueRecurrences]);

  const goalTransactionSignature = useMemo(() => {
    return store.transactions
      .filter((transaction) =>
        transaction.type === 'transferencia' &&
        (transaction.targetAccountId?.startsWith('goal_') ||
          transaction.accountId?.startsWith('goal_')),
      )
      .map((transaction) => [
        transaction.id,
        transaction.paid,
        transaction.amount,
        transaction.date,
        transaction.accountId,
        transaction.targetAccountId,
      ].join(':'))
      .sort()
      .join('|');
  }, [store.transactions]);

  // A sincronização só roda quando um lançamento relacionado a uma meta muda.
  useEffect(() => {
    if (store.loading || savingsGoalsProps.loading) return;

    Promise.resolve(syncWithTransactions(store.transactions)).catch((error) => {
      console.error('Erro ao sincronizar metas com transações:', error);
    });
  }, [store.loading, savingsGoalsProps.loading, goalTransactionSignature, syncWithTransactions]);

  if (store.loading || !isHydrated || savingsGoalsProps.loading) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primaryText} size="large" />
      </View>
    )
  }

  const screenTransitionKey = `${activeTab}:${selectedGoal?.id ?? ''}:${selectedTrip?.id ?? ''}`

  const renderScreen = () => {
    switch (activeTab) {
      case 'saldos': return <SaldosScreen onOpenCreditCard={handleOpenCreditCard} savingsGoals={savingsGoalsProps} />
      case 'horizonte': return <HorizonteScreen />
      case 'contas': return <ContasScreen />
      case 'cartao':
        return (
          <CartaoScreen
            initialCardId={initialCardId}
            onSelectCard={handleSelectCard}
          />
        )
      case 'metas':
        if (selectedGoal) {
          const goalDeposits = deposits.filter((d) => d.goalId === selectedGoal.id)
          return (
            <GoalDetailScreen
              goal={selectedGoal}
              onBack={() => setSelectedGoal(null)}
              deposits={goalDeposits}
              goals={savingsGoalsProps.goals}
              recurrences={savingsGoalsProps.recurrences}
              addDeposit={savingsGoalsProps.addDeposit}
              addWithdrawal={savingsGoalsProps.addWithdrawal}
              deleteDeposit={savingsGoalsProps.deleteDeposit}
              updateGoal={savingsGoalsProps.updateGoal}
              deleteGoal={savingsGoalsProps.deleteGoal}
              createRecurrence={savingsGoalsProps.createRecurrence}
              cancelRecurrence={savingsGoalsProps.cancelRecurrence}
            />
          )
        }
        return (
          <GoalsScreen
            onGoalPress={(goal) => setSelectedGoal(goal)}
            goals={savingsGoalsProps.goals}
            recurrences={savingsGoalsProps.recurrences}
            loading={savingsGoalsProps.loading}
            error={savingsGoalsProps.error}
            createGoal={savingsGoalsProps.createGoal}
            retry={savingsGoalsProps.retry}
          />
        )
      case 'relatorios': return <ReportsScreen />
      case 'orcamento': return <OrcamentoScreen />
      case 'conciliacao': return <ReconciliationScreen />
      case 'sync': return <LanSyncScreen />
      case 'menu': return (
        <MenuScreen
          onNavigate={navigateTo}
          trips={tripsProps.trips}
          onCreateTrip={() => {
            setTripToEdit(undefined);
            navigate('viagens');
            setTripFormVisible(true);
          }}
          onAddTripExpense={(trip) => {
            setDefaultValues({ type: 'despesa', tripId: trip.id });
            setModalVisible(true);
          }}
        />
      )
      case 'viagens':
        if (selectedTrip) {
          return (
            <TripDetailScreen
              trip={selectedTrip}
              onBack={() => setSelectedTrip(null)}
              onEdit={() => {
                setTripToEdit(selectedTrip);
                setSelectedTrip(null);
              }}
              onDelete={() => setTripToDelete(selectedTrip)}
              onAddTransaction={() => {
                setDefaultValues({ type: 'despesa', tripId: selectedTrip.id });
                setModalVisible(true);
              }}
            />
          );
        }
        return (
          <ViagensScreen
            trips={tripsProps.trips}
            createTrip={tripsProps.createTrip}
            updateTrip={tripsProps.updateTrip}
            editTrip={tripToEdit}
            onEditConsumed={() => setTripToEdit(undefined)}
            onTripPress={(trip) => setSelectedTrip(trip)}
          />
        );
      default: return <SaldosScreen onOpenCreditCard={handleOpenCreditCard} savingsGoals={savingsGoalsProps} />
    }
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={isDesktopLayout ? styles.desktopShell : styles.mobileShell}>
        {isDesktopLayout && (
          <DesktopSidebar
            activeTab={activeTab}
            onTabChange={navigateTo}
            onAddClick={handleOpenAddModal}
            pendingBatchCount={pendingBatchCount}
            inboxPendingCount={inboxPendingCount}
          />
        )}

        <View style={styles.mainColumn}>
          {!isDesktopLayout && (
            <View style={[styles.header, { backgroundColor: colors.background }]}>
              <View style={styles.headerLeft}>
                <View style={[styles.logo, { backgroundColor: colors.primary }]} accessible={false}>
                  <Ionicons name="sunny" size={22} color={colors.primaryForeground} />
                </View>
                <View>
                  <Text style={[styles.logoName, { color: colors.foreground }]}>horizonte</Text>
                  <Text style={[styles.tagline, { color: colors.mutedForeground }]}>Seu amanhã começa aqui.</Text>
                </View>
              </View>

              <View style={styles.headerRight}>
                {/* Contas shortcut */}
                <AnimatedPressable
                  accessibilityRole="button"
                  accessibilityLabel="Gerenciar contas"
                  haptic="selection"
                  scaleTo={0.94}
                  style={[
                    styles.headerBtn,
                    { backgroundColor: activeTab === 'contas' ? colors.primarySoft : colors.card, borderColor: colors.border }
                  ]}
                  onPress={() => {
                    navigateTo(activeTab === 'contas' ? 'saldos' : 'contas');
                  }}
                >
                  <Ionicons
                    name={activeTab === 'contas' ? 'wallet' : 'wallet-outline'}
                    size={20}
                    color={activeTab === 'contas' ? colors.primaryText : colors.mutedForeground}
                  />
                </AnimatedPressable>

                {/* Theme shortcut */}
                <AnimatedPressable
                  haptic="selection"
                  scaleTo={0.94}
                  style={[
                    styles.headerBtn,
                    { backgroundColor: colors.card, borderColor: colors.border }
                  ]}
                  onPress={() => setThemeMode(isDark ? 'light' : 'dark')}
                  accessibilityRole="button"
                  accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
                >
                  <Ionicons
                    name="contrast-outline"
                    size={20}
                    color={colors.mutedForeground}
                  />
                </AnimatedPressable>
              </View>
            </View>
          )}

          {/* Content */}
          <FadeSlideView
            transitionKey={screenTransitionKey}
            style={[styles.content, isDesktopLayout && styles.desktopContent]}
          >
            {renderScreen()}
          </FadeSlideView>

          {/* Confirmação de saída: a segunda pressão seguida no voltar encerra o app */}
          {exitHintVisible && (
            <Animated.View
              entering={reducedMotion ? undefined : FadeInDown.duration(MOTION_DURATION.fast)}
              exiting={reducedMotion ? undefined : FadeOutDown.duration(MOTION_DURATION.fast)}
              pointerEvents="none"
              accessibilityLiveRegion="polite"
              style={[styles.exitHint, { backgroundColor: colors.foreground }]}
            >
              <Text style={[styles.exitHintText, { color: colors.background }]}>Pressione voltar novamente para sair</Text>
            </Animated.View>
          )}

          {/* Bottom Nav (Mobile / Compact viewports) */}
          {!isDesktopLayout && (
            <BottomNavigation
              activeTab={activeTab}
              onTabChange={navigateTo}
              onAddClick={handleOpenAddModal}
            />
          )}
        </View>
      </View>

      {/* Modal */}
      <AddTransactionModal
        visible={modalVisible}
        onClose={handleCloseAddModal}
        onAdd={async (tx) => {
          try {
            await store.addTransaction(tx);
          } catch (error) {
            console.error('Erro ao adicionar lançamento:', error);
          }
        }}
        accounts={store.accounts}
        initialAccountId={defaultValues.accountId}
        initialType={defaultValues.type}
        initialTripId={defaultValues.tripId}
        goals={goals}
        trips={tripsProps.trips}
      />

      <TripFormModal
        visible={tripFormVisible}
        onClose={() => setTripFormVisible(false)}
        onSubmit={async (input) => {
          await tripsProps.createTrip(input);
          setTripFormVisible(false);
        }}
      />

      <ConfirmDeleteModal
        visible={!!tripToDelete}
        title="Excluir viagem?"
        description={`A viagem “${tripToDelete?.name ?? ''}” será removida, mas as transações permanecerão no extrato.`}
        onClose={() => setTripToDelete(null)}
        onConfirm={async () => {
          if (!tripToDelete) return;
          await tripsProps.deleteTrip(tripToDelete.id);
          setSelectedTrip(null);
        }}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: { flex: 1 },
  mobileShell: { flex: 1 },
  desktopShell: { flex: 1, flexDirection: 'row' },
  mainColumn: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Layout.page,
    paddingVertical: 14,
    width: '100%',
    maxWidth: Layout.maxWidth,
    alignSelf: 'center',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoName: { fontSize: 21, fontWeight: '800', letterSpacing: -0.8 },
  tagline: { fontSize: 10, marginTop: 2 },
  headerBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  horizonBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  horizonBtnText: { fontSize: 13, fontWeight: '500' },
  content: { flex: 1, width: '100%', maxWidth: Layout.maxWidth, alignSelf: 'center' },
  desktopContent: { maxWidth: 1180 },
  exitHint: {
    position: 'absolute', left: 0, right: 0, bottom: 100, marginHorizontal: Layout.page,
    paddingVertical: 11, paddingHorizontal: 16, borderRadius: 14,
  },
  exitHintText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
})
