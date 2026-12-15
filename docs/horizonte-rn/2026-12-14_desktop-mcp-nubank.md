---
data: 2026-12-14
projeto: horizonte-rn
tipo: documentacao
tags:
  - desktop
  - electron
  - mcp
  - nubank
  - ia
---

# Horizonte Desktop (Electron) + MCP Local + Conciliação Nubank

Guia prático para rodar o **Horizonte** como aplicativo desktop no Windows, conectar seu agente de código/IA via **MCP (`horizonte-mcp`)** e importar/conciliar dados do **Nubank** para detectar e corrigir gaps financeiros.

---

## 1. Onde ficam os dados locais no Windows

Por padrão, o Electron e o servidor `horizonte-mcp` compartilham o mesmo diretório:

```text
%APPDATA%\Horizonte\
├── horizonte-db.json      # Banco principal (formato exato Backup JSON v2.0 — compatível com Android)
├── desktop-state.json     # Histórico de arquivos importados, mapa de deduplicação e lotes de revisão IA
├── inbox\                 # Solte seus arquivos CSV/OFX do Nubank aqui para detecção automática
└── snapshots\             # Últimos 10 snapshots automáticos criados antes de qualquer escrita em lote
```

Para usar um diretório alternativo (ex.: testes ou outra pasta), defina a variável de ambiente:

```powershell
$env:HORIZONTE_DATA_DIR = "C:\caminho\customizado\Horizonte"
```

---

## 2. Como rodar o App Desktop no Windows

### Modo Desenvolvimento (com hot-reload)

```powershell
npm run desktop:dev
```

O comando sobe o Expo Web (`http://localhost:8081`), compila `desktop/main.ts` e `desktop/preload.ts` e abre a janela nativa Electron com Sidebar Desktop e atualização em tempo real quando o MCP modifica o banco ou cria um lote de revisão.

### Build de Distribuição Windows (`.exe` instalador + portátil)

```powershell
npm run desktop:build
```

Gera o bundle estático Web (`dist-web/`), compila Electron (`dist/desktop/`) e MCP (`dist/mcp/server.js`) e empacota o instalador NSIS + executável portátil em `release/`.

---

## 3. Como compilar e registrar o servidor MCP (`horizonte-mcp`)

Compile o bundle standalone do servidor MCP:

```powershell
npm run mcp:build
```

O binário final fica em `C:\Users\Usuario\projetos\horizonte-rn\dist\mcp\server.js` (transport **stdio**).

> **Importante:** cada cliente/harness de IA possui seu próprio arquivo de configuração MCP. Adicione a entrada `horizonte` no arquivo do harness que você estiver usando:

### Exemplo padrão (`mcpServers` — Antigravity / Claude Code / Cursor)

```json
{
  "mcpServers": {
    "horizonte": {
      "command": "node",
      "args": ["C:/Users/Usuario/projetos/horizonte-rn/dist/mcp/server.js"]
    }
  }
}
```

### Exemplo OpenCode (`opencode.json`)

```json
{
  "mcp": {
    "horizonte": {
      "type": "local",
      "command": ["node", "C:/Users/Usuario/projetos/horizonte-rn/dist/mcp/server.js"],
      "enabled": true
    }
  }
}
```

---

## 4. Tools MCP disponíveis para seu agente de IA

### Leitura, Importação e Diagnóstico (somente leitura)
| Tool | Função |
|---|---|
| `horizonte_get_overview` | Contas, saldos líquidos, total em aberto por cartão, metas, planejamento e lotes pendentes |
| `horizonte_query_transactions` | Busca filtrada por conta, período (`YYYY-MM-DD`), tipo, método (`debito`/`credito`), `paid`, valor e texto |
| `horizonte_get_projection` | Executa o motor de projeção diária (30/60/90 dias), menor saldo, data crítica e drivers de risco |
| `horizonte_simulate_scenario` | Simula nova despesa/receita (inclusive parcelada no cartão) sem alterar dados |
| `horizonte_list_inbox_files` | Lista arquivos `.csv` e `.ofx` disponíveis em `%APPDATA%\Horizonte\inbox\` |
| `horizonte_parse_nubank_file` | Faz parsing de CSV de Fatura, CSV de NuConta ou OFX e opcionalmente pré-concilia e propõe lote |
| `horizonte_analyze_gaps` | Diagnostica divergência de saldo (`balance_gap`), atrasados pendentes, parcelas futuras ausentes, risco de bitributação em fatura, metas dessincronizadas e risco nos próximos 90 dias |
| `horizonte_list_review_batches` | Lista lotes de revisão (`pending`, `applied`, `rejected`) |

### Escrita Segura (Staging + Snapshot Automático + Rollback)
| Tool | Função |
|---|---|
| `horizonte_propose_changes` | Cria um **Lote de Revisão** com justificativa por ação e impacto simulado — aparece instantaneamente na tela **Conciliação & IA** do Desktop |
| `horizonte_apply_review_batch` | Aplica um lote revisado (inteiro ou subset de ações) criando snapshot automático antes da escrita atômica |
| `horizonte_reject_review_batch` | Rejeita um lote pendente |
| `horizonte_rollback_snapshot` | Lista snapshots salvos ou restaura um snapshot específico |
| `horizonte_backup_v2` | Exporta ou importa arquivo **Backup JSON v2.0** (100% compatível com o Horizonte Android) |

---

## 5. Fluxo recomendado com Nubank + Agente de IA

1. **Exportar do Nubank:**
   - **Cartão de Crédito:** exporte a fatura em **CSV** (ou **OFX**).
   - **NuConta:** exporte o extrato mensal em **CSV** ou **OFX** (o OFX traz `<LEDGERBAL>`, permitindo checar a divergência exata do saldo!).
2. **Soltar na `inbox\`:** jogue os arquivos em `%APPDATA%\Horizonte\inbox\` (ou clique em **Pasta inbox Nubank** na barra lateral do app).
3. **Pedir análise ao agente:** ex.: *"Analise os arquivos novos da inbox do Horizonte, cruze com minha NuConta e meu Cartão Nubank, me explique os gaps e proponha um lote de correções para eu revisar."*
4. **Revisar no App Desktop:** abra **Conciliação & IA → Revisão IA**, veja o impacto no saldo e na projeção de 90 dias, marque/desmarque cada ação e clique em **Aplicar selecionados**. Se precisar voltar atrás, clique em **Desfazer último lote**.
5. **Troca com o Android:** use **Sync Wi-Fi** (abaixo) ou **Backup v2.0** (`horizonte_backup_v2`) para manter celular e PC alinhados.

---

## 6. Sincronização Direta via Wi-Fi / LAN (Desktop ↔ Android)

Em vez de exportar e transferir arquivos `.json` manualmente, você pode sincronizar direto pela rede local (Wi-Fi ou Tailscale):

1. **No Desktop (Electron):** abra **Sync Wi-Fi** na barra lateral e clique em **Ativar Sync Wi-Fi**.
   - Na 1ª vez no Windows, permita o acesso em **Redes privadas** no Windows Defender Firewall (nunca em redes públicas).
   - O Desktop exibe os **IPs disponíveis** (Wi-Fi e Tailscale) e um **PIN de 6 dígitos** (auto-desliga após 15 min de inatividade).
2. **No Android:** abra **Menu → Sync Wi-Fi (Desktop ↔ Celular)**, informe o **IP:Porta** e o **PIN de 6 dígitos** no 1º pareamento.
   - O celular salva um **token persistente** + histórico dos últimos 5 IPs usados.
   - **Trocou de rede Wi-Fi no notebook?** Se o IP anterior não responder, o celular abre automaticamente o campo **"Novo IP do Desktop"** mantendo o mesmo token — basta informar o IP da nova faixa sem redigitar o PIN.
3. **Modos de sincronização (sempre com prévia antes de aplicar):**
   - **Mesclar Inteligente (Recomendado):** junta lançamentos novos do celular com a base conciliada do Desktop, recalculando saldos correntes sem nunca tocar `balance` de cartão de crédito.
   - **Desktop → Celular:** espelha o banco do PC para o celular (ideal logo após conciliar Nubank/IA).
   - **Celular → Desktop:** envia o estado do celular para o PC (com snapshot automático `before-lan-sync` salvo antes de gravar).
4. **Atualizar o APK no celular:** para ativar o Sync Wi-Fi no Android (incluindo o plugin `withLanCleartextTraffic`), gere e instale o novo APK com `npm run build:release` (e atualize o executável Desktop com `npm run desktop:build`).
