---
data: 2026-09-30
projeto: horizonte-rn
tipo: arquitetura
tags:
  - react-native-web
  - cloud-sync
  - supabase
  - offline-first
  - ci-cd
autor: antigravity
---

# Proposta de Arquitetura: Horizonte Híbrido (Cloud Sync + Web)

## 1. Visão Geral da Nova Arquitetura
Para que o projeto **Horizonte** suporte uma interface Web integrada em tempo real aos dados do aplicativo Mobile (sem perder a robustez do React Native), a arquitetura precisará evoluir de **Estritamente Local (AsyncStorage)** para **Híbrida (Offline-First + Cloud Sync)**.

Neste modelo, o aplicativo continuará funcionando sem internet (lendo e gravando em um banco de dados local robusto), mas um serviço em background sincronizará essas alterações com um Backend na Nuvem (como Supabase ou Firebase) assim que a conexão for reestabelecida. A versão Web consumirá a mesma nuvem.

---

## 2. Diagrama da Arquitetura Proposta

```mermaid
flowchart TD
    classDef ui fill:#4F46E5,stroke:#312E81,stroke-width:2px,color:#fff;
    classDef logic fill:#10B981,stroke:#047857,stroke-width:2px,color:#fff;
    classDef storage fill:#F59E0B,stroke:#B45309,stroke-width:2px,color:#fff;
    classDef cloud fill:#0284C7,stroke:#0369A1,stroke-width:2px,color:#fff;
    classDef infra fill:#9333EA,stroke:#7E22CE,stroke-width:2px,color:#fff;

    subgraph Plataformas["Plataformas (Mesma Base de Código Expo)"]
        Mobile["Mobile (iOS/Android)<br>React Native"]:::ui
        Web["Navegador (Desktop/Mobile)<br>React Native Web"]:::ui
    end

    subgraph CamadaLogica["Camada de Lógica de Negócios (Domain)"]
        SyncManager["SyncManager<br>Controlador de Sincronização"]:::logic
        Store["useStore.ts or useSavingsGoals.ts<br>Matemática Financeira e Estado Local"]:::logic
    end

    subgraph CamadaDadosLocal["Camada de Persistência Local (Offline)"]
        LocalDB["Banco de Dados Local<br>(WatermelonDB ou SQLite)<br>Substitui o AsyncStorage"]:::storage
    end

    subgraph Nuvem["Infraestrutura de Nuvem (Backend)"]
        CloudDB["Backend as a Service (BaaS)<br>(Supabase / Firebase)<br>PostgreSQL + Auth"]:::cloud
    end

    %% Relações de Consumo
    Mobile -->|Renderiza UI| Store
    Web -->|Renderiza DOM HTML/CSS| Store
    
    %% Fluxo de Dados
    Store -->|Lê/Grava instantaneamente| LocalDB
    LocalDB <-.->|Observa mudanças| SyncManager
    SyncManager <-->|Sincronização Bidirecional REST/WebSocket| CloudDB
```

---

## 3. O Mecanismo de Sincronização (Cloud Sync)

A substituição do `AsyncStorage` puro é fundamental. Ferramentas como o **WatermelonDB** (ou bibliotecas locais com sync) passam a ser o coração do app:

1. **Atualização Otimista (Optimistic UI):** Quando o usuário adiciona uma transação, o app salva instantaneamente no banco local (SQLite/WatermelonDB) e atualiza a tela na hora. O usuário não vê "telas de carregamento".
2. **Background Sync:** O `SyncManager` detecta a mudança local e, silenciosamente, envia essa transação para o Supabase (Cloud).
3. **Resolução de Conflitos:** Se o usuário fez uma alteração no Celular (offline) e outra no Computador (Web), a Nuvem atua como juiz baseada em *timestamps* (quem alterou por último vence, ou merges complexos).
4. **Interface Web:** Na web, o app fará consultas quase diretas ao banco em nuvem (ou usará cache no `localStorage`/`IndexedDB` do navegador).

---

## 4. O Build e Deploy da Interface Web (React Native Web)

O ecossistema **Expo** faz o trabalho pesado de converter os componentes `<View>` e `<Text>` do Mobile em tags reais do navegador (`<div>`, `<span>`, `CSS flexbox`). Como será o processo de CI/CD (Continuous Integration / Continuous Deployment)?

### Esteira Mobile (Mantida via Expo EAS)
O processo não muda para as lojas de aplicativos:
1. Desenvolvedor roda `eas build -p ios` / `eas build -p android`.
2. Os servidores da nuvem do Expo compilam o código nativo.
3. Gera-se o `.ipa` (Apple) e `.aab` (Google) e são enviados para as respectivas lojas via `eas submit`.

### Esteira Web (Nova Integração com Vercel ou Netlify)
Diferente das lojas de apps que exigem binários compilados, a Web precisa de arquivos estáticos (HTML, JS, CSS). A esteira seria estruturada da seguinte forma:

```mermaid
sequenceDiagram
    participant Git as GitHub / Repositório
    participant Vercel as Vercel / Netlify (Hospedagem Web)
    participant Expo as Expo CLI (Compilador Web)
    participant User as Usuário Final

    Git->>Vercel: Push na branch 'main' dispara o build
    Vercel->>Expo: Executa 'npx expo export -p web'
    Expo-->>Vercel: Gera a pasta '/dist' (HTML, JS, CSS otimizados)
    Vercel->>Vercel: Publica os arquivos estáticos globalmente (CDN)
    User->>Vercel: Acessa https://meu-horizonte.com
    Vercel-->>User: Entrega o App Web em milissegundos
```

**Passos práticos para a Web:**
* **Comando Local:** Executar `npx expo export --platform web`. Isso pegará todo o código TypeScript e gerará uma pasta `dist/` contendo arquivos prontos para navegadores.
* **Hospedagem (Hosting):** Essa pasta `dist/` pode ser jogada em qualquer serviço de hospedagem estática gratuito e ultra-rápido como **Vercel**, **Netlify**, **AWS S3** ou **GitHub Pages**.
* **Deploy Contínuo:** Configurando a Vercel, toda vez que você der um `git push` no repositório, o site se atualiza automaticamente em questão de 1 a 2 minutos.

---

## 5. Resumo do Impacto Estrutural

1. **Código-Fonte:** Permanece **Único**. A mesma lógica contábil vai rodar no iOS, Android e no Chrome.
2. **Dados:** Migra de "Apenas no Celular" para "Celular + Nuvem" (Exigirá a criação de contas de usuário e Login/Auth no app).
3. **Distribuição:** Mobile continua via App Store/Play Store (usando EAS Build). Web passa a ter entrega instantânea via URL estática (usando Vercel/Netlify).
