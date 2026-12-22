import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Layout } from '@/constants/theme';
import { useStoreContext } from '@/context/StoreContext';
import { usePlanningSettings } from '@/hooks/usePlanningSettings';
import { useSavingsGoals } from '@/hooks/useSavingsGoals';
import { useTheme } from '@/hooks/useTheme';
import { subscribeAppEvent } from '@/lib/appEvents';
import type { BackupDataV2 } from '@/lib/backupSchema';
import type {
  DesktopInfo,
  DesktopState,
  InboxFileEntry,
  PickedNubankFile,
  ReviewBatch,
  SnapshotMeta,
} from '@/lib/desktop/types';
import { parseNubankContent } from '@/lib/importers/nubank';
import {
  analyzeFinancialGaps,
  buildImportReviewBatch,
  reconcileWithNubank,
  type NubankReconciliationResult,
} from '@/lib/reconciliation/gapAnalyzer';
import { getDesktopBridge } from '@/lib/storage';
import { formatCurrency } from '@/lib/utils';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { AppButton } from '@/components/ui/AppButton';
import { FeedbackBanner } from '@/components/ui/FeedbackBanner';
import { SurfaceCard } from '@/components/ui/SurfaceCard';

type SubTab = 'import' | 'gaps' | 'review';

const EMPTY_DESKTOP_STATE: DesktopState = {
  version: '1.0',
  importedFiles: [],
  externalTxMap: {},
  reviewBatches: [],
};

export function ReconciliationScreen() {
  const { colors } = useTheme();
  const store = useStoreContext();
  const { goals, deposits, recurrences } = useSavingsGoals();
  const { settings: planning, activeGoalIds } = usePlanningSettings();
  const bridge = getDesktopBridge();

  const [activeSubTab, setActiveSubTab] = useState<SubTab>('gaps');
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);
  const [desktopState, setDesktopState] = useState<DesktopState>(EMPTY_DESKTOP_STATE);
  const [inboxFiles, setInboxFiles] = useState<InboxFileEntry[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Nubank import state
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [createFutureInstallments, setCreateFutureInstallments] = useState(true);
  const [pickedFile, setPickedFile] = useState<PickedNubankFile | null>(null);
  const [reconciliation, setReconciliation] = useState<NubankReconciliationResult | null>(null);

  // Optional real bank balances for gap check
  const [realBalanceInputs, setRealBalanceInputs] = useState<Record<string, string>>({});

  // Review selection & rollback modal
  const [selectedActionsByBatch, setSelectedActionsByBatch] = useState<Record<string, Record<string, boolean>>>({});
  const [rollbackTarget, setRollbackTarget] = useState<SnapshotMeta | null>(null);

  useEffect(() => {
    if (!selectedAccountId && store.accounts.length > 0) {
      setSelectedAccountId(store.accounts[0].id);
    }
  }, [selectedAccountId, store.accounts]);

  const loadDesktopData = useCallback(async () => {
    if (!bridge) return;
    try {
      const [info, state, inbox, snaps] = await Promise.all([
        bridge.getInfo(),
        bridge.getDesktopState(),
        bridge.listInboxFiles(),
        bridge.listSnapshots(),
      ]);
      setDesktopInfo(info);
      setDesktopState(state);
      setInboxFiles(inbox);
      setSnapshots(snaps);
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Erro ao carregar estado desktop.' });
    }
  }, [bridge]);

  useEffect(() => {
    void loadDesktopData();
    const unsubReview = subscribeAppEvent('reviewQueue', () => {
      void loadDesktopData();
    });
    const unsubInbox = bridge?.onInboxChanged(() => {
      void loadDesktopData();
    });
    return () => {
      unsubReview();
      unsubInbox?.();
    };
  }, [bridge, loadDesktopData]);

  // Build in-memory BackupDataV2 snapshot from active React state for pure domain analyzers
  const currentDbData: BackupDataV2 = useMemo(
    () => ({
      accounts: store.accounts,
      transactions: store.transactions,
      savingsGoals: { goals, deposits, recurrences },
      trips: null,
      activeAccounts: store.activeAccountIds,
      activeGoals: activeGoalIds,
      monthlyBudgets: store.monthlyBudgets,
      showPending: store.showPending,
      recurringExpenses: store.recurringExpenses,
      budgetAllocation: store.budgetAllocation,
      recurringOverrides: store.recurringOverrides,
      viewMode: null,
      themeMode: null,
      primaryColor: null,
      planning,
      tags: null,
    }),
    [store, goals, deposits, recurrences, activeGoalIds, planning],
  );

  const realBalancesMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [accId, raw] of Object.entries(realBalanceInputs)) {
      const cleaned = raw.trim().replace(/\s/g, '').replace(',', '.');
      if (!cleaned) continue;
      const num = Number(cleaned);
      if (Number.isFinite(num)) map[accId] = num;
    }
    return map;
  }, [realBalanceInputs]);

  const gapReport = useMemo(
    () =>
      analyzeFinancialGaps(currentDbData, desktopState, {
        realBalancesByAccountId: realBalancesMap,
        reconciliation: reconciliation ?? undefined,
      }),
    [currentDbData, desktopState, realBalancesMap, reconciliation],
  );

  const analyzePickedFile = useCallback(
    (file: PickedNubankFile, targetAccId: string) => {
      try {
        const parsed = parseNubankContent(file.content, file.fileName);
        setPickedFile(file);
        if (targetAccId) {
          const recon = reconcileWithNubank(currentDbData, desktopState, parsed, targetAccId);
          setReconciliation(recon);
        }
        setFeedback({
          tone: 'info',
          message: `Arquivo "${file.fileName}" lido (${parsed.transactions.length} lançamento(s) detectado(s)).`,
        });
      } catch (err: any) {
        setFeedback({ tone: 'error', message: err?.message ?? 'Não foi possível ler o arquivo Nubank.' });
      }
    },
    [currentDbData, desktopState],
  );

  const handlePickFiles = async () => {
    if (!bridge) {
      setFeedback({
        tone: 'info',
        message: 'Abra o Horizonte no App Desktop (Electron) para importar arquivos CSV/OFX diretamente.',
      });
      return;
    }
    const files = await bridge.pickNubankFiles();
    if (files.length === 0) return;
    analyzePickedFile(files[0], selectedAccountId);
  };

  const handleLoadInboxFile = async (fileName: string) => {
    if (!bridge) return;
    try {
      const file = await bridge.readInboxFile(fileName);
      analyzePickedFile(file, selectedAccountId);
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Erro ao ler arquivo da inbox.' });
    }
  };

  const handleCreateImportBatch = async () => {
    if (!bridge || !reconciliation) return;
    if (reconciliation.missingInHorizonte.length === 0) {
      setFeedback({ tone: 'info', message: 'Todos os lançamentos desse arquivo já estão conciliados.' });
      return;
    }
    setBusy(true);
    try {
      const batch = buildImportReviewBatch(currentDbData, desktopState, reconciliation, {
        createMissingFutureInstallments: createFutureInstallments,
      });
      await bridge.proposeReviewBatch(batch);
      await loadDesktopData();
      setActiveSubTab('review');
      setFeedback({
        tone: 'success',
        message: `Lote criado com ${batch.actions.length} ação(ões). Revise o impacto e clique em Aplicar.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Erro ao criar lote de importação.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleBatchAction = (batch: ReviewBatch, actionId: string) => {
    setSelectedActionsByBatch((prev) => {
      const current = prev[batch.id] ?? Object.fromEntries(batch.actions.map((a) => [a.id, true]));
      return {
        ...prev,
        [batch.id]: { ...current, [actionId]: !current[actionId] },
      };
    });
  };

  const getSelectedIdsForBatch = (batch: ReviewBatch): string[] => {
    const map = selectedActionsByBatch[batch.id];
    if (!map) return batch.actions.map((a) => a.id);
    return batch.actions.filter((a) => map[a.id] !== false).map((a) => a.id);
  };

  const handleApplyBatch = async (batch: ReviewBatch) => {
    if (!bridge) return;
    const selectedIds = getSelectedIdsForBatch(batch);
    if (selectedIds.length === 0) {
      setFeedback({ tone: 'error', message: 'Selecione ao menos uma ação para aplicar.' });
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.applyReviewBatch(batch.id, selectedIds);
      await loadDesktopData();
      setFeedback({
        tone: 'success',
        message: `Lote "${batch.title}" aplicado (${selectedIds.length} ação(ões)). Snapshot de segurança: ${res.snapshotId}.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Falha ao aplicar lote.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRejectBatch = async (batch: ReviewBatch) => {
    if (!bridge) return;
    setBusy(true);
    try {
      await bridge.rejectReviewBatch(batch.id);
      await loadDesktopData();
      setFeedback({ tone: 'info', message: `Lote "${batch.title}" marcado como rejeitado.` });
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Falha ao rejeitar lote.' });
    } finally {
      setBusy(false);
    }
  };

  const pendingBatches = desktopState.reviewBatches.filter((b) => b.status === 'pending');
  const historyBatches = desktopState.reviewBatches.filter((b) => b.status !== 'pending').slice(0, 6);
  const cashAccounts = store.accounts.filter((a) => a.type !== 'cartao_credito');

  const severityColors = (severity: 'high' | 'medium' | 'low') => {
    if (severity === 'high') return { bg: colors.dangerLight, fg: colors.destructive, label: 'Alto' };
    if (severity === 'medium') return { bg: colors.warningLight, fg: colors.warning, label: 'Médio' };
    return { bg: colors.infoLight, fg: colors.info, label: 'Baixo' };
  };

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.container}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.foreground }]}>Conciliação Nubank & Revisão IA</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Importe extratos/faturas CSV ou OFX, entenda gaps financeiros e revise propostas do seu agente MCP.
          </Text>
        </View>
        {bridge && (
          <View style={styles.headerActions}>
            <AppButton
              label="Backup v2.0"
              variant="secondary"
              icon="download-outline"
              onPress={async () => {
                const res = await bridge.exportBackupV2();
                if (res.savedPath) {
                  setFeedback({ tone: 'success', message: `Backup v2.0 salvo em ${res.savedPath}` });
                }
              }}
            />
          </View>
        )}
      </View>

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {/* Segmented Sub-tabs */}
      <View style={[styles.tabBar, { backgroundColor: colors.secondary }]}>
        {(
          [
            { id: 'gaps', label: `Gaps (${gapReport.summary.totalGaps})` },
            { id: 'import', label: `Importar Nubank${inboxFiles.filter((f) => !f.alreadyImported).length ? ` (${inboxFiles.filter((f) => !f.alreadyImported).length})` : ''}` },
            { id: 'review', label: `Revisão IA (${pendingBatches.length})` },
          ] as { id: SubTab; label: string }[]
        ).map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveSubTab(tab.id)}
              style={[
                styles.tabBtn,
                active && { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? colors.primaryText : colors.mutedForeground, fontWeight: active ? '700' : '500' },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* SUB-TAB 1: GAPS & DIAGNÓSTICO */}
      {activeSubTab === 'gaps' && (
        <View style={styles.sectionStack}>
          {/* Summary Strip */}
          <View style={styles.kpiGrid}>
            <SurfaceCard style={styles.kpiCard}>
              <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>Saldo líquido ativo</Text>
              <Text style={[styles.kpiValue, { color: colors.foreground }]}>
                {formatCurrency(gapReport.summary.totalLiquidBalance)}
              </Text>
            </SurfaceCard>
            <SurfaceCard style={styles.kpiCard}>
              <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>Menor saldo (90 dias)</Text>
              <Text
                style={[
                  styles.kpiValue,
                  { color: gapReport.summary.minProjected90d < 0 ? colors.destructive : colors.success },
                ]}
              >
                {formatCurrency(gapReport.summary.minProjected90d)}
              </Text>
            </SurfaceCard>
            <SurfaceCard style={styles.kpiCard}>
              <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>Gaps detectados</Text>
              <Text
                style={[
                  styles.kpiValue,
                  { color: gapReport.summary.highCount > 0 ? colors.destructive : colors.primaryText },
                ]}
              >
                {gapReport.summary.totalGaps}
              </Text>
            </SurfaceCard>
          </View>

          {/* Real Bank Balance Check */}
          {cashAccounts.length > 0 && (
            <SurfaceCard>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                Conferir saldo real do banco (Balance Drift)
              </Text>
              <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
                Informe o saldo atual exibido no app do Nubank para detectar divergências exatas contra o Horizonte.
              </Text>
              <View style={styles.balanceInputList}>
                {cashAccounts.map((acc) => (
                  <View key={acc.id} style={[styles.balanceInputRow, { borderColor: colors.border }]}>
                    <View style={styles.balanceAccInfo}>
                      <Text style={[styles.accName, { color: colors.foreground }]}>{acc.name}</Text>
                      <Text style={[styles.accSub, { color: colors.mutedForeground }]}>
                        No Horizonte: {formatCurrency(acc.balance)}
                      </Text>
                    </View>
                    <TextInput
                      accessibilityLabel={`Saldo real ${acc.name}`}
                      placeholder="Saldo real (ex: 2180,50)"
                      placeholderTextColor={colors.mutedForeground}
                      value={realBalanceInputs[acc.id] ?? ''}
                      onChangeText={(txt) => setRealBalanceInputs((prev) => ({ ...prev, [acc.id]: txt }))}
                      style={[
                        styles.balanceInput,
                        { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                      ]}
                    />
                  </View>
                ))}
              </View>
            </SurfaceCard>
          )}

          {/* Gap Cards */}
          {gapReport.gaps.length === 0 ? (
            <SurfaceCard>
              <View style={styles.emptyRow}>
                <Ionicons name="checkmark-circle" size={28} color={colors.success} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>Nenhum gap detectado</Text>
                  <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
                    Suas contas, parcelas, metas e projeção de 90 dias estão consistentes no momento.
                  </Text>
                </View>
              </View>
            </SurfaceCard>
          ) : (
            gapReport.gaps.map((gap) => {
              const sev = severityColors(gap.severity);
              return (
                <SurfaceCard key={gap.id}>
                  <View style={styles.gapHeader}>
                    <Text style={[styles.cardTitle, { color: colors.foreground, flex: 1 }]}>{gap.title}</Text>
                    <View style={[styles.pill, { backgroundColor: sev.bg }]}>
                      <Text style={[styles.pillText, { color: sev.fg }]}>{sev.label}</Text>
                    </View>
                  </View>
                  <Text style={[styles.cardDesc, { color: colors.foreground }]}>{gap.explanation}</Text>
                  {gap.suggestedAction && (
                    <View style={[styles.suggestionBox, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
                      <Text style={[styles.suggestionText, { color: colors.heroAccent }]}>
                        Próximo passo: {gap.suggestedAction}
                      </Text>
                    </View>
                  )}
                </SurfaceCard>
              );
            })
          )}
        </View>
      )}

      {/* SUB-TAB 2: IMPORTAR NUBANK */}
      {activeSubTab === 'import' && (
        <View style={styles.sectionStack}>
          <SurfaceCard>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Importar CSV ou OFX do Nubank</Text>
            <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
              Suporta CSV de Fatura do Cartão, CSV de Extrato da NuConta e OFX oficial (com conferência de saldo).
            </Text>

            {/* Account selector */}
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Conta ou Cartão de destino</Text>
            <View style={styles.chipWrap}>
              {store.accounts.map((acc) => {
                const selected = selectedAccountId === acc.id;
                return (
                  <TouchableOpacity
                    key={acc.id}
                    onPress={() => {
                      setSelectedAccountId(acc.id);
                      if (pickedFile) analyzePickedFile(pickedFile, acc.id);
                    }}
                    style={[
                      styles.accountChip,
                      {
                        backgroundColor: selected ? colors.primarySoft : colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.primaryText : colors.foreground, fontWeight: '600', fontSize: 13 }}>
                      {acc.name} {acc.type === 'cartao_credito' ? '(Cartão)' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.cardDesc, { color: colors.foreground, flex: 1 }]}>
                Gerar parcelas futuras faltantes automaticamente ao importar fatura
              </Text>
              <Switch value={createFutureInstallments} onValueChange={setCreateFutureInstallments} />
            </View>

            <View style={styles.btnRow}>
              <AppButton
                label="Selecionar CSV / OFX"
                icon="document-text-outline"
                onPress={handlePickFiles}
                style={{ flex: 1 }}
              />
              {bridge && (
                <AppButton
                  label="Abrir pasta inbox"
                  variant="secondary"
                  icon="folder-open-outline"
                  onPress={() => void bridge.openDataFolder('inbox')}
                />
              )}
            </View>
          </SurfaceCard>

          {/* Inbox files list */}
          {bridge && inboxFiles.length > 0 && (
            <SurfaceCard>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                Arquivos na pasta inbox ({inboxFiles.length})
              </Text>
              {inboxFiles.map((file) => (
                <View key={file.sha256} style={[styles.inboxRow, { borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accName, { color: colors.foreground }]}>{file.fileName}</Text>
                    <Text style={[styles.accSub, { color: colors.mutedForeground }]}>
                      {file.alreadyImported ? 'Já importado anteriormente' : 'Novo arquivo disponível'}
                    </Text>
                  </View>
                  <AppButton
                    label="Analisar"
                    variant="secondary"
                    onPress={() => void handleLoadInboxFile(file.fileName)}
                  />
                </View>
              ))}
            </SurfaceCard>
          )}

          {/* Reconciliation Preview */}
          {reconciliation && (
            <SurfaceCard>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                Prévia da Conciliação ({reconciliation.parsed.fileName ?? reconciliation.parsed.format})
              </Text>
              <View style={styles.kpiGrid}>
                <View style={[styles.miniStat, { backgroundColor: colors.successLight }]}>
                  <Text style={[styles.miniStatNum, { color: colors.success }]}>
                    {reconciliation.missingInHorizonte.length}
                  </Text>
                  <Text style={[styles.miniStatLbl, { color: colors.success }]}>Novos</Text>
                </View>
                <View style={[styles.miniStat, { backgroundColor: colors.infoLight }]}>
                  <Text style={[styles.miniStatNum, { color: colors.info }]}>
                    {reconciliation.alreadyImported.length + reconciliation.matchedExisting.length}
                  </Text>
                  <Text style={[styles.miniStatLbl, { color: colors.info }]}>Conciliados</Text>
                </View>
                <View style={[styles.miniStat, { backgroundColor: colors.warningLight }]}>
                  <Text style={[styles.miniStatNum, { color: colors.warning }]}>
                    {reconciliation.possibleDuplicates.length}
                  </Text>
                  <Text style={[styles.miniStatLbl, { color: colors.warning }]}>Revisar</Text>
                </View>
              </View>

              {reconciliation.missingInHorizonte.slice(0, 12).map((item) => (
                <View key={item.fingerprint} style={[styles.txPreviewRow, { borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accName, { color: colors.foreground }]}>{item.description}</Text>
                    <Text style={[styles.accSub, { color: colors.mutedForeground }]}>
                      {item.date}
                      {item.installmentNumber && item.totalInstallments
                        ? ` · Parcela ${item.installmentNumber}/${item.totalInstallments}`
                        : ''}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontWeight: '700',
                      color: item.type === 'receita' ? colors.success : colors.destructive,
                    }}
                  >
                    {item.type === 'receita' ? '+' : '-'}
                    {formatCurrency(item.amount)}
                  </Text>
                </View>
              ))}

              <AppButton
                label={`Criar lote de revisão (${reconciliation.missingInHorizonte.length} itens)`}
                icon="checkmark-done-outline"
                loading={busy}
                disabled={reconciliation.missingInHorizonte.length === 0}
                onPress={handleCreateImportBatch}
              />
            </SurfaceCard>
          )}
        </View>
      )}

      {/* SUB-TAB 3: REVISÃO IA (MCP) */}
      {activeSubTab === 'review' && (
        <View style={styles.sectionStack}>
          {desktopInfo && (
            <SurfaceCard>
              <View style={styles.gapHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                    Integração MCP & Snapshots de Segurança
                  </Text>
                  <Text style={[styles.accSub, { color: colors.mutedForeground }]}>
                    Banco compartilhado: {desktopInfo.dbPath} · {snapshots.length} snapshot(s) salvo(s)
                  </Text>
                </View>
                {snapshots.length > 0 && (
                  <AppButton
                    label="Desfazer último lote"
                    variant="secondary"
                    icon="arrow-undo-outline"
                    onPress={() => setRollbackTarget(snapshots[0])}
                  />
                )}
              </View>
            </SurfaceCard>
          )}

          {pendingBatches.length === 0 ? (
            <SurfaceCard>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Nenhum lote pendente de revisão</Text>
              <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
                Quando você importar um arquivo do Nubank ou pedir ao seu agente de IA para analisar gaps via
                horizonte-mcp (horizonte_propose_changes), os lotes aparecerão aqui automaticamente.
              </Text>
            </SurfaceCard>
          ) : (
            pendingBatches.map((batch) => {
              const selectedIds = getSelectedIdsForBatch(batch);
              return (
                <SurfaceCard key={batch.id}>
                  <View style={styles.gapHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: colors.foreground }]}>{batch.title}</Text>
                      <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>{batch.summary}</Text>
                    </View>
                    <View style={[styles.pill, { backgroundColor: colors.primarySoft }]}>
                      <Text style={[styles.pillText, { color: colors.primaryText }]}>
                        {batch.source === 'mcp' ? 'Agente IA' : 'Importação'}
                      </Text>
                    </View>
                  </View>

                  {batch.impact && (
                    <View style={[styles.impactBox, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
                      <Text style={[styles.accName, { color: colors.foreground }]}>
                        Impacto simulado: saldo {formatCurrency(batch.impact.balanceBefore)} →{' '}
                        {formatCurrency(batch.impact.balanceAfter)} (menor saldo 90d:{' '}
                        {formatCurrency(batch.impact.minProjected90dAfter)})
                      </Text>
                    </View>
                  )}

                  {batch.actions.map((action) => {
                    const checked = selectedIds.includes(action.id);
                    return (
                      <TouchableOpacity
                        key={action.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        onPress={() => toggleBatchAction(batch, action.id)}
                        style={[styles.actionRow, { borderColor: colors.border }]}
                      >
                        <Ionicons
                          name={checked ? 'checkbox' : 'square-outline'}
                          size={20}
                          color={checked ? colors.primaryText : colors.mutedForeground}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.accName, { color: colors.foreground }]}>{action.summary}</Text>
                          <Text style={[styles.accSub, { color: colors.mutedForeground }]}>{action.rationale}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}

                  <View style={styles.btnRow}>
                    <AppButton
                      label={`Aplicar selecionados (${selectedIds.length})`}
                      icon="checkmark-circle-outline"
                      loading={busy}
                      onPress={() => void handleApplyBatch(batch)}
                      style={{ flex: 1 }}
                    />
                    <AppButton
                      label="Rejeitar"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => void handleRejectBatch(batch)}
                    />
                  </View>
                </SurfaceCard>
              );
            })
          )}

          {historyBatches.length > 0 && (
            <SurfaceCard>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Histórico recente</Text>
              {historyBatches.map((b) => (
                <View key={b.id} style={[styles.inboxRow, { borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accName, { color: colors.foreground }]}>{b.title}</Text>
                    <Text style={[styles.accSub, { color: colors.mutedForeground }]}>
                      {b.status === 'applied' ? 'Aplicado' : 'Rejeitado'} · {b.actions.length} ação(ões)
                    </Text>
                  </View>
                </View>
              ))}
            </SurfaceCard>
          )}
        </View>
      )}

      {/* Rollback Confirmation Modal */}
      <ConfirmDeleteModal
        visible={!!rollbackTarget}
        title="Restaurar snapshot anterior?"
        description={`O banco local será revertido para o snapshot "${rollbackTarget?.reason ?? ''}" criado em ${rollbackTarget?.createdAt?.slice(0, 19).replace('T', ' ') ?? ''}.`}
        confirmText="Restaurar"
        onClose={() => setRollbackTarget(null)}
        onConfirm={async () => {
          if (!bridge || !rollbackTarget) return;
          await bridge.rollbackSnapshot(rollbackTarget.id);
          await loadDesktopData();
          setFeedback({ tone: 'success', message: 'Snapshot restaurado com sucesso.' });
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: Layout.page, gap: 16, paddingBottom: 88 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  headerText: { flex: 1, minWidth: 260, gap: 4 },
  headerActions: { flexDirection: 'row', gap: 8 },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { fontSize: 13, lineHeight: 19 },
  tabBar: { flexDirection: 'row', padding: 4, borderRadius: 14, gap: 4 },
  tabBtn: { flex: 1, minHeight: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  tabLabel: { fontSize: 13 },
  sectionStack: { gap: 14 },
  kpiGrid: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  kpiCard: { flex: 1, minWidth: 160, gap: 4 },
  kpiLabel: { fontSize: 12, fontWeight: '600' },
  kpiValue: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardDesc: { fontSize: 13, lineHeight: 19 },
  fieldLabel: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  accountChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  btnRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  balanceInputList: { gap: 10 },
  balanceInputRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopWidth: 1, paddingTop: 10, flexWrap: 'wrap' },
  balanceAccInfo: { flex: 1, minWidth: 160 },
  accName: { fontSize: 14, fontWeight: '600' },
  accSub: { fontSize: 12, marginTop: 2 },
  balanceInput: { minWidth: 180, height: 42, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 14 },
  emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gapHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700' },
  suggestionBox: { padding: 10, borderRadius: 12, borderWidth: 1 },
  suggestionText: { fontSize: 12, fontWeight: '600', lineHeight: 18 },
  inboxRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingTop: 10 },
  miniStat: { flex: 1, minWidth: 90, padding: 12, borderRadius: 12, alignItems: 'center' },
  miniStatNum: { fontSize: 18, fontWeight: '800' },
  miniStatLbl: { fontSize: 12, fontWeight: '600' },
  txPreviewRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingTop: 8 },
  impactBox: { padding: 10, borderRadius: 12, borderWidth: 1 },
  actionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderTopWidth: 1, paddingTop: 10 },
});
