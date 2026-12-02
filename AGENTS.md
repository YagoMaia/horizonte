# Instruções para Agents — Horizonte (`horizonte-rn`)

> Projeto pessoal. Regras gerais de desenvolvimento ficam na skill `dev-standards`; este arquivo registra contexto, runtime, pointers e regras específicas deste repositório.

---

## Contexto do projeto

- Projeto: **Horizonte** (`horizonte-rn`)
- Tipo: aplicativo pessoal de gestão financeira **offline-first** em React Native / Expo (foco Android, com suporte Web)
- Branch base padrão: `main`
- Stack: Expo 52 (`~52.0.0`), React Native `0.76.9`, React `18.3.1`, TypeScript `5.3.3`, Expo Router 4, `@react-native-async-storage/async-storage`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-svg`, `expo-notifications`, `date-fns` e **Jest** (`ts-jest`, `@testing-library/react-native`, `fast-check`).

### Referências do repositório (carregar sob demanda)

- Arquitetura, persistência e fluxos de dados: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Regras de domínio financeiro (contas, cartões, faturas, parcelas, projeção e metas): [docs/DOMINIO_FINANCEIRO.md](docs/DOMINIO_FINANCEIRO.md)
- Mapa de diretórios e telas: [docs/MAPA_PROJETO.md](docs/MAPA_PROJETO.md)

---

<!-- BEGIN RUNTIME-AUDIT -->
## Ambiente e runtime

- Linguagem principal: TypeScript
- Runtime local observado: Node.js 24 (`v24.14.0`). Arquivo de versão (`.nvmrc` / `.node-version` / `engines.node`): **não identificado** (conferir `node --version` antes dos gates).
- Gerenciador de pacotes: **npm** (`11.9.0`, lockfile oficial: `package-lock.json`).
  - Nota: o repositório ainda contém arquivos legados de pnpm (`pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`); usar **npm** e não remover nem regenerar lockfiles sem confirmação humana.
- Sistema operacional local esperado: Windows/PowerShell.

### Comandos de validação

```powershell
# Conferir ambiente
node --version
npm --version

# Instalação (somente se necessária)
npm ci

# Testes unitários e de UI (Jest)
npm test -- --watchAll=false

# Verificação de tipos
npm run typecheck
```

- Lint: **não identificado** (não há script `lint` no `package.json`).
- Desenvolvimento: `npm start` (Expo), `npm run android` ou `npm run web`.
- Build Android: `npm run prebuild`, `npm run build:debug`, `npm run build:release`.
- Testes Jest não validam módulos nativos de notificações, gestos ou build APK/AAB no dispositivo; mudanças nativas exigem validação em emulador ou aparelho Android.

### Observações para agents

- Conferir `node --version` antes de rodar testes ou builds.
- Não trocar `npm` por `pnpm`/`yarn`/`bun` nem remover/alterar lockfiles sem confirmação humana.
- Não acessar `.env*`, secrets ou diretórios de dependências/build (`node_modules`, `dist`, `build`, `.expo`, `android/build`).
<!-- END RUNTIME-AUDIT -->

---

## Padrões de desenvolvimento

Aplicar a skill `dev-standards` para:

- Conventional Commits em inglês;
- TDD obrigatório (Red → Green → Refactor) para lógica de negócio em `lib/` (`lib/*.test.ts`) e hooks/fluxos críticos em `hooks/` e `__tests__/*.test.tsx`;
- Clean Code, tipagem estrita TypeScript e alterações cirúrgicas;
- executar `npm run typecheck` e `npm test -- --watchAll=false` antes de considerar a tarefa concluída;
- registrar validações não executadas com motivo;
- segurança básica, proteção contra secrets e Definition of Done.

---

## Design, UI e padrões de interação

- Paleta e contraste: usar `constants/theme.ts` (`getThemeColors`, `Colors`, `Layout`) e `hooks/useTheme.ts` (`context/ThemeContext.tsx`).
  - Light padrão: `#F7F4EF` background, `#FFFFFF` card, `#E64A19` primary, `#FFF8F2` hero (adaptativo).
  - Dark padrão: `#171513` background, `#24211E` card, `#FF7043` primary, `#332920` hero.
  - Usar `colors.primaryText` (garantia de contraste WCAG >= 4.5) para textos e ícones sobre superfícies claras/escuras.
- Reaproveitar primitivos de `components/ui/` (`AppButton`, `AppModal`, `FeedbackBanner`, `FormField`, `Motion`, `ScreenState`, `SurfaceCard`).
- Exclusões padronizadas: usar `ConfirmDeleteModal` para confirmações simples e `RecurrenceActionModal` para séries (parcelamentos/recorrências com 2+ ocorrências), mantendo o termo **"Excluir"** (evitar `Alert.alert` nativo para confirmação destrutiva).

---

## Skills úteis

| Skill | Quando usar |
|-------|-------------|
| `dev-workflow` | Implementar/finalizar tarefa com validação e fechamento |
| `dev-standards` | Conventional Commits, TDD, estrutura de código e Definition of Done |
| `agents-runtime-audit` | Auditar e atualizar runtime/comandos deste arquivo |
| `pr-description-github` | Gerar descrição estruturada de PR no GitHub |
| `pr-validation` | Validar criticamente PR/MR por URL |
| `docs-organization` | Criar documentação técnica em `docs/` |

---

## Guardrails

- Nunca hardcodar API keys, tokens ou credenciais.
- Nunca ler ou expor `.env*`, chaves privadas ou arquivos de credenciais.
- Nunca commitar builds, caches, `node_modules` ou backups pessoais.
- Nunca fazer force push em `main`.
- Sempre cobrir mudanças de lógica de negócio (`lib/`, cálculos financeiros, parcelamentos, projeções) com testes novos ou atualizados.
- Não reintroduzir o módulo de **Tags** (removido intencionalmente do projeto).
- Manter sincronização de Metas com transações via prefixos determinísticos `tx_<id>` (aportes) e `tx_withdraw_<id>` (resgates), sem criar depósitos duplicados no `onAdd`.
- Respeitar o ciclo de faturas (`closingDay` / `dueDay`) sem nunca movimentar `account.balance` de contas do tipo `cartao_credito`.
