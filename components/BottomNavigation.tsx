import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TabType } from '@/constants/types'
import { Layout } from '@/constants/theme'
import { useTheme } from '@/hooks/useTheme'
import { AnimatedPressable } from './ui/Motion'

interface BottomNavigationProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
  onAddClick: () => void
}
type NavigationTab = {
  id: TabType
  label: string
  icon: keyof typeof Ionicons.glyphMap
  activeIcon: keyof typeof Ionicons.glyphMap
}
const LEFT_TABS: NavigationTab[] = [
  { id: 'saldos', label: 'Início', icon: 'wallet-outline', activeIcon: 'wallet' },
  { id: 'horizonte', label: 'Horizonte', icon: 'sunny-outline', activeIcon: 'sunny' },
]
const RIGHT_TABS: NavigationTab[] = [
  { id: 'metas', label: 'Metas', icon: 'flag-outline', activeIcon: 'flag' },
  { id: 'menu', label: 'Menu', icon: 'grid-outline', activeIcon: 'grid' },
]
export const BottomNavigation = React.memo(function BottomNavigation({ activeTab, onTabChange, onAddClick }: BottomNavigationProps) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const renderTab = (tab: NavigationTab) => {
    const selected = activeTab === tab.id
    return (
      <AnimatedPressable key={tab.id} containerStyle={styles.tabSlot} style={styles.tab}
        onPress={() => onTabChange(tab.id)} scaleTo={0.95} haptic="selection"
        accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected }}>
        <View style={[styles.tabIcon, { backgroundColor: selected ? colors.primarySoft : 'transparent' }]}>
          <Ionicons name={selected ? tab.activeIcon : tab.icon} size={22} color={selected ? colors.primaryText : colors.mutedForeground} />
        </View>
        <Text style={[styles.tabLabel, { color: selected ? colors.primaryText : colors.mutedForeground,
          fontWeight: selected ? '700' : '500' }]}>{tab.label}</Text>
      </AnimatedPressable>
    )
  }
  return (
    <View style={[styles.safeArea, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={[styles.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {LEFT_TABS.map(renderTab)}
        <AnimatedPressable containerStyle={styles.tabSlot} style={styles.addTab} onPress={onAddClick}
          scaleTo={0.93} haptic="light" accessibilityRole="button" accessibilityLabel="Novo lançamento">
          <View style={[styles.addButton, { backgroundColor: colors.primary }]}>
            <Ionicons name="add" size={27} color={colors.primaryForeground} />
          </View>
          <Text style={[styles.tabLabel, { color: colors.foreground }]}>Novo</Text>
        </AnimatedPressable>
        {RIGHT_TABS.map(renderTab)}
      </View>
    </View>
  )
})
const styles = StyleSheet.create({
  safeArea: { paddingHorizontal: 12, paddingTop: 8 },
  container: { width: '100%', maxWidth: Layout.maxWidth, alignSelf: 'center', flexDirection: 'row',
    alignItems: 'center', padding: 6, borderRadius: 26, borderWidth: 1 },
  tabSlot: { flex: 1 },
  tab: { minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabIcon: { width: 48, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 11, textAlign: 'center' },
  addTab: { alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 60 },
  addButton: { width: 44, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
})
