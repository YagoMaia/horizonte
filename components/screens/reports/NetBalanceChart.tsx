// components/screens/reports/NetBalanceChart.tsx
import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import { BarChart } from 'react-native-chart-kit';
import { useTheme } from '@/hooks/useTheme';
import { MonthlyData } from '@/hooks/useReportsData';

interface NetBalanceChartProps {
  monthlyData: MonthlyData[];
}

export const NetBalanceChart = React.memo(({ monthlyData }: NetBalanceChartProps) => {
  const { colors } = useTheme();
  const screenWidth = Dimensions.get('window').width;

  const labels = monthlyData.map((m) => m.label);
  const data = monthlyData.map((m) => m.netBalance);

  // Per-bar color functions: highlight current (latest) month in primary when positive
  const latestIndex = monthlyData.length - 1;
  const barColors = monthlyData.map((m, index) => {
    if (m.netBalance < 0) return (_opacity: number) => colors.destructive;
    if (index === latestIndex) return (_opacity: number) => colors.primary;
    return (_opacity: number) => colors.success;
  });

  const deltaPill = (() => {
    if (monthlyData.length < 2) return null;
    const prev = monthlyData[monthlyData.length - 2].netBalance;
    const curr = monthlyData[monthlyData.length - 1].netBalance;
    if (prev === 0) return null;
    const pct = Math.round(((curr - prev) / Math.abs(prev)) * 100);
    const isPositive = pct >= 0;
    return {
      label: `${isPositive ? '+' : ''}${pct}% vs mês anterior`,
      bg: isPositive ? colors.successLight : colors.dangerLight,
      fg: isPositive ? colors.success : colors.destructive,
    };
  })();

  const chartData = {
    labels: labels.length > 0 ? labels : [''],
    datasets: [{
      data: data.length > 0 ? data : [0],
      colors: barColors.length > 0 ? barColors : [(_opacity: number) => colors.success],
    }],
  };

  const chartConfig = {
    backgroundColor: colors.card,
    backgroundGradientFrom: colors.card,
    backgroundGradientTo: colors.card,
    decimalPlaces: 0,
    color: (opacity = 1) => colors.mutedForeground,
    labelColor: (_opacity = 1) => colors.mutedForeground,
    barPercentage: 0.6,
    propsForBackgroundLines: {
      stroke: colors.border,
      strokeDasharray: '0',
    },
    formatYLabel: (yValue: string) => {
      const value = parseFloat(yValue);
      if (value === 0) return '0';
      const sign = value > 0 ? '' : '-';
      const absVal = Math.abs(value);
      const formatted = absVal >= 1000 ? (absVal / 1000).toFixed(1) + 'k' : absVal.toFixed(0);
      return `${sign}${formatted}`;
    },
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Saldo Líquido Mensal
        </Text>
        {deltaPill && (
          <View style={[styles.deltaPill, { backgroundColor: deltaPill.bg }]}>
            <Text style={[styles.deltaPillText, { color: deltaPill.fg }]}>{deltaPill.label}</Text>
          </View>
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <BarChart
          data={chartData}
          width={screenWidth - 48}
          height={220}
          yAxisLabel="R$"
          yAxisSuffix=""
          chartConfig={chartConfig}
          style={styles.chart}
          showValuesOnTopOfBars={false}
          showBarTops={false}
          fromZero
          withCustomBarColorFromData
          flatColor
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    marginVertical: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    opacity: 0.6,
  },
  deltaPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  deltaPillText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  chart: {
    marginTop: 16,
    borderRadius: 16,
    paddingRight: 35,
    marginLeft: 8,
    paddingBottom: 8,
  },
});
