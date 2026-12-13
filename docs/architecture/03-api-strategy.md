# Estratégia da API

**Estado:** a estratégia (secções «REST, não GraphQL» a «Limites e proteção») foi
aceite com o Gate 0, mas a aprovação formal do Gate 0 não está registada (ver
[roadmap](../plans/00-roadmap-gates.md#estado-de-aprovação)). Esta página separa a
**intenção** (o resto do documento) do **estado atual** (a secção seguinte).

---

## Estado atual (13/12/2026)

Verificado contra o código de `origin/main` (`3fb7d13`). Quando isto mudar,
atualizar esta secção.

| Aspeto | Implementado |
| --- | --- |
| Base `/api/v1` | Sim, por `setGlobalPrefix`. Exceção: `/health/live` e `/health/ready` estão **fora** do prefixo |
| Erros | Sim: `application/problem+json` com `type`, `title`, `status`, `detail`, `instance` e `correlationId`. Em produção não há stack trace na resposta |
| Correlação | Sim: `correlation.middleware`, presente em logs e erros |
| Sessão | Sim: **cookie** de sessão; a base guarda só o hash do token |
| Paginação | Cursor nas listas longas (DE-12, 04–07/12/2026). Os limites que se mantêm estão no [estado atual](../operations/01-current-state.md) |
| Idempotência | **Pelo corpo do pedido**: campo `idempotencyKey` (8 a 80 caracteres `[A-Za-z0-9_-]`) em transações, calendário e cartões alimentação. Nas importações a repetição é tratada pela deduplicação e pela confirmação por movimento ([ADR-0029](../decisions/ADR-0029-import-atomicity-per-movement.md)). O cliente web tem um parâmetro de cabeçalho `Idempotency-Key` em `apps/web/src/lib/api.ts`, mas nenhum chamador o usa e a API não o lê: é código morto, a tratar em separado |
| Limites de autenticação | Sim: 8 falhas por endereço e conta e 30 por endereço em 10 minutos, persistidas desde a PR #94 ([ADR-0020](../decisions/ADR-0020-access-control.md); [ADR-0025](../decisions/ADR-0025-persistent-credential-failures.md), proposto) |
| OpenAPI | Gerado pelo backend em `/api/docs`, **só fora de produção** (`apps/api/src/main.ts`). Em produção não está publicado |
| Cliente do frontend | **Não gerado.** `apps/web/src/lib/api.ts` é escrito à mão e diz-o no cabeçalho. O [ADR-0008](../decisions/ADR-0008-generated-api-client.md) continua por cumprir; é dívida registada em [estado atual](../operations/01-current-state.md) |
| Verificação de compatibilidade do cliente gerado | Não existe, porque o cliente não é gerado |

---

## REST, não GraphQL

**Decisão: REST com OpenAPI.** GraphQL é rejeitado no Gate inicial — ver
[ADR-0006](../decisions/ADR-0006-rest-over-graphql.md).

Motivos:

- Documentação OpenAPI direta, gerada a partir do próprio código.
- Melhor inspeção e teste manual — importante para quem depura sozinho.
- Caching e semântica HTTP simples.
- Menor complexidade de autorização: em REST o ponto de controlo é o endpoint; em
  GraphQL é cada campo de cada resolver, num sistema onde a falha de autorização
  expõe dados médicos e financeiros.
- Adequação aos casos de uso reais, que são CRUD e importação.
- Geração de cliente TypeScript trivial.
- Menor risco de consultas arbitrariamente pesadas contra a base de dados.

**Quando reconsiderar.** Se surgirem consultas compostas que REST não sirva de
forma sustentável — evidenciadas por número de chamadas por ecrã ou por
sobre-obtenção medida, não por preferência.

## Convenções

| Aspeto | Regra |
| --- | --- |
| Base | `/api/v1` |
| Contrato | OpenAPI gerado pelo backend |
| Erros | Problem Details (RFC 9457) |
| Paginação | Cursor para listas extensas; offset apenas para listas pequenas e administrativas |
| Filtros | Definidos por **allowlist** — nunca campo arbitrário do cliente |
| Ordenação | Validada contra allowlist |
| Idempotência | Idempotency key em imports e mutações repetíveis |
| Correlação | Correlation ID gerado ou propagado, presente em logs e erros |
| Autenticação | Sessão por cookie |
| Autorização | Guards **e** casos de uso |

## Endpoints operacionais

```
GET /health/live    — o processo está vivo
GET /health/ready   — dependências prontas (base de dados, storage)
```

Estes endpoints não devolvem dados privados, versões detalhadas de dependências nem
informação de configuração.

## Erros

Formato Problem Details, com:

- `type`, `title`, `status`, `detail`, `instance`;
- identificador de correlação;
- em erros de validação, a lista de campos inválidos.

Em produção, **nenhuma stack trace é enviada ao cliente**. O detalhe fica no log do
servidor, ligado pelo correlation ID.

Mensagens de autenticação não revelam se uma conta existe.

## Versionamento

O prefixo `/api/v1` existe desde o início. Enquanto o projeto estiver em `0.x`, a
v1 é considerada instável e pode mudar sem cerimónia — o único consumidor é o
frontend deste repositório, gerado a partir do mesmo contrato.

Depois do MVP, alterações incompatíveis exigem nova versão ou período de
compatibilidade.

## Contrato como fronteira

O backend publica OpenAPI; o frontend consome um cliente **gerado** a partir dele.
Não há importação direta de DTOs internos do backend pelo frontend — ver
[ADR-0008](../decisions/ADR-0008-generated-api-client.md).

A verificação de compatibilidade do cliente gerado é um dos níveis da pirâmide de
testes.

## Limites e proteção

- Rate limiting em autenticação e recuperação de conta desde o Gate 2.
- Limites de tamanho de payload e de upload aplicados antes do processamento.
- Timeouts explícitos em qualquer chamada a serviço externo.
- Paginação obrigatória em coleções que podem crescer; não existe endpoint que
  devolva "tudo".
