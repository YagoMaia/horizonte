# Briefing para a IA do Figma — redesign da tela Horizonte

Data: 22/09/2026.

## 1. Sua tarefa

Crie uma proposta visual de alta fidelidade para a tela **Horizonte**, de um
aplicativo mobile de finanças pessoais. Projete a tela principal, seus três modos
de visualização e os fluxos de planejamento e simulação descritos abaixo.

O usuário ainda não aprovou a aparência atual. Quer uma interface mais organizada,
consistente com o restante do aplicativo e com mais espaço para consultar a
projeção financeira. Este briefing descreve a direção desejada para uma nova
proposta; não é uma aprovação do design atual.

Entregue telas editáveis e um protótipo navegável no Figma. A tarefa é de design,
sem implementação de código. Todo o conteúdo da interface deve estar em português
do Brasil, com moeda em reais e datas no formato brasileiro.

Este documento deve ser suficiente para criar a proposta sem acesso ao código.
Se houver capturas das outras telas anexadas, use-as para refinar a consistência
visual. Não dependa delas para iniciar o trabalho.

## 2. O que o Horizonte faz

O Horizonte mostra como o saldo deve evoluir dia a dia, considerando receitas,
despesas, faturas de cartão, transferências e gastos planejados. O usuário escolhe
quais contas e metas entram nessa projeção.

As perguntas centrais da tela são:

- Quanto terei em cada dia?
- Com quanto dinheiro chegarei ao fim do período?
- Em qual dia meu saldo ficará negativo ou abaixo da reserva que defini?
- Como uma nova despesa, receita ou compra parcelada mudaria essa previsão?

**O conteúdo principal é a projeção.** A configuração e a simulação devem estar
acessíveis, sem ocupar a maior parte da tela quando não estão sendo usadas.

## 3. Preferências obrigatórias do usuário

1. **Preservar a estrutura da Lista anterior:** dia à esquerda, movimentações no
   centro e saldo destacado à direita. Esse formato foi explicitamente preferido.
2. Não transformar a Lista em uma sequência de cartões grandes com saldo em
   destaque e pouca informação de movimentação. Essa direção foi rejeitada.
3. Reduzir a poluição visual no cabeçalho, nos resumos e nas ações auxiliares.
4. Fazer simulação e planejamento parecerem parte do mesmo aplicativo, usando a
   mesma linguagem de campos, botões, ícones, cores e superfícies.
5. Preservar Lista, Mapa e Gráfico como formas complementares de consultar os
   mesmos dados. Nenhuma delas deve ficar comprimida pelos controles superiores.
6. Manter legibilidade, inclusive com saldos negativos, valores grandes e textos
   ampliados.

Esses pontos são requisitos. Os tamanhos e arranjos sugeridos nas próximas seções
podem ser refinados pelo designer para atender melhor a esses requisitos.

## 4. Direção visual

Busque uma interface financeira sóbria, acolhedora e precisa. Use superfícies
neutras, tipografia clara, alinhamento dos valores e cores de destaque com
moderação. A densidade deve permitir comparar os dias sem parecer apertada.

Evite grandes áreas laranja, gradientes decorativos, sombras pesadas, excesso de
bordas, cartões dentro de cartões, ilustrações ocupando a área da projeção e
vários botões primários competindo entre si.

### Referência de identidade já existente

| Papel | Tema claro | Tema escuro |
|---|---|---|
| Fundo principal | `#F7F4EF` | `#171513` |
| Superfície | `#FFFFFF` | `#24211E` |
| Texto principal | `#292520` | `#F8F1E9` |
| Texto secundário | `#75695F` | `#B7A99C` |
| Divisórias | `#E5DED5` | `#403830` |
| Destaque principal de referência | `#E64A19` | `#FF7043` |
| Positivo | `#28734F` | `#91CDA6` |
| Negativo | `#B73535` | `#FF9791` |
| Atenção | `#97530A` | `#F2BF78` |

O aplicativo permite personalizar a cor principal. Estruture-a como uma variável;
o significado de positivo, negativo e atenção deve continuar independente dela.
Escolha a cor do texto sobre botões conforme o contraste com o preenchimento.

### Tipografia e espaçamento

- Use a fonte do aplicativo quando disponível; caso contrário, uma fonte de
  interface como Inter ou a fonte de sistema, sem misturar famílias.
- Use numerais tabulares para saldos e movimentações e alinhe os valores à direita.
- Referência: título de 22–24 px, saldo de resumo de 24–28 px, conteúdo de
  14–16 px e informações auxiliares de 12–13 px.
- Use uma escala coerente de espaçamento, como 4, 8, 12, 16, 20 e 24 px.
- Margens laterais de referência: 16–20 px. Não reduza demais a área das colunas.
- O app usa controles com raio próximo de 14 px e cartões/modais próximos de
  24 px. Use esses valores como referência, sem colocar cada informação em um cartão.
- Preveja áreas de toque de aproximadamente 48 × 48 px, mesmo para ícones pequenos.

## 5. Estrutura da tela principal

Organize a tela nesta ordem, mantendo o topo compacto:

1. Identificação da tela e acesso discreto às configurações.
2. Navegação do mês ou indicação clara do período em consulta.
3. Botão **Mostrar resumo**, com indicadores recolhidos por padrão.
4. Seletor segmentado **Lista · Mapa · Gráfico**.
5. Projeção, ocupando a maior área disponível.
6. Navegação inferior já existente.

Encontre espaço para uma ação compacta **Simular** no cabeçalho ou junto do
resumo. Planejamento pode ser acessado por uma ação secundária claramente
identificada. Não crie uma fileira alta de botões para cada função.

O título do aplicativo e o nome da aba não precisam aparecer como dois grandes
cabeçalhos repetidos. A composição deve considerar o espaço ocupado pela
navegação global, e não apenas desenhar o conteúdo da aba isoladamente.

### Resumo

O usuário trouxe como referência do Figma um botão para expandir e recolher o
resumo. Adote **Mostrar resumo / Ocultar resumo**: por padrão, mantenha somente
essa ação compacta, sem o bloco de indicadores. Ao expandir, destaque uma
métrica principal, com rótulo contextual:
**“Saldo previsto no fim de setembro”**, por exemplo. No Gráfico de 60 ou 90 dias,
deixe claro quando o resumo se refere ao período do gráfico, para não confundi-lo
com o mês selecionado.

Saldo atual, entradas, despesas/faturas e transferências devem estar acessíveis
em **Ver resumo**, expansão ou painel de detalhes. Não exiba uma grade permanente
com quatro ou cinco métricas acima da projeção.

### Rolagem e uso do espaço

- Cabeçalho, resumo e ações secundárias devem poder sair da área visível durante
  a rolagem.
- O seletor de modo pode permanecer fixo ao alcançar o topo. Evite acumular
  vários elementos fixos acima do conteúdo.
- Reserve ao menos metade da área útil entre a navegação superior e inferior
  para a projeção na tela padrão, em escala de texto normal.
- Na Lista, busque mostrar pelo menos quatro dias completos no primeiro
  enquadramento de 390 × 844 px. Use isso como critério de avaliação da composição.
- Com fonte ampliada, priorize leitura e rolagem; não diminua automaticamente
  os textos para cumprir a quantidade de linhas.

### Navegação inferior

Preserve os destinos existentes: **Início · Horizonte · Novo · Metas · Menu**.
Horizonte está selecionado. “Novo” cria um lançamento real e não deve ser
confundido com “Simular”. Não adicione outra barra inferior concorrente.

## 6. Modo Lista — preferência principal

A Lista deve lembrar uma tabela financeira leve e organizada, com linhas
contínuas, alinhamento estável e divisórias discretas.

```text
Dia       Movimentações                         Saldo previsto
22        ↓ Despesa           R$ 100,00             R$ 3.080,00
Hoje      Planejado           R$ 20,00
────────────────────────────────────────────────────────────
23        ↓ Despesa            R$ 80,00             R$ 2.980,00
Qua       Planejado           R$ 20,00
```

O diagrama ilustra apenas a estrutura das colunas. Use o conjunto de dados da
seção 13 para os valores finais dos mockups.

- **Coluna esquerda:** número do dia, dia da semana e indicação discreta de hoje.
- **Coluna central:** entradas, despesas, faturas, transferências de saída e
  gasto diário planejado, distinguindo-os por ícone e rótulo curto.
- **Coluna direita:** saldo ao final do dia, com destaque moderado e alinhamento
  consistente. Use uma tonalidade suave de fundo se ajudar a leitura.
- Preserve a possibilidade de consultar os indicadores financeiros da lista
  anterior; não substitua todos eles por um único total genérico de saídas.
- Evite códigos sem explicação, como uma letra “M” isolada. Prefira “Planejado”
  ou uma legenda acessível.
- Diferencie hoje por um contorno ou fundo sutil e pelo texto “Hoje”.
- Se houver várias movimentações, permita que a linha cresça em altura.
- Não dependa apenas de vermelho e verde: use sinais, ícones e rótulos.
- Toque na linha abre os detalhes do dia, com valores completos.
- No tamanho padrão, preserve as três colunas. Para fonte ampliada, proponha
  uma adaptação que mantenha a relação entre dia, movimentações e saldo.

## 7. Modo Mapa

O Mapa é uma matriz para comparar o saldo de dias equivalentes em três meses:
uma coluna para o dia e três colunas para os meses. Preserve essa utilidade;
não o transforme em um calendário mensal genérico sem a comparação.

- Cabeçalho dos meses legível, com indicação de ano na virada de dezembro.
- Células alinhadas e com espaço de toque adequado.
- Dias inexistentes no mês ficam vazios ou desabilitados.
- Valores abreviados podem ser usados nas células, com valor completo nos
  detalhes e na descrição acessível.
- Positivo, negativo e hoje devem ter distinção visual discreta e consistente.
- Inclua uma legenda curta; não use várias cores sem significado explícito.
- Em telas estreitas ou com fonte ampliada, permita rolagem horizontal da
  matriz e sinalize sua existência. Evite encolher os números até ficarem ilegíveis.
- Toque na célula abre o mesmo painel de detalhes usado na Lista.

## 8. Modo Gráfico

O gráfico deve ser o protagonista deste modo. Use uma curva de saldo clara,
com poucos elementos ao redor e uma área de desenho confortável.

- Seletor compacto de **30 · 60 · 90 dias** e intervalo de datas visível.
- Eixo monetário e datas legíveis, sem excesso de linhas de grade.
- Linha de saldo zero identificável e trechos negativos distinguíveis.
- Seleção de um ponto mostra a data e o saldo, com acesso aos detalhes do dia.
- Ofereça navegação por dia anterior/próximo além do gesto sobre a curva.
- Menor saldo, sua data e saldo final podem ficar em um resumo compacto abaixo
  do gráfico. Não use três cartões altos para essas três informações.
- O gráfico participa da rolagem principal. Evite uma pequena janela com
  rolagem vertical própria dentro da tela.
- A referência de reserva mínima pode ser uma linha discreta, desde que tenha
  rótulo e não se confunda com a linha de saldo zero.

## 9. Simulação

Ao tocar em **Simular**, abra um modal ou painel de formulário com a identidade
visual dos demais formulários do app. Ele deve ter título, fechar, campos
organizados, tratamento do teclado e uma ação principal evidente.

Campos necessários:

| Campo | Apresentação desejada |
|---|---|
| Tipo | Seletor Despesa / Receita |
| Valor total | Campo monetário em reais |
| Data | Formato visual DD/MM/AAAA, com interação simples |
| Parcelas | Número de parcelas mensais; padrão 1 |
| Conta ou cartão | Seleção com nome, ícone e estado selecionado claros |

Explique de forma curta: **“Veja o impacto sem alterar seus lançamentos.”**
Para cartão, informe que o impacto ocorre no vencimento da fatura. Não misture
reserva mínima, alertas e seleção global de contas dentro desse formulário.

A ação principal é **Aplicar simulação**. Erros devem aparecer junto do campo
ou no início do formulário, sem perder os valores já preenchidos. Ao editar um
cenário ativo, recupere seus valores em vez de abrir um formulário vazio.

### Estado de simulação ativa

- Mantenha os mesmos modos Lista, Mapa e Gráfico mostrando o cenário.
- Use uma indicação compacta **Simulação ativa**, com ações de comparar, editar
  e encerrar. Não adicione um painel alto de resultados fixo acima da projeção.
- Ao rolar, preserve uma identificação discreta do cenário junto do seletor
  de modo, para o usuário não confundir o resultado com a projeção original.
- A comparação apresenta **Original** e **Com simulação**, incluindo saldo
  final, menor saldo e primeira data abaixo da reserva, com período explícito.
- Encerrar restaura a visualização original. Não precisa de confirmação de
  exclusão de dados, pois não há lançamento real sendo apagado.
- Simulações não geram notificações reais e não devem parecer já confirmadas
  no extrato.

## 10. Planejamento e configurações

Mantenha essas informações disponíveis sob demanda, em painéis com a mesma
linguagem visual do modal de simulação.

**Planejamento:** reserva mínima, gasto adicional disponível, alternativa de
gasto adicional por dia, ativação de alertas e antecedência do aviso. Deixe claro
o período de 90 dias e que o limite disponível hoje e o diário são alternativas,
não valores para somar. Diferencie esses valores do gasto diário já planejado.

**Contas e orçamento:** contas e metas incluídas na projeção, orçamento mensal
e explicação breve de como cada seleção afeta o saldo. Use seletores legíveis,
sem uma sequência excessiva de botões grandes.

Para cada alteração, o design deve indicar se ela é salva imediatamente ou se
depende de um botão Salvar. Evite uma experiência em que isso fique implícito.

## 11. Alertas e detalhes do dia

### Alertas

- Exiba uma mensagem compacta somente quando houver algo relevante.
- Diferencie **saldo negativo** de **saldo positivo abaixo da reserva**.
- Inclua a data e uma ação de ver detalhes, sem uma explicação longa no topo.
- Nos detalhes, mostre o saldo esperado e as saídas que mais contribuem para o risco.
- Um estado normal não precisa de banner permanente informando que está tudo bem.
- No cenário simulado, identifique claramente que o risco pertence à simulação.

### Detalhes do dia

O mesmo componente deve ser aberto pela Lista, pelo Mapa e pelo Gráfico. Inclua
data, saldo previsto, entradas, despesas, faturas, transferências, gasto planejado
e lançamentos relacionados. Informações longas podem rolar dentro do painel.
Preserve a posição de consulta na projeção ao fechar.

## 12. Estados e responsividade

Desenhe os estados normal, carregando, sem contas, sem movimentações, saldo
negativo, reserva comprometida, simulação ativa e erro de formulário.

“Sem contas cadastradas” deve oferecer orientação para cadastrar ou selecionar
uma conta. “Sem movimentações” é diferente: uma projeção constante ainda pode
ser útil e deve continuar visível.

Crie a versão principal em **390 × 844 px** e confira a composição em
**360 × 800 px**. Inclua tema escuro e uma variante com textos ampliados. Considere
safe areas, teclado aberto e nomes de contas longos.

Valores como **R$ 123.456,78** e **−R$ 12.345,67** devem continuar legíveis.
Evite truncar o saldo ou usar apenas cor para comunicar seu significado.

## 13. Dados fictícios para os mockups

Use dados consistentes entre Lista, Mapa, Gráfico e detalhes. Exemplo para
setembro de 2026, com saldo inicial em 22/09 de **R$ 3.200,00** e gasto diário
planejado de **R$ 20,00**:

| Dia | Movimento do dia | Planejado | Saldo ao fim do dia |
|---|---|---|---|
| 22/09, hoje | Despesa de R$ 100,00 | R$ 20,00 | R$ 3.080,00 |
| 23/09 | Despesa de R$ 80,00 | R$ 20,00 | R$ 2.980,00 |
| 24/09 | Receita de R$ 500,00 | R$ 20,00 | R$ 3.460,00 |
| 25/09 | Fatura de R$ 600,00 | R$ 20,00 | R$ 2.840,00 |
| 26/09 | Transferência de saída de R$ 200,00 | R$ 20,00 | R$ 2.620,00 |
| 27/09 | Sem movimentação | R$ 20,00 | R$ 2.600,00 |
| 28/09 | Despesa de R$ 50,00 | R$ 20,00 | R$ 2.530,00 |
| 29/09 | Sem movimentação | R$ 20,00 | R$ 2.510,00 |
| 30/09 | Receita de R$ 1.000,00 | R$ 20,00 | R$ 3.490,00 |

Reserva mínima: **R$ 1.000,00**. Simulação simples: despesa adicional de
**R$ 300,00 em 24/09**, em uma parcela. No fim de setembro, o saldo simulado é
**R$ 3.190,00**, contra **R$ 3.490,00** da projeção original.

Esses números cobrem apenas o trecho de setembro. Se a comparação mostrar 90
dias, complete a série fictícia antes de calcular e apresentar os resultados
desse período. Não rotule o saldo de setembro como saldo final de 90 dias.

Crie também uma variante de risco com dados coerentes e uma variante de saldo
negativo. Todos os valores são demonstrativos, sem dados pessoais reais.

## 14. Entrega esperada no Figma

- Tela principal nos modos Lista, Mapa e Gráfico.
- Resumo recolhido e expandido.
- Formulário de simulação, validação de erro e teclado aberto.
- Simulação ativa, comparação e edição do cenário.
- Planejamento, contas/orçamento e detalhes do dia.
- Estados de risco, vazio e carregamento.
- Tema escuro e adaptação para tela menor e texto ampliado.
- Componentes reutilizáveis com variantes: seletor de modo, linha diária,
  célula do mapa, campo, botão, aviso, modal e comparação de valores.
- Auto Layout, estilos de texto, variáveis de cores e componentes nomeados.
- Protótipo com troca de modos, navegação do período, abrir/fechar detalhes,
  aplicar/editar/encerrar simulação e abrir planejamento.

Apresente uma direção visual principal consistente. Anote as decisões de
hierarquia e rolagem para facilitar a implementação posterior.

## 15. Checklist para aprovar a proposta

- A projeção tem mais presença visual que seus controles?
- É possível consultar vários dias sem primeiro rolar uma pilha de resumos?
- A Lista preserva dia à esquerda, movimentações no centro e saldo à direita?
- Lista, Mapa e Gráfico parecem pertencer à mesma tela?
- O período de cada saldo está claro?
- Simulação, planejamento e detalhes seguem a identidade do aplicativo?
- É fácil distinguir cenário simulado de projeção original, inclusive após rolar?
- Valores grandes, textos ampliados e tema escuro continuam legíveis?
- Informações secundárias estão acessíveis sem ficarem todas expostas?
- O design evita criar funcionalidades financeiras não descritas neste briefing?

**Prioridade final: preservar a leitura financeira da Lista preferida pelo
usuário e reduzir a competição visual ao redor da projeção.**
