---
data: 2026-09-21
projeto: horizonte-rn
tipo: documentacao
tags:
  - design-system
  - ux
  - ui
  - figma
autor: Orquestrador Horizonte
---

# Diretrizes de Design do Horizonte (Para a IA do Figma)

Este documento descreve o **Design System e as diretrizes de UX/UI** para o aplicativo *Horizonte*. O aplicativo ajuda usuários a projetar o futuro financeiro através do controle de metas, despesas e fluxo de caixa contínuo. 

Forneça estas instruções para ferramentas de IA do Figma para garantir a geração de layouts, componentes e protótipos consistentes com a identidade visual do sistema desenvolvido em React Native.

---

## 1. Cores e Temas (Paleta Base)
O aplicativo suporta **Light Mode** e **Dark Mode**. A cor primária padrão é um Laranja quente, mas o usuário pode personalizá-la (temos Azul, Verde, Roxo e Preto como opções). Use Laranja (`#E64A19` em Light e `#FF7043` em Dark) para o design principal.

### Light Mode ☀️
*   **Background principal:** `#F7F4EF` (Tom creme, confortável para leitura)
*   **Foreground (Textos):** `#292520` (Cinza escuro/chumbo)
*   **Card / Surfaces:** `#FFFFFF`
*   **Secondary (Botões/Elementos passivos):** `#EEE9E2` (Texto: `#49423B`)
*   **Muted (Textos secundários e apoios):** `#F0EBE5` (Texto: `#75695F`)
*   **Border / Input Stroke:** `#E5DED5`
*   **Primary (Brand):** `#E64A19` (Texto no botão: `#FFFFFF`)
*   **Primary Soft (Cards com highlight):** Laranja primário com 10% de opacidade sobre o card.
*   **Destructive (Erros/Saídas):** `#B73535` (Texto: `#FFFFFF`)
*   **Success (Ganhos/Metas):** `#28734F`
*   **Warning (Transferências/Atenção):** `#97530A`

### Dark Mode 🌙
*   **Background principal:** `#171513`
*   **Foreground (Textos):** `#F8F1E9`
*   **Card / Surfaces:** `#24211E`
*   **Secondary (Botões/Elementos passivos):** `#332E29` (Texto: `#E8DDD2`)
*   **Border / Input Stroke:** `#403830`
*   **Primary (Brand):** `#FF7043` (Texto no botão: `#000000`)
*   **Destructive (Erros/Saídas):** `#FF9791`
*   **Success (Ganhos/Metas):** `#91CDA6`

---

## 2. Tipografia
Como o projeto é em React Native cross-platform, o ideal é usar **Inter** ou as fontes nativas dos sistemas (**San Francisco** no iOS, **Roboto** no Android). 

*   **Títulos de Tela (H1):** Peso 700 (Bold), Tamanho 24-28px.
*   **Títulos de Card (H2):** Peso 600 ou 700 (SemiBold/Bold), Tamanho 18-20px.
*   **Body (Texto padrão):** Peso 400 (Regular) ou 500 (Medium), Tamanho 15-16px.
*   **Muted/Subtext:** Peso 400 (Regular), Tamanho 12-13px. Cor `mutedForeground`.
*   **Números Financeiros (Saldos):** Usar `tabular-nums` ou pesos Bold (700). Para números muito grandes, ajustar escala para que caibam no container sem quebrar a linha.

---

## 3. Layout e Espaçamento (Tokens)
O aplicativo usa os seguintes *Design Tokens* de layout global (`constants/theme.ts`):

*   **Page Padding (Margens laterais):** `20px` (Usar margens amplas para respiro).
*   **Gap Geral (Distância entre cards/seções):** `16px`.
*   **Gap Pequeno (Dentro de componentes):** `8px` ou `12px`.
*   **Card Radius (Arredondamento de superfícies):** `24px` (Superfícies bem arredondadas, aspecto moderno).
*   **Control Radius (Arredondamento de botões/inputs):** `14px`.
*   **Bordas:** Usar `1px` (ou `hairlineWidth`) com a cor `Border` na divisão de listas e preenchimento de inputs.

---

## 4. Componentes Principais (UI Kit)

### 4.1. AppButton
*   **Primary:** Fundo cor `Primary`, Texto cor `PrimaryForeground`, BorderRadius `14px`.
*   **Secondary:** Fundo cor `Secondary`, Texto cor `Foreground`. Usado para ações neutras (ex: editar, cancelar).
*   **Ghost:** Sem fundo, Texto na cor `Primary` ou `Foreground`. Usado em listas ou navegação.

### 4.2. SurfaceCard
*   Painéis ou agrupadores.
*   Fundo cor `Card`, Border `1px solid Border`. Radius `24px`.
*   Padding interno de `20px` (`Layout.page`).

### 4.3. FormField
*   Label posicionado acima do input com texto `Foreground`.
*   Input box com altura de ~50px, border `1px solid Border`, Radius `14px`.
*   Fundo do input na cor de Fundo (`Background`) ou levemente diferenciado (se inserido num card, usa `Card`).

### 4.4. ListItems (Transações)
*   As listas de finanças são compostas por `Rows`. Cada Row tem uma divisão inferior sutil de `1px solid Border`.
*   Dias passados e futuros possuem estilização neutra. O **Dia de Hoje** ("Hoje") ganha um destaque com uma badge sutil e fundo `PrimarySoft` com a tipografia Primária.
*   **Indicadores visuais de lista:** Setas verdes para entrada (`#28734F`), vermelhas para saída (`#B73535`), ícone neutro/amarelo para transferências.

---

## 5. Estrutura das Principais Telas

### 5.1. Tela Principal (Aba Horizonte)
Esta é a tela de projeção de caixa (Dashboard). O objetivo é **NÃO POLUIR** a área visual principal.

1. **Header com Navegação de Meses:** Barra superior simples contendo "Mês Ano" ao centro, e botões `‹` `›` nas laterais para navegar pelos períodos. Um botão discreto de engrenagem no canto acessa as configurações de "reserva de emergência/meta diária".
2. **Faixa de Métricas (Metrics Strip):** Uma faixa muito compacta abaixo dos meses mostrando horizontalmente 4 blocos curtos: 
   * Hoje (Saldo Atual).
   * Entradas (Receitas do mês).
   * Saídas (Despesas + Cartões do mês).
   * Projeção Fim (Previsão do saldo no final de 90 dias).
3. **Card de Simulação (HorizonPlanning):** Um card condicional que, quando **inativo**, é muito fino e convida o usuário a "Simular". Quando **ativo**, se torna um painel em destaque (borda colorida da cor primária) indicando o impacto de uma despesa simulada na linha do tempo.
4. **Navegação (Tabs):** Abas em formato de pílulas para trocar a visualização entre "Lista", "Mapa" e "Gráfico".
5. **Área Útil (Conteúdo):** O espaço abaixo é 100% dedicado à visualização da projeção.

### 5.2. Visualização em Lista (Modo Lista)
*   Scroll infinito.
*   Cada dia tem um bloco lateral marcando a data (ex: 21, Seg), no meio as saídas/entradas agregadas e no canto direito o Saldo Projetado do dia.
*   Para números negativos, usar cor `Destructive`. Positivos, `Success` ou neutro.

### 5.3. Visualização em Mapa (Heatmap)
*   Uma matriz visual ou grid. O Header mostra 3 colunas (Mês 1, Mês 2, Mês 3).
*   O lado esquerdo contém as linhas (Dias 1 ao 31).
*   Cada célula contém o valor do saldo projetado de forma compacta (ex: `1.2K`, `-250`).
*   O fundo da célula usa a cor de semáforo suave (`SuccessLight`, `WarningLight`, `DangerLight`) dependendo se o saldo está sadio, apertado ou no negativo.

### 5.4. Visualização de Gráfico (Chart)
*   Gráfico de linha de projeção no tempo (eixo Y saldo, eixo X datas).
*   Exibe os limites de segurança pontilhados (Linha de Zero - Saldo negativo).
*   O Gráfico possui seletor do período no topo (30, 60 ou 90 dias).
*   Tocar no gráfico abre uma "Label" flutuante ou exibe uma caixa na parte inferior com as despesas daquele ponto do tempo.

---

## 6. Instruções de Interação e Acessibilidade (Direção para a IA do Figma)
*   **Contraste:** A IA deve garantir contraste seguro de WCAG (mínimo 4.5:1) em textos.
*   **Toque:** Elementos clicáveis devem ter pelo menos 44x44px. Ícones de ação (ex: `+` ou engrenagem) precisam de "hit slop" generoso.
*   **Limpeza (De-cluttering):** Mantenha o design minimalista. O Horizonte trata de finanças, a sobrecarga de informações gera ansiedade. Deixe a projeção futura respirar com fundos lisos (`#F7F4EF`) e cards brancos sem excesso de sombras, usando apenas bordas finas para separar os containers.
