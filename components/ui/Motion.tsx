import React, { useEffect, useRef } from 'react'
import {
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { HapticKind, triggerHaptic } from '@/lib/haptics'

export const MOTION_DURATION = {
  fast: 150,
  normal: 220,
  progress: 420,
} as const

export const MOTION_SPRING = {
  damping: 18,
  stiffness: 280,
  mass: 0.8,
} as const

export interface AnimatedPressableProps extends Omit<PressableProps, 'style' | 'children'> {
  children: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode)
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>)
  containerStyle?: StyleProp<ViewStyle>
  scaleTo?: number
  haptic?: HapticKind
}

export function AnimatedPressable({
  children,
  style,
  containerStyle,
  scaleTo = 0.97,
  haptic = 'none',
  disabled,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: AnimatedPressableProps) {
  const reducedMotion = useReducedMotion()
  const scale = useSharedValue(1)

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }))

  const handlePressIn: PressableProps['onPressIn'] = (event) => {
    if (!disabled && !reducedMotion) {
      scale.value = withTiming(scaleTo, {
        duration: 90,
        easing: Easing.out(Easing.cubic),
      })
    }
    onPressIn?.(event)
  }

  const handlePressOut: PressableProps['onPressOut'] = (event) => {
    if (!reducedMotion) {
      scale.value = withSpring(1, MOTION_SPRING)
    } else {
      scale.value = 1
    }
    onPressOut?.(event)
  }

  const handlePress: PressableProps['onPress'] = (event) => {
    if (!disabled && haptic !== 'none') {
      triggerHaptic(haptic)
    }
    onPress?.(event)
  }

  return (
    <Pressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={containerStyle}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            typeof style === 'function' ? style({ pressed }) : style,
            animatedStyle,
          ]}
        >
          {typeof children === 'function' ? children({ pressed }) : children}
        </Animated.View>
      )}
    </Pressable>
  )
}

export interface AnimatedProgressBarProps {
  progress: number
  color: string
  trackColor: string
  height?: number
  borderRadius?: number
  style?: StyleProp<ViewStyle>
  testID?: string
}

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, value))
}

export function AnimatedProgressBar({
  progress,
  color,
  trackColor,
  height = 8,
  borderRadius,
  style,
  testID,
}: AnimatedProgressBarProps) {
  const reducedMotion = useReducedMotion()
  const clamped = clampProgress(progress) / 100
  const radius = borderRadius ?? height / 2
  const ratio = useSharedValue(reducedMotion ? clamped : 0)

  useEffect(() => {
    if (reducedMotion) {
      ratio.value = clamped
      return
    }
    ratio.value = withTiming(clamped, {
      duration: MOTION_DURATION.progress,
      easing: Easing.out(Easing.cubic),
    })
  }, [clamped, reducedMotion, ratio])

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: ratio.value }],
  }))

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[
        styles.progressTrack,
        { backgroundColor: trackColor, height, borderRadius: radius },
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.progressFill,
          { backgroundColor: color, borderRadius: radius, transformOrigin: 'left' },
          fillStyle,
        ]}
      />
    </View>
  )
}

export interface FadeSlideViewProps {
  children: React.ReactNode
  transitionKey?: string
  offsetY?: number
  duration?: number
  style?: StyleProp<ViewStyle>
}

export function FadeSlideView({
  children,
  transitionKey,
  offsetY = 8,
  duration = MOTION_DURATION.fast,
  style,
}: FadeSlideViewProps) {
  const reducedMotion = useReducedMotion()
  const opacity = useSharedValue(1)
  const translateY = useSharedValue(0)
  const previousKeyRef = useRef(transitionKey)

  useEffect(() => {
    if (previousKeyRef.current === transitionKey) {
      return
    }
    previousKeyRef.current = transitionKey

    if (reducedMotion) {
      opacity.value = 1
      translateY.value = 0
      return
    }
    opacity.value = 0
    translateY.value = offsetY
    opacity.value = withTiming(1, {
      duration,
      easing: Easing.out(Easing.cubic),
    })
    translateY.value = withTiming(0, {
      duration,
      easing: Easing.out(Easing.cubic),
    })
  }, [transitionKey, offsetY, duration, reducedMotion, opacity, translateY])

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }))

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
}

const styles = StyleSheet.create({
  progressTrack: {
    width: '100%',
    overflow: 'hidden',
  },
  progressFill: {
    width: '100%',
    height: '100%',
  },
})
