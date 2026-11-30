# Manual de Regras de Negócio e Domínio Financeiro — Horizonte

Este documento detalha os algoritmos, regras contábeis, fórmulas de projeção e comportamentos esperados em cada módulo do **Horizonte**.

---

## 1. O Conceito "Horizonte" (Projeção de Fluxo de Caixa Diário)

A missão central do Horizonte é permitir que o usuário enxergue o impacto futuro de suas decisões financeiras diárias, respondendo à pergunta: *"Se eu mantiver meus hábitos e compromissos, com quanto dinheiro chegarei no fim do mês?"*

### 1.1 Seleção de Contas e Metas Ativas
Nem todo dinheiro acumulado deve fazer parte da liquidez de curto prazo:
- **Contas Ativas (`activeAccountIds`)**: Normalmente contas correntes e vales onde o salário entra e as despesas do dia a dia são debitadas. Contas de investimento de longo prazo são intencionalmente desmarcadas do Horizonte.
- **Metas Ativas (`activeGoalIds`)**: Metas com propósito de reserva de liquidez (ex: *Reserva de Emergência*) podem ser marcadas para somar ao saldo do Horizonte. Metas para compras futuras ou investimentos longos ficam de fora.

### 1.2 Algoritmo do Saldo Inicial (`openingBalance`)
Para calcular o saldo no primeiro dia do mês visualizado:
$$\text{activeBalance} = \sum_{\text{acc} \in \text{activeAccounts}} \text{acc.balance} + \sum_{\text{goal} \in \text{activeGoals}} \text{goal.accumulatedAmount}$$

Se o usuário estiver navegando em um mês futuro ou retroativo:
$$\text{openingBalance} = \text{activeBalance} - \text{txsToUndo}$$
Onde $\text{txsToUndo}$ desfaz receitas e despesas pagas entre o início do mês em foco e o momento presente. Transferências internas entre contas/metas ativas são tratadas como **neutras** e não afetam o saldo de abertura.

### 1.3 Simulação Diária (Motor de 30 Dias)
Para cada dia $d$ do mês:
$$\text{Saldo}_d = \text{Saldo}_{d-1} + \text{Receitas}_d - \text{DespesasDébito}_d - \text{FaturasCartão}_d - \text{TransferênciasSaída}_d - \text{GastoPlanejadoDiário}$$

- **Receitas**: Inclui receitas pagas/previstas do dia (excluindo resgates de metas ativas, cujo saldo já compõe a base).
- **Transferências de Saída**: Transferências para contas não participantes do Horizonte (ex: aporte em conta de investimento de longo prazo) reduzem a liquidez projetada.
- **Faturas de Cartão de Crédito**: Calculadas a partir da soma dos gastos no crédito daquele ciclo, cobradas pontualmente no dia do vencimento (`dueDay`).
- **Gasto Planejado Diário**: Valor diário alocado a partir do orçamento definido pelo usuário no modal de configurações.

---

### Planejamento, reserva e cenários

O motor compartilhado está em `lib/horizonProjection.ts`. Transferências entre
contas e metas selecionadas são neutras; entradas e saídas dessa seleção alteram
a liquidez, inclusive quando a origem ou o destino é uma meta. Vencimentos de
fatura no dia 29, 30 ou 31 são limitados ao último dia do mês de vencimento.

Em **Horizonte → Planejar e simular**, a reserva mínima define o piso de saldo
desejado. O valor adicional disponível hoje é o menor saldo projetado dos próximos
90 dias menos a reserva, limitado a zero. O limite adicional diário considera o
saldo de cada dia dividido pelo número de dias decorridos, sempre após descontar
a reserva, e escolhe o menor resultado. Valores são arredondados para baixo em
centavos. Esses limites são alternativas: não devem ser somados. Os gastos e o
orçamento diário já presentes na projeção continuam descontados.

Uma simulação adiciona receitas ou despesas temporárias ao mesmo motor. O valor
total é distribuído em parcelas mensais com preservação dos centavos. Datas de
fim de mês são limitadas ao último dia do mês; compras no cartão seguem o ciclo
da fatura. A tela e o gráfico exibem o cenário; a comparação de saldo final,
menor saldo e data crítica considera 90 dias a partir de hoje. Parcelas fora
dessa janela podem ser consultadas navegando pelos meses. Encerrar a simulação
ou sair da tela descarta o cenário, sem criar lançamentos reais.

Alertas locais são opcionais, com antecedência de 1 a 30 dias (padrão: 3).
Usam somente a projeção real dos próximos 90 dias e informam a primeira data
abaixo da reserva e as maiores saídas até ela. A aplicação reconcilia esses
alertas também fora da aba Horizonte, ao atualizar dados, preferências ou o dia.
Se a antecedência já passou, o aviso é agendado para um minuto depois. Sem risco
ou com alertas desativados, o agendamento é cancelado. O sistema operacional
entrega o aviso já agendado com o app fechado; o recálculo ocorre com o app ativo.
Na web, os avisos permanecem na tela, sem notificação local.

## 2. Ciclo Contábil do Cartão de Crédito

O cartão de crédito opera em um modelo de duas etapas para garantir que o fluxo de caixa reflita a realidade:

```
[Compra no Crédito] ───> Não abate a Conta Bancária
                         Participa da Fatura do Mês (baseado no closingDay)
                         
[Fechamento da Fatura] ─> Consolida os débitos do período
                         
[Pagamento da Fatura] ──> Abate a Conta Bancária de Origem
                         Gera transação "Pagamento Fatura - [Nome]"
                         (Marcada para não duplicar no extrato analítico)
```

### Regras de Vencimento e Fechamento:
1. Se a compra ocorreu antes do dia `closingDay`, pertence à fatura do mês atual.
2. Se a compra ocorreu no dia ou após o `closingDay`, é postergada para a fatura do mês seguinte.
3. Se o vencimento `dueDay` for menor que o `closingDay` (ex: fecha dia 28 e vence dia 5 do mês seguinte), a transação é alocada para o mês subsequente.

---

## 3. Gestão de Metas de Economia (Cofrinho)

### 3.1 Tipos de Movimentação em Metas
1. **Aporte Manual**: Transferência da Conta $\rightarrow$ Meta (`goal_<id>`).
2. **Aporte Recorrente Automático**: Agendamento mensal (`GoalRecurrence`) verificado na inicialização do aplicativo (`processOverdueRecurrences`).
3. **Resgate**: Transferência da Meta (`goal_<id>`) $\rightarrow$ Conta bancária.

### 3.2 Sincronização Transacional Bidirecional (`syncWithTransactions`)
Toda mutação no cofrinho está ancorada em uma transação do `StoreContext`. Isso impede inconsistências:
- Aportes recebem o ID `tx_<transacaoId>`.
- Resgates recebem o ID `tx_withdraw_<transacaoId>`.
- Ao excluir um registro na tela de detalhes da meta, a transação original no extrato é deletada deterministicamente.

### 3.3 Ordenação e Visualização de Metas
Na `GoalsScreen`, as metas são priorizadas de acordo com a urgência:
1. **Em andamento com prazo definido**: Ordenadas pelo prazo mais próximo (com tags visuais de dias restantes ou aviso de atraso).
2. **Em andamento sem prazo definido**: Ordenadas pela data de criação mais recente.
3. **Metas Concluídas**: Enviadas para o final da listagem.

---

## 4. Orçamento Mensal por Categoria

O módulo `OrcamentoScreen` gerencia o planejamento por envelopes de gastos:
- O usuário define limites financeiros mensais para cada categoria (Alimentação, Moradia, Transporte, Lazer, etc.).
- Compras no débito e no crédito da respectiva categoria são somadas no mês.
- A barra de progresso indica visualmente se a categoria está dentro do limite ou em sobregasto (vermelho).

---

## 5. Extrato e Conciliação Financeira (`SaldosScreen`)

### 5.1 Prevenção de Dupla Contagem (Anti-Bitributação)
Ao exibir o resumo do mês no topo da tela:
- **Entradas**: Soma das receitas pagas do mês.
- **Saídas**: Soma de `Despesas no Débito (Pagas)` + `Compras no Crédito do Mês`.
- A transação gerada pelo *Pagamento de Fatura* é expressamente **desconsiderada** no somatório de saídas do painel superior, uma vez que as compras individuais já foram somadas no crédito.

### 5.2 Alertas de Lançamentos Atrasados
Transações passadas cujo campo `paid` permaneça como `false` disparam um banner de alerta no extrato, informando os itens específicos pendentes para rápida conciliação.

### 5.3 Rastreabilidade de Ajustes de Saldo
Ao alterar o saldo de uma conta bancária manualmente na `ContasScreen`, o sistema calcula a diferença e gera uma transação de **"Ajuste de Saldo"** (receita ou despesa) para que o extrato e o fluxo contábil permaneçam auditáveis.

---

## 6. Planejamento de Viagens e Controle de Orçamento Dedicado

O módulo de **Viagens (`ViagensScreen`)** permite segregar o orçamento de projetos específicos (ex: uma viagem de férias ou intercâmbio) sem misturar com o orçamento de despesas fixas ordinárias do mês:

- **Estrutura de uma Viagem (`Trip`)**: Cada viagem é representada por atributos como `id`, `name`, `startDate`, `endDate`, `budget` (opcional), `destination`, `color` e `icon`.
- **Rastreamento Dinâmico de Gastos**: As transações financeiras possuem um atributo opcional `tripId`. Toda transação do tipo `despesa` que tiver o `tripId` preenchido é automaticamente somada como parte do gasto acumulado daquela viagem.
- **Progresso e Indicadores**:
  - **Aproveitamento do Orçamento**: Calculado pela fração entre o gasto total acumulado e o limite planejado (`spent / budget`), representado por uma barra de progresso colorida.
  - **Status da Viagem**: Determinado em tempo real comparando a data atual com o período configurado:
    - `Planejada`: se a data atual é anterior a `startDate`.
    - `Em andamento`: se a data atual está contida entre `startDate` e `endDate`.
    - `Concluída`: se a data atual é posterior a `endDate`.
  - **Detecção de Sobregasto**: Caso o gasto acumulado exceda o orçamento definido, a interface destaca o montante excedente com formatação de cor destrutiva (vermelho).

---

## 7. Simulações de Projeção e Limites de Gastos Adicionais

O motor de simulação (`lib/planning.ts` e `lib/horizonProjection.ts`) permite analisar cenários hipotéticos sem alterar os lançamentos reais.

### 7.1 Algoritmo de Preservação de Centavos
Ao parcelar uma compra ou receita simulada em $N$ vezes, o sistema realiza a divisão exata dos centavos para evitar discrepâncias contábeis:
1. O valor total é convertido em centavos inteiros (`cents = Math.round(amount * 100)`).
2. Cada uma das $N$ parcelas recebe a porção inteira dividida (`Math.floor(cents / N)`).
3. O resto da divisão (`cents % N`) é distribuído sequencialmente nas primeiras parcelas adicionando exatamente 1 centavo (`+ 0.01`) a cada uma, garantindo que o somatório das parcelas seja matematicamente idêntico ao valor original em reais.

### 7.2 Regras do Ciclo de Faturas na Simulação
Para compras simuladas com o método de pagamento `credito`, a parcela é agendada de acordo com o vencimento do cartão:
- Se a compra ocorre antes do `closingDay`, a primeira parcela é debitada na fatura do mês atual.
- Se ocorre no dia ou após o `closingDay`, ela passa para o mês subsequente.
- Datas de vencimento no dia 29, 30 ou 31 são limitadas ao último dia do mês quando este for mais curto.

### 7.3 Cálculo de Limites Disponíveis (Horizonte de 90 dias)
O Horizonte calcula dois indicadores alternativos de liquidez para auxiliar na tomada de decisão (não devem ser somados):
- **Gasto Adicional Disponível Hoje**: É o menor saldo diário projetado ao longo dos próximos 90 dias subtraído da reserva mínima configurada pelo usuário. Representa o maior valor que pode ser gasto imediatamente sem violar a reserva em nenhum dia futuro.
$$\text{Disponível Hoje} = \max(0, \min_{d \in 90 \text{ dias}} (\text{Saldo}_d - \text{Reserva}))$$
- **Limite Adicional Diário**: Indica o quanto o usuário pode gastar a mais por dia de forma sustentável ao longo dos próximos 90 dias. É calculado determinando-se, para cada dia futuro $d_i$ (onde $i$ é o número de dias decorridos de hoje), o excedente sobre a reserva dividido por $i$, escolhendo-se o menor resultado obtido.
$$\text{Disponível Diário} = \max\left(0, \min_{i \in [1..90]} \frac{\text{Saldo}_{d_i} - \text{Reserva}}{i}\right)$$

---

## 8. Alertas Locais e Notificações de Risco Financeiro

Para alertar o usuário sobre possíveis quebras de caixa com antecedência, o sistema integra a projeção diária às notificações locais do dispositivo:

- **Cenário de Risco**: O sistema verifica continuamente os próximos 90 dias de fluxo projetado. Se em algum dia o saldo cair abaixo da reserva mínima especificada, esse dia é classificado como "Data Crítica".
- **Antecedência do Alerta (`leadDays`)**: O usuário configura uma margem de aviso (entre 1 e 30 dias). O lembrete local é agendado para o momento correspondente a $\text{leadDays}$ antes da data crítica às 9h da manhã.
- **Drivers de Risco**: O corpo da notificação lista os principais causadores da queda de saldo (maiores saídas agregadas por tipo ou categoria até aquela data, como despesas, faturas, transferências de saída ou gastos planejados), permitindo ao usuário tomar medidas preventivas.
- **Neutralidade na Web**: Em ambientes web onde notificações locais não estão disponíveis ou permissões estão ausentes, os alertas são exibidos exclusivamente in-app em componentes de banner dinâmicos.

---

## 9. Protocolo de Backup e Restauração de Dados v2.0

Para garantir a portabilidade total dos dados e evitar perda de informações, o Horizonte implementa um protocolo de backup robusto:

- **Formato v2.0**: O arquivo de backup é estruturado como um JSON contendo metadados (versão, data de criação) e o objeto `data` contendo 15 chaves persistidas (contas, transações, metas de economia, viagens, orçamentos, classificações, preferências de tema e configurações de planejamento).
- **Validação Estrita de Integridade**: Antes de efetuar a gravação de qualquer restauração de backup, o sistema valida os tipos de dados e a presença de chaves cruciais como `accounts` (com saldos numéricos válidos) e `transactions` (com datas e tipos coerentes), rejeitando arquivos corrompidos.
- **Rollback de Segurança em Falhas**: Se a operação de escrita no `AsyncStorage` falhar no meio do processo, o sistema recupera a cópia de segurança obtida imediatamente antes da operação, revertendo todo o estado do armazenamento local para evitar corrupção parcial dos dados.
- **Remontagem do App**: Após uma restauração bem-sucedida, os Provedores de Contexto do React React Native são remontados de forma limpa, provocando o recarregamento instantâneo das preferências visuais e o reagendamento dos alertas locais e metas de economia sem a necessidade de reinicialização forçada do aplicativo pelo usuário.
