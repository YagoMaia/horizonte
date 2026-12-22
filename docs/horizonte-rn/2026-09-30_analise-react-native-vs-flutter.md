---
data: 2026-09-30
projeto: horizonte-rn
tipo: analise
tags:
  - react-native
  - flutter
  - arquitetura
  - migracao
autor: antigravity
---

# Análise de Arquitetura: React Native vs Flutter para o Projeto Horizonte

## 1. Descrição do Objetivo
O objetivo deste documento é apresentar uma análise comparativa entre manter o projeto **Horizonte** em **React Native (Expo)** ou migrá-lo para **Flutter**. A análise foca nos pontos positivos e negativos de cada tecnologia, considerando a arquitetura atual do app (offline-first, lógica financeira complexa no client-side) e detalha qual seria o plano de ação e impacto caso a migração seja aprovada no futuro.

---

## 2. React Native (Stack Atual)

Atualmente, o projeto utiliza React Native com Expo, TypeScript, Context API e AsyncStorage. O fluxo de dados puramente local e a separação de responsabilidades funciona da seguinte forma:

```mermaid
flowchart TD
    classDef ui fill:#4F46E5,stroke:#312E81,stroke-width:2px,color:#fff;
    classDef logic fill:#10B981,stroke:#047857,stroke-width:2px,color:#fff;
    classDef storage fill:#F59E0B,stroke:#B45309,stroke-width:2px,color:#fff;
    classDef nav fill:#6B7280,stroke:#374151,stroke-width:2px,color:#fff;

    subgraph Navegação
        Router["Navegação App<br>(Expo Router)"]:::nav
    end

    subgraph CamadaUI["Camada de Apresentação (UI)"]
        Saldos["SaldosScreen<br>(Extrato Analítico)"]:::ui
        Cartao["CartaoScreen<br>(Ciclo de Faturas)"]:::ui
        Metas["Telas de Metas<br>(Aportes/Resgates)"]:::ui
    end

    subgraph CamadaLogica["Camada de Lógica de Negócios (Context API)"]
        Store["useStore.ts / StoreContext<br>Single Source of Truth para Transações"]:::logic
        Savings["useSavingsGoals.ts<br>Gerenciador de Metas Financeiras"]:::logic
    end

    subgraph CamadaDados["Camada de Persistência (Offline-First)"]
        AsyncStorage["AsyncStorage<br>Banco de Dados Local (JSON) no Smartphone"]:::storage
    end

    Router --> CamadaUI
    Saldos -->|Lê projeções e despacha gastos| Store
    Cartao -->|Lê faturas e efetua pagamentos| Store
    Metas -->|Lê progresso e realiza depósitos| Savings
    Savings -.->|Sincroniza determinísticamente via tx_| Store
    Store -->|Parse/Stringify JSON local| AsyncStorage
    Savings -->|Parse/Stringify JSON local| AsyncStorage
```

### Pontos Positivos
* **Ecosistema JS/TS:** Acesso ao vasto ecossistema do NPM. O uso do TypeScript já garante uma boa tipagem e segurança (crucial para o sistema financeiro do app).
* **Curva de Aprendizado e Manutenção:** A equipe/desenvolvedor já domina a stack, facilitando manutenções e novas features.
* **Reaproveitamento de Lógica:** Toda a lógica contábil (`useStore.ts`, projeções, fechamento de faturas) já está madura e validada em TypeScript.
* **Expo:** Facilita imensamente o build, testes e deploy, além de permitir atualizações Over-The-Air (OTA).

### Pontos Negativos
* **Performance da Ponte (Bridge):** Embora a Nova Arquitetura amenize isso, o RN ainda depende de comunicação entre a thread JS e nativa, o que pode engasgar em listas gigantes (como um histórico longo de transações).
* **Consistência de UI:** Componentes podem renderizar de forma levemente diferente no iOS e Android, exigindo ajustes finos.
* **Gestão de Dependências:** O ecossistema React Native às vezes sofre com bibliotecas de terceiros desatualizadas ou incompatíveis com novas versões do React/Expo.

---

## 3. Flutter (A Alternativa)

O Flutter utiliza a linguagem Dart e renderiza seus próprios componentes via Skia/Impeller.

### Pontos Positivos
* **Performance Superior e Fluidez:** O Flutter não usa bridge para renderização de UI, oferecendo animações fluidas a 60/120fps nativamente.
* **Consistência Visual (Pixel Perfect):** O app terá exatamente a mesma aparência e comportamento tanto no iOS quanto no Android, eliminando problemas de fragmentação de UI.
* **Dart e Tipagem:** Dart é uma linguagem fortemente tipada e "sound null safe", o que é excelente para evitar erros em tempo de execução, especialmente em cálculos financeiros.
* **Ótimas Soluções Offline-First:** O ecossistema possui bancos locais extremamente rápidos e robustos, como `Isar` ou `Hive`, que superam o `AsyncStorage` em performance para grandes volumes de dados.

### Pontos Negativos
* **Curva de Aprendizado (Dart):** Necessidade de aprender uma nova linguagem e novos paradigmas de gerenciamento de estado (Riverpod, BLoC, Provider, etc).
* **Reescrita Total (Big Bang):** Não é possível reaproveitar o código TypeScript. Toda a complexa lógica de domínio financeiro precisaria ser reescrita e re-testada.
* **Tamanho do App:** Apps em Flutter tendem a ser ligeiramente maiores em MB no download inicial devido à inclusão da engine de renderização.

---

## 4. Impacto da Migração

A migração de React Native para Flutter representaria uma **reescrita completa (rewrite)** do aplicativo. 

**Riscos Envolvidos:**
1. **Regressão na Lógica de Negócios:** O maior risco é introduzir bugs na matemática contábil, no ciclo de faturas do cartão ou no sincronismo das metas de economia durante a tradução de TS para Dart.
2. **Tempo e Custo:** Interrupção no lançamento de novas funcionalidades no app atual enquanto o novo app é construído.
3. **Migração de Dados (Produção):** Se houverem usuários reais com dados no AsyncStorage, fazer com que o novo app nativo em Flutter leia e migre esses dados locais antigos exige plugins específicos de ponte nativa (Kotlin/Swift), o que é complexo e arriscado.

**Benefícios Potenciais:**
1. UI mais responsiva e fluida (especialmente em listas grandes).
2. Possibilidade de substituir o `AsyncStorage` por um banco de dados local mais performático e tipado (como o Isar), melhorando consultas complexas e filtragens de extratos analíticos.

---

## 5. Plano de Ação (Caso a migração seja aprovada)

Caso a decisão seja prosseguir com Flutter, o plano deve focar na mitigação de riscos lógicos.

### Fase 1: Prova de Conceito (PoC) da Camada de Dados
* **Ação:** Criar um projeto Flutter vazio e implementar apenas o núcleo de dados.
* **Tarefas:**
  * Escolher a solução de persistência (Recomendado: `Isar` ou `Hive` substituindo o `AsyncStorage`).
  * Traduzir as estruturas de dados de `constants/types.ts` para classes/modelos Dart.
  * Implementar os métodos CRUD básicos de Transações e Metas para validar a performance local.

### Fase 2: Portabilidade da Lógica de Negócios (Domain)
* **Ação:** Traduzir a lógica principal (equivalente ao `useStore.ts` e `useSavingsGoals.ts`) sem estar acoplada à UI.
* **Tarefas:**
  * Escolher o gerenciamento de estado (Recomendado: `Riverpod` ou `BLoC`).
  * Reescrever funções críticas: cálculo de saldo futuro, fechamento de fatura de cartão e sincronização determinística de depósitos/saques de metas.
  * **Validação:** Escrever testes unitários em Dart que garantam que os cálculos geram as exatas mesmas saídas que o sistema original em TypeScript.

### Fase 3: Prototipação da Interface (UI)
* **Ação:** Desenvolver as telas principais de visualização.
* **Tarefas:**
  * Recriar o tema (`constants/theme.ts`) usando o `ThemeData` do Flutter.
  * Desenvolver a tela de visualização do extrato (`SaldosScreen`) e ciclo do cartão (`CartaoScreen`).

### Fase 4: Substituição e Homologação
* **Ação:** Integração final e testes de regressão paralelos.
* **Tarefas:**
  * Refinar a navegação completa do app.
  * Testar cenários offline-first extensivamente (aplicativo fechado e aberto repetidas vezes).
  * Criar a camada nativa de leitura/migração do `AsyncStorage` antigo para usuários existentes.

---

## 6. Cenário de Expansão: Integração Web e Sincronização em Nuvem

Se o roadmap do projeto incluir a expansão para uma **Plataforma Web** integrada aos dados do mobile, os requisitos arquiteturais mudam drasticamente:

### O Desafio dos Dados (Offline-First vs Cloud Sync)
Como o Horizonte armazena dados localmente via `AsyncStorage`, para que a web e o mobile enxerguem as mesmas informações:
* É obrigatória a introdução de um **Backend na Nuvem** (ex: Supabase, Firebase ou API REST customizada).
* A arquitetura deve evoluir para um modelo *Cloud Sync* (salva no cache local para funcionar sem internet, mas sincroniza em background quando houver conexão). A camada do `useStore.ts` sofrerá grandes adaptações.

### React Native Web vs Flutter Web
* **🏆 Vantagem do React Native (Expo):** O Expo possui suporte nativo ao **React Native Web**. O código TypeScript gera HTML e CSS reais. Isso garante excelente indexação no Google (SEO), acessibilidade e o comportamento natural de um site. Você reaproveitará a enorme maioria da sua lógica e componentes de UI.
* **⚠️ O Desafio do Flutter Web:** O Flutter compila para web renderizando a tela em um `<canvas>` (ou WebGL/Wasm) em vez de usar a árvore DOM do HTML. O resultado é visualmente idêntico ao app mobile, mas prejudica massivamente o SEO, afeta a acessibilidade e passa a sensação engessada de um "emulador" dentro do navegador. Além disso, o download inicial (bundle) costuma ser bem mais pesado.

### Abordagem Híbrida: Mobile em Flutter + Web em React
Uma alternativa estratégica seria tentar usar o "melhor dos dois mundos": migrar o aplicativo mobile para Flutter (buscando a fluidez e performance nativa extrema) e criar o portal Web do zero em React.js / React Native Web (para garantir SEO e acessibilidade impecáveis).

**O Impacto dessa decisão (Trade-offs):**
* **Duplicação da Base de Código:** O maior benefício das tecnologias cross-platform (escrever uma vez e rodar em tudo) é jogado fora. O projeto passa a ter duas bases de código completamente separadas, escritas em linguagens diferentes (Dart para o celular, TypeScript para a web).
* **Manutenção e Lógica Dobrada:** Toda a complexa lógica contábil (`useStore.ts`, cálculos de fatura, estornos, metas) deverá ser codificada, testada e atualizada **duas vezes**. Qualquer nova feature exige esforço dobrado de engenharia.
* **Custo Operacional e de Equipe:** Exigirá que os desenvolvedores naveguem constantemente entre dois paradigmas (Widgets/Bloc no Flutter vs Componentes/Context no React). É um modelo viável para grandes empresas (com esquadrões de mobile e web separados), mas um "anti-pattern" logístico brutal para times enxutos.

**Conclusão deste cenário:** A necessidade de um portal web integrado inclina a decisão logística fortemente para a **permanência no ecossistema React Native** (uma única base de código TS para todos os ambientes). A separação (Mobile Flutter / Web React) gera um gargalo de manutenção que raramente compensa para aplicativos de gestão financeira gerenciados por equipes reduzidas.

---

## 7. Recomendação Arquitetural

Salvo se houver **problemas críticos e insolúveis de performance na UI atual** (engasgos severos que não podem ser resolvidos usando estruturas como `FlashList` da Shopify), a recomendação é **manter o ecossistema React Native**, para preservar o investimento massivo já feito na complexa lógica de domínio financeiro (TS/Context).


## 8. Impacto na Infraestrutura (CI/CD e Distribuição)

Migrar para o Flutter não afeta apenas o código do aplicativo, mas também remove a dependência atual da excelente infraestrutura do **Expo**, exigindo a reconstrução da esteira de deploy:

* **Fim do EAS Build:** O projeto atual utiliza a nuvem do Expo para compilar o app para iOS e Android de forma simplificada. No Flutter, será necessário migrar para provedores de CI/CD alternativos (como Codemagic, Bitrise ou GitHub Actions com Fastlane) para automatizar a geração e assinatura dos binários (.apk, .aab, .ipa).
* **Perda do Over-The-Air (OTA) Nativo:** O ecossistema React Native (via Expo EAS Update ou CodePush) permite enviar correções de código (JS) diretamente para o dispositivo do usuário em minutos, sem passar pela revisão das lojas (Apple/Google). O Flutter, por ser compilado diretamente em código de máquina (AOT), não possui esse recurso oficialmente. Para ter algo similar, seria necessário adquirir ferramentas de terceiros recentes, como o *Shorebird*.
* **Custo Oculto (DevOps):** Refazer a automação de publicação nas lojas de aplicativo, gerenciar os certificados de segurança e reconfigurar fluxos nativos fora da bolha de proteção do Expo exigirá um tempo considerável da equipe focado puramente em DevOps mobile.

---

## 9. Referências e Leituras Recomendadas

Para auxiliar na sua pesquisa mais aprofundada sobre a decisão arquitetural, considere os seguintes artigos comparativos detalhados sobre as duas tecnologias (conteúdos analisados na íntegra via extração web):

* **[F-Team: Qual é melhor, Flutter ou React Native?](https://www.fteam.dev/qual-e-melhor-flutter-ou-react-native/)**
  * **Principais Insights:** Focado na visão de negócio e adoção, ressalta como o Flutter (com Dart compilado) ganhou tração rápida pela fluidez a 60 FPS e consistência visual. Porém, pondera que o React Native ainda tem enorme vantagem no reaproveitamento de desenvolvedores web devido à popularidade esmagadora do ecossistema JavaScript/TypeScript.
* **[Código Fácil: Flutter vs React Native](https://codigofacil.com.br/flutter-vs-react-native/)**
  * **Principais Insights:** O texto foca bastante na diferença da arquitetura de renderização. Destaca que o Flutter não usa ponte (bridge) e desenha cada pixel nativamente via engine própria, o que o torna ideal para interfaces altamente customizadas e animadas. Em contrapartida, pontua que a curva de aprendizado do Dart é o maior desafio para equipes já consolidadas em React/JS.
* **[Hackr.io: React Native vs Flutter](https://hackr.io/blog/react-native-vs-flutter)**
  * **Principais Insights:** Um comparativo profundo que corrobora a superioridade de performance de renderização do Flutter (out-of-the-box), mas exalta o ecossistema maduro de bibliotecas e o paradigma de interface do React Native (que utiliza as Views verdadeiramente nativas de cada SO). Também menciona as tendências futuras, apontando que ambos continuam evoluindo fortemente.
