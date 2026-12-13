# Auditoria funcional de segurança e correções — 13/12/2026

Relatório de uma auditoria funcional feita só em ambiente local descartável, com dados
sintéticos, e das correções a quatro achados. Não houve acesso a produção nem a
serviços externos. Base de partida: `origin/main` em `339dde1` (inclui #201 e #202).

## Achados

| Id | Gravidade | Estado nesta branch | Resumo |
| --- | --- | --- | --- |
| AUT-12 | Médio (I3) | **Risco conhecido — aceitação formal pendente do proprietário** | Com registo aberto, o registo revela se um email já tem conta. |
| ROB-01 | Baixo | Corrigido | JSON com ~3000 níveis de aninhamento dava HTTP 500 em pedidos autenticados. |
| UI-RO-01 | Baixo (UI-001/UI-009, #152) | Corrigido | O ecrã de Contas mostrava ações de escrita a utilizadores só de leitura. |
| QA-SMK-01 | Verificação | Corrigido | O smoke de isolamento não tinha duas rotas com identificador. |

Nenhum achado crítico ou alto. Os achados de isolamento, autenticação, sessões,
convites, recuperação e CSRF testados na auditoria não tiveram falhas.

## AUT-12 — enumeração de contas no registo

**Comportamento atual (não alterado):** com o registo aberto, que é o padrão
(OBS-01, decisão mantida), `POST /auth/register` responde `409` com «Já existe uma conta
com este email.» para um email existente e `201` para um email novo.

**Porque não se corrige sem alterar o modelo:** para um email novo a conta tem de ser
criada e a resposta tem de o dizer, porque senão o utilizador legítimo não consegue
entrar. Essa diferença entre `201` e `409` revela a existência da conta. Uma resposta
igual para os dois casos exigiria dizer «conta criada» quando não foi criada para o
email existente, o que é um falso sucesso e não é aceitável. Não existe, portanto,
uma mudança pequena que elimine a enumeração com o registo aberto.

**Estado: risco conhecido, pendente de aceitação formal do proprietário.** Não é
bloqueante para a 1.0.0. Nenhuma correção de código foi feita nesta branch.

Evolução futura, sem prazo imposto: **verificação de email antes da ativação**. A conta
nova fica pendente até confirmar o email, e a resposta ao registo é igual para qualquer
email. Elimina a enumeração, mas exige um serviço de envio de email (serviço externo,
fora desta autorização), um novo estado de conta e um ADR. Enquanto não existir, a
enumeração continua possível com o registo aberto.

Outras opções consideradas e não escolhidas: fechar o registo por omissão (contraria a
decisão de manter o registo aberto) e limitar o registo por endereço (atenua, não
elimina; não foi verificado se o limite de tentativas existente se aplica ao registo).

Pedido ao proprietário: aceitar formalmente este risco para a 1.0.0, ou indicar outra
opção.

## ROB-01 — JSON excessivamente aninhado

**Causa:** o `ValidationPipe` e o transformador recursivam sobre o corpo. Com
~3000 níveis o stack estoura e o pedido termina como 500 (em produção sem detalhe).

**Correção:** `apps/api/src/http/json-depth.middleware.ts`. Corpos com mais de
`MAX_JSON_DEPTH = 32` níveis são recusados com `400` em `application/problem+json`,
antes da validação. A verificação é iterativa. Instalado em `apps/api/src/main.ts`,
logo a seguir à verificação de bytes NUL.

**Efeito lateral:** um corpo excessivamente aninhado sem sessão recebe `400` em vez de
`401`, porque a verificação corre antes da autenticação. É o mesmo comportamento que
a verificação de NUL já tinha.

**Testes:** `json-depth.middleware.spec.ts` (6 casos, incluindo objeto e array com 3000
níveis, o limite exato e a instalação em `main.ts`). Os testes foram escritos antes da
implementação e falharam antes dela.

**Verificação em tempo real** (API de desenvolvimento, base descartável):

```
POST /api/v1/people  corpo de 3000 níveis, com sessão      → 400
POST /api/v1/people  corpo de 3000 níveis, sem sessão      → 400
POST /api/v1/people  array de 3000 níveis, com sessão      → 400
POST /api/v1/people  {"displayName":"Teste normal"}        → 201
```

A linha `Maximum call stack` não aparece no log da API.

## UI-RO-01 — ações de escrita em Contas (#152)

Reutiliza `canWrite(me)` de `apps/web/src/lib/permissions.ts`, introduzido em #201. Em
`apps/web/src/pages/AccountsPage.tsx`:

- «Nova conta» e o formulário só aparecem para quem pode escrever;
- «Editar» e «Arquivar/Reativar» por conta só aparecem para quem pode escrever.

O servidor já recusava estas escritas (403, «O seu acesso é só de leitura.»). Esta
correção é só de ecrã e não muda a autorização.

**Testes:** `apps/web/src/pages/accounts-read-only.test.tsx` (2 casos: leitor sem ações,
membro com ações). Contra o código anterior, o caso do leitor falhou com o botão
«Nova conta» visível.

Esta correção cobre o ecrã de Contas. Os outros ecrãs de #152 ficam para a issue.

## QA-SMK-01 — inventário do smoke de isolamento

`scripts/smoke-test-isolation.mjs`:

- acrescentadas `GET /bills/list/:providerId` e `GET /recurring/:id/dismissed-charges`;
- o critério de «resposta vazia» aceita agora `{ items: [] }` além de arrays. As
  listas paginadas do projeto respondem assim. O teste de fuga de dados continua a
  procurar o marcador do outro household em qualquer resposta;
- nova verificação: a rota dos orçamentos é `PUT /budgets/limits`. A referência já a
  usava. Na auditoria, `PUT /budgets/limit` (sem o `s`) deu 404 e foi um erro meu ao
  escrever o caminho, não um defeito da API.

## Verificação

O smoke de isolamento cria, no household A, uma recorrência e uma cobrança
efetivamente descartada. Verifica que A a consulta e que B recebe 404 sem o id no
corpo. Assim a recusa não passa só por não haver dados.

| Verificação | Resultado |
| --- | --- |
| `pnpm --filter @home-erp/api exec vitest run src/http` | 8 ficheiros, 42 testes, todos passam |
| `pnpm --filter @home-erp/web exec vitest run` | 66 ficheiros, 507 testes, todos passam (inclui os 2 novos) |
| `pnpm typecheck` | sem erros |
| `pnpm lint` | sem erros |
| `pnpm secret-scan` | limpo, 1851 ficheiros |
| `scripts/smoke-test-isolation.mjs` contra a API corrigida, base vazia | 40 verificações passam, 0 falhas |
| ROB-01 em tempo real | ver tabela acima |

O smoke ficou vermelho em `main` antes desta correção (QA-SMK-01, duas rotas em falta).
A execução de referência com a base vazia incluiu, além do isolamento, a secção 10 do
próprio smoke do repositório: o limite de 30 falhas por endereço. É um teste do
projeto, não uma procura de variantes feita nesta auditoria. Passou.

## Não feito

- Nenhuma alteração ao comportamento do registo (AUT-12 fica como risco conhecido).
- Nenhum merge, release ou deployment.
- Issues #186 e #188 não foram tocadas.
- Ecrãs de #152 além de Contas não foram alterados.
- Não foi repetida a browser automatizada da auditoria; a verificação de ecrã é por
  testes de componente.
- O worktree de auditoria anterior (`home-erp-wt-security-audit-20261213`) e a base
  descartável dessa auditoria não foram alterados nesta sessão.

## Ambiente de verificação

Base `homeerp_fix` num contentor `postgres:17-alpine` criado para esta verificação
(`home-erp-fix-pg-20261213`, `127.0.0.1:55992`, `tmpfs`), com dados sintéticos do seed.
API em `127.0.0.1:3481` em modo de desenvolvimento. Nenhum contentor ou processo de
outras sessões foi usado.
