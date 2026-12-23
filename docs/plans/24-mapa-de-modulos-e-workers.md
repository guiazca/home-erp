# Mapa de módulos e workers paralelos

**Estado:** estrutura inicial criada. Cada módulo tem a pasta e um `README.md` com objetivo,
limites, comandos e ficheiros partilhados. **Não há código de funcionalidade, rotas nem testes
novos**, porque não há lógica a testar. Exceções: Video Downloader (secção 3.2) não tem pasta.

**Regras que valem para todos os workers:** [AGENTS.md](../../AGENTS.md), [ADR-0007](../decisions/ADR-0007-pnpm-workspaces-monorepo.md)
(monorepo pnpm), [ADR-0044](../decisions/ADR-0044-gestao-de-estado-no-frontend.md) (estado do
frontend), [ADR-0045](../decisions/ADR-0045-ferramenta-e2e.md) (E2E) e
[ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md) (Storybook e acessibilidade).
Cada worker trabalha numa worktree própria e numa branch própria (`feat/`, `fix/`, `docs/`…).

---

## 1. Comandos comuns (já existem)

| Objetivo | Comando |
| --- | --- |
| Instalar dependências | `pnpm install` |
| Tudo rápido (geração, segredos, lint, tipos, testes) | `pnpm check:quick` |
| Build completo | `pnpm build` |
| Testes de um pacote | `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/mcp-server test`, `pnpm --filter @home-erp/backup-agent test` |
| Testes de integração da API | ver `apps/api/INTEGRATION_TESTS.md` e `apps/api/vitest.integration.config.ts` |
| Lint | `pnpm lint` (raiz) |
| Tipos | `pnpm typecheck` (raiz) |
| Formatação | `pnpm format:check` |
| E2E web | `pnpm test:e2e` (`scripts/e2e/run.mjs`) |
| Base de dados de desenvolvimento | `pnpm db:up`, `pnpm db:migrate`, `pnpm db:seed` |

**Limites de cobertura:** [ADR-0031](../decisions/ADR-0031-medicao-de-cobertura.md).

---

## 2. Pacotes e localizações existentes (reutilizar)

| Pacote / app | Localização | Papel |
| --- | --- | --- |
| API (NestJS) | `apps/api/src/<modulo>/` | 38 módulos de domínio; cada um segue interface → application → domain → infrastructure, na medida da necessidade |
| Web (React + Vite) | `apps/web/src/pages`, `apps/web/src/ui`, `apps/web/src/lib` | Ecrãs, componentes e utilitários. Storybook em `apps/web/storybook-static` |
| i18n | `packages/i18n` (`src`, `locales`) | Textos de interface. Todo o texto novo passa por aqui |
| MCP | `apps/mcp-server/src` | **Já existe.** Não se cria outro servidor MCP ([ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md), [ADR-0038](../decisions/ADR-0038-escrita-mcp-por-permissao.md)) |
| Backup | `apps/backup-agent` | Agente de backup. Não é alvo de módulos novos |

---

## 3. Mapa dos módulos

Para cada módulo: **issue** (existente, aberta ou fechada), **localização prevista**,
**dependências** e **estado**. Nenhum destes módulos tem issue aberta; as issues indicadas
são as que já descrevem o projeto.

### 3.1 Central de e-mails

- **Issue:** [#4](https://github.com/guiazca/home-erp/issues/4) (fechada; planeamento e primeira microetapa).
- **Localização prevista:** `apps/api/src/mailbox/` (backend) e `apps/web/src/pages/email/` (ecrã). Por confirmar pelo proprietário.
- **Dependências:** identidade e household ([ADR-0020](../decisions/ADR-0020-access-control.md)); OAuth individual por conta (ainda não desenhado).
- **Limites da issue #4:** não ligar Gmail/Outlook, não pedir tokens, não ler nem apagar e-mails, não criar armazenamento de credenciais nem sincronização.
- **Estado:** só estrutura. A integração com contas precisa de nova autorização.

### 3.2 Video Downloader

- **Issue:** **nenhuma.** Precisa de issue antes de qualquer código.
- **Localização prevista:** por decidir. Não tem dependências no financeiro. Pode ser módulo da API ou ferramenta separada.
- **Pendência:** o âmbito legal e de termos de serviço das plataformas de origem tem de ser definido pelo proprietário antes de qualquer desenho. Não há nada implementado nem preparado para descarregar conteúdo.

### 3.3 Seguidor de preços

- **Issue:** [#26](https://github.com/guiazca/home-erp/issues/26) (fechada, «[Novo projeto] Seguidor de preços»).
- **Localização prevista:** `apps/api/src/price-tracking/` (domínio próprio) e `apps/web/src/pages/precos/`.
- **Relação:** a issue [#34](https://github.com/guiazca/home-erp/issues/34) sugere reutilizar o motor de monitorização. Este mapa **não** decide essa reutilização: fica como decisão a tomar com o primeiro módulo que a precisar.
- **Dependências:** nenhuma com o financeiro.

### 3.4 Perfil do utilizador e seletor de módulos

- **Issue:** [#29](https://github.com/guiazca/home-erp/issues/29) (fechada, «Futuro · transversal»).
- **Localização:** a parte de perfil e preferências já existe e está coberta por [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md) (pessoas, titularidade, convites). Não se cria um módulo paralelo.
- **Seletor de módulos:** ainda não tem localização própria. Deve ser uma camada transversal (registo de módulos ativos), sem dependências do financeiro. Decisão de arquitetura, a tomar em ADR se alterar fronteiras de módulo ([AGENTS.md](../../AGENTS.md)).
- **Pendência:** a regra de visibilidade entre membros do household já está em [ADR-0046](../decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md) e não deve ser redefinida aqui.

### 3.5 Monitor de jogos e promoções

- **Issue:** [#34](https://github.com/guiazca/home-erp/issues/34) (fechada, «Monitor de preços e jogos grátis»).
- **Estado da issue:** «Não iniciar implementação, investigação técnica ou alterações de código até nova orientação do proprietário.** Esta preparação só avança com a orientação dada na tarefa de setup; confirmar antes de criar código.
- **Localização prevista:** domínio próprio, separado do seguidor de preços (`apps/api/src/game-deals/`).

### 3.6 Avaliação da gestão de estado do frontend

- **Issue:** [#155](https://github.com/guiazca/home-erp/issues/155) (fechada).
- **Decisão já tomada:** [ADR-0044](../decisions/ADR-0044-gestao-de-estado-no-frontend.md), aceite a 19/12/2026. Mantém TanStack Query para dados do servidor e não adota Redux Toolkit por agora.
- **Trabalho restante:** nenhum nesta preparação. Não instalar Redux, Zustand nem outra biblioteca. Qualquer revisão é nova ADR.

### 3.7 Integração MCP com ChatGPT

- **Issue:** [#65](https://github.com/guiazca/home-erp/issues/65) (fechada, «Futuro módulo: servidor MCP»).
- **Localização:** `apps/mcp-server` (já existe). Não se cria outro servidor.
- **Dependências:** [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md) (aceite) e [ADR-0038](../decisions/ADR-0038-escrita-mcp-por-permissao.md) para escrita.
- **Pendência:** existe uma branch de trabalho de MCP remoto para ChatGPT (`feat/mcp-remote-chatgpt`) noutra worktree. **Não é tocada por esta preparação.** Antes de iniciar um worker para este módulo, confirmar com o proprietário quem a conclui.

---

## 4. Ficheiros partilhados que exigem coordenação

Estes ficheiros são alterados por quase todos os módulos. Um worker que os toque deve
fazê-lo em commits pequenos e rebasear antes do PR.

| Ficheiro | Porque é partilhado | Regra |
| --- | --- | --- |
| `apps/api/src/app.module.ts` | Registo de todos os módulos da API | Adicionar uma linha por módulo; não reordenar |
| `apps/web/src/App.tsx` | Rotas de todos os ecrãs | Adicionar rotas; não alterar as existentes |
| `apps/web/src/lib/api.ts` | Cliente HTTP partilhado | Só acrescentar; a divisão do ficheiro é um passo próprio ([proposta #103](../plans/22-organizacao-do-monorepo-proposta.md)) |
| `packages/i18n/locales/*` | Textos de todas as interfaces | Chaves novas no fim do módulo; nunca reescrever chaves existentes |
| `package.json` (raiz) e `pnpm-lock.yaml` | Scripts e dependências | Dependências novas precisam de aprovação ([AGENTS.md](../../AGENTS.md)) |
| `pnpm-workspace.yaml` | Lista de pacotes | Só muda se um pacote novo for aprovado |
| `apps/api/prisma/schema.prisma` e `migrations/` | Modelo de dados | Migrações **aditivas**; nunca alterar migrações já aplicadas |
| `.github/workflows/ci.yml` | CI | Alterar só com aprovação, por causa da cadeia de validação |
| `docs/plans/00-roadmap.md` | Estado dos módulos | Atualizar só a linha do módulo do próprio worker |

---

## 5. Estrutura criada e o que falta

**Criado:**

- `apps/api/src/mailbox`, `price-tracking`, `game-deals`, `module-registry`
- `apps/web/src/pages/email`, `precos`, `jogos`

Cada pasta tem apenas `README.md`. Não há rotas, endpoints, testes nem alterações em `app.module.ts`, `App.tsx` ou `packages/i18n`.

**Falta decidir:**

1. Video Downloader: não tem issue nem âmbito legal definido. Sem pasta até o proprietário definir.
2. Issues para o seletor de módulos e para o Video Downloader.
3. Quem conclui a branch `feat/mcp-remote-chatgpt` antes do módulo 3.7.
4. Quando um módulo tiver lógica, o worker associado cria o pacote, as rotas e os testes no seu próprio PR.
