import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Platform, Switch, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Account, Transaction } from '@/constants/types';
import { useTheme } from '@/hooks/useTheme';
import { usePlanningSettings } from '@/hooks/usePlanningSettings';
import { analyzePlan, PlanningDay, scenarioTransactions } from '@/lib/planning';
import { formatCurrency } from '@/lib/utils';
import { AppButton } from '@/components/ui/AppButton';
import { AppModal } from '@/components/ui/AppModal';
import { FormField } from '@/components/ui/FormField';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { FeedbackBanner } from '@/components/ui/FeedbackBanner';
import { requestProjectionPermission } from '@/lib/projectionNotifications';
import { Layout } from '@/constants/theme';

interface Props {
  accounts: Account[]; selectedAccountIds: string[]; baseDays: PlanningDay[]; simulatedDays: PlanningDay[];
  scenario: Transaction[]; onScenario: (transactions: Transaction[]) => void; today: Date;
  showInlineActions?: boolean;
  openRequest?: { modal: 'scenario' | 'planning' | 'comparison'; seq: number } | null;
}
const parseMoney = (text: string) => Number(text.trim().replace(/\s/g, '').replace(',', '.'));
const dateLabel = (date?: string) => date ? new Date(date).toLocaleDateString('pt-BR') : 'Não prevista';

export function HorizonPlanning({
  accounts,
  selectedAccountIds,
  baseDays,
  simulatedDays,
  scenario,
  onScenario,
  today,
  showInlineActions = true,
  openRequest,
}: Props) {
  const { colors } = useTheme();
  const { settings, save, ready } = usePlanningSettings();
  const [modal, setModal] = useState<'scenario' | 'planning' | 'comparison' | null>(null);
  const [reserve, setReserve] = useState('');
  const [leadDays, setLeadDays] = useState('3');
  const [alerts, setAlerts] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [installments, setInstallments] = useState('1');
  const [type, setType] = useState<'receita' | 'despesa'>('despesa');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const plan = analyzePlan(baseDays, settings.minimumReserve, today);
  const simulated = analyzePlan(simulatedDays, settings.minimumReserve, today);
  const eligible = accounts.filter(a => a.type === 'cartao_credito' || selectedAccountIds.includes(a.id));

  const openPlanning = () => {
    setReserve(String(settings.minimumReserve).replace('.', ','));
    setLeadDays(String(settings.leadDays)); setAlerts(settings.alertsEnabled);
    setError(''); setModal('planning');
  };
  const openScenario = () => {
    const first = scenario[0];
    setAmount(first ? scenario.reduce((sum, tx) => sum + tx.amount, 0).toFixed(2).replace('.', ',') : '');
    setDate(first ? first.date.slice(0, 10) : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
    setInstallments(String(scenario.length || 1)); setType(first?.type === 'receita' ? 'receita' : 'despesa');
    setAccountId(first?.accountId ?? eligible[0]?.id ?? ''); setError(''); setModal('scenario');
  };
  const savePlan = async () => {
    if (saving) return;
    setSaving(true); setError('');
    try {
      const minimumReserve = parseMoney(reserve), days = Number(leadDays);
      if (!reserve.trim() || !Number.isFinite(minimumReserve) || minimumReserve < 0 || !Number.isInteger(days) || days < 1 || days > 30)
        throw new Error('Informe uma reserva válida e antecedência entre 1 e 30 dias.');
      if (alerts && Platform.OS !== 'web' && !await requestProjectionPermission())
        throw new Error('Permita notificações nas configurações do dispositivo para ativar os alertas.');
      await save({ minimumReserve, leadDays: days, alertsEnabled: alerts }); setModal(null);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };
  const applyScenario = () => {
    try {
      const account = eligible.find(a => a.id === accountId);
      if (!account) throw new Error('Selecione uma conta do Horizonte ou um cartão.');
      const txs = scenarioTransactions({ type, amount: parseMoney(amount), date, installments: Number(installments), accountId,
        paymentMethod: account.type === 'cartao_credito' ? 'credito' : 'debito' });
      if (new Date(txs[0].date) < today) throw new Error('Escolha hoje ou uma data futura.');
      onScenario(txs); setModal(null);
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => {
    if (!openRequest) return;
    if (openRequest.modal === 'scenario') {
      openScenario();
    } else if (openRequest.modal === 'planning') {
      openPlanning();
    } else if (openRequest.modal === 'comparison') {
      setModal('comparison');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest?.seq]);

  const hintStyle = [styles.hint, { color: colors.mutedForeground }];
  const hasVisibleBody = showInlineActions || scenario.length > 0 || (ready && !!plan.critical);
  return <View style={hasVisibleBody ? styles.container : undefined}>
    {showInlineActions && (
      <View style={styles.actions}>
        <AppButton label={scenario.length ? 'Editar simulação' : 'Simular'} icon="flask-outline" variant="secondary" onPress={openScenario} style={styles.action} />
        <AppButton label="Planejamento" icon="options-outline" variant="ghost" onPress={openPlanning} disabled={!ready} style={styles.action} />
      </View>
    )}
    {scenario.length > 0 && <View style={[styles.status, { backgroundColor: colors.primarySoft }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Comparar simulação" onPress={() => setModal('comparison')} style={styles.statusLink}>
        <Ionicons name="flask-outline" size={18} color={colors.primaryText} />
        <View style={styles.flex}><Text style={[styles.statusTitle, { color: colors.primaryText }]}>Simulação ativa</Text>
          <Text style={[styles.hint, { color: colors.primaryText }]}>Comparar com a projeção original</Text></View>
        <Ionicons name="chevron-forward" size={16} color={colors.primaryText} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Encerrar simulação" onPress={() => onScenario([])} style={styles.close}>
        <Ionicons name="close" size={21} color={colors.primaryText} />
      </Pressable>
    </View>}
    {ready && plan.critical && <Pressable accessibilityRole="button" accessibilityLabel="Ver alerta da reserva" onPress={openPlanning}
      style={[styles.statusLink, styles.risk, { backgroundColor: colors.warningLight }]}>
      <Ionicons name="warning-outline" size={18} color={colors.warning} />
      <Text style={[styles.hint, styles.flex, { color: colors.warning }]}>Reserva em risco em {dateLabel(plan.critical.fullDate)}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.warning} />
    </Pressable>}

    <AppModal visible={modal === 'scenario'} title={scenario.length ? 'Editar simulação' : 'Simular cenário'} onClose={() => setModal(null)}>
      <Text style={hintStyle}>Veja como uma movimentação mudaria seu saldo. Nenhum lançamento real será criado.</Text>
      {error ? <FeedbackBanner tone="error" message={error} /> : null}
      <View style={styles.actions}>
        {(['despesa', 'receita'] as const).map(value => <Pressable key={value} accessibilityRole="radio"
          accessibilityLabel={value === 'despesa' ? 'Despesa' : 'Receita'} accessibilityState={{ checked: type === value }} onPress={() => setType(value)}
          style={[styles.choice, styles.action, { backgroundColor: type === value ? colors.primarySoft : colors.background,
            borderColor: type === value ? colors.primaryText : colors.border }]}>
          <Ionicons name={value === 'despesa' ? 'arrow-down-outline' : 'arrow-up-outline'} size={18} color={type === value ? colors.primaryText : colors.mutedForeground} />
          <Text style={[styles.label, { color: type === value ? colors.primaryText : colors.foreground }]}>{value === 'despesa' ? 'Despesa' : 'Receita'}</Text>
        </Pressable>)}
      </View>
      <View>
        <FormField label="Valor total (R$)" placeholder="0,00" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <FormField label="Data (AAAA-MM-DD)" placeholder="2026-09-21" value={date} onChangeText={setDate} maxLength={10} />
        <FormField label="Número de parcelas" value={installments} onChangeText={setInstallments} keyboardType="number-pad"
          hint="O valor total será dividido em parcelas mensais." />
      </View>
      <Text style={[styles.label, { color: colors.foreground }]}>Conta ou cartão</Text>
      {eligible.length === 0 && <FeedbackBanner tone="info" message="Inclua uma conta na projeção para começar a simular." />}
      <View style={styles.options}>
        {eligible.map(account => <Pressable key={account.id} accessibilityRole="radio" accessibilityLabel={account.name}
          accessibilityState={{ checked: accountId === account.id }} onPress={() => setAccountId(account.id)}
          style={[styles.choice, { backgroundColor: accountId === account.id ? colors.primarySoft : colors.background,
            borderColor: accountId === account.id ? colors.primaryText : colors.border }]}>
          <Ionicons name={account.type === 'cartao_credito' ? 'card-outline' : 'wallet-outline'} size={20} color={colors.primaryText} />
          <Text style={[styles.label, styles.flex, { color: colors.foreground }]}>{account.name}</Text>
          <Ionicons name={accountId === account.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.primaryText} />
        </Pressable>)}
      </View>
      {eligible.find(a => a.id === accountId)?.type === 'cartao_credito' &&
        <Text style={hintStyle}>No cartão, informe a data da compra. O saldo muda no vencimento da fatura; receitas representam estornos.</Text>}
      <AppButton label="Aplicar simulação" icon="flask-outline" onPress={applyScenario} disabled={!eligible.length} />
    </AppModal>

    <AppModal visible={modal === 'planning'} title="Planejamento" onClose={() => setModal(null)} busy={saving}>
      <SurfaceCard style={{ backgroundColor: colors.background }}>
        <Text style={[styles.label, { color: colors.mutedForeground }]}>Gasto adicional · próximos {plan.days} dias</Text>
        <Text style={[styles.amount, { color: colors.foreground }]}>{formatCurrency(plan.available)}</Text>
        <Text style={hintStyle}>Ou {formatCurrency(plan.daily)} por dia, além dos gastos já previstos. São alternativas de uso, não valores para somar.</Text>
      </SurfaceCard>
      {plan.critical && <FeedbackBanner tone="error" message={`Reserva comprometida em ${dateLabel(plan.critical.fullDate)}. Saldo previsto: ${formatCurrency(plan.critical.balance)}.`} />}
      {plan.drivers.length > 0 && <View style={styles.options}>
        <Text style={[styles.label, { color: colors.foreground }]}>Principais saídas até a data</Text>
        {plan.drivers.slice(0, 3).map(item => <View key={item.label} style={styles.metricRow}>
          <Text style={[styles.hint, styles.flex, { color: colors.mutedForeground }]}>{item.label}</Text>
          <Text style={[styles.label, { color: colors.foreground }]}>{formatCurrency(item.amount)}</Text>
        </View>)}
      </View>}
      {error ? <FeedbackBanner tone="error" message={error} /> : null}
      <FormField label="Reserva mínima (R$)" value={reserve} onChangeText={setReserve} keyboardType="decimal-pad" editable={!saving}
        hint="Valor que você deseja preservar nas contas e metas selecionadas." />
      {Platform.OS !== 'web' && <>
        <View style={styles.metricRow}>
          <View style={styles.flex}><Text style={[styles.label, { color: colors.foreground }]}>Alertas da projeção</Text>
            <Text style={hintStyle}>Avisar antes de comprometer a reserva.</Text></View>
          <Switch accessibilityLabel="Ativar alertas da projeção" value={alerts} onValueChange={setAlerts} disabled={saving} />
        </View>
        {alerts && <FormField label="Antecedência do alerta (dias)" value={leadDays} onChangeText={setLeadDays} keyboardType="number-pad" editable={!saving} hint="Entre 1 e 30 dias." />}
      </>}
      <AppButton label="Salvar planejamento" onPress={savePlan} loading={saving} />
    </AppModal>

    <AppModal visible={modal === 'comparison'} title="Comparar simulação" onClose={() => setModal(null)}>
      <Text style={hintStyle}>Próximos {simulated.days} dias, a partir de hoje. Parcelas posteriores podem ser consultadas nos outros meses do Horizonte.</Text>
      {[
        { label: 'Saldo final', original: formatCurrency(baseDays[baseDays.length - 1]?.balance ?? 0), next: formatCurrency(simulatedDays[simulatedDays.length - 1]?.balance ?? 0) },
        { label: 'Menor saldo', original: formatCurrency(plan.minimum), next: formatCurrency(simulated.minimum) },
        { label: 'Reserva comprometida', original: dateLabel(plan.critical?.fullDate), next: dateLabel(simulated.critical?.fullDate) },
      ].map(item => <SurfaceCard key={item.label} style={{ backgroundColor: colors.background }}>
        <Text style={[styles.label, { color: colors.foreground }]}>{item.label}</Text>
        <View style={styles.comparison}>
          <View style={styles.comparisonValue}><Text style={hintStyle}>Original</Text><Text style={[styles.value, { color: colors.foreground }]}>{item.original}</Text></View>
          <View style={styles.comparisonValue}><Text style={hintStyle}>Com simulação</Text><Text style={[styles.value, { color: colors.primaryText }]}>{item.next}</Text></View>
        </View>
      </SurfaceCard>)}
      <AppButton label="Editar simulação" onPress={openScenario} />
      <AppButton label="Encerrar simulação" variant="secondary" onPress={() => { onScenario([]); setModal(null); }} />
    </AppModal>
  </View>;
}
const styles = StyleSheet.create({
  container: { gap: 10 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flex: 1, minWidth: 130 }, flex: { flex: 1, minWidth: 0 },
  status: { flexDirection: 'row', alignItems: 'center', borderRadius: Layout.controlRadius },
  statusLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, minHeight: 48 },
  statusTitle: { fontSize: 13, fontWeight: '700' }, close: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  risk: { flex: 0, borderRadius: Layout.controlRadius }, hint: { fontSize: 13, lineHeight: 19 }, label: { fontSize: 14, fontWeight: '600' },
  amount: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6 }, value: { fontSize: 17, fontWeight: '700' },
  choice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: Layout.controlRadius, padding: 14 },
  options: { gap: 8 }, metricRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  comparison: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 }, comparisonValue: { flexGrow: 1, flexBasis: 150, gap: 4 },
});
