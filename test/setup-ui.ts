// Native integrations are replaced; React Native rendering and application UI stay real.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('@expo/vector-icons', () => {
  const React = require('react')
  const { Text } = require('react-native')
  return { Ionicons: (props: any) => React.createElement(Text, { accessible: false, testID: 'icon-' + props.name }) }
})
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { SafeAreaView: View, SafeAreaProvider: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }
})
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native')
  return { GestureHandlerRootView: View, Swipeable: View }
})
jest.mock('expo-file-system', () => ({}))
jest.mock('expo-sharing', () => ({}))
jest.mock('expo-document-picker', () => ({}))
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  SchedulableTriggerInputTypes: { DATE: 'date' }, AndroidImportance: { DEFAULT: 3, MAX: 5 },
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  setNotificationChannelAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async () => 'notification-id'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
}))
jest.mock('expo-device', () => ({ isDevice: false }))
jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  selectionAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
}))
jest.mock('react-native-reanimated', () => {
  const React = require('react')
  const { View, Text } = require('react-native')
  const createEntering = () => ({
    duration: () => createEntering(),
    easing: () => createEntering(),
    springify: () => createEntering(),
    delay: () => createEntering(),
  })
  const AnimatedView = React.forwardRef((props: any, ref: any) =>
    React.createElement(View, { ...props, ref })
  )
  const AnimatedText = React.forwardRef((props: any, ref: any) =>
    React.createElement(Text, { ...props, ref })
  )
  const Easing = {
    linear: (t: number) => t,
    ease: (t: number) => t,
    cubic: (t: number) => t,
    out: (fn: (t: number) => number) => fn,
    in: (fn: (t: number) => number) => fn,
    inOut: (fn: (t: number) => number) => fn,
  }
  return {
    __esModule: true,
    default: {
      View: AnimatedView,
      Text: AnimatedText,
      createAnimatedComponent: (Comp: any) => Comp,
    },
    useSharedValue: (initial: any) => {
      const ref = React.useRef({ value: initial })
      return ref.current
    },
    useAnimatedStyle: (updater: () => any) => updater(),
    withTiming: (toValue: any) => toValue,
    withSpring: (toValue: any) => toValue,
    useReducedMotion: jest.fn(() => false),
    Easing,
    FadeIn: createEntering(),
    FadeOut: createEntering(),
    FadeInUp: createEntering(),
    FadeOutUp: createEntering(),
    FadeInDown: createEntering(),
    FadeOutDown: createEntering(),
  }
})
