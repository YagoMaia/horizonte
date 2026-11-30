# 🌅 Manual do Sistema Horizonte — Guia Completo do Desenvolvedor e Administrador

Bem-vindo ao **Manual do Sistema Horizonte**. Este documento unifica o entendimento técnico, os fluxos de negócios, os algoritmos matemáticos e as diretrizes operacionais do aplicativo de gestão financeira pessoal e projeção diária de fluxo de caixa **Horizonte** (React Native / Expo).

---

## 🛠️ 1. Arquitetura Geral e Fluxo de Dados

O Horizonte é construído sob a filosofia **Offline-First**. Isso significa que todos os dados residem localmente no dispositivo e nenhuma API ou serviço de nuvem externo é consumido para o funcionamento do core de negócios.

### 1.1 Modelo de Camadas (Data-Flow)

O fluxo de dados da aplicação segue uma hierarquia bem definida e estrita para garantir reatividade e consistência de estado:

```text
       ┌────────────────────────────────────────────────────────┐
       │             Camada de UI (Telas e Componentes)         │
       └───────────────────────────┬────────────────────────────┘
                                   │ Consome Estado e Ações
                                   ▼
       ┌────────────────────────────────────────────────────────┐
       │                 StoreContext & ThemeContext            │
       └───────────────────────────┬────────────────────────────┘
                                   │ Gerencia Ciclo de Vida e Estados
                                   ▼
       ┌────────────────────────────────────────────────────────┐
       │           Hooks de Domínio (useStore, useSavingsGoals) │
       └───────────────────────────┬────────────────────────────┘
                                   │ Orquestra Persistência e Locks
                                   ▼
       ┌────────────────────────────────────────────────────────┐
       │     Biblioteca de Funções Puras e Algoritmos (lib/)     │
       └───────────────────────────┬────────────────────────────┘
                                   │ Formata, Valida e Calcula Projeções
                                   ▼
       ┌────────────────────────────────────────────────────────┐
       │           AsyncStorage (Persistência Local)            │
       └────────────────────────────────────────────────────────┘
```

1.  **UI Components & Screens**: Renderizam os dados formatados, implementam os padrões visuais e as diretrizes de acessibilidade.
2.  **Context API (Providers)**: Atuam como pontes reativas, injetando o estado global das transações, contas bancárias e metas nas telas sem gerar problemas de prop-drilling.
3.  **Hooks Customizados**: Implementam a lógica de controle de concorrência e gatilhos de sincronização de dados.
4.  **Camada de Lib (Funções Puras)**: Contém toda a inteligência e lógica matemática do aplicativo. Por serem livres de efeitos colaterais (side-effect free), as funções de `lib/` são facilmente testáveis.

### 1.2 Mecanismo Anti-Corrida (Write-Lock Pattern)

Para evitar sobrescritas acidentais ou leitura de dados corrompidos decorrentes de acessos simultâneos ao `AsyncStorage`, os hooks `useStore` e `useSavingsGoals` encapsulam todas as operações de escrita em uma fila assíncrona sequencial (Serial Lock):

```typescript
const writeLock = useRef<Promise<void>>(Promise.resolve());

const withWriteLock = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
  const currentLock = writeLock.current;
  let resolve: () => void;
  writeLock.current = new Promise<void>((r) => { resolve = r; });
  return currentLock.then(fn).finally(() => resolve!());
}, []);
```

Toda e qualquer mutação de estado persistente deve, obrigatoriamente, ser executada dentro do invólucro `withWriteLock`.

---

## 📈 2. O Motor de Projeção Horizonte (Fluxo de Caixa)

Diferente de outros gerenciadores financeiros baseados apenas no registro retroativo de despesas, o foco central do Horizonte é projetar o futuro financeiro do usuário em um horizonte móvel de **90 dias**.

### 2.1 Algoritmo do Saldo Inicial (`openingBalance`)

O cálculo do saldo de partida para o período visualizado é determinado dinamicamente:

1.  **Mapeamento de Liquidez**:
    $$\text{Saldo Inicial Ativo} = \sum \text{ContasAtivas.saldo} + \sum \text{MetasAtivas.acumulado}$$
2.  **Ajuste Retroativo/Futuro**: Se o usuário estiver visualizando um mês diferente do atual, o motor calcula a soma das movimentações já consolidadas entre o momento presente e o início do período em foco para desfazer seu efeito temporariamente, permitindo uma navegação temporal perfeita.
3.  **Neutralidade das Transferências**: Transferências de recursos entre contas ou metas que já participam ativamente da seleção de liquidez do Horizonte são tratadas como **neutras** e não geram alteração na projeção de fluxo de caixa.

### 2.2 Simulação de Fluxo Diário

Para cada dia $d$, o saldo futuro é calculado adicionando e subtraindo os eventos previstos para aquela data:

$$\text{Saldo}_d = \text{Saldo}_{d-1} + \text{Receitas}_d - \text{DespesasDébito}_d - \text{FaturasCartão}_d - \text{TransferênciasSaída}_d - \text{GastoPlanejadoDiário}_d$$

*   **Faturas de Cartão**: Cobradas integralmente no dia de vencimento de cada cartão (`dueDay`), agregando todas as compras individuais e parcelas correspondentes ao ciclo de fechamento.
*   **Gasto Planejado Diário**: Valor alocado a partir da meta mensal de consumo geral do usuário (orçamento de envelopes), diluído por dia para criar uma linha de tendência realista.

### 2.3 Simulação de Cenários Hipotéticos

O modal de simulação de cenários permite ao usuário experimentar o impacto de compras parceladas ou receitas previstas sem poluir o extrato real:

*   **Preservação Matemática de Centavos**: Se uma simulação possui parcelamento de valor que resulta em fração de centavo, o sistema distribui o resto da divisão de forma determinística:
    ```typescript
    const cents = Math.round(amount * 100);
    const installmentValue = Math.floor(cents / installments);
    const remainder = cents % installments;
    // O resto 'remainder' é distribuído sequencialmente adicionando R$0,01 às primeiras parcelas
    ```
*   **Corte Temporal**: A comparação do menor saldo esperado, data crítica e saldo final acumulado é projetada em um gráfico dinâmico e na lista diária, permitindo que o usuário identifique os efeitos de longo prazo de um parcelamento antes de efetuá-lo.

---

## 💳 3. Ciclo de Vida Contábil dos Cartões de Crédito

A gestão de cartões de crédito segue regras contábeis estritas para refletir o momento exato em que o dinheiro sai de fato da conta corrente do usuário:

```
[Compra no Crédito] ──────► Não altera o saldo bancário imediatamente.
                            Aloca à Fatura ativa baseada no 'closingDay'.
                            
[Processamento de Fatura] ► Parcelamento é desmembrado mês a mês.
                            
[Pagamento de Fatura] ────► Gera débito na Conta Corrente de destino.
                            Adiciona transação "Pagamento Fatura - [Cartão]".
                            Marca com filtro anti-duplicação nos relatórios.
```

### 3.1 Regras de Alocação de Ciclo de Faturas
1.  **Antes do Fechamento (`date < closingDay`)**: A transação pertence à fatura do mês corrente.
2.  **No Fechamento ou Após (`date >= closingDay`)**: A transação é postergada para a fatura do mês subsequente.
3.  **Vencimento Antecipado**: Se o `dueDay` for menor que o `closingDay` (ex: fecha dia 28 e vence dia 5 do mês seguinte), a transação é alocada para a fatura correspondente ao vencimento no mês seguinte.
4.  **Filtro Anti-Duplicação (Anti-Bitributação)**: Ao exibir as saídas consolidadas de relatórios e extratos no `SaldosScreen` e `ReportsScreen`, a despesa do pagamento de fatura é ocultada nos gráficos de categoria para que o usuário não conte duas vezes a mesma despesa (uma vez na compra individual no crédito e outra no pagamento da fatura consolidada).

---

## 🎯 4. Gestão de Metas de Economia (Cofrinho)

O módulo de Metas de Economia (`useSavingsGoals` e `GoalsScreen`) utiliza uma integração transacional bidirecional com o extrato mestre:

1.  **Geração Determinística de IDs**:
    *   Um depósito na meta `goal_1` cria uma transação de transferência real com ID `tx_123` e destino `goal_goal_1`.
    *   O sincronizador detecta o evento e gera um `GoalDeposit` na meta correspondente com ID determinístico `tx_123`.
    *   Um resgate de meta gera uma transação com ID `tx_withdraw_123`.
2.  **Ordenação por Urgência**: Na listagem geral, as metas são classificadas automaticamente:
    *   *Alta Prioridade*: Metas com prazo definido mais próximo ou metas com prazo estourado (atrasadas).
    *   *Média Prioridade*: Metas sem prazo definido, ordenadas por data de criação.
    *   *Baixa Prioridade*: Metas concluídas (saldo $\ge$ valor planejado), que são movidas para o final da listagem.

---

## ✈️ 5. Planejamento de Viagens

O módulo de **Viagens (`ViagensScreen` e `TripDetailScreen`)** permite criar orçamentos fechados para projetos de vida:

-   **Entidade Trip**: Contém campos como `budget` (limite financeiro), datas de início e fim, destino, cor identificadora e ícone ilustrativo.
-   **Vinculação de Lançamento**: No modal global de cadastro de despesas (`AddTransactionModal`), o usuário pode associar o lançamento a uma viagem ativa (`tripId`).
-   **Segregação Contábil**: As despesas vinculadas a viagens são agregadas dinamicamente. Caso o somatório de despesas ultrapasse o `budget` planejado, o sistema emite um alerta visual de sobregasto e destaca o valor excedente em cor destrutiva.

---

## 📥 6. Sistema de Backup e Restauração Segura v2.0

O sistema de backup de alta fidelidade do Horizonte foi projetado para garantir portabilidade completa e resistência a falhas de armazenamento local:

*   **Integridade do Esquema (Validation Scheme)**: O `validateBackup` realiza uma verificação completa de tipos. Se as transações ou contas não contiverem os campos mínimos com os formatos corretos, a importação é abortada, prevenindo estados corrompidos.
*   **Mecanismo de Rollback (Fail-Safe)**: Durante o processo de restauração, as chaves antigas são mantidas em memória. Se a escrita das novas chaves falhar no `AsyncStorage`, o sistema reverte todas as alterações de forma automática para o estado imediatamente anterior.
*   **Recarregamento Dinâmico (Re-hydration)**: Ao finalizar a restauração de um backup com sucesso, o sistema força a remontagem dos provedores de contexto do React, recarregando temas, contas e preferências visuais de forma transparente sem que o usuário precise forçar o fechamento do aplicativo.

---

## 🧪 7. Estratégia de Testes

O projeto adota uma suíte completa de testes automatizados com **Jest** e **Fast-Check** (Property-Based Testing):

### 7.1 Como Executar a Suíte de Testes

```bash
# Executa todos os testes
npm test

# Executa testes em modo de observação (watch)
npm test -- --watch

# Executa verificação de tipos estática do TypeScript
npx tsc --noEmit
```

### 7.2 Onde Adicionar Novos Testes
*   Cálculos matemáticos e lógicas de simulação: adicione arquivos `.test.ts` ao lado do utilitário em `lib/` (ex: `lib/horizonProjection.test.ts`).
*   Componentes e telas React Native: adicione arquivos `.test.tsx` na pasta `__tests__/` utilizando o `@testing-library/react-native`.

---

## 🎨 8. Diretrizes de UI/UX e Acessibilidade

O design do Horizonte é focado no minimalismo e na clareza de informações financeiras, minimizando a ansiedade cognitiva do usuário:

*   **Navegação Compacta**: O cabeçalho mantém as informações limpas. O resumo de saldo inicia ocultado sob a ação **"Mostrar resumo"** por padrão para priorizar o espaço da projeção de caixa.
*   **Uso de Contraste**: As cores de destaque para saldo positivo (verde), negativo (vermelho) e atenção (amarelo) são otimizadas para atender às especificações WCAG 4.5:1 em ambos os temas (Claro e Escuro).
*   **Leitor de Telas e Ampliação**: Todos os botões e áreas de toque possuem o atributo `accessibilityLabel` mapeado, garantindo uma navegação por voz fluida e sem ambiguidades para usuários com deficiência visual. As tabelas e colunas adaptam suas alturas graciosamente ao utilizar fontes em tamanhos ampliados.
