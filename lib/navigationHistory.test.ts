import fc from 'fast-check'
import { TabType } from '@/constants/types'
import {
  ROOT_TAB,
  canGoBack,
  createNavigationHistory,
  currentTab,
  popTab,
  pushTab,
  resolveBackAction,
} from '@/lib/navigationHistory'

const ALL_TABS: TabType[] = [
  'saldos', 'horizonte', 'contas', 'menu', 'cartao', 'metas', 'relatorios', 'orcamento', 'viagens',
]
const tabArb = fc.constantFrom(...ALL_TABS)

describe('navigationHistory', () => {
  it('começa na aba raiz e sem histórico para desfazer', () => {
    const history = createNavigationHistory()
    expect(currentTab(history)).toBe(ROOT_TAB)
    expect(canGoBack(history)).toBe(false)
  })

  it('empilha as abas para que o voltar ande na ordem inversa', () => {
    let history = createNavigationHistory()
    history = pushTab(history, 'menu')
    history = pushTab(history, 'viagens')
    expect(currentTab(history)).toBe('viagens')

    history = popTab(history)
    expect(currentTab(history)).toBe('menu')
    history = popTab(history)
    expect(currentTab(history)).toBe(ROOT_TAB)
    expect(canGoBack(history)).toBe(false)
  })

  it('ignora a escolha da aba que já está em tela', () => {
    const history = pushTab(pushTab(createNavigationHistory(), 'metas'), 'metas')
    expect(history).toEqual(['saldos', 'metas'])
  })

  it('colapsa o histórico quando o usuário vai para o Início', () => {
    let history = pushTab(pushTab(createNavigationHistory(), 'menu'), 'orcamento')
    history = pushTab(history, ROOT_TAB)
    expect(history).toEqual([ROOT_TAB])
    expect(canGoBack(history)).toBe(false)
  })

  it('remove a repetição de uma aba já visitada em vez de criar loop', () => {
    let history = pushTab(pushTab(createNavigationHistory(), 'menu'), 'viagens')
    history = pushTab(history, 'menu')
    expect(history).toEqual(['saldos', 'viagens', 'menu'])
  })

  it('não desempilha a raiz', () => {
    const history = createNavigationHistory()
    expect(popTab(history)).toEqual(history)
  })

  it('resolve o voltar na ordem detalhe, aba anterior e depois confirmação de saída', () => {
    const comDetalhe = pushTab(createNavigationHistory(), 'metas')
    expect(resolveBackAction(comDetalhe, { hasDetailOpen: true, exitConfirmed: false })).toEqual({ type: 'close-detail' })
    expect(resolveBackAction(comDetalhe, { hasDetailOpen: false, exitConfirmed: false })).toEqual({ type: 'go-back-tab' })

    const raiz = createNavigationHistory()
    expect(resolveBackAction(raiz, { hasDetailOpen: false, exitConfirmed: false })).toEqual({ type: 'confirm-exit' })
    expect(resolveBackAction(raiz, { hasDetailOpen: false, exitConfirmed: true })).toEqual({ type: 'exit' })
  })
})

describe('navigationHistory (propriedades)', () => {
  it('a pilha nunca fica vazia e o topo é sempre a última aba escolhida', () => {
    fc.assert(
      fc.property(fc.array(tabArb), (tabs) => {
        const history = tabs.reduce((acc, tab) => pushTab(acc, tab), createNavigationHistory())
        return history.length > 0 && currentTab(history) === (tabs.at(-1) ?? ROOT_TAB)
      }),
    )
  })

  it('pressionar voltar o suficiente vezes sempre devolve o usuário à raiz', () => {
    fc.assert(
      fc.property(fc.array(tabArb), (tabs) => {
        const history = tabs.reduce((acc, tab) => pushTab(acc, tab), createNavigationHistory())
        let atual = history
        while (canGoBack(atual)) atual = popTab(atual)
        return atual.length === 1 && atual[0] === ROOT_TAB
      }),
    )
  })

  it('cada voltar encurta a pilha em exatamente uma aba', () => {
    fc.assert(
      fc.property(fc.array(tabArb), (tabs) => {
        const history = tabs.reduce((acc, tab) => pushTab(acc, tab), createNavigationHistory())
        if (!canGoBack(history)) return popTab(history) === history
        return popTab(history).length === history.length - 1
      }),
    )
  })
})
