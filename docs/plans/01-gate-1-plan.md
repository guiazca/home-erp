# Plano do Gate 1 — Skeleton Executável

**Estado:** proposto; aguarda aprovação do Gate 0
**Pré-requisito bloqueante:** `gh auth refresh -s workflow` executado pelo proprietário

---

## Objetivo

Um clone limpo do repositório tem de conseguir levantar web, API e PostgreSQL, com
health checks a responder, lint e typecheck limpos, testes mínimos a passar e CI
verde.

Nada mais.

## Não-objetivos

Explicitamente fora deste Gate:

- Autenticação funcional — é o Gate 2.
- Qualquer entidade de domínio — é o Gate 3.
- Qualquer lógica de negócio.
- Qualquer dado, sintético ou real, para além do mínimo para um smoke test.
- Design system completo ou ecrãs de produto.
- Backup, produção, TLS ou reverse proxy.

## Escopo

### Monorepo

```
package.json                 scripts na raiz
pnpm-workspace.yaml
tsconfig base
packages/tsconfig            configuração partilhada
packages/eslint-config       regras partilhadas, incluindo fronteiras de módulo
packages/config              constantes partilhadas não secretas
```

### `apps/api`

- NestJS com uma estrutura de módulos vazia mas com as camadas definidas.
- `GET /health/live` e `GET /health/ready`.
- Logs estruturados em JSON para stdout, com correlation ID.
- Tratamento de erros em formato Problem Details.
- Prisma configurado, com uma migration **vazia** aplicada com sucesso.
- Geração de OpenAPI a funcionar, ainda que com um único endpoint.

### `apps/web`

- React + TypeScript + Vite.
- Uma rota, que consulta `/health/ready` e mostra o resultado.
- TanStack Query configurado.
- i18next configurado com um idioma.
- Cliente da API gerado a partir do OpenAPI, com o passo de geração em script.

### `infrastructure/docker`

- `compose.yaml` com `web`, `api` e `postgres`.
- Bind mounts e hot reload apenas em desenvolvimento.
- Base de dados dedicada, com volume nomeado.
- PostgreSQL **sem exposição pública**.
- Health checks nos serviços.

### CI

Pipeline que corre, por esta ordem, com falha bloqueante:

1. Instalação com lockfile obrigatório.
2. `secret-scan`.
3. Lint.
4. Typecheck.
5. Testes.
6. Verificação de que as migrations aplicam desde zero.
7. Build das imagens.
8. Verificação de vulnerabilidades em dependências.

## Critérios de aprovação

Cada um tem de ser demonstrado com evidência, não declarado:

| # | Critério | Evidência |
| --- | --- | --- |
| 1 | Clone limpo levanta o ambiente com um comando documentado | Output do comando, do zero |
| 2 | `/health/live` e `/health/ready` respondem | Output HTTP |
| 3 | Migration vazia aplica desde base zero | Log da migration |
| 4 | Lint e typecheck limpos | Output de CI |
| 5 | Testes mínimos passam | Output de CI |
| 6 | Smoke test: web consulta a API com sucesso | Teste end-to-end |
| 7 | OpenAPI gerado e cliente gerado a partir dele | Diff do ficheiro gerado |
| 8 | Secret scan vazio | Output do script |
| 9 | Containers correm com utilizador não-root | `docker inspect` |
| 10 | PostgreSQL não acessível de fora da rede do Compose | Verificação de porta |

## Testes

- Unitários: um teste trivial em cada aplicação, para provar que o runner funciona.
- Integração: ligação à base de dados e migration aplicada.
- End-to-end: Playwright a carregar a aplicação e a ler o estado de health.
- Contrato: cliente gerado compila contra o OpenAPI publicado.

## Riscos deste Gate

| Risco | Mitigação |
| --- | --- |
| Token sem scope `workflow` bloqueia o CI | Resolver **antes** de começar |
| Docker Desktop e 49 GB livres | Verificar espaço antes de construir imagens |
| Tentação de adiantar o Gate 2 ou 3 | Não-objetivos são vinculativos |
| Excesso de configuração de arranque | Manter o mínimo que satisfaça os critérios |

## Rollback

Tag anterior e `docker compose down -v`. Não há dados a preservar neste Gate.

## Documentação a produzir

- Instruções de setup no `README.md`.
- Atualização do `current-state`.
- Runbook de desenvolvimento em `docs/operations/`.
- Relatório do Gate 1 em `docs/reports/`.
