import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { TabType } from '@/constants/types';
import {
  EXIT_CONFIRM_WINDOW_MS,
  NavigationHistory,
  createNavigationHistory,
  currentTab,
  popTab,
  pushTab,
  resolveBackAction,
} from '@/lib/navigationHistory';

interface UseBackNavigationOptions {
  /** true quando há uma tela de detalhe (meta/viagem) aberta sobre a aba. */
  hasDetailOpen: boolean;
  /** Desempilha a tela de detalhe aberta. */
  onCloseDetail: () => void;
}

/**
 * Navegação das abas em pilha + tratamento do botão voltar do Android.
 *
 * Sem isso o app tem uma única rota no expo-router e qualquer pressão no voltar
 * encerraria o aplicativo em vez de voltar para a tela anterior.
 */
export function useBackNavigation({ hasDetailOpen, onCloseDetail }: UseBackNavigationOptions) {
  const [history, setHistory] = useState<NavigationHistory>(createNavigationHistory);
  const [exitHintVisible, setExitHintVisible] = useState(false);
  const exitHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideExitHint = useCallback(() => {
    if (exitHintTimer.current) { clearTimeout(exitHintTimer.current); exitHintTimer.current = null; }
    setExitHintVisible(false);
  }, []);

  const navigate = useCallback((tab: TabType) => {
    setHistory((previous) => pushTab(previous, tab));
    hideExitHint();
  }, [hideExitHint]);

  useEffect(() => {
    const handleBackPress = () => {
      const action = resolveBackAction(history, { hasDetailOpen, exitConfirmed: exitHintVisible });
      switch (action.type) {
        case 'close-detail':
          onCloseDetail();
          return true;
        case 'go-back-tab':
          setHistory(popTab(history));
          hideExitHint();
          return true;
        case 'confirm-exit':
          setExitHintVisible(true);
          if (exitHintTimer.current) clearTimeout(exitHintTimer.current);
          exitHintTimer.current = setTimeout(() => setExitHintVisible(false), EXIT_CONFIRM_WINDOW_MS);
          return true;
        case 'exit':
          return false;
      }
    };
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    return () => subscription.remove();
  }, [history, hasDetailOpen, exitHintVisible, hideExitHint, onCloseDetail]);

  useEffect(() => () => { if (exitHintTimer.current) clearTimeout(exitHintTimer.current); }, []);

  return { activeTab: currentTab(history), navigate, exitHintVisible };
}
