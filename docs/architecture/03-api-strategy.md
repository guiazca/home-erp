# Estratégia da API

**Estado:** aprovado no Gate 0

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
