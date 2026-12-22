import React, { useCallback, useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Layout } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { emitAppEvent } from '@/lib/appEvents';
import { createBackup, restoreBackup } from '@/lib/backup';
import { getDesktopBridge } from '@/lib/storage';
import {
  clearMobileLanSyncConfig,
  commitSync,
  fetchDesktopStatus,
  LanSyncNetworkError,
  loadMobileLanSyncConfig,
  pairWithDesktop,
  requestSyncPreview,
  saveMobileLanSyncConfig,
} from '@/lib/sync/lanClient';
import type {
  ConflictPolicy,
  DesktopSyncStatusResponse,
  LanSyncServerStatus,
  MobileLanSyncConfig,
  SyncMode,
  SyncPreview,
} from '@/lib/sync/types';
import { formatCurrency } from '@/lib/utils';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { AppButton } from '@/components/ui/AppButton';
import { FeedbackBanner } from '@/components/ui/FeedbackBanner';
import { SurfaceCard } from '@/components/ui/SurfaceCard';

function formatHostDisplay(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}

function DesktopLanSyncView() {
  const { colors } = useTheme();
  const bridge = getDesktopBridge()!;

  const [status, setStatus] = useState<LanSyncServerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const next = await bridge.sync.getStatus();
      setStatus(next);
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Erro ao ler status do servidor Wi-Fi.' });
    }
  }, [bridge]);

  useEffect(() => {
    void loadStatus();
    return bridge.sync.onStatusChanged(() => {
      void loadStatus();
    });
  }, [bridge, loadStatus]);

  const handleToggle = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const next = status?.running ? await bridge.sync.stop() : await bridge.sync.start();
      setStatus(next);
      setFeedback({
        tone: next.running ? 'success' : 'info',
        message: next.running
          ? 'Sync Wi-Fi ativo! Use o IP e o PIN abaixo no Horizonte Android.'
          : 'Servidor Sync Wi-Fi desligado.',
      });
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Falha ao alternar o servidor Wi-Fi.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={[styles.title, { color: colors.foreground }]}>Sync Wi-Fi com Celular</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Ligue temporariamente o servidor local para sincronizar diretamente com o Horizonte Android na mesma rede Wi-Fi (ou Tailscale), sem nuvem e com snapshot automático.
        </Text>
      </View>

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <SurfaceCard>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>
              Servidor local {status?.running ? 'Ativo' : 'Desligado'}
            </Text>
            <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
              {status?.running
                ? 'Desliga automaticamente após 15 min sem atividade.'
                : 'Fica desligado por padrão até você iniciar uma sincronização.'}
            </Text>
          </View>
          <View
            style={[
              styles.pill,
              { backgroundColor: status?.running ? colors.successLight : colors.secondary },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: status?.running ? colors.success : colors.mutedForeground },
              ]}
            >
              {status?.running ? 'Online' : 'Offline'}
            </Text>
          </View>
        </View>

        <AppButton
          label={status?.running ? 'Desligar Sync Wi-Fi' : 'Ativar Sync Wi-Fi'}
          variant={status?.running ? 'secondary' : 'primary'}
          icon={status?.running ? 'stop-circle-outline' : 'wifi-outline'}
          loading={busy}
          onPress={handleToggle}
        />
      </SurfaceCard>

      {status?.running && (
        <SurfaceCard>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Dados para conectar no Android</Text>

          {/* 6-digit PIN */}
          <View style={[styles.pinBox, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
            <Text style={[styles.pinLabel, { color: colors.heroMuted }]}>
              PIN de pareamento (somente no 1º acesso ou após revogar)
            </Text>
            <Text style={[styles.pinDigits, { color: colors.heroAccent }]}>
              {status.pin ? `${status.pin.slice(0, 3)} ${status.pin.slice(3)}` : '------'}
            </Text>
          </View>

          {/* Local IP addresses */}
          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Endereços disponíveis nesta rede</Text>
          {status.addresses.length === 0 ? (
            <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
              Nenhuma interface de rede ativa encontrada. Conecte-se ao Wi-Fi.
            </Text>
          ) : (
            status.addresses.map((addr) => (
              <View key={addr.url} style={[styles.addrRow, { borderColor: colors.border }]}>
                <Ionicons
                  name={addr.kind === 'tailscale' ? 'shield-checkmark-outline' : 'wifi-outline'}
                  size={18}
                  color={colors.primaryText}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.addrValue, { color: colors.foreground }]}>
                    {addr.ip}:{status.port}
                  </Text>
                  <Text style={[styles.addrLabel, { color: colors.mutedForeground }]}>{addr.label}</Text>
                </View>
              </View>
            ))
          )}
        </SurfaceCard>
      )}

      <SurfaceCard>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>Segurança e pareamento</Text>
        <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
          {status?.pairedTokenActive
            ? 'Há um celular pareado autorizado. Quando mudar de rede Wi-Fi no notebook, basta informar o novo IP no celular (sem precisar redigitar o PIN).'
            : 'Nenhum celular pareado ainda.'}
        </Text>
        {status?.lastSyncedAt && (
          <Text style={[styles.addrLabel, { color: colors.mutedForeground }]}>
            Último sync: {status.lastSyncedAt.slice(0, 19).replace('T', ' ')}
            {status.lastClientIp ? ` (${status.lastClientIp})` : ''}
          </Text>
        )}
        {status?.pairedTokenActive && (
          <AppButton
            label="Revogar pareamento salvo"
            variant="danger"
            icon="key-outline"
            onPress={() => setConfirmRevoke(true)}
          />
        )}
      </SurfaceCard>

      <ConfirmDeleteModal
        visible={confirmRevoke}
        title="Revogar pareamento?"
        description="O token salvo no celular deixará de funcionar imediatamente e será necessário parear novamente com um novo PIN."
        confirmText="Revogar"
        onClose={() => setConfirmRevoke(false)}
        onConfirm={async () => {
          const next = await bridge.sync.revokePairing();
          setStatus(next);
          setFeedback({ tone: 'info', message: 'Pareamento revogado. Um novo PIN foi gerado.' });
        }}
      />
    </ScrollView>
  );
}

function MobileLanSyncView() {
  const { colors } = useTheme();

  const [config, setConfig] = useState<MobileLanSyncConfig | null>(null);
  const [hostInput, setHostInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [showRepairForm, setShowRepairForm] = useState(false);
  const [showChangeIp, setShowChangeIp] = useState(false);

  const [desktopStatus, setDesktopStatus] = useState<DesktopSyncStatusResponse | null>(null);
  const [mode, setMode] = useState<SyncMode>('smart_merge');
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('prefer_desktop');
  const [preview, setPreview] = useState<SyncPreview | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);

  const tryConnect = useCallback(async (targetHost: string, token: string, currentCfg: MobileLanSyncConfig) => {
    setBusy(true);
    setFeedback(null);
    setPreview(null);
    try {
      const { baseUrl, status } = await fetchDesktopStatus(targetHost, token);
      const updated = await saveMobileLanSyncConfig({
        ...currentCfg,
        baseUrl,
        desktopName: status.desktopName,
      });
      setConfig(updated);
      setHostInput(formatHostDisplay(updated.baseUrl));
      setDesktopStatus(status);
      setShowChangeIp(false);
      setShowRepairForm(false);
      setFeedback({
        tone: 'success',
        message: `Conectado ao Desktop (${status.desktopName}) · ${status.transactionsCount} lançamentos.`,
      });
    } catch (err: any) {
      setDesktopStatus(null);
      if (err instanceof LanSyncNetworkError && err.code === 'unauthorized') {
        setShowRepairForm(true);
        setFeedback({
          tone: 'error',
          message: 'Token expirado ou revogado no Desktop. Informe o novo PIN de 6 dígitos para reparear.',
        });
      } else {
        // Network error / IP changed on another Wi-Fi: keep saved token and open quick IP switcher!
        setShowChangeIp(true);
        setFeedback({
          tone: 'error',
          message:
            err?.message ??
            'Não foi possível conectar nesse IP. Se o notebook mudou de rede, informe o novo IP abaixo (seu token continua salvo).',
        });
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const saved = await loadMobileLanSyncConfig();
      if (!active) return;
      if (saved) {
        setConfig(saved);
        setHostInput(formatHostDisplay(saved.baseUrl));
        await tryConnect(saved.baseUrl, saved.token, saved);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [tryConnect]);

  const handlePair = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const paired = await pairWithDesktop(hostInput, pinInput, config?.recentHosts ?? []);
      setConfig(paired);
      setHostInput(formatHostDisplay(paired.baseUrl));
      setPinInput('');
      setShowRepairForm(false);
      setShowChangeIp(false);
      await tryConnect(paired.baseUrl, paired.token, paired);
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Falha ao parear com o Desktop.' });
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!config) return;
    setBusy(true);
    setFeedback(null);
    try {
      const mobileBackup = (await createBackup()) as any;
      const result = await requestSyncPreview(config.baseUrl, config.token, {
        mode,
        conflictPolicy,
        mobileBackup,
        lastSyncedTxIds: config.lastSyncedTxIds,
      });
      setPreview(result);
    } catch (err: any) {
      if (err instanceof LanSyncNetworkError && err.code === 'network') {
        setShowChangeIp(true);
      }
      setFeedback({ tone: 'error', message: err?.message ?? 'Não foi possível gerar prévia do sync.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!config) return;
    setBusy(true);
    setFeedback(null);
    try {
      const mobileBackup = (await createBackup()) as any;
      const res = await commitSync(config.baseUrl, config.token, {
        mode,
        conflictPolicy,
        mobileBackup,
        lastSyncedTxIds: config.lastSyncedTxIds,
      });
      await restoreBackup(res.mergedBackup);
      const updatedCfg = await saveMobileLanSyncConfig({
        ...config,
        lastSyncedAt: res.syncedAt,
        lastSyncedTxIds: res.syncedTxIds,
      });
      setConfig(updatedCfg);
      setPreview(null);
      emitAppEvent('restored');
      setFeedback({
        tone: 'success',
        message: `Sincronização concluída! Desktop e Celular atualizados (${res.preview.mergedTxCount} lançamentos).`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message ?? 'Falha ao concluir sincronização.' });
    } finally {
      setBusy(false);
    }
  };

  const needsPairing = !config || showRepairForm;

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={[styles.title, { color: colors.foreground }]}>Sync Wi-Fi com Desktop</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Sincronize diretamente com o Horizonte no notebook pela rede local (Wi-Fi ou Tailscale).
        </Text>
      </View>

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {/* Pairing OR Quick IP Switch Card */}
      {needsPairing ? (
        <SurfaceCard>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>
            {config ? 'Reparear com novo PIN' : 'Parear com Horizonte Desktop'}
          </Text>
          <Text style={[styles.cardDesc, { color: colors.mutedForeground }]}>
            No computador, abra Sync Wi-Fi e clique em Ativar. Depois informe o IP e o PIN de 6 dígitos exibidos lá.
          </Text>

          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>IP do Desktop (ex: 192.168.1.15:47891)</Text>
          <TextInput
            accessibilityLabel="IP do Desktop"
            placeholder="192.168.1.15:47891"
            placeholderTextColor={colors.mutedForeground}
            value={hostInput}
            onChangeText={setHostInput}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
            ]}
          />

          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>PIN de 6 dígitos</Text>
          <TextInput
            accessibilityLabel="PIN de 6 dígitos"
            placeholder="123456"
            placeholderTextColor={colors.mutedForeground}
            value={pinInput}
            onChangeText={setPinInput}
            keyboardType="number-pad"
            maxLength={6}
            style={[
              styles.input,
              { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
            ]}
          />

          <AppButton label="Parear com Desktop" icon="link-outline" loading={busy} onPress={handlePair} />
        </SurfaceCard>
      ) : (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                {config.desktopName || 'Desktop pareado'}
              </Text>
              <Text style={[styles.addrLabel, { color: colors.mutedForeground }]}>
                {formatHostDisplay(config.baseUrl)}
                {config.lastSyncedAt ? ` · Último sync ${config.lastSyncedAt.slice(0, 16).replace('T', ' ')}` : ''}
              </Text>
            </View>
            <View
              style={[
                styles.pill,
                { backgroundColor: desktopStatus ? colors.successLight : colors.warningLight },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: desktopStatus ? colors.success : colors.warning },
                ]}
              >
                {desktopStatus ? 'Conectado' : 'Offline / Outro IP'}
              </Text>
            </View>
          </View>

          {/* Quick IP switcher (shown automatically on network error OR on user tap) */}
          {showChangeIp ? (
            <View style={styles.ipSwitcherBox}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                Novo IP da rede atual (mantém seu token salvo)
              </Text>
              <TextInput
                accessibilityLabel="Novo IP do Desktop"
                placeholder="Ex: 10.0.0.42:47891"
                placeholderTextColor={colors.mutedForeground}
                value={hostInput}
                onChangeText={setHostInput}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                ]}
              />

              {config.recentHosts.length > 0 && (
                <View style={styles.chipWrap}>
                  {config.recentHosts.map((host) => (
                    <TouchableOpacity
                      key={host}
                      onPress={() => {
                        setHostInput(formatHostDisplay(host));
                        void tryConnect(host, config.token, config);
                      }}
                      style={[
                        styles.chip,
                        { backgroundColor: colors.secondary, borderColor: colors.border },
                      ]}
                    >
                      <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
                        {formatHostDisplay(host)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.btnRow}>
                <AppButton
                  label="Conectar neste IP"
                  icon="wifi-outline"
                  loading={busy}
                  onPress={() => void tryConnect(hostInput, config.token, config)}
                  style={{ flex: 1 }}
                />
                <AppButton
                  label="Novo PIN"
                  variant="secondary"
                  onPress={() => setShowRepairForm(true)}
                />
              </View>
            </View>
          ) : (
            <View style={styles.btnRow}>
              <AppButton
                label="Reconectar"
                variant="secondary"
                icon="refresh-outline"
                loading={busy}
                onPress={() => void tryConnect(config.baseUrl, config.token, config)}
                style={{ flex: 1 }}
              />
              <AppButton
                label="Trocar IP"
                variant="secondary"
                icon="swap-horizontal-outline"
                onPress={() => setShowChangeIp(true)}
              />
              <AppButton
                label="Desparear"
                variant="ghost"
                onPress={async () => {
                  await clearMobileLanSyncConfig();
                  setConfig(null);
                  setDesktopStatus(null);
                  setPreview(null);
                }}
              />
            </View>
          )}
        </SurfaceCard>
      )}

      {/* Sync Mode Selector & Preview when connected */}
      {config && desktopStatus && (
        <SurfaceCard>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Modo de sincronização</Text>
          <View style={styles.modeStack}>
            {(
              [
                {
                  id: 'smart_merge',
                  title: 'Mesclar Inteligente (Recomendado)',
                  desc: 'Combina lançamentos novos do celular com a base conciliada do Desktop.',
                },
                {
                  id: 'desktop_to_mobile',
                  title: 'Desktop → Celular',
                  desc: 'Substitui os dados do celular pelo banco atual do Desktop.',
                },
                {
                  id: 'mobile_to_desktop',
                  title: 'Celular → Desktop',
                  desc: 'Envia o estado do celular para o Desktop (salva snapshot antes).',
                },
              ] as { id: SyncMode; title: string; desc: string }[]
            ).map((opt) => {
              const selected = mode === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    setMode(opt.id);
                    setPreview(null);
                  }}
                  style={[
                    styles.modeOption,
                    {
                      backgroundColor: selected ? colors.primarySoft : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.addrValue, { color: selected ? colors.primaryText : colors.foreground }]}>
                    {opt.title}
                  </Text>
                  <Text style={[styles.addrLabel, { color: colors.mutedForeground }]}>{opt.desc}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {mode === 'smart_merge' && (
            <View style={styles.btnRow}>
              <TouchableOpacity
                onPress={() => {
                  setConflictPolicy('prefer_desktop');
                  setPreview(null);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: conflictPolicy === 'prefer_desktop' ? colors.primarySoft : colors.background,
                    borderColor: conflictPolicy === 'prefer_desktop' ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
                  Conflitos: manter Desktop
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setConflictPolicy('prefer_mobile');
                  setPreview(null);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: conflictPolicy === 'prefer_mobile' ? colors.primarySoft : colors.background,
                    borderColor: conflictPolicy === 'prefer_mobile' ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
                  Conflitos: manter Celular
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <AppButton
            label="Ver prévia da sincronização"
            icon="eye-outline"
            loading={busy}
            onPress={handlePreview}
          />
        </SurfaceCard>
      )}

      {/* Preview & Confirm Commit Card */}
      {preview && (
        <SurfaceCard>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Prévia antes de aplicar</Text>
          <Text style={[styles.cardDesc, { color: colors.foreground }]}>
            • Novos do celular → Desktop: +{preview.addedFromMobileCount}
            {'\n'}• Novos do Desktop → Celular: +{preview.addedFromDesktopCount}
            {'\n'}• Total após sincronizar: {preview.mergedTxCount} lançamentos
            {'\n'}• Saldo líquido final: {formatCurrency(preview.mergedCashBalance)}
          </Text>

          {preview.conflicts.length > 0 && (
            <View style={[styles.conflictBox, { backgroundColor: colors.warningLight }]}>
              <Text style={[styles.addrValue, { color: colors.warning }]}>
                {preview.conflicts.length} conflito(s) detectado(s) (política:{' '}
                {conflictPolicy === 'prefer_desktop' ? 'manter Desktop' : 'manter Celular'})
              </Text>
              {preview.conflicts.slice(0, 5).map((c) => (
                <Text key={c.transactionId} style={[styles.addrLabel, { color: colors.foreground }]}>
                  • {c.description}: PC ({c.desktopSummary}) vs Celular ({c.mobileSummary})
                </Text>
              ))}
            </View>
          )}

          <AppButton
            label="Confirmar Sincronização"
            icon="checkmark-circle-outline"
            loading={busy}
            onPress={handleCommit}
          />
        </SurfaceCard>
      )}
    </ScrollView>
  );
}

export function LanSyncScreen() {
  const bridge = getDesktopBridge();
  return bridge ? <DesktopLanSyncView /> : <MobileLanSyncView />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: Layout.page, gap: 16, paddingBottom: 88 },
  headerBlock: { gap: 4 },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { fontSize: 13, lineHeight: 19 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardDesc: { fontSize: 13, lineHeight: 19 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700' },
  pinBox: { padding: 14, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 4 },
  pinLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  pinDigits: { fontSize: 30, fontWeight: '800', letterSpacing: 4 },
  fieldLabel: { fontSize: 13, fontWeight: '600' },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, paddingTop: 10 },
  addrValue: { fontSize: 14, fontWeight: '700' },
  addrLabel: { fontSize: 12, marginTop: 2 },
  input: { height: 46, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 15 },
  ipSwitcherBox: { gap: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  btnRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  modeStack: { gap: 8 },
  modeOption: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 2 },
  conflictBox: { padding: 12, borderRadius: 12, gap: 4 },
});
