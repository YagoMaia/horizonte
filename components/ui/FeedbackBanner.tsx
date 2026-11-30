import React, { useEffect } from 'react'
import { Text, StyleSheet } from 'react-native'
import Animated, { FadeInUp, FadeOutUp, useReducedMotion } from 'react-native-reanimated'
import { Ionicons } from '@expo/vector-icons'
import { useTheme } from '@/hooks/useTheme'
import { hapticSuccess } from '@/lib/haptics'
import { MOTION_DURATION } from './Motion'

export function FeedbackBanner({ message, tone = 'success' }: { message: string; tone?: 'success' | 'error' | 'info' }) {
  const { colors } = useTheme()
  const reducedMotion = useReducedMotion()
  const color = tone === 'error' ? colors.destructive : tone === 'success' ? colors.success : colors.primaryText
  const background = tone === 'error' ? colors.dangerLight : tone === 'success' ? colors.successLight : colors.primarySoft

  useEffect(() => {
    if (tone === 'success' && message) {
      hapticSuccess()
    }
  }, [tone, message])

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInUp.duration(MOTION_DURATION.fast)}
      exiting={reducedMotion ? undefined : FadeOutUp.duration(MOTION_DURATION.fast)}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: background }]}
    >
      <Ionicons name={tone === 'error' ? 'alert-circle-outline' : tone === 'success' ? 'checkmark-circle-outline' : 'information-circle-outline'}
        size={21} color={color} accessible={false} />
      <Text style={[styles.text, { color }]}>{message}</Text>
    </Animated.View>
  )
}
const styles = StyleSheet.create({
  banner: { padding: 14, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, fontSize: 14, lineHeight: 21 },
})
