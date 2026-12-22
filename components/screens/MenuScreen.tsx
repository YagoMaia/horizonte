// components/screens/MenuScreen.tsx
import React, { useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Platform,
  Modal,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTheme } from '@/hooks/useTheme'
import { ConfirmDeleteModal } from '../ConfirmDeleteModal'

const APP_VERSION: string = require('../../app.json').expo.version
import { formatCurrency } from '@/lib/utils'
import { useStoreContext } from '@/context/StoreContext'
import * as FileSystem from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import * as DocumentPicker from 'expo-document-picker'
import { validateBackup } from '@/lib/backup'
import { PRIMARY_COLORS } from '@/constants/theme'
import { TabType, Trip } from '@/constants/types'

interface MenuItemProps {
  icon: string
  label: string
  value?: string
  onPress?: () => void
  danger?: boolean
  colors: any
}

function MenuItem({ icon, label, value, onPress, danger, colors }: MenuItemProps) {
  return (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      <View style={[styles.menuIcon, { backgroundColor: danger ? colors.dangerLight : colors.primarySoft }]}>
        <Ionicons
          name={icon as any}
          size={18}
          color={danger ? colors.destructive : colors.primaryText}
        />
      </View>
      <Text style={[styles.menuLabel, { color: danger ? colors.destructive : colors.foreground }]}>
        {label}
      </Text>
      {value && (
        <Text style={[styles.menuValue, { color: colors.mutedForeground }]}>{value}</Text>
      )}
      {onPress && (
        <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
      )}
    </TouchableOpacity>
  )
}

interface MenuScreenProps {
  onNavigate?: (tab: TabType) => void;
  trips?: Trip[];
  onCreateTrip?: () => void;
  onAddTripExpense?: (trip: Trip) => void;
}

export function MenuScreen({ onNavigate, trips = [], onCreateTrip, onAddTripExpense }: MenuScreenProps) {
  const { colors, themeMode, setThemeMode, primaryColor, setPrimaryColor } = useTheme()
  // Puxamos a função 'monthlyBudgets' caso você a tenha exportado no StoreContext
  const { accounts, transactions, totalBalance, clearAllData, restoreFromBackup, exportBackup } = useStoreContext()

  const [themeModalVisible, setThemeModalVisible] = useState(false)
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false)
  const [pendingRestore, setPendingRestore] = useState<{ raw: unknown; txCount: number } | null>(null)
  const [colorModalVisible, setColorModalVisible] = useState(false)

  const themeModeLabel = {
    light: 'Claro',
    dark: 'Escuro',
    system: 'Automático'
  }[themeMode]

  const currentColorLabel = PRIMARY_COLORS.find(c => c.value === primaryColor)?.label || 'Customizada'
  const today = new Date();
  const upcomingTrip = trips
    .filter((trip) => new Date(trip.endDate) >= today)
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())[0];
  const activeTrip = trips.find((trip) => new Date(trip.startDate) <= today && new Date(trip.endDate) >= today);

  // --- EXPORTAR PARA EXCEL (CSV) ---
  const handleExportCSV = async () => {
    try {
      if (transactions.length === 0) {
        Alert.alert('Aviso', 'Não há dados para exportar.')
        return
      }

      const BOM = '\uFEFF';
      let csvString = BOM + 'Data;Tipo;Descricao;Valor;Conta;Status\n'

      transactions.forEach((tx) => {
        const dateObj = new Date(tx.date)
        const day = String(dateObj.getDate()).padStart(2, '0')
        const month = String(dateObj.getMonth() + 1).padStart(2, '0')
        const year = dateObj.getFullYear()
        const formattedDate = `${day}/${month}/${year}`

        const type = tx.type === 'receita' ? 'Receita' : tx.type === 'transferencia' ? 'Transferência' : 'Despesa'
        const amount = tx.amount.toFixed(2).replace('.', ',')
        const account = accounts.find((a) => a.id === tx.accountId)?.name || 'N/A'
        const status = tx.paid ? 'Pago' : 'Pendente'

        const cleanDescription = tx.description.replace(/;/g, ',')

        csvString += `${formattedDate};${type};${cleanDescription};${amount};${account};${status}\n`
      })

      const fileName = `Horizonte_Relatorio_${new Date().getTime()}.csv`

      if (Platform.OS === 'web') {
        const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' } as any)
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.setAttribute('download', fileName)
        link.style.visibility = 'hidden'
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        return
      }

      const fileUri = FileSystem.documentDirectory + fileName
      await FileSystem.writeAsStringAsync(fileUri, csvString, {
        encoding: FileSystem.EncodingType.UTF8,
      })

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'text/csv', dialogTitle: 'Exportar Relatório Excel' })
      }
    } catch (error) {
      console.error(error)
      Alert.alert('Erro', 'Não foi possível exportar os dados para CSV.')
    }
  }

  // --- CRIAR BACKUP (JSON COMPLETO) ---
  const handleCreateBackup = async () => {
    try {
      const backupData = await exportBackup();

      const jsonString = JSON.stringify(backupData);
      const fileName = `Horizonte_Backup_${new Date().getTime()}.json`;

      if (Platform.OS === 'web') {
        const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' } as any);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', fileName);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      // Usa documentDirectory para arquivos que o usuário deve ter acesso/compartilhar
      const fileUri = FileSystem.documentDirectory + fileName;
      await FileSystem.writeAsStringAsync(fileUri, jsonString, { encoding: FileSystem.EncodingType.UTF8 });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/json', dialogTitle: 'Salvar Backup Seguro' });
      } else {
        Alert.alert('Aviso', 'O compartilhamento de arquivos não está disponível neste dispositivo.');
      }
    } catch (error) {
      console.error(error);
      Alert.alert('Erro', 'Falha ao criar o arquivo de backup.');
    }
  }

  // --- RESTAURAR BACKUP (LÊ JSON E SOBRESCREVE) ---
  const handleRestoreBackup = async () => {
    try {
      let fileContent: string;

      if (Platform.OS === 'web') {
        const result = await DocumentPicker.getDocumentAsync({
          type: 'application/json',
        });

        if (result.canceled || !result.assets || result.assets.length === 0) return;

        const file = result.assets[0].file;
        if (!file) {
          Alert.alert('Erro', 'Não foi possível acessar o arquivo selecionado.');
          return;
        }

        fileContent = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.onerror = (e) => reject(new Error('Erro ao ler arquivo'));
          reader.readAsText(file);
        });
      } else {
        // 1. Pede para o usuário escolher o arquivo
        const result = await DocumentPicker.getDocumentAsync({
          type: 'application/json',
          copyToCacheDirectory: true,
        });

        if (result.canceled || !result.assets || result.assets.length === 0) return;

        const fileUri = result.assets[0].uri;
        fileContent = await FileSystem.readAsStringAsync(fileUri);
      }
      
      // 2. Faz o parse do JSON
      let parsedData;
      try {
        parsedData = JSON.parse(fileContent);
      } catch (e) {
        Alert.alert('Erro', 'O arquivo selecionado não é um backup válido do Horizonte.');
        return;
      }

      let extractedData;
      try { extractedData = validateBackup(parsedData); }
      catch (error) { Alert.alert('Backup inválido', (error as Error).message); return; }

      // 4. Confirmação crítica de substituição via modal padronizado
      setPendingRestore({
        raw: parsedData,
        txCount: extractedData.transactions.length,
      });
    } catch (error) {
      console.error(error);
      Alert.alert('Erro', 'Ocorreu um problema ao tentar ler o arquivo de backup.');
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Profile */}
      <View style={[styles.profileCard, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}>
        <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
          <Ionicons name="sunny" size={26} color={colors.primaryForeground} />
        </View>
        <View>
          <Text style={[styles.profileName, { color: colors.heroForeground }]}>Um passo de cada vez.</Text>
          <Text style={[styles.profileSub, { color: colors.heroMuted }]}>
            Mais clareza para suas escolhas.
          </Text>
        </View>
      </View>

      <View style={styles.shortcuts}>
        {([
          { tab: 'cartao', icon: 'card-outline', title: 'Cartões', subtitle: 'Faturas e parcelas' },
          { tab: 'orcamento', icon: 'pie-chart-outline', title: 'Orçamento', subtitle: 'Planeje seus gastos' },
          { tab: 'relatorios', icon: 'stats-chart-outline', title: 'Análises', subtitle: 'Entenda sua evolução' },
          { tab: 'viagens', icon: 'airplane-outline', title: 'Viagens', subtitle: 'Planeje a próxima' },
        ] as const).map(item => (
          <TouchableOpacity key={item.tab} accessibilityRole="button" accessibilityLabel={item.title}
            onPress={() => onNavigate?.(item.tab)} activeOpacity={0.75}
            style={[styles.shortcut, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name={item.icon} size={21} color={colors.primaryText} />
            </View>
            <Text style={[styles.shortcutTitle, { color: colors.foreground }]}>{item.title}</Text>
            <Text style={[styles.shortcutSubtitle, { color: colors.mutedForeground }]}>{item.subtitle}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Stats */}
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{accounts.length}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Contas</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{transactions.length}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Lançamentos</Text>
        </View>
      </View>

      {/* Accounts section */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>CONTAS</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {accounts.map((acc, idx) => (
          <View
            key={acc.id}
            style={[
              styles.menuItem,
              idx < accounts.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }
            ]}
          >
            <View style={[styles.menuIcon, { backgroundColor: acc.color + '20' }]}>
              <Ionicons name={acc.icon as any} size={18} color={acc.color} />
            </View>
            <Text style={[styles.menuLabel, { color: colors.foreground }]}>{acc.name}</Text>
            <Text style={[styles.menuValue, { color: colors.mutedForeground }]}>
              {formatCurrency(acc.balance)}
            </Text>
          </View>
        ))}
        <View style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
          <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="wallet" size={18} color={colors.primaryText} />
          </View>
          <Text style={[styles.menuLabel, { color: colors.foreground, fontWeight: '600' }]}>Total</Text>
          <Text style={[styles.menuValue, { color: colors.primaryText, fontWeight: '700' }]}>
            {formatCurrency(totalBalance)}
          </Text>
        </View>
      </View>

      {/* Conciliação & IA */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>CONCILIAÇÃO & IA</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MenuItem
          icon="sparkles-outline"
          label="Conciliação Nubank & Gaps"
          onPress={() => onNavigate?.('conciliacao')}
          colors={colors}
        />
        <MenuItem
          icon="wifi-outline"
          label="Sync Wi-Fi (Desktop ↔ Celular)"
          onPress={() => onNavigate?.('sync')}
          colors={colors}
        />
      </View>

      {/* Viagens */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>ORGANIZAÇÃO</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MenuItem
          icon="airplane-outline"
          label="Gerenciar Viagens"
          onPress={() => onNavigate?.('viagens')}
          colors={colors}
        />
        <MenuItem
          icon="add-circle-outline"
          label="Nova viagem"
          onPress={onCreateTrip || (() => onNavigate?.('viagens'))}
          colors={colors}
        />
        {upcomingTrip && (
          <MenuItem
            icon="calendar-outline"
            label={activeTrip ? 'Viagem em andamento' : 'Próxima viagem'}
            value={upcomingTrip.name}
            onPress={() => onNavigate?.('viagens')}
            colors={colors}
          />
        )}
        {activeTrip && onAddTripExpense && (
          <MenuItem
            icon="receipt-outline"
            label="Registrar gasto da viagem"
            onPress={() => onAddTripExpense(activeTrip)}
            colors={colors}
          />
        )}
      </View>

      {/* Settings */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>CONFIGURAÇÕES</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MenuItem 
          icon="contrast-outline"
          label="Aparência" 
          value={themeModeLabel} 
          onPress={() => setThemeModalVisible(true)}
          colors={colors} 
        />
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem 
            icon="color-palette-outline" 
            label="Cor principal" 
            value={currentColorLabel} 
            onPress={() => setColorModalVisible(true)}
            colors={colors} 
          />
        </View>
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem icon="language-outline" label="Idioma" value="Português (BR)" colors={colors} />
        </View>
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem icon="cash-outline" label="Moeda" value="BRL (R$)" colors={colors} />
        </View>
      </View>

      {/* Dados e Backup (NOVA SESSÃO) */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>BACKUP E EXPORTAÇÃO</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MenuItem
          icon="download-outline"
          label="Criar Backup de Segurança"
          onPress={handleCreateBackup}
          colors={colors}
        />
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem
            icon="push-outline"
            label="Restaurar Backup"
            onPress={handleRestoreBackup}
            colors={colors}
          />
        </View>
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem
            icon="document-text-outline"
            label="Exportar para Excel (CSV)"
            onPress={handleExportCSV}
            colors={colors}
          />
        </View>
      </View>

      {/* About */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>SOBRE</Text>
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MenuItem icon="information-circle-outline" label="Versão" value={APP_VERSION} colors={colors} />
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <MenuItem
            icon="star-outline"
            label="Avaliar o app"
            onPress={() => Alert.alert('Obrigado!', 'Sua avaliação é muito importante para nós 🧡')}
            colors={colors}
          />
        </View>
      </View>

      {/* Danger zone */}
      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 8 }]}>
        <MenuItem
          icon="trash-outline"
          label="Limpar todos os dados"
          onPress={() => setShowClearAllConfirm(true)}
          danger
          colors={colors}
        />
      </View>

      <Text style={[styles.footer, { color: colors.mutedForeground }]}>
        Horizonte · Gestão Financeira Pessoal
      </Text>
      <View style={{ height: 20 }} />

      <ConfirmDeleteModal
        visible={showClearAllConfirm}
        title="Limpar todos os dados?"
        description="Isso irá excluir todos os seus dados permanentemente e esta ação não pode ser desfeita. Faça um backup antes de continuar."
        confirmText="Excluir tudo"
        onClose={() => setShowClearAllConfirm(false)}
        onConfirm={clearAllData}
      />

      <ConfirmDeleteModal
        visible={!!pendingRestore}
        title="Restaurar backup?"
        description={`Isso irá substituir todos os dados atuais e restaurar o backup com ${pendingRestore?.txCount ?? 0} lançamentos. Tem certeza?`}
        confirmText="Restaurar"
        onClose={() => setPendingRestore(null)}
        onConfirm={async () => {
          if (!pendingRestore) return;
          await restoreFromBackup(pendingRestore.raw);
          Alert.alert('Sucesso!', 'Backup restaurado. Seus dados já foram recarregados.');
        }}
      />

      {/* Modais de Tema e Cor */}
      <Modal visible={themeModalVisible} transparent animationType="fade" onRequestClose={() => setThemeModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Tema Escuro</Text>
            {[
              { id: 'system', label: 'Automático (Sistema)' },
              { id: 'light', label: 'Desativado (Claro)' },
              { id: 'dark', label: 'Ativado (Escuro)' }
            ].map(option => (
              <TouchableOpacity
                key={option.id}
                style={[styles.modalOption, themeMode === option.id && { backgroundColor: colors.primarySoft }]}
                onPress={() => { setThemeMode(option.id as any); setThemeModalVisible(false) }}
              >
                <Text style={{ color: themeMode === option.id ? colors.primaryText : colors.foreground, fontSize: 16, fontWeight: themeMode === option.id ? '600' : '400' }}>
                  {option.label}
                </Text>
                {themeMode === option.id && <Ionicons name="checkmark" size={20} color={colors.primaryText} />}
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setThemeModalVisible(false)}>
              <Text style={{ color: colors.primaryText, fontWeight: '600', fontSize: 15 }}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={colorModalVisible} transparent animationType="fade" onRequestClose={() => setColorModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Cor Principal</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, justifyContent: 'center', marginVertical: 16 }}>
              {PRIMARY_COLORS.map(colorOption => (
                <TouchableOpacity
                  key={colorOption.value}
                  style={[
                    styles.colorCircle,
                    { backgroundColor: colorOption.value },
                    primaryColor === colorOption.value && { borderWidth: 3, borderColor: colors.foreground }
                  ]}
                  onPress={() => { setPrimaryColor(colorOption.value); setColorModalVisible(false) }}
                >
                  {primaryColor === colorOption.value && <Ionicons name="checkmark" size={20} color="#FFF" />}
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setColorModalVisible(false)}>
              <Text style={{ color: colors.primaryText, fontWeight: '600', fontSize: 15 }}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 88, gap: 12 },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  shortcut: { flexGrow: 1, flexBasis: '45%', padding: 16, borderRadius: 18, borderWidth: 1, gap: 8 },
  shortcutTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  shortcutSubtitle: { fontSize: 12, lineHeight: 18 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, borderWidth: 1, padding: 18, marginVertical: 4 },
  avatar: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFF', fontSize: 22, fontWeight: '700' },
  profileName: { fontSize: 17, fontWeight: '700' },
  profileSub: { fontSize: 13, marginTop: 2 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  statCard: { flex: 1, alignItems: 'center', borderRadius: 16, borderWidth: 1, paddingVertical: 14, gap: 2 },
  statValue: { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 11 },
  sectionTitle: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8, marginTop: 8, marginLeft: 4 },
  section: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  menuItem: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, minHeight: 64 },
  menuIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { flex: 1, fontSize: 15, fontWeight: '400' },
  menuValue: { fontSize: 13, flexShrink: 1, textAlign: 'right', maxWidth: '42%' },
  footer: { textAlign: 'center', fontSize: 12, marginTop: 8 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalContent: { width: '100%', borderRadius: 20, borderWidth: 1, padding: 24 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 16, textAlign: 'center' },
  modalOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, marginBottom: 8 },
  modalCloseBtn: { alignItems: 'center', paddingTop: 16, marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.1)' },
  colorCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }
})
