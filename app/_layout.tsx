import React, { useEffect, useState } from 'react'
import { emitAppEvent, subscribeAppEvent } from '@/lib/appEvents'
import { getDesktopBridge } from '@/lib/storage'
// app/_layout.tsx
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { StoreProvider } from '@/context/StoreContext'
import { ThemeProvider, useThemeContext } from '@/context/ThemeContext'

function AppContent() {
  const { isDark } = useThemeContext()
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
      </Stack>
    </>
  )
}

export default function RootLayout() {
  const [generation, setGeneration] = useState(0)
  useEffect(() => subscribeAppEvent('restored', () => setGeneration(v => v + 1)), [])
  useEffect(() => {
    const bridge = getDesktopBridge()
    if (!bridge) return
    const unsubDb = bridge.onDbChanged(() => emitAppEvent('restored'))
    const unsubReview = bridge.onReviewChanged(() => emitAppEvent('reviewQueue'))
    return () => {
      unsubDb()
      unsubReview()
    }
  }, [])
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider key={generation}>
          <StoreProvider>
            <AppContent />
          </StoreProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
