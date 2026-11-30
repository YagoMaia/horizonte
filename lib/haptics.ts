import { Platform } from 'react-native'
import * as Haptics from 'expo-haptics'

export type HapticKind = 'selection' | 'light' | 'success' | 'warning' | 'none'

function runHaptic(task: () => Promise<void>) {
  if (Platform.OS === 'web') return
  try {
    void task().catch(() => {})
  } catch {
    // Dispositivo ou ambiente sem suporte a haptics
  }
}

export function hapticSelection() {
  runHaptic(() => Haptics.selectionAsync())
}

export function hapticLight() {
  runHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
}

export function hapticSuccess() {
  runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
}

export function hapticWarning() {
  runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))
}

export function triggerHaptic(kind: HapticKind) {
  switch (kind) {
    case 'selection':
      hapticSelection()
      break
    case 'light':
      hapticLight()
      break
    case 'success':
      hapticSuccess()
      break
    case 'warning':
      hapticWarning()
      break
    case 'none':
    default:
      break
  }
}
