import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Line, Polyline, Polygon, Circle, Text as SvgText, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { formatCurrency } from '@/lib/utils';
import { HorizonChartDay } from '@/lib/horizonChart';

interface Props {
  days: HorizonChartDay[];
  period: number;
  minimumReserve?: number;
  dailyPlan?: number;
  onPeriodChange: (period: number) => void;
  onOpenDay: (day: HorizonChartDay) => void;
}

const dateLabel = (value: string) => new Date(value).toLocaleDateString('pt-BR');

export function HorizonProjectionChart({
  days,
  period,
  minimumReserve = 0,
  dailyPlan,
  onPeriodChange,
  onOpenDay,
}: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(300);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selectedIndex = Math.max(0, days.findIndex(day => day.fullDate === selectedDate));
  const selected = days[selectedIndex];
  const minimum = days.reduce<HorizonChartDay | undefined>((min, day) => !min || day.balance < min.balance ? day : min, undefined);
  const last = days[days.length - 1];
  const hasReserve = minimumReserve > 0;
  const low = Math.min(0, ...days.map(day => day.balance), ...(hasReserve ? [minimumReserve] : []));
  const high = Math.max(0, ...days.map(day => day.balance), ...(hasReserve ? [minimumReserve] : []));
  const padding = Math.max((high - low) * 0.14, 1);
  const bottom = low - padding;
  const top = high + padding;
  const left = 64;
  const right = Math.max(left + 1, width - 14);
  const chartTop = 20;
  const chartBottom = 204;
  const x = (index: number) => left + index / Math.max(1, days.length - 1) * (right - left);
  const y = (balance: number) => chartTop + (top - balance) / (top - bottom) * (chartBottom - chartTop);
  const zeroOffset = (top / (top - bottom)) * 100;
  const ink = (balance: number) => balance < 0 ? colors.destructive : colors.success;

  // Evita rótulos achatados ou sobrepostos no eixo Y quando 0 fica muito próximo de high ou low.
  const yAxisTicks = [high, 0, low].filter((value, index, values) => {
    if (values.indexOf(value) !== index) return false;
    if (value !== 0) return true;
    return Math.abs(y(0) - y(high)) >= 22 && Math.abs(y(0) - y(low)) >= 22;
  });

  const polylinePoints = days.map((day, index) => `${x(index)},${y(day.balance)}`).join(' ');
  const areaPoints = days.length > 1
    ? `${x(0)},${chartBottom} ${polylinePoints} ${x(days.length - 1)},${chartBottom}`
    : '';
  const allNegative = days.length > 0 && days.every((day) => day.balance < 0);

  const selectedStatus = selected
    ? selected.balance < 0
      ? { label: 'Saldo negativo', bg: colors.dangerLight, fg: colors.destructive }
      : hasReserve
        ? selected.balance < minimumReserve
          ? { label: 'Abaixo da reserva', bg: colors.warningLight, fg: colors.warning }
          : { label: 'Acima da reserva', bg: colors.successLight, fg: colors.success }
        : null
    : null;

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>Saldo projetado</Text>
        {typeof dailyPlan === 'number' && dailyPlan > 0 && (
          <View style={[styles.metaChip, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.metaChipText, { color: colors.primaryText }]}>
              Meta: {formatCurrency(dailyPlan)}/dia
            </Text>
          </View>
        )}
      </View>
      <View style={styles.row}>
        {[30, 60, 90].map(value => (
          <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: period === value }}
            onPress={() => onPeriodChange(value)}
            style={[styles.period, { backgroundColor: period === value ? colors.primary : colors.secondary }]}>
            <Text style={{ color: period === value ? colors.primaryForeground : colors.foreground, fontWeight: period === value ? '700' : '500' }}>{value} dias</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!selected || !minimum || !last ? <Text style={{ color: colors.mutedForeground }}>Sem dados para este período.</Text> : <>
        <View style={styles.periodInfoRow}>
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>{dateLabel(days[0].fullDate)} a {dateLabel(last.fullDate)}</Text>
        </View>
        {/* Legendas dedicadas fora do SVG: garante leitura limpa sem texto achatado sobre a curva */}
        <View style={styles.legendStrip}>
          <View style={[styles.legendChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.legendDot, { backgroundColor: ink(minimum.balance) }]} />
            <Text style={[styles.legendText, { color: colors.foreground }]}>
              Mínimo: {formatCurrency(minimum.balance)} ({dateLabel(minimum.fullDate).slice(0, 5)})
            </Text>
          </View>
          {hasReserve && (
            <View style={[styles.reserveLegend, { backgroundColor: colors.warningLight, borderColor: colors.warning + '40' }]}>
              <View style={[styles.reserveDash, { borderColor: colors.warning }]} />
              <Text style={[styles.reserveLegendText, { color: colors.warning }]}>
                Reserva mínima: {formatCurrency(minimumReserve)}
              </Text>
            </View>
          )}
        </View>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.calloutCard, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
            <View style={styles.calloutLeft}>
              <Text style={[styles.calloutDate, { color: colors.mutedForeground }]}>
                {dateLabel(selected.fullDate)}
              </Text>
              <Text style={[styles.calloutValue, { color: ink(selected.balance) }]}>
                {formatCurrency(selected.balance)}
              </Text>
            </View>
            {selectedStatus && (
              <View style={[styles.statusPill, { backgroundColor: selectedStatus.bg }]}>
                <Text style={[styles.statusPillText, { color: selectedStatus.fg }]}>
                  {selectedStatus.label}
                </Text>
              </View>
            )}
          </View>

          <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            <Svg width={width} height={240} accessible={false}>
              <Defs>
                <LinearGradient id="horizonBalance" x1="0" y1={chartTop} x2="0" y2={chartBottom} gradientUnits="userSpaceOnUse">
                  <Stop offset={`${zeroOffset}%`} stopColor={colors.success} />
                  <Stop offset={`${zeroOffset}%`} stopColor={colors.destructive} />
                </LinearGradient>
                <LinearGradient id="horizonArea" x1="0" y1={chartTop} x2="0" y2={chartBottom} gradientUnits="userSpaceOnUse">
                  <Stop offset="0%" stopColor={allNegative ? colors.destructive : colors.success} stopOpacity={0.2} />
                  <Stop offset="100%" stopColor={allNegative ? colors.destructive : colors.success} stopOpacity={0.01} />
                </LinearGradient>
              </Defs>
              {[high, 0, low].filter((value, index, values) => values.indexOf(value) === index).map(value => (
                <Line
                  key={`grid-${value}`}
                  x1={left}
                  x2={right}
                  y1={y(value)}
                  y2={y(value)}
                  stroke={value === 0 ? colors.mutedForeground : colors.border}
                  strokeDasharray="4 4"
                />
              ))}
              {yAxisTicks.map(value => (
                <SvgText
                  key={`tick-${value}`}
                  x={left - 8}
                  y={y(value) + 4}
                  textAnchor="end"
                  fontSize={11}
                  fontWeight="600"
                  fill={colors.secondaryForeground}
                >
                  {new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}
                </SvgText>
              ))}
              {hasReserve && (
                <Line
                  x1={left}
                  x2={right}
                  y1={y(minimumReserve)}
                  y2={y(minimumReserve)}
                  stroke={colors.warning}
                  strokeWidth={1.6}
                  strokeDasharray="6 4"
                />
              )}
              <SvgText x={left} y={13} fontSize={11} fontWeight="600" fill={colors.secondaryForeground}>R$</SvgText>
              {areaPoints ? <Polygon points={areaPoints} fill="url(#horizonArea)" /> : null}
              <Polyline points={polylinePoints} fill="none" stroke="url(#horizonBalance)" strokeWidth={2.5} />
              <Circle cx={x(days.indexOf(minimum))} cy={y(minimum.balance)} r={4.5} fill={ink(minimum.balance)} stroke={colors.card} strokeWidth={1.5} />
              <Line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={chartTop} y2={chartBottom} stroke={colors.mutedForeground} strokeDasharray="3 3" />
              <Circle cx={x(selectedIndex)} cy={y(selected.balance)} r={5.5} fill={ink(selected.balance)} stroke={colors.card} strokeWidth={2} />
              {[0, Math.floor((days.length - 1) / 2), days.length - 1].filter((v, i, a) => a.indexOf(v) === i).map(index => (
                <SvgText key={index} x={x(index)} y={230} textAnchor={index === 0 ? 'start' : index === days.length - 1 ? 'end' : 'middle'} fontSize={11} fontWeight="500" fill={colors.secondaryForeground}>
                  {dateLabel(days[index].fullDate).slice(0, 5)}
                </SvgText>
              ))}
            </Svg>
            <View style={StyleSheet.absoluteFill} accessible={false} testID="horizon-chart-touch"
              onTouchEnd={event => {
                const index = Math.round((event.nativeEvent.locationX - left) / (right - left) * (days.length - 1));
                setSelectedDate(days[Math.max(0, Math.min(days.length - 1, index))].fullDate);
              }} />
          </View>
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>Toque na curva para consultar um dia. Vermelho indica saldo negativo.</Text>
          <View style={styles.row}>
            <TouchableOpacity accessibilityLabel="Dia anterior" accessibilityRole="button" disabled={selectedIndex === 0}
              onPress={() => setSelectedDate(days[selectedIndex - 1].fullDate)} style={[styles.arrow, { opacity: selectedIndex === 0 ? 0.3 : 1 }]}>
              <Text style={{ color: colors.foreground }}>‹</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => onOpenDay(selected)} style={styles.detail}>
              <Text style={{ color: colors.foreground }}>{dateLabel(selected.fullDate)}</Text>
              <Text style={[styles.value, { color: ink(selected.balance) }]}>{formatCurrency(selected.balance)}</Text>
              <Text style={{ color: colors.primaryText, fontWeight: '600' }}>Ver lançamentos</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityLabel="Próximo dia" accessibilityRole="button" disabled={selectedIndex === days.length - 1}
              onPress={() => setSelectedDate(days[selectedIndex + 1].fullDate)} style={[styles.arrow, { opacity: selectedIndex === days.length - 1 ? 0.3 : 1 }]}>
              <Text style={{ color: colors.foreground }}>›</Text>
            </TouchableOpacity>
          </View>
        </View>
        {[
          { label: 'Menor saldo previsto', value: formatCurrency(minimum.balance), color: ink(minimum.balance) },
          { label: 'Data do menor saldo', value: dateLabel(minimum.fullDate), color: colors.foreground },
          { label: 'Saldo final do período', value: formatCurrency(last.balance), color: ink(last.balance) },
        ].map(item => <View key={item.label} style={[styles.summary, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={{ color: colors.mutedForeground }}>{item.label}</Text>
          <Text style={[styles.value, { color: item.color }]}>{item.value}</Text>
        </View>)}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingBottom: 80, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  metaChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  metaChipText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  periodInfoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  legendStrip: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  reserveLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  reserveDash: { width: 12, borderBottomWidth: 2, borderStyle: 'dashed' },
  reserveLegendText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  calloutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  calloutLeft: { gap: 2 },
  calloutDate: { fontSize: 11, fontWeight: '600' },
  calloutValue: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statusPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  period: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  caption: { fontSize: 12, lineHeight: 18 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  detail: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 8 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  value: { fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  summary: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 6 },
});
