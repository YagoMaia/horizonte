// components/screens/HorizonteScreen.tsx
import React, { useMemo, useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ActivityIndicator,
  ScrollView,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Modal,
  TextInput,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useStoreContext } from "@/context/StoreContext";
import { useSavingsGoals } from "@/hooks/useSavingsGoals";
import { usePlanningSettings } from "@/hooks/usePlanningSettings";
import { formatCurrency, formatDateShort, getTransactionVisuals } from "@/lib/utils";
import AsyncStorage from "@/lib/storage";
import { HorizonProjectionChart } from "@/components/HorizonProjectionChart";
import { HorizonPlanning } from "@/components/HorizonPlanning";
import { horizonChartStart, selectHorizonDays } from "@/lib/horizonChart";
import { projectHorizon } from "@/lib/horizonProjection";
import { buildTransactionIndexes } from "@/lib/transactionIndexes";
import { emitAppEvent } from "@/lib/appEvents";
import { Transaction } from "@/constants/types";

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const MONTH_ABBR = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];
const WEEK_DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}
function getWeekDay(year: number, month: number, day: number) {
  return WEEK_DAYS[new Date(year, month, day).getDay()];
}
function formatShort(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(value);
}

// 👉 NOVA FUNÇÃO: Formatação compacta (ex: 1.1K, -200)
function formatCompactK(value: number): string {
  const isNeg = value < 0;
  const absVal = Math.abs(value);
  if (absVal >= 1000) {
    return (
      (isNeg ? "-" : "") +
      (absVal / 1000).toFixed(absVal % 1000 >= 100 ? 1 : 0) +
      "K"
    );
  }
  return (isNeg ? "-" : "") + absVal.toFixed(0);
}

export function HorizonteScreen() {
  const { colors } = useTheme();
  const {
    transactions,
    transactionIndexes,
    accounts,
    activeAccountIds,
    activeAccountsConfigured,
    saveActiveAccountIds,
    getEffectiveBudget,
    saveMonthlyBudget,
  } = useStoreContext();
  const { goals } = useSavingsGoals();
  const { settings: planningSettings } = usePlanningSettings();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktopWide = windowWidth >= 960;
  const [planningOpenRequest, setPlanningOpenRequest] = useState<{ modal: "scenario" | "planning" | "comparison"; seq: number } | null>(null);
  const requestPlanningModal = (modal: "scenario" | "planning" | "comparison") => {
    setPlanningOpenRequest((prev) => ({ modal, seq: (prev?.seq ?? 0) + 1 }));
  };

  const startOfToday = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [year, setYear] = useState(startOfToday.getFullYear());
  const [month, setMonth] = useState(startOfToday.getMonth());
  const [selectedDay, setSelectedDay] = useState<any | null>(null);
  const [configModalVisible, setConfigModalVisible] = useState(false);
  const [activeGoalIds, setActiveGoalIds] = useState<string[]>([]);
  const [budgetInput, setBudgetInput] = useState<string>("");
  const [configReady, setConfigReady] = useState(false);

  const [viewMode, setViewMode] = useState<"list" | "grid" | "chart">("list");
  const [chartPeriod, setChartPeriod] = useState(30);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const nextView = viewMode === 'list'
    ? { mode: 'grid', icon: 'grid', label: 'Ver mapa de saldos' } as const
    : viewMode === 'grid'
      ? { mode: 'chart', icon: 'analytics', label: 'Ver gráfico de saldos' } as const
      : { mode: 'list', icon: 'list', label: 'Ver lista de saldos' } as const;

  // Sem preferência salva, todas as contas participam do Horizonte. Depois
  // que o usuário ajusta a seleção, usamos somente os IDs persistidos.
  const selectedAccountIds = useMemo(
    () => activeAccountsConfigured
      ? activeAccountIds
      : accounts.map((account) => account.id),
    [activeAccountsConfigured, activeAccountIds, accounts],
  );

  const currentBudget = getEffectiveBudget(year, month);

  useEffect(() => {
    let isMounted = true;
    const loadConfig = async () => {
      try {
        const [[, savedGoals], [, savedView]] = await AsyncStorage.multiGet([
          "@horizonte:active_goals",
          "@horizonte:view_mode",
        ]);

        if (!isMounted) return;
        if (savedGoals) {
          const parsedGoals = JSON.parse(savedGoals);
          if (Array.isArray(parsedGoals)) {
            setActiveGoalIds(parsedGoals.filter((id): id is string => typeof id === "string"));
          }
        }
        if (savedView === "list" || savedView === "grid" || savedView === "chart") setViewMode(savedView);
      } catch (e) {
        console.error(e);
      } finally {
        if (isMounted) setConfigReady(true);
      }
    };
    loadConfig();
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    if (configModalVisible) {
      setBudgetInput(
        currentBudget > 0 ? currentBudget.toFixed(2).replace(".", ",") : "",
      );
    }
  }, [configModalVisible, currentBudget]);

  const toggleAccount = async (id: string) => {
    const newIds = selectedAccountIds.includes(id)
      ? selectedAccountIds.filter((aId) => aId !== id)
      : [...selectedAccountIds, id];
    await saveActiveAccountIds(newIds);
  };

  const toggleGoal = async (id: string) => {
    const newIds = activeGoalIds.includes(id)
      ? activeGoalIds.filter((gId) => gId !== id)
      : [...activeGoalIds, id];
    setActiveGoalIds(newIds);
    await AsyncStorage.setItem("@horizonte:active_goals", JSON.stringify(newIds));
    emitAppEvent('planning');
  };

  const saveBudget = async () => {
    const value = parseFloat(budgetInput.replace(",", "."));
    if (!isNaN(value)) await saveMonthlyBudget(year, month, value);
    setConfigModalVisible(false);
  };

  const changeViewMode = async (newMode: "list" | "grid" | "chart") => {
    setViewMode(newMode);
    try {
      await AsyncStorage.setItem("@horizonte:view_mode", newMode);
    } catch (error) {
      console.error(error);
    }
  };

  const prevMonth = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else setMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else setMonth((m) => m + 1);
  };

  // Set de IDs de metas ativas para uso no motor de projeção
  const activeGoalIdSet = useMemo(() => new Set(activeGoalIds), [activeGoalIds]);

  // Saldo das contas ativas + saldo acumulado das metas ativas no Horizonte
  const activeGoalsBalance = useMemo(() => 
    goals
      .filter((g) => activeGoalIdSet.has(g.id))
      .reduce((s, g) => s + g.accumulatedAmount, 0),
  [goals, activeGoalIdSet]);

  const activeBalance = useMemo(() => 
    accounts
      .filter(
        (a) => selectedAccountIds.includes(a.id) && a.type !== "cartao_credito",
      )
      .reduce((s, a) => s + a.balance, 0) + activeGoalsBalance,
  [accounts, selectedAccountIds, activeGoalsBalance]);

  const [scenario, setScenario] = useState<Transaction[]>([]);

  // 👉 O MOTOR CONTÍNUO MULTI-MÊS (unificado em lib/horizonProjection.ts)
  const { resultsMap, firstNegativeDate } = useMemo(
    () =>
      projectHorizon({
        transactions,
        transactionIndexes,
        accounts,
        selectedAccountIds,
        activeGoalIdSet,
        activeBalance,
        year,
        month,
        startOfToday,
        getEffectiveBudget,
      }),
    [
      transactions,
      transactionIndexes,
      accounts,
      selectedAccountIds,
      activeGoalIdSet,
      activeBalance,
      year,
      month,
      startOfToday,
      getEffectiveBudget,
    ],
  );

  const basePlanningDays = useMemo(
    () => selectHorizonDays(resultsMap, startOfToday, 90),
    [resultsMap, startOfToday],
  );

  const simulatedPlanningDays = useMemo(() => {
    if (scenario.length === 0) return basePlanningDays;
    const combined = [...transactions, ...scenario];
    const simProjection = projectHorizon({
      transactions: combined,
      transactionIndexes: buildTransactionIndexes(combined),
      accounts,
      selectedAccountIds,
      activeGoalIdSet,
      activeBalance,
      year,
      month,
      startOfToday,
      getEffectiveBudget,
    });
    return selectHorizonDays(simProjection.resultsMap, startOfToday, 90);
  }, [
    scenario,
    basePlanningDays,
    transactions,
    accounts,
    selectedAccountIds,
    activeGoalIdSet,
    activeBalance,
    year,
    month,
    startOfToday,
    getEffectiveBudget,
  ]);
  // Extrai o mês focado para o Modo Lista e Resumo
  const focusedMonthKey = `${year}-${month}`;
  const days = resultsMap[focusedMonthKey] || [];
  const chartDays = useMemo(() => selectHorizonDays(
    resultsMap, horizonChartStart(year, month, startOfToday), chartPeriod,
  ), [resultsMap, year, month, startOfToday, chartPeriod]);
  const todayInView = days.find((day) => day.isToday);

  const totalIncome = days.reduce((s, d) => s + d.income, 0);
  const totalExpense = days.reduce((s, d) => s + d.expense, 0);
  const totalTransferOut = days.reduce((s, d) => s + (d.transferOut || 0), 0);
  const totalCreditExpense = days.reduce((s, d) => s + (d.creditExpense || 0), 0);
  // Saídas totais = gastos diretos + faturas de cartão de crédito
  const totalExpenseWithCredit = totalExpense + totalCreditExpense;
  const endBalance =
    days.length > 0 ? days[days.length - 1].balance : activeBalance;
  const currentDailyPlan =
    days.find((d) => d.isToday || (!d.isPast && currentBudget > 0))
      ?.dailyPlan || 0;

  // 👉 LÓGICA DO MAPA DE CALOR (GRID)
  const renderHeatmapGrid = () => {
    const columns = [0, 1, 2].map((offset) => {
      let y = year;
      let m = month + offset;
      if (m > 11) {
        m -= 12;
        y++;
      }
      return { year: y, month: m, key: `${y}-${m}` };
    });

    const rows = Array.from({ length: 31 }, (_, i) => i + 1);

    const alertThreshold = planningSettings.minimumReserve > 0 ? planningSettings.minimumReserve : 500;
    const getHeatmapColor = (balance: number) => {
      if (balance < 0) return colors.dangerLight;
      if (balance < alertThreshold) return colors.warningLight;
      return colors.successLight;
    };

    const getHeatmapTextColor = (balance: number) => {
      if (balance < 0) return colors.destructive;
      if (balance < alertThreshold) return colors.warning;
      return colors.success;
    };

    return (
      <View style={styles.gridWrapper}>
        <View style={[styles.heatmapLegend, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.heatmapLegendItem}>
            <View style={[styles.heatmapLegendSwatch, { backgroundColor: colors.successLight, borderColor: colors.success }]}>
              <Text style={[styles.heatmapLegendSymbol, { color: colors.success }]}>●</Text>
            </View>
            <Text style={[styles.heatmapLegendText, { color: colors.foreground }]}>Sadio</Text>
          </View>
          <View style={styles.heatmapLegendItem}>
            <View style={[styles.heatmapLegendSwatch, { backgroundColor: colors.warningLight, borderColor: colors.warning }]}>
              <Text style={[styles.heatmapLegendSymbol, { color: colors.warning }]}>▲</Text>
            </View>
            <Text style={[styles.heatmapLegendText, { color: colors.foreground }]}>Atenção</Text>
          </View>
          <View style={styles.heatmapLegendItem}>
            <View style={[styles.heatmapLegendSwatch, { backgroundColor: colors.dangerLight, borderColor: colors.destructive }]}>
              <Text style={[styles.heatmapLegendSymbol, { color: colors.destructive }]}>!</Text>
            </View>
            <Text style={[styles.heatmapLegendText, { color: colors.foreground }]}>Negativo</Text>
          </View>
        </View>

        <View style={[styles.gridHeader, { borderBottomColor: colors.border }]}>
          <View style={styles.gridDayCol}>
            <Text
              style={[styles.gridColTitle, { color: colors.mutedForeground }]}
            >
              Dia
            </Text>
          </View>
          {columns.map((col) => (
            <View key={col.key} style={styles.gridCol}>
              <Text style={[styles.gridColTitle, { color: colors.foreground }]}>
                {MONTH_ABBR[col.month]}/{col.year.toString().slice(-2)}
              </Text>
            </View>
          ))}
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {rows.map((dayNum) => (
            <View
              key={dayNum}
              style={[styles.gridRow, { borderBottomColor: colors.border }]}
            >
              <View style={styles.gridDayCol}>
                <Text
                  style={[
                    styles.gridDayText,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {dayNum}
                </Text>
              </View>
              {columns.map((col) => {
                const dayData = resultsMap[col.key]?.find(
                  (d: any) => d.day === dayNum,
                );
                if (!dayData)
                  return (
                    <View
                      key={`${col.key}-${dayNum}`}
                      style={styles.gridCell}
                    />
                  ); // Mês sem dia 31

                const bgColor = getHeatmapColor(dayData.balance);
                const textColor = getHeatmapTextColor(dayData.balance);

                return (
                  <TouchableOpacity
                    key={`${col.key}-${dayNum}`}
                    style={[
                      styles.gridCell,
                      { backgroundColor: bgColor },
                      dayData.isToday && {
                        borderWidth: 2,
                        borderColor: colors.primary,
                        backgroundColor: colors.primarySoft,
                      },
                    ]}
                    onPress={() => setSelectedDay(dayData)}
                    accessibilityRole="button"
                    accessibilityLabel={`${dayData.isToday ? "Hoje, " : ""}${dayNum} de ${MONTH_NAMES[col.month]}`}
                  >
                    <Text style={[styles.gridCellText, { color: dayData.isToday ? colors.primaryText : textColor, fontWeight: dayData.isToday ? "800" : "700" }]}>
                      {formatCompactK(dayData.balance)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
          <View style={{ height: 100 }} />
        </ScrollView>
      </View>
    );
  };

  const renderDayItem = useCallback(({ item: d, index: idx }: { item: any; index: number }) => {
    const rowBg = d.isToday
      ? colors.primarySoft
      : idx % 2 === 0
        ? colors.card
        : colors.background;
    // Gasto total do dia = gastos diretos + fatura de crédito no vencimento
    const gastoTotalDia = d.expense + (d.creditExpense || 0);
    const economizou =
      currentBudget > 0 && d.dailyPlan > 0 && gastoTotalDia < d.dailyPlan;
    const excedeu =
      currentBudget > 0 && d.isPast && gastoTotalDia > d.dailyPlan;
    const valorDiferenca = Math.abs(d.dailyPlan - gastoTotalDia);
    const mostrarBadge = currentBudget > 0 && (d.isPast || d.isToday);

    const saldoBg =
      d.balance >= 0 ? colors.successLight : colors.dangerLight;
    const saldoColor =
      d.balance >= 0 ? colors.success : colors.destructive;

    return (
      <TouchableOpacity
        key={d.day}
        activeOpacity={0.7}
        onPress={() => setSelectedDay(d)}
        accessibilityRole="button"
        accessibilityLabel={`${d.isToday ? "Hoje, " : ""}dia ${d.day}, ${d.weekDay}`}
        accessibilityHint="Toque para ver os lançamentos do dia"
        style={[
          styles.row,
          {
            backgroundColor: d.isToday ? colors.primarySoft : rowBg,
            borderBottomColor: colors.border,
            borderLeftColor: colors.primary,
          },
          d.isToday && styles.todayRow,
        ]}
      >
        <View
          style={[
            styles.colDia,
            {
              backgroundColor: d.isToday ? colors.primarySoft : colors.secondary,
              borderRightColor: d.isToday ? colors.primary + "55" : colors.border,
            },
          ]}
        >
          {d.isToday && (
            <View style={[styles.todayBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.todayBadgeText, { color: colors.primaryForeground }]}>HOJE</Text>
            </View>
          )}
          <Text
            style={[styles.dayNumber, { color: d.isToday ? colors.primaryText : colors.foreground }]}
          >
            {d.day}
          </Text>
          <Text
            style={[styles.weekDay, { color: d.isToday ? colors.primaryText : colors.mutedForeground }, d.isToday && styles.todayWeekDay]}
          >
            {d.isToday ? "Hoje" : d.weekDay}
          </Text>
        </View>

        <View style={styles.colIndicators}>
          <View style={styles.indicatorLine}>
            <Ionicons
              name="arrow-up-circle"
              size={15}
              color={d.income > 0 ? colors.success : colors.border}
            />
            <Text
              style={[
                styles.indicatorText,
                {
                  color:
                    d.income > 0
                      ? colors.foreground
                      : colors.mutedForeground,
                },
              ]}
              numberOfLines={1}
            >
              {formatShort(d.income)}
            </Text>
          </View>

          <View style={styles.indicatorLine}>
            <Ionicons
              name="arrow-down-circle"
              size={15}
              color={d.expense > 0 ? colors.destructive : colors.border}
            />
            <Text
              style={[
                styles.indicatorText,
                {
                  color:
                    d.expense > 0
                      ? colors.foreground
                      : colors.mutedForeground,
                  fontWeight: d.expense > 0 ? "700" : "400",
                },
              ]}
              numberOfLines={1}
            >
              {formatShort(d.expense)}
            </Text>
          </View>

          {d.transferOut > 0 && (
            <View style={styles.indicatorLine}>
              <Ionicons
                name="swap-horizontal"
                size={15}
                color={colors.warning}
              />
              <Text
                style={[
                  styles.indicatorText,
                  { color: colors.foreground },
                ]}
                numberOfLines={1}
              >
                {formatShort(d.transferOut)}
              </Text>
            </View>
          )}

          {d.creditExpense > 0 && (
            <View style={styles.indicatorLine}>
              <Ionicons
                name="card-outline"
                size={15}
                color={colors.destructive}
              />
              <Text
                style={[
                  styles.indicatorText,
                  { color: colors.foreground },
                ]}
                numberOfLines={1}
              >
                {formatShort(d.creditExpense)}
              </Text>
            </View>
          )}

          {currentBudget > 0 && (
            <View style={styles.indicatorLine}>
              <View
                style={[
                  styles.plannedBadge,
                  { backgroundColor: colors.primarySoft },
                ]}
              >
                <Text style={[styles.plannedBadgeText, { color: colors.primaryText }]}>Planejado</Text>
              </View>
              <Text
                style={[
                  styles.indicatorText,
                  { color: colors.mutedForeground },
                ]}
                numberOfLines={1}
              >
                {formatShort(d.dailyPlan || 0)}
              </Text>

              {mostrarBadge && (
                <>
                  {economizou && (
                    <View
                      style={[
                        styles.savingBadge,
                        { backgroundColor: colors.success + "20" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.savingText,
                          { color: colors.success },
                        ]}
                        numberOfLines={1}
                      >{`+ ${formatShort(valorDiferenca)}`}</Text>
                    </View>
                  )}
                  {excedeu && (
                    <View
                      style={[
                        styles.savingBadge,
                        { backgroundColor: colors.destructive + "20" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.savingText,
                          { color: colors.destructive },
                        ]}
                        numberOfLines={1}
                      >{`- ${formatShort(valorDiferenca)}`}</Text>
                    </View>
                  )}
                </>
              )}
            </View>
          )}
        </View>

        <View
          style={[styles.colSaldoVisual, { backgroundColor: saldoBg }]}
        >
          <Text
            style={[styles.saldoTextLarge, { color: saldoColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatShort(d.balance)}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }, [colors, currentBudget, setSelectedDay]);

  if (!configReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator color={colors.primaryText} size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* BANNER DE ALERTA CRÍTICO */}
      {/* {firstNegativeDate && (() => {
        const negDate = new Date(firstNegativeDate);
        const negMonth = negDate.getMonth();
        const negYear = negDate.getFullYear();
        const isInCurrentView = negMonth === month && negYear === year;
        const mesNome = MONTH_NAMES[negMonth];
        return (
          <View style={[styles.alertBanner, { backgroundColor: isInCurrentView ? colors.destructive : '#F57C00' }]}>
            <Ionicons name="warning" size={20} color="#FFF" />
            <Text style={styles.alertText}>
              {isInCurrentView
                ? `Saldo negativo previsto em ${mesNome} — revise seus gastos ou aportes`
                : `Saldo negativo previsto em ${mesNome} ${negYear}`}
            </Text>
          </View>
        );
      })()} */}

      {/* HEADER E NAVEGAÇÃO DE MESES */}
      <View
        style={[
          styles.monthNav,
          { borderBottomColor: colors.border, backgroundColor: colors.card },
        ]}
      >
        <TouchableOpacity onPress={prevMonth} style={styles.navBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="chevron-back" size={22} color={colors.foreground} />
        </TouchableOpacity>

        <View style={styles.monthNavCenter}>
          <Text style={[styles.monthTitle, { color: colors.foreground }]} numberOfLines={1}>
            {MONTH_NAMES[month]} {year}
          </Text>
          <View style={styles.monthNavActions}>
            <TouchableOpacity
              onPress={() => changeViewMode(nextView.mode)}
              accessibilityRole="button"
              accessibilityLabel={nextView.label}
              accessibilityHint={`Visualização atual: ${viewMode === 'list' ? 'Lista' : viewMode === 'grid' ? 'Mapa' : 'Gráfico'}. Toque para alternar.`}
              style={[styles.configBtn, { backgroundColor: colors.secondary }]}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            >
              <Ionicons name={nextView.icon} size={16} color={colors.foreground} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setConfigModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Configurar projeção"
              style={[styles.configBtn, { backgroundColor: colors.secondary }]}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            >
              <Ionicons name="options" size={16} color={colors.foreground} />
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity onPress={nextMonth} style={styles.navBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons
            name="chevron-forward"
            size={22}
            color={colors.foreground}
          />
        </TouchableOpacity>
      </View>

      {/* STRIP DE RESUMO (Editorial v2 warm hero surface) */}
      <View
        style={[
          styles.budgetCard,
          {
            backgroundColor: colors.hero,
            borderBottomColor: colors.heroBorder,
          },
        ]}
      >
        <View style={styles.budgetRow}>
          <View style={styles.budgetInfo}>
            <Text
              style={[
                styles.budgetLabel,
                { color: colors.mutedForeground },
              ]}
              numberOfLines={1}
            >
              Saldo Disponível (Hoje){" "}
              {selectedAccountIds.length > 0 &&
                `(${selectedAccountIds.length})`}
            </Text>
            <Text
              style={[styles.budgetValue, { color: colors.foreground }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrency(activeBalance)}
            </Text>
            {(summaryExpanded || isDesktopWide) && activeGoalIds.length > 0 && activeGoalsBalance > 0 && (
              <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 2 }} numberOfLines={1}>
                {`inclui ${activeGoalIds.length} meta${activeGoalIds.length > 1 ? 's' : ''} · `}
                <Text style={{ color: colors.success, fontWeight: '600' }}>{formatCurrency(activeGoalsBalance)}</Text>
              </Text>
            )}
          </View>
          {(summaryExpanded || isDesktopWide) && <View style={styles.budgetRight}>
            <Text
              style={[styles.dailyLabel, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              Meta Diária Hoje
            </Text>
            {currentBudget > 0 ? (
              <Text
                style={[styles.dailyValue, { color: colors.primaryText }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatShort(currentDailyPlan)}
              </Text>
            ) : (
              <TouchableOpacity
                onPress={() => setConfigModalVisible(true)}
                style={[styles.setBudgetBtn, { backgroundColor: colors.secondary }]}
              >
                <Text
                  style={[
                    styles.setBudgetBtnText,
                    { color: colors.primaryText },
                  ]}
                >
                  Definir Meta
                </Text>
              </TouchableOpacity>
            )}
          </View>}
        </View>
      </View>

      {!isDesktopWide && (
        <View style={styles.summaryActionsRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={summaryExpanded ? "Ocultar resumo" : "Mostrar resumo"}
            accessibilityState={{ expanded: summaryExpanded }}
            onPress={() => setSummaryExpanded((expanded) => !expanded)}
            style={[styles.summaryToggle, { backgroundColor: colors.secondary }]}
          >
            <Text style={[styles.summaryToggleText, { color: colors.primaryText }]}>
              {summaryExpanded ? "Ocultar resumo" : "Mostrar resumo"}
            </Text>
            <Ionicons name={summaryExpanded ? "chevron-up" : "chevron-down"} size={20} color={colors.primaryText} />
          </TouchableOpacity>
          {!summaryExpanded && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={scenario.length > 0 ? "Comparar simulação" : "Simular"}
              onPress={() => requestPlanningModal(scenario.length > 0 ? "comparison" : "scenario")}
              style={[
                styles.quickSimulateBtn,
                {
                  backgroundColor: scenario.length > 0 ? colors.primarySoft : colors.card,
                  borderColor: scenario.length > 0 ? colors.primary : colors.border,
                },
              ]}
            >
              <Ionicons name="flask-outline" size={16} color={colors.primaryText} />
              <Text style={[styles.quickSimulateText, { color: colors.primaryText }]} numberOfLines={1}>
                {scenario.length > 0 ? "Simulação" : "Simular"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      <View
        style={
          summaryExpanded || isDesktopWide || scenario.length > 0
            ? { paddingHorizontal: 20, paddingBottom: 10, paddingTop: isDesktopWide ? 8 : 0 }
            : undefined
        }
      >
        <HorizonPlanning
          accounts={accounts}
          selectedAccountIds={selectedAccountIds}
          baseDays={basePlanningDays}
          simulatedDays={simulatedPlanningDays}
          scenario={scenario}
          onScenario={setScenario}
          today={startOfToday}
          showInlineActions={summaryExpanded || isDesktopWide}
          openRequest={planningOpenRequest}
        />
      </View>
      {(summaryExpanded || isDesktopWide) && (
      <View
        style={[
          styles.summaryStrip,
          {
            backgroundColor: colors.secondary,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.summaryItem}>
          <Text
            style={[styles.summaryLabel, { color: colors.mutedForeground }]}
          >
            Entradas
          </Text>
          <Text style={[styles.summaryValue, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
            +{formatShort(totalIncome)}
          </Text>
        </View>
        <View
          style={[
            styles.summaryDivider,
            { backgroundColor: colors.border },
          ]}
        />
        <View style={styles.summaryItem}>
          <Text
            style={[styles.summaryLabel, { color: colors.mutedForeground }]}
          >
            Saídas
          </Text>
          <Text
            style={[styles.summaryValue, { color: colors.destructive }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            -{formatShort(totalExpenseWithCredit)}
          </Text>
        </View>
        <View
          style={[
            styles.summaryDivider,
            { backgroundColor: colors.border },
          ]}
        />
        <View style={styles.summaryItem}>
          <Text
            style={[styles.summaryLabel, { color: colors.mutedForeground }]}
          >
            Projeção Fim
          </Text>
          <Text
            style={[
              styles.summaryValue,
              {
                color:
                  endBalance >= 0 ? colors.success : colors.destructive,
              },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatShort(endBalance)}
          </Text>
        </View>
      </View>
      )}

      {viewMode === "chart" ? (
        <HorizonProjectionChart
          days={chartDays}
          period={chartPeriod}
          minimumReserve={planningSettings.minimumReserve}
          dailyPlan={currentBudget > 0 ? currentDailyPlan : undefined}
          onPeriodChange={setChartPeriod}
          onOpenDay={setSelectedDay}
        />
      ) : viewMode === "grid" ? (
        renderHeatmapGrid()
      ) : (
        <View style={styles.listWrapper}>
          <View
            style={[
              styles.listColumnHeader,
              { backgroundColor: colors.secondary, borderBottomColor: colors.border },
            ]}
          >
            <View style={styles.listColDiaHeader}>
              <Text style={[styles.listColHeaderText, { color: colors.mutedForeground }]}>Dia</Text>
            </View>
            <View style={styles.listColMovHeader}>
              <Text style={[styles.listColHeaderText, { color: colors.mutedForeground }]}>Movimentações</Text>
            </View>
            <View style={styles.listColSaldoHeader}>
              <Text style={[styles.listColHeaderText, { color: colors.mutedForeground }]}>Saldo previsto</Text>
            </View>
          </View>
          <FlatList
            data={days}
            keyExtractor={(item) => String(item.day)}
            renderItem={renderDayItem}
            showsVerticalScrollIndicator={false}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            updateCellsBatchingPeriod={30}
            windowSize={10}
            removeClippedSubviews={false}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            ListFooterComponent={<View style={{ height: 88 }} />}
          />
        </View>
      )}

      {/* MODAL DE CONFIGURAÇÃO (Omitido por brevidade, mantém-se EXATAMENTE igual ao seu original) */}
      <Modal
        visible={configModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setConfigModalVisible(false)}
      >
        {/* ... (Seu modal de configuração de contas e orçamento que já funcionava perfeitamente) ... */}
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View
              style={[
                styles.configModalContent,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              {/* ... Todo o seu código de inputs, ScrollView e Switch das contas ... */}
              <View
                style={[
                  styles.modalHeader,
                  { borderBottomColor: colors.border },
                ]}
              >
                <View>
                  <Text
                    style={[styles.modalTitle, { color: colors.foreground }]}
                  >
                    Configurações
                  </Text>
                  <Text
                    style={[
                      styles.modalDate,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Ajuste seu planejamento
                  </Text>
                </View>
              </View>

              <ScrollView
                style={{ maxHeight: 350 }}
                showsVerticalScrollIndicator={false}
              >
                <View style={{ marginBottom: 20 }}>
                  <Text
                    style={[styles.configLabel, { color: colors.foreground }]}
                  >
                    Orçamento Mensal (Meta)
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.mutedForeground,
                      marginBottom: 8,
                    }}
                  >
                    Defina um limite de gastos para o mês.
                  </Text>
                  <View
                    style={[
                      styles.budgetInputContainer,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.background,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: colors.mutedForeground,
                        marginRight: 8,
                        fontSize: 16,
                      }}
                    >
                      R$
                    </Text>
                    <TextInput
                      style={[styles.budgetInput, { color: colors.foreground }]}
                      keyboardType="decimal-pad"
                      placeholder="0,00"
                      placeholderTextColor={colors.mutedForeground}
                      value={budgetInput}
                      onChangeText={setBudgetInput}
                    />
                  </View>
                </View>

                <Text
                  style={[
                    styles.configLabel,
                    { color: colors.foreground, marginBottom: 8 },
                  ]}
                >
                  Contas no Planejamento
                </Text>
                {accounts.map((acc) => {
                  const isActive = selectedAccountIds.includes(acc.id);
                  return (
                    <TouchableOpacity
                      key={acc.id}
                      activeOpacity={0.7}
                      onPress={() => toggleAccount(acc.id)}
                      style={[
                        styles.accountOption,
                        {
                          backgroundColor: isActive
                            ? colors.primarySoft
                            : colors.background,
                          borderColor: isActive
                            ? colors.primary
                            : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                        }}
                      >
                        <View
                          style={[
                            styles.accountOptionIcon,
                            { backgroundColor: acc.color + "20" },
                          ]}
                        >
                          <Ionicons
                            name={acc.icon as any}
                            size={16}
                            color={acc.color}
                          />
                        </View>
                        <View>
                          <Text
                            style={[
                              styles.accountOptionName,
                              { color: colors.foreground },
                            ]}
                          >
                            {acc.name}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: isActive
                              ? colors.primary
                              : colors.border,
                            backgroundColor: isActive
                              ? colors.primary
                              : "transparent",
                          },
                        ]}
                      >
                        {isActive && (
                          <Ionicons name="checkmark" size={14} color={colors.primaryForeground} />
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}

                {/* ── Seção de Metas ── */}
                {goals.length > 0 && (
                  <>
                    <Text
                      style={[
                        styles.configLabel,
                        { color: colors.foreground, marginTop: 20, marginBottom: 4 },
                      ]}
                    >
                      Metas no Planejamento
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.mutedForeground, marginBottom: 8 }}>
                      Metas marcadas têm seu saldo incluído no Horizonte e seus aportes não reduzem a projeção.
                    </Text>
                    {goals.map((goal) => {
                      const isGoalActive = activeGoalIds.includes(goal.id);
                      const pct = goal.targetAmount > 0
                        ? Math.min(100, Math.round((goal.accumulatedAmount / goal.targetAmount) * 100))
                        : 0;
                      return (
                        <TouchableOpacity
                          key={goal.id}
                          activeOpacity={0.7}
                          onPress={() => toggleGoal(goal.id)}
                          style={[
                            styles.accountOption,
                            {
                              backgroundColor: isGoalActive
                                ? '#388E3C15'
                                : colors.background,
                              borderColor: isGoalActive
                                ? '#388E3C'
                                : colors.border,
                            },
                          ]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <View style={[styles.accountOptionIcon, { backgroundColor: '#388E3C20' }]}>
                              <Ionicons name="flag-outline" size={16} color="#388E3C" />
                            </View>
                            <View>
                              <Text style={[styles.accountOptionName, { color: colors.foreground }]}>
                                {goal.name}
                              </Text>
                              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                                {pct}% concluído · R$ {goal.accumulatedAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </Text>
                            </View>
                          </View>
                          <View
                            style={[
                              styles.checkbox,
                              {
                                borderColor: isGoalActive ? '#388E3C' : colors.border,
                                backgroundColor: isGoalActive ? '#388E3C' : 'transparent',
                              },
                            ]}
                          >
                            {isGoalActive && (
                              <Ionicons name="checkmark" size={14} color="#FFF" />
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </>
                )}
              </ScrollView>

              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.foreground }]}
                onPress={saveBudget}
              >
                <Text
                  style={[styles.saveBtnText, { color: colors.background }]}
                >
                  Salvar Configurações
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* MODAL DE DETALHES DO DIA */}
      <Modal
        visible={!!selectedDay}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setSelectedDay(null)}
      >
        <View style={styles.modalOverlayBottom}>
          <View
            style={[
              styles.modalContent,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View
              style={[styles.modalHeader, { borderBottomColor: colors.border }]}
            >
              <View>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                  Detalhes do Dia
                </Text>
                <Text
                  style={[styles.modalDate, { color: colors.mutedForeground }]}
                >
                  {selectedDay ? formatDateShort(selectedDay.fullDate) : ""}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedDay(null)}
                style={[
                  styles.closeBtn,
                  { backgroundColor: colors.background },
                ]}
              >
                <Ionicons name="close" size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              showsVerticalScrollIndicator={false}
            >
              {!selectedDay?.transactions ||
              selectedDay.transactions.length === 0 ? (
                <View style={styles.emptyModal}>
                  <Ionicons
                    name="calendar-clear-outline"
                    size={32}
                    color={colors.border}
                  />
                  <Text
                    style={[
                      styles.emptyModalText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Nenhuma movimentação neste dia.
                  </Text>
                </View>
              ) : (
                selectedDay.transactions.map((tx: any, idx: number) => {
                  const visuals = getTransactionVisuals(tx.type, colors);
                  const isCredito = tx.paymentMethod === "credito";

                  return (
                    <View
                      key={tx.id}
                      style={[
                        styles.modalTxItem,
                        idx !== selectedDay.transactions.length - 1 && {
                          borderBottomColor: colors.border,
                          borderBottomWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.modalTxIcon,
                          { backgroundColor: visuals.bgColor },
                        ]}
                      >
                        <Ionicons
                          name={visuals.icon as any}
                          size={18}
                          color={visuals.color}
                        />
                      </View>
                      <View style={styles.modalTxInfo}>
                        <Text
                          style={[
                            styles.modalTxDesc,
                            { color: colors.foreground },
                          ]}
                          numberOfLines={1}
                        >
                          {tx.description}
                        </Text>
                        {isCredito && (
                          <View
                            style={[
                              styles.modalCreditBadge,
                              { backgroundColor: colors.secondary },
                            ]}
                          >
                            <Text
                              style={[
                                styles.modalCreditText,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              CRÉDITO
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text
                        style={[styles.modalTxAmount, { color: visuals.color }]}
                      >
                        {visuals.prefix}
                        {formatCurrency(tx.amount)}
                      </Text>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  summaryActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 8,
    marginBottom: 10,
  },
  summaryToggle: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 10,
    minHeight: 48, borderRadius: 12, gap: 12,
  },
  summaryToggleText: { flex: 1, fontSize: 14, fontWeight: '600' },
  quickSimulateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
  },
  quickSimulateText: { fontSize: 13, fontWeight: '700' },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 20,
    borderRadius: 18,
    marginBottom: 10,
  },
  monthNavCenter: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginHorizontal: 8,
  },
  monthTitle: { fontSize: 17, fontWeight: "700" },
  monthNavActions: { flexDirection: "row", gap: 6 },
  navBtn: { padding: 6, alignItems: "center", justifyContent: "center" },
  configBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  alertBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  alertText: {
    color: "#FFF",
    fontSize: 13,
    fontWeight: "700",
  },

  budgetCard: {
    marginHorizontal: 20,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  budgetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  budgetInfo: { flex: 1, marginRight: 12, gap: 2 },
  budgetLabel: {
    fontSize: 11,
    fontWeight: "500",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  budgetValue: { fontSize: 24, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  budgetRight: { alignItems: "flex-end", justifyContent: "center", gap: 2 },
  dailyLabel: { fontSize: 10, fontWeight: "500", textTransform: "uppercase" },
  dailyValue: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  setBudgetBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginTop: 2,
  },
  setBudgetBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },

  summaryStrip: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 8,
    marginHorizontal: 20,
    marginVertical: 10,
    borderRadius: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  summaryItem: { flex: 1, alignItems: "center", justifyContent: "center", gap: 1, paddingHorizontal: 2 },
  summaryLabel: { fontSize: 10, fontWeight: "500", textTransform: "uppercase" },
  summaryValue: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  summaryDivider: { width: 1, height: 20 },
  todayCallout: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  todayCalloutIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  todayCalloutCopy: { flex: 1, gap: 2 },
  todayCalloutTitle: { fontSize: 12, fontWeight: "800" },
  todayCalloutText: { fontSize: 11, lineHeight: 15 },

  listWrapper: {
    flex: 1,
  },
  listColumnHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  listColDiaHeader: {
    width: 52,
    alignItems: "center",
  },
  listColMovHeader: {
    flex: 1,
    paddingHorizontal: 10,
  },
  listColSaldoHeader: {
    width: 110,
    alignItems: "flex-end",
    paddingHorizontal: 8,
  },
  listColHeaderText: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  list: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },

  row: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 76,
    alignItems: "stretch",
  },
  todayRow: {
    borderLeftWidth: 4,
  },
  colDia: {
    width: 52,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 8,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "rgba(0,0,0,0.06)",
  },
  dayNumber: { fontSize: 17, fontWeight: "700" },
  weekDay: { fontSize: 11, textTransform: "capitalize", marginTop: 2 },
  todayBadge: {
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
    marginBottom: 1,
  },
  todayBadgeText: { fontSize: 8, fontWeight: "800", letterSpacing: 0.4 },
  todayWeekDay: { fontWeight: "700" },
  colIndicators: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
    justifyContent: "center",
    minWidth: 0,
  },
  indicatorLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "nowrap",
  },
  indicatorText: { fontSize: 12, fontWeight: "500" },
  plannedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  plannedBadgeText: { fontSize: 10, fontWeight: "700" },
  savingBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 4,
  },
  savingText: { fontSize: 10, fontWeight: "700" },
  colSaldoVisual: {
    width: 110,
    justifyContent: "center",
    alignItems: "flex-end",
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  saldoTextLarge: { fontSize: 13, fontWeight: "700", textAlign: "right" },

  // 👉 ESTILOS DO NOVO GRID (HEATMAP)
  gridWrapper: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  heatmapLegend: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
    gap: 8,
  },
  heatmapLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  heatmapLegendSwatch: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heatmapLegendSymbol: {
    fontSize: 10,
    fontWeight: "800",
  },
  heatmapLegendText: {
    fontSize: 11,
    fontWeight: "600",
  },
  gridHeader: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 12,
    marginBottom: 8,
  },
  gridCol: { flex: 1, alignItems: "center", justifyContent: "center" },
  gridDayCol: { width: 30, alignItems: "center", justifyContent: "center" },
  gridColTitle: { fontSize: 14, fontWeight: "700" },
  gridRow: {
    flexDirection: "row",
    height: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gridDayText: { fontSize: 13, fontWeight: "600" },
  gridCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 2,
    marginVertical: 4,
    borderRadius: 6,
  },
  gridCellText: { fontSize: 13, fontWeight: "700" },

  modalOverlayBottom: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "flex-end",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "center",
    padding: 24,
  },
  modalContent: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    padding: 24,
    paddingBottom: 40,
    maxHeight: "80%",
    minHeight: "40%",
  },
  configModalContent: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    maxHeight: "100%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 16,
    marginBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontWeight: "700", letterSpacing: -0.5 },
  modalDate: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  modalScroll: { flexGrow: 1, marginTop: 8 },
  emptyModal: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 50,
    gap: 12,
  },
  emptyModalText: { fontSize: 14, fontWeight: "500" },
  modalTxItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: 12,
  },
  modalTxIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTxInfo: { flex: 1, gap: 4, alignItems: "flex-start" },
  modalTxDesc: { fontSize: 15, fontWeight: "600" },
  modalTxAmount: { fontSize: 15, fontWeight: "700" },
  modalCreditBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  modalCreditText: { fontSize: 9, fontWeight: "800" },

  accountOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  accountOptionIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  accountOptionName: { fontSize: 14, fontWeight: "600" },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    padding: 16,
    borderRadius: 16,
    alignItems: "center",
    marginTop: 16,
  },
  saveBtnText: { fontSize: 15, fontWeight: "700" },
  configLabel: { fontSize: 14, fontWeight: "700" },
  budgetInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 50,
  },
  budgetInput: { flex: 1, fontSize: 18, fontWeight: "600" },
});
