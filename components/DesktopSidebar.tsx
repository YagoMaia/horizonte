import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TabType } from '@/constants/types';
import { Layout } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { getDesktopBridge } from '@/lib/storage';
import { AnimatedPressable } from './ui/Motion';

interface DesktopSidebarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  onAddClick: () => void;
  pendingBatchCount: number;
  inboxPendingCount: number;
}

type NavEntry = {
  id: TabType;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  badge?: number;
};

export const DesktopSidebar = React.memo(function DesktopSidebar({
  activeTab,
  onTabChange,
  onAddClick,
  pendingBatchCount,
  inboxPendingCount,
}: DesktopSidebarProps) {
  const { colors, isDark, setThemeMode } = useTheme();
  const bridge = getDesktopBridge();

  const mainNav: NavEntry[] = [
    { id: 'saldos', label: 'Início / Extrato', icon: 'wallet-outline', activeIcon: 'wallet' },
    { id: 'horizonte', label: 'Horizonte', icon: 'sunny-outline', activeIcon: 'sunny' },
    { id: 'cartao', label: 'Cartões', icon: 'card-outline', activeIcon: 'card' },
    { id: 'metas', label: 'Metas', icon: 'flag-outline', activeIcon: 'flag' },
    { id: 'orcamento', label: 'Orçamento', icon: 'pie-chart-outline', activeIcon: 'pie-chart' },
    { id: 'relatorios', label: 'Relatórios', icon: 'bar-chart-outline', activeIcon: 'bar-chart' },
    { id: 'viagens', label: 'Viagens', icon: 'airplane-outline', activeIcon: 'airplane' },
  ];

  const toolsNav: NavEntry[] = [
    {
      id: 'conciliacao',
      label: 'Conciliação & IA',
      icon: 'sparkles-outline',
      activeIcon: 'sparkles',
      badge: pendingBatchCount + inboxPendingCount,
    },
    { id: 'sync', label: 'Sync Wi-Fi', icon: 'wifi-outline', activeIcon: 'wifi' },
    { id: 'contas', label: 'Contas', icon: 'business-outline', activeIcon: 'business' },
    { id: 'menu', label: 'Backup & Ajustes', icon: 'settings-outline', activeIcon: 'settings' },
  ];

  const renderItem = (item: NavEntry) => {
    const selected = activeTab === item.id;
    return (
      <AnimatedPressable
        key={item.id}
        accessibilityRole="tab"
        accessibilityLabel={item.label}
        accessibilityState={{ selected }}
        scaleTo={0.98}
        style={[
          styles.navItem,
          {
            backgroundColor: selected ? colors.hero : 'transparent',
            borderColor: selected ? colors.heroBorder : 'transparent',
          },
        ]}
        onPress={() => onTabChange(item.id)}
      >
        <View
          style={[
            styles.activeIndicator,
            { backgroundColor: selected ? colors.primary : 'transparent' },
          ]}
        />
        <Ionicons
          name={selected ? item.activeIcon : item.icon}
          size={18}
          color={selected ? colors.primaryText : colors.mutedForeground}
        />
        <Text
          numberOfLines={1}
          style={[
            styles.navLabel,
            {
              color: selected ? colors.primaryText : colors.foreground,
              fontWeight: selected ? '700' : '500',
            },
          ]}
        >
          {item.label}
        </Text>
        {item.badge !== undefined && item.badge > 0 && (
          <View style={[styles.badge, { backgroundColor: colors.primary }]}>
            <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>{item.badge}</Text>
          </View>
        )}
      </AnimatedPressable>
    );
  };

  return (
    <View
      style={[
        styles.sidebar,
        { backgroundColor: colors.secondary, borderRightColor: colors.border },
      ]}
    >
      {/* Brand Header */}
      <View style={styles.brandRow}>
        <View style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Ionicons name="sunny" size={20} color={colors.primaryForeground} />
        </View>
        <View style={styles.brandText}>
          <Text style={[styles.logoName, { color: colors.foreground }]}>horizonte</Text>
          <Text style={[styles.tagline, { color: colors.mutedForeground }]}>
            {bridge ? 'Desktop · Banco local' : 'Modo Web'}
          </Text>
        </View>
      </View>

      {/* Primary Add CTA */}
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel="Novo lançamento"
        scaleTo={0.97}
        style={[styles.addBtn, { backgroundColor: colors.primary }]}
        onPress={onAddClick}
      >
        <Ionicons name="add" size={20} color={colors.primaryForeground} />
        <Text style={[styles.addBtnLabel, { color: colors.primaryForeground }]}>Novo lançamento</Text>
      </AnimatedPressable>

      {/* Navigation Sections */}
      <ScrollView style={styles.navScroll} contentContainerStyle={styles.navContent}>
        <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>FINANÇAS</Text>
        {mainNav.map(renderItem)}

        <Text style={[styles.sectionTitle, { color: colors.mutedForeground, marginTop: 14 }]}>
          FERRAMENTAS & IA
        </Text>
        {toolsNav.map(renderItem)}
      </ScrollView>

      {/* Footer Utilities */}
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        {bridge && (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="Abrir pasta inbox"
            scaleTo={0.97}
            style={[styles.footerBtn, { backgroundColor: colors.secondary }]}
            onPress={() => void bridge.openDataFolder('inbox')}
          >
            <Ionicons name="folder-open-outline" size={16} color={colors.foreground} />
            <Text style={[styles.footerBtnText, { color: colors.foreground }]}>Pasta inbox Nubank</Text>
          </AnimatedPressable>
        )}

        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
          scaleTo={0.97}
          style={[styles.footerBtn, { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1 }]}
          onPress={() => setThemeMode(isDark ? 'light' : 'dark')}
        >
          <Ionicons name="contrast-outline" size={16} color={colors.mutedForeground} />
          <Text style={[styles.footerBtnText, { color: colors.foreground }]}>
            {isDark ? 'Tema Claro' : 'Tema Escuro'}
          </Text>
        </AnimatedPressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  sidebar: {
    width: 248,
    borderRightWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 18,
    gap: 14,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 4,
  },
  logo: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    flex: 1,
  },
  logoName: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 11,
    marginTop: 1,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: Layout.controlRadius,
    paddingHorizontal: 12,
  },
  addBtnLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  navScroll: {
    flex: 1,
  },
  navContent: {
    gap: 4,
    paddingBottom: 12,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    paddingHorizontal: 10,
    marginBottom: 4,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 42,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  activeIndicator: {
    width: 3,
    height: 18,
    borderRadius: 2,
  },
  navLabel: {
    flex: 1,
    fontSize: 14,
  },
  badge: {
    minWidth: 22,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  footer: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 38,
    borderRadius: 12,
    paddingHorizontal: 10,
  },
  footerBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
