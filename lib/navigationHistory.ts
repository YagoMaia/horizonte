import { TabType } from '@/constants/types'

/**
 * Pilha linear das telas de primeiro nível do app (as abas).
 * O fundo é sempre `ROOT_TAB` e o topo é a aba exibida no momento.
 */
export type NavigationHistory = readonly TabType[]

/** Aba raiz: chegar nela pelo botão voltar é o que permite encerrar o app. */
export const ROOT_TAB: TabType = 'saldos'

/** Janela (ms) para confirmar a saída com uma segunda pressão do botão voltar. */
export const EXIT_CONFIRM_WINDOW_MS = 2000

export function createNavigationHistory(): NavigationHistory {
  return [ROOT_TAB]
}

export function currentTab(history: NavigationHistory): TabType {
  return history[history.length - 1] ?? ROOT_TAB
}

export function canGoBack(history: NavigationHistory): boolean {
  return history.length > 1
}

/**
 * Empilha a aba escolhida.
 *
 * Regras para o histórico continuar curto e sem loops:
 * - escolher a aba já exibida não altera a pilha;
 * - voltar para a raiz colapsa o histórico (ninguém "volta" para telas antigas
 *   depois de ir para o Início);
 * - escolher uma aba que já estava empilhada a move para o topo.
 */
export function pushTab(history: NavigationHistory, tab: TabType): NavigationHistory {
  if (tab === currentTab(history)) return history
  if (tab === ROOT_TAB) return createNavigationHistory()
  const base = history.length ? history : createNavigationHistory()
  return [...base.filter((entry) => entry !== tab), tab]
}

/** Remove a aba do topo. Na raiz a pilha permanece intacta. */
export function popTab(history: NavigationHistory): NavigationHistory {
  return canGoBack(history) ? history.slice(0, -1) : history
}

export type BackAction =
  /** Fecha a tela de detalhe (meta ou viagem) aberta sobre a aba. */
  | { type: 'close-detail' }
  /** Volta para a aba anterior do histórico. */
  | { type: 'go-back-tab' }
  /** Ainda não sai: avisa que a próxima pressão encerra o app. */
  | { type: 'confirm-exit' }
  /** Segunda pressão seguida: deixa o sistema encerrar o app. */
  | { type: 'exit' }

export interface BackActionContext {
  /** true quando há uma tela de detalhe aberta sobre a aba atual. */
  hasDetailOpen: boolean
  /** true quando o aviso de sair já foi mostrado (segunda pressão). */
  exitConfirmed: boolean
}

/**
 * Decide o efeito da pressão no botão voltar do Android.
 *
 * Ordem: detalhe aberto > aba anterior do histórico > confirmação de saída.
 * Modais não entram aqui porque o `Modal` do React Native consome o voltar e
 * dispara o próprio `onRequestClose`.
 */
export function resolveBackAction(history: NavigationHistory, context: BackActionContext): BackAction {
  if (context.hasDetailOpen) return { type: 'close-detail' }
  if (canGoBack(history)) return { type: 'go-back-tab' }
  return context.exitConfirmed ? { type: 'exit' } : { type: 'confirm-exit' }
}
