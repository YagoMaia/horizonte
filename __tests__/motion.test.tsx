import React from 'react'
import { Text } from 'react-native'
import { fireEvent, render } from '@testing-library/react-native'
import * as Haptics from 'expo-haptics'
import { useReducedMotion } from 'react-native-reanimated'
import {
  AnimatedPressable,
  AnimatedProgressBar,
  FadeSlideView,
  clampProgress,
} from '@/components/ui/Motion'
import {
  hapticLight,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '@/lib/haptics'

describe('Motion primitives and haptics', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(useReducedMotion as jest.Mock).mockReturnValue(false)
  })

  it('clamps progress values safely between 0 and 100', () => {
    expect(clampProgress(-15)).toBe(0)
    expect(clampProgress(42.5)).toBe(42.5)
    expect(clampProgress(180)).toBe(100)
    expect(clampProgress(Number.NaN)).toBe(0)
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('renders AnimatedProgressBar with accessible progress value', () => {
    const { getByTestId, rerender } = render(
      <AnimatedProgressBar
        testID="goal-progress"
        progress={65}
        color="#28734F"
        trackColor="#E5DED5"
      />,
    )

    const bar = getByTestId('goal-progress')
    expect(bar.props.accessibilityRole).toBe('progressbar')
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 65 })

    ;(useReducedMotion as jest.Mock).mockReturnValue(true)
    rerender(
      <AnimatedProgressBar
        testID="goal-progress"
        progress={120}
        color="#28734F"
        trackColor="#E5DED5"
      />,
    )
    expect(getByTestId('goal-progress').props.accessibilityValue).toEqual({
      min: 0,
      max: 100,
      now: 100,
    })
  })

  it('triggers press handler and configured haptic on AnimatedPressable', () => {
    const onPress = jest.fn()
    const { getByRole } = render(
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel="Salvar meta"
        haptic="light"
        onPress={onPress}
      >
        <Text>Salvar</Text>
      </AnimatedPressable>,
    )

    const btn = getByRole('button', { name: 'Salvar meta' })
    fireEvent(btn, 'pressIn')
    fireEvent(btn, 'pressOut')
    fireEvent.press(btn)

    expect(onPress).toHaveBeenCalledTimes(1)
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light)
  })

  it('suppresses press and haptics when AnimatedPressable is disabled', () => {
    const onPress = jest.fn()
    const { getByRole } = render(
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel="Excluir"
        haptic="warning"
        disabled
        onPress={onPress}
      >
        <Text>Excluir</Text>
      </AnimatedPressable>,
    )

    fireEvent.press(getByRole('button', { name: 'Excluir' }))
    expect(onPress).not.toHaveBeenCalled()
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
  })

  it('renders FadeSlideView content with and without reduced motion', () => {
    const { getByText, rerender } = render(
      <FadeSlideView transitionKey="saldos">
        <Text>Conteúdo inicial</Text>
      </FadeSlideView>,
    )
    expect(getByText('Conteúdo inicial')).toBeTruthy()

    ;(useReducedMotion as jest.Mock).mockReturnValue(true)
    rerender(
      <FadeSlideView transitionKey="metas">
        <Text>Conteúdo atualizado</Text>
      </FadeSlideView>,
    )
    expect(getByText('Conteúdo atualizado')).toBeTruthy()
  })

  it('dispatches semantic haptics helpers', () => {
    hapticSelection()
    hapticLight()
    hapticSuccess()
    hapticWarning()

    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1)
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light)
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    )
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    )
  })
})
