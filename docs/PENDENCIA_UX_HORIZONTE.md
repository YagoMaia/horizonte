# Pendência de interface — Horizonte e simulação

Registrada em: 21/09/2026.

**Status: tela baseada no commit `c67a613`, com resumo recolhível e alternância de visualização ao lado do mês.**

Em 22/09/2026, o usuário solicitou restaurar a tela Horizonte e seu gráfico ao
último commit salvo (`c67a613`). A única adição na tela restaurada é o controle
**Mostrar resumo / Ocultar resumo**, inicialmente recolhido, que exibe ou oculta
o resumo original completo. Os ajustes visuais abaixo foram substituídos por
essa restauração; permanecem documentados como histórico, não como estado atual.

Em seguida, a pedido do usuário, a faixa separada Lista/Mapa/Gráfico foi
substituída pelo botão compacto ao lado do mês. Cada toque alterna em sequência
**Lista → Mapa → Gráfico → Lista**, preservando a preferência de visualização.

Por novo ajuste solicitado, **Saldo Disponível (Hoje)** permanece sempre visível
acima do botão de resumo. Meta diária, detalhes das metas incluídas, entradas,
saídas e projeção final aparecem somente quando o resumo é expandido.

Este documento registra o feedback do usuário e os ajustes necessários. A
implementação foi autorizada em uma solicitação posterior ao registro inicial.

## Histórico dos ajustes visuais substituídos

- Cabeçalho, resumo e ações acompanham a rolagem, liberando espaço para a
  projeção. O seletor Lista/Mapa/Gráfico permanece acessível durante a consulta.
- O resumo mensal começa recolhido, somente com o botão **Mostrar resumo**.
  Ao expandir, apresenta o saldo final e os indicadores; **Ocultar resumo**
  recolhe todo o conteúdo novamente, conforme a referência descrita do Figma.
- Simulação, planejamento e comparação foram separados em modais com os
  componentes compartilhados do aplicativo.
- A simulação ativa tem uma indicação compacta com acesso à comparação e à
  ação de encerrar. Editar recupera os valores do cenário atual.
- Contas, orçamento e detalhes do dia também usam o modal padrão.
- O Mapa permite rolagem horizontal quando necessário e mantém acesso ao valor
  completo de cada dia. O Gráfico acompanha a rolagem principal e agrupa seus
  indicadores em um único cartão.
- Após novo feedback do usuário, a **Lista mantém o layout anterior**: dia à
  esquerda, indicadores de entradas, despesas, faturas e planejamento no centro,
  saldo destacado à direita. A simplificação deve ocorrer ao redor da lista,
  preservando essa apresentação.

## Problemas relatados

- A tela de simulação do Horizonte não segue o mesmo padrão de estilo das
  demais telas do aplicativo.
- A tela principal do Horizonte está visualmente poluída. Os controles e as
  informações de planejamento ocupam espaço excessivo e dificultam a leitura
  da projeção financeira, que deveria ser o conteúdo principal.
- A organização precisa ser revista tanto na parte de simulação quanto nas
  visualizações **Lista**, **Mapa** e **Gráfico**.

## Ajustes necessários

### Simulação e planejamento

- Alinhar a interface aos padrões existentes de tipografia, cores,
  espaçamento, campos, botões, cartões e apresentação de modais.
- Rever a organização dos campos e das ações de simulação e planejamento,
  tornando suas funções e prioridades claras.
- Reduzir o espaço ocupado pelos controles e resumos na tela principal.
- Manter a indicação de simulação ativa, a comparação com a projeção original
  e a ação de encerrar a simulação acessíveis, sem prejudicar a visualização.

### Tela principal do Horizonte

- Priorizar a área útil destinada à projeção financeira.
- Rever a hierarquia e a distribuição do seletor de mês, resumos, alertas,
  informações de reserva, limite de gasto e acesso ao planejamento.
- Avaliar quais informações precisam permanecer visíveis e quais podem ser
  consultadas sob demanda. A solução visual ainda deve ser definida.
- Evitar que painéis e controles fixos comprimam excessivamente o conteúdo,
  especialmente em telas menores.

### Lista, Mapa e Gráfico

- Revisar os três modos como parte da mesma experiência de navegação.
- Manter a seleção do modo clara, consistente e fácil de acessar.
- Garantir espaço suficiente para ler dias, saldos, valores e detalhes na Lista.
- Garantir legibilidade e navegação entre os períodos no Mapa.
- Garantir área suficiente para interpretar a curva, as datas e os valores
  no Gráfico, preservando a consulta dos detalhes de cada dia.
- Conferir a rolagem e a distribuição dos elementos em cada modo, com e sem
  simulação ativa e com e sem alertas.

## Critérios de aceite para a futura implementação

- A interface de simulação segue o padrão visual das demais telas do app.
- A projeção é o conteúdo de maior destaque na tela Horizonte.
- Lista, Mapa e Gráfico permanecem legíveis e utilizáveis em telas menores.
- Resumos, alertas e controles não impedem a consulta confortável da projeção.
- É fácil identificar uma simulação ativa e retornar à projeção original.
- As alterações de interface preservam os cálculos financeiros, os dados reais,
  as configurações de planejamento e o funcionamento dos alertas.
- A revisão visual contempla temas claro e escuro, textos ampliados e abertura
  do teclado nos formulários.

## Arquivos de referência

- `components/screens/HorizonteScreen.tsx`
- `components/HorizonPlanning.tsx`
- `components/HorizonProjectionChart.tsx`
- `components/ui/`
- `constants/theme.ts`

O escopo inicial era somente documental. A solicitação posterior autorizou os
ajustes de interface, preservando as regras financeiras e incorporando a
preferência pelo layout anterior da Lista.
