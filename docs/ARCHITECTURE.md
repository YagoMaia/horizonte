# Arquitetura do Sistema — Horizonte (React Native / Expo)

Este documento descreve a arquitetura técnica, fluxo de dados, gerenciamento de estado e padrões de persistência adotados no **Horizonte**.

---

## 1. Visão Geral da Arquitetura

O Horizonte é um aplicativo de gestão financeira pessoal e projeção de fluxo de caixa desenvolvido em **React Native** com **Expo** (SDK 52), **TypeScript** e arquitetura **Offline-First**.

```mermaid
graph TD
    UI[Telas / Componentes React Native] --> Context[StoreContext / Context API]
    Context --> HookStore[useStore Hook]
    Context --> HookGoals[useSavingsGoals Hook]
    Context --> HookReports[useReportsData Hook]
    
    HookStore --> AsyncStore[(AsyncStorage Local)]
    HookGoals --> AsyncStore
    
    HookStore <-->|syncWithTransactions| HookGoals
    HookStore -->|Projeção & Simulação| HorizonteEngine[Motor de Projeção Horizonte]
```

### Princípios Chave:
- **Offline-First**: Nenhuma dependência de backend externo; toda a verdade reside no `AsyncStorage`.
- **Single Source of Truth (SSOT)**: Transações e contas gerenciadas centralizadamente via `useStore.ts` e expostas por `StoreContext.tsx`.
- **Sincronização Reativa (Write-Lock)**: Operações assíncronas concorrentes de gravação no `AsyncStorage` são serializadas via fila de promises (`withWriteLock`) para evitar condições de corrida (race conditions).

---

## 2. Estrutura de Diretórios

```
horizonte-rn/
├── app/                        # Expo Router (Rotas e Layouts)
│   ├── _layout.tsx             # Root Layout (Theme, GestureHandler, Safe Area, Context Providers)
│   └── index.tsx               # Controladora de navegação de abas e modais globais
├── components/                 # Componentes reutilizáveis e modais
│   ├── AddTransactionModal.tsx # Criação e edição de transações (com seletor de contas/metas)
│   ├── TransactionDetailModal.tsx # Visualização detalhada e ações em lançamentos
│   ├── BottomNavigation.tsx    # Barra de navegação inferior com atalhos dinâmicos
│   ├── ConfirmDeleteModal.tsx  # Diálogo de confirmação para ações destrutivas
│   ├── RecurrenceActionModal.tsx # Seleção de escopo para recorrências (Esta / Futuras / Todas)
│   ├── GoalFormModal.tsx       # Modal de criação/edição de metas financeiras
│   ├── GoalDepositModal.tsx    # Modal de aporte manual em meta
│   ├── GoalWithdrawModal.tsx   # Modal de resgate de meta
│   ├── GoalRecurrenceModal.tsx # Modal de agendamento de aporte mensal recorrente
│   ├── ui/                     # Primitivos reutilizáveis (AppButton, AppModal, FeedbackBanner, FormField, Motion, ScreenState, SurfaceCard)
│   └── screens/                # Telas principais da aplicação
│       ├── SaldosScreen.tsx    # Extrato, saldo consolidado, conciliação e exportação
│       ├── HorizonteScreen.tsx # Motor de projeção diária (30 dias) e controle de meta diária
│       ├── CartaoScreen.tsx    # Gestão de cartões, faturas, compras parceladas e antecipações
│       ├── GoalsScreen.tsx     # Visão geral de metas com ordenação por urgência
│       ├── GoalDetailScreen.tsx# Detalhes da meta, busca e histórico de depósitos/resgates
│       ├── OrcamentoScreen.tsx # Envelopes de orçamento por categoria
│       ├── ReportsScreen.tsx   # Relatórios analíticos e evolução patrimonial
│       ├── ContasScreen.tsx    # Gerenciamento de contas e ajuste auditável de saldos
│       ├── MenuScreen.tsx      # Configurações, temas e resumo financeiro
│       ├── ViagensScreen.tsx   # Planejamento de viagens (módulo em evolução)
│       └── TripDetailScreen.tsx# Detalhes e lançamentos associados à viagem
├── context/                    # Provedores de contexto React
│   ├── StoreContext.tsx        # Contexto global de contas, transações e estado financeiro
│   └── ThemeContext.tsx        # Contexto de tema dinâmico (Claro / Escuro / Sistema)
├── constants/                  # Tipagem TypeScript e definições do sistema
│   ├── types.ts                # Interfaces de domínio (Transaction, Account, SavingsGoal, etc.)
│   └── theme.ts                # Tokens de design e paletas de cores
├── hooks/                      # Hooks customizados para regras de negócio
│   ├── useStore.ts             # Estado de contas, transações, persistência e write-lock
│   ├── useSavingsGoals.ts      # Gestão de metas, depósitos, resgates e sincronização
│   ├── useReportsData.ts       # Agregações e métricas para relatórios
│   ├── useTheme.ts             # Consumo simplificado do tema ativo
│   ├── useTransactionSearch.ts # Mecanismo de busca e filtragem avançada
│   ├── useBackNavigation.ts    # Pilha de abas e comportamento do botão voltar
│   └── useTrips.ts             # Estado e operações do módulo de viagens
└── lib/                        # Utilitários e funções puras de domínio
    ├── utils.ts                # Formatação de moeda, datas e cálculos auxiliares
    ├── goalUtils.ts            # Cálculo de progresso, prazos e status de metas
    ├── goalValidation.ts       # Validações estritas de inputs para metas
    ├── exportUtils.ts          # Exportação de dados para CSV / JSON e compartilhamento
    ├── notifications.ts        # Utilitários para notificações locais (Expo Notifications)
    ├── navigationHistory.ts    # Pilha de abas e decisão do botão voltar (Android)
    ├── creditInstallments.ts   # Parcelamento no crédito, normalização de séries legadas e famílias
    ├── horizonProjection.ts    # Motor puro de projeção diária multi-mês
    ├── planning.ts             # Reserva mínima, análise de plano e simulação de cenários
    ├── backup.ts               # Exportação/restauração validada v2.0 (retrocompatível v1.0/1.1)
    ├── appEvents.ts            # Barramento leve de eventos internos (restored, planning)
    ├── haptics.ts              # Wrappers semânticos de feedback tátil (expo-haptics)
    └── searchUtils.ts          # Normalização e busca de termos
```

---

## 3. Persistência de Dados (Chaves do AsyncStorage)

O aplicativo armazena seu estado localmente utilizando chaves padronizadas com o prefixo `@horizonte:`:

| Chave | Tipo de Dado | Descrição |
|---|---|---|
| `@horizonte:accounts` | `Account[]` | Lista de contas bancárias, cartões de crédito e carteiras |
| `@horizonte:transactions` | `Transaction[]` | Registro mestre de todas as transações financeiras |
| `@horizonte:savings_goals` | `StorageData` | Metas, histórico de depósitos/resgates e recorrências de aportes |
| `@horizonte:active_accounts` | `string[]` (JSON) | IDs das contas selecionadas para projeção no Horizonte |
| `@horizonte:active_goals` | `string[]` (JSON) | IDs das metas incluídas no saldo disponível do Horizonte (ex: Reserva) |
| `@horizonte:view_mode` | `'list' \| 'grid'` | Modo de visualização do planejamento no Horizonte |
| `@horizonte:category_budgets`| `Record<string, number>` | Orçamento mensal alocado por categoria |
| `@horizonte:recurring_overrides` | `Record<string, RecurringExpenseCategory>` | Sobrescritas de categorização de despesas recorrentes |
| `@horizonte:theme_preference` | `'light' \| 'dark' \| 'system'` | Preferência de tema do usuário |

---

## 4. Gerenciamento de Concorrência (Write-Lock Pattern)

### Backup completo e restauração

`lib/backup.ts` exporta o formato `2.0`, incluindo contas, transações, metas e
recorrências de aportes, viagens, orçamentos, despesas recorrentes, divisão e
classificações do orçamento, seleções do Horizonte, tema, cor, modo de visualização
e planejamento (`@horizonte:planning`). Identificadores de notificações locais
não fazem parte do backup, pois pertencem ao dispositivo.

Arquivos legados sem envelope ou nas versões `1.0` e `1.1` continuam aceitos.
As estruturas são validadas antes de gravar; campos opcionais ausentes removem
os valores anteriores para impedir mistura com os dados restaurados. A
restauração guarda uma cópia anterior e tenta recuperá-la caso uma gravação falhe;
isso não torna o AsyncStorage uma transação resistente à interrupção do processo.
Exportação e restauração participam da fila de escrita da store. Após restaurar,
os provedores são remontados para recarregar dados e preferências e recriar os
agendamentos locais. Não é necessário fechar o app manualmente.

### Projeção compartilhada

`lib/horizonProjection.ts` contém o cálculo puro usado pela tela e por
`useHorizonAlerts`, montado em `app/index.tsx`. `lib/planning.ts` calcula os limites
extras, datas críticas e parcelas temporárias. `usePlanningSettings` sincroniza
preferências de planejamento entre a tela e os alertas por eventos locais.
`lib/projectionNotifications.ts` serializa a reconciliação e mantém um registro
separado dos lembretes de transações e faturas.

Para evitar que operações concorrentes de leitura e escrita no `AsyncStorage` gerem sobrescrita de dados ou estados corrompidos, os hooks principais (`useStore` e `useSavingsGoals`) implementam o padrão de **Write Lock**:

```typescript
// Padrão de fila de execução assíncrona
const writeLock = useRef<Promise<void>>(Promise.resolve());

const withWriteLock = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
  const currentLock = writeLock.current;
  let resolve: () => void;
  writeLock.current = new Promise<void>((r) => { resolve = r; });
  return currentLock.then(fn).finally(() => resolve!());
}, []);
```

Toda mutação que altera `accounts`, `transactions` ou `savings_goals` deve ser executada obrigatoriamente envelopada por `withWriteLock`.

---

## 5. Sincronização entre Transações e Metas (`syncWithTransactions`)

A integração entre o fluxo de transações bancárias e as metas de economia é orientada a eventos através do hook `useSavingsGoals`:

1. **Aporte Manual / Recorrente**: Ao registrar uma transferência onde `targetAccountId = 'goal_<goalId>'`:
   - Uma transação do tipo `transferencia` é adicionada ao `useStore`.
   - O `syncWithTransactions` captura a transação paga e cria deterministicamente um `GoalDeposit` com ID `tx_<txId>`.
   - O saldo acumulado da meta é recalculado automaticamente.

2. **Resgate**: Ao registrar uma transferência de `accountId = 'goal_<goalId>'` para uma conta bancária:
   - Uma transação do tipo `transferencia` é registrada.
   - O `syncWithTransactions` gera um `GoalDeposit` com valor negativo e ID `tx_withdraw_<txId>`.
   - O saldo da meta é reduzido e o saldo da conta de destino é creditado.

3. **Exclusão Segura**: Ao apagar um depósito no `GoalDetailScreen`, o sistema desfaz a transação no `StoreContext` pelo ID determinístico, evitando exclusões acidentais por busca aproximada.

---

## 6. Ciclo de Vida e Fechamento de Cartões de Crédito

As transações de cartão de crédito não abatem o saldo bancário de forma imediata. Elas participam do ciclo financeiro do cartão:

- Cada cartão possui `closingDay` (dia de fechamento) e `dueDay` (dia de vencimento).
- Compras realizadas após o dia de fechamento são alocadas na fatura do mês seguinte.
- Compras parceladas geram registros com `installmentNumber` e `totalInstallments`.
- Ao pagar a fatura via `payCreditCardInvoice`, as transações da fatura são marcadas como `paid: true` e uma transação de débito "Pagamento Fatura - [Nome do Cartão]" é gerada para abater a conta corrente de origem.
- O motor do `SaldosScreen` e `ReportsScreen` aplica filtros anti-bitributação para que o pagamento da fatura não duplique despesas já contabilizadas individualmente.

---

## 7. Arquitetura do Módulo de Viagens (Trip Management)

O módulo de viagens é projetado de forma isolada, mas consome dados de forma cross-cutting a partir do mestre de transações do `StoreContext`.

### 7.1 Hook `useTrips` e Persistência
- **Escrita Serializada**: Assim como o `useStore`, o hook `useTrips` encapsula mutações em contas de viagens usando uma fila de Promises baseada no padrão **Write-Lock** (`writeLock`). Isso impede que chamadas rápidas para criar, atualizar ou apagar viagens causem colisões de escrita no `AsyncStorage`.
- **Chave de Armazenamento**: Os dados das viagens são salvos isoladamente sob a chave `@horizonte:trips`.

### 7.2 Correlação de Entidades
A conexão entre uma transação financeira e uma viagem é estabelecida no banco local pela chave `tripId` na interface `Transaction`. Os componentes que listam despesas e calculam orçamentos de viagens realizam filtragens puras em memória sobre o array global de transações da store, prevenindo duplicação de dados e garantindo sincronia instantânea quando uma transação de viagem é editada ou deletada.

---

## 8. Motor de Planejamento e Análise de Projeções (Planning Engine)

A análise avançada de limites financeiros é processada em funções puras localizadas no arquivo `lib/planning.ts`, desacopladas da camada de renderização React Native.

### 8.1 Janela de Projeção Dinâmica
Os cálculos operam sobre uma janela móvel de **90 dias** a partir da data de hoje. O algoritmo `analyzePlan` recebe o array mapeado de saldos e transações futuras, ordenados cronologicamente, para extrair métricas de segurança.

### 8.2 Drivers de Risco (Causas Raízes)
Quando uma quebra de saldo (abaixo da reserva mínima) é identificada, o motor agrupa as saídas financeiras projetadas da data de hoje até a data crítica. Ele soma os valores categorizados por tipos (despesas diretas, faturas de cartões de crédito, transferências externas ou despesas do gasto diário planejado) e retorna a lista ordenada de forma decrescente para que a interface aponte de forma imediata onde estão os gargalos financeiros.

---

## 9. Sincronização em Background e Lembretes de Projeção

O agendamento de avisos locais de projeção é processado de forma automática e reativa no ecossistema Horizonte.

### 9.1 Reconciliação Determinística (`useHorizonAlerts`)
Sempre que há mutação em transações, contas bancárias ou preferências de planejamento, o hook `useHorizonAlerts` (instanciado globalmente em `app/index.tsx`) é acionado para reconciliar os alertas:
1. Ele recalcula a projeção para os próximos 90 dias com base nas novas configurações.
2. Se não houver risco ou os alertas estiverem desativados, ele limpa todos os agendamentos anteriores no `Expo Notifications`.
3. Se houver uma data crítica, ele calcula a data de aviso ideal (`projectionReminderDate`) subtraindo o período de antecedência (`leadDays`).
4. Ele cancela agendamentos obsoletos e cria uma nova notificação local precisa para aquela data futura.

---

## 10. Pipeline de Backup, Validação e Restauração Transacional

O mecanismo de backup (`lib/backup.ts`) opera como um pipeline de dados com validação rigorosa de esquema e transação simulada:

```
[Dados do AsyncStorage] ──> [Formatador JSON v2.0] ──> [Validador de Esquema (validators)] ──> [Arquivo de Backup]

[Arquivo de Importação] ──> [Validador de Esquema] ──> [Cópia de Segurança Anterior] ──> [Escrita AsyncStorage]
                                                                                               │
                                                                       ┌───────────────────────┴───────────────────────┐
                                                                (Sucesso)                                           (Falha)
                                                                   ▼                                                   ▼
                                                          [Remontagem do App]                               [Rollback Automático]
```

- **Validador de Esquema (Schema Validator)**: Cada campo participante do backup possui um validador específico no dicionário `validators` (que confere tipos primitivos, intervalos de valores e padrões estruturais das transações, contas e metas).
- **Abstração de Falhas (Recoverable Multi-set)**: Durante a restauração, antes de modificar o armazenamento, o `restoreBackup` realiza uma leitura completa de todas as chaves existentes. Se a escrita múltipla falhar, o bloco `catch` restaura imediatamente as chaves originais, protegendo o usuário contra um banco de dados corrompido ou parcialmente preenchido.
