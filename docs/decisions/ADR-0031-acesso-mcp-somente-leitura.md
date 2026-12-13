# ADR-0031 — Acesso de clientes de IA por servidor MCP, só de leitura, com credencial de API revogável

| Campo | Valor |
| --- | --- |
| **Estado** | Proposto |
| **Data** | 2026-12-13 |
| **Gate** | 10 (abertura parcial, só o servidor MCP, só leitura) |
| **Aprovador** | Proprietário: desenho autorizado a 13/12/2026 (issue [#65](https://github.com/guiazca/home-erp/issues/65)). **Aceitação deste ADR: pendente** |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A issue #65 pede um servidor MCP para que clientes de IA consultem o Home ERP sem
acesso direto à base de dados. O proprietário autorizou a fase inicial: ferramentas
de **leitura** sobre o financeiro já implementado (contas, categorias, movimentos,
receitas e despesas, cartões e faturas, orçamentos e contratos), em desenvolvimento,
com dados sintéticos, sem exposição externa.

O sistema tem autenticação interna por sessões (ADR-0009). Essa sessão é um cookie
do browser, protegido contra CSRF, e **não** foi desenhada para um programa que
corre fora do browser. Um cliente de IA precisa de uma credencial que:

- seja **revogável** sem alterar a palavra-passe do utilizador;
- nunca dê mais do que leitura, qualquer que seja o papel do utilizador;
- nunca exponha a palavra-passe nem a sessão do browser;
- mantenha o isolamento por household que a API já impõe.

## Decisão

1. **Reutilizar a tabela `sessions`.** Uma credencial de cliente de IA é uma linha
   de sessão com `apiReadOnly = true`, com o mesmo token opaco (guardado só como
   hash), a mesma expiração absoluta e por inatividade, e a mesma revogação
   (`revokedAt`). Não há um segundo sistema de autenticação.
2. **Transporte: `Authorization: Bearer`.** O guard global aceita o token no
   cabeçalho, além do cookie. Regras, todas fail-closed:
   - uma credencial `apiReadOnly` **nunca** é aceite como cookie;
   - uma credencial `apiReadOnly` recusa todo o método que não seja GET, HEAD ou
     OPTIONS, qualquer que seja o papel (inclui OWNER);
   - um cabeçalho `Authorization` presente mas mal formado recusa o pedido, sem
     cair para o cookie.
3. **Emissão e revogação só no servidor**, por CLI (`apps/api/src/cli/api-token.ts`):
   `issue <email> [dias]` mostra o token uma vez (1 a 90 dias); `revoke <email>`
   revoga as credenciais de leitura desse utilizador e nenhuma sessão do browser.
   Cada operação grava um evento de auditoria (`api_token.issued`,
   `api_token.revoked`) sem o token.
4. **Serviço MCP `apps/mcp-server`, sem acesso à base de dados.** Usa o SDK oficial
   `@modelcontextprotocol/sdk` (versão fixada em `1.32.2`, linha estável 1.x) e
   chama só as rotas `GET` existentes da API, com o token do próprio cliente. A API
   decide o que esse token vê; o serviço não repete regras de negócio.
5. **Sem estado entre pedidos.** Cada pedido HTTP cria um servidor MCP ligado a esse
   token. Um cliente nunca usa dados de outro. Não há sessões MCP nem SSE.
6. **Minimização.** Cada ferramenta devolve uma lista branca de campos. Sem
   `lastFour`, IBAN, titulares, responsáveis, histórico de preços de contratos,
   ligações de reembolso nem detalhe de parcelas.
7. **Só loopback.** O serviço recusa escutar em qualquer endereço que não seja de
   loopback. A exposição externa fica fora desta fase e exigiria um ADR próprio.
8. **Auditoria.** Uma linha JSON por chamada de ferramenta (ferramenta, resultado,
   motivo, nomes dos argumentos, número de linhas, duração), no stderr. Nunca o
   token nem os valores dos argumentos.

## Alternativas consideradas

| Alternativa | Porque não |
| --- | --- |
| Sistema de tokens paralelo, com tabela e guard próprios | Duplica a autenticação e a revogação, que já existem e estão testadas. |
| O serviço MCP usa a palavra-passe ou o cookie de um utilizador | Expõe credenciais de utilizadores, o que o proprietário proibiu. |
| Acesso direto à base de dados a partir do MCP | Proibido pela issue e pelo AGENTS.md; contornaria a API e o isolamento. |
| OAuth 2.1 completo, já agora | Necessário para conectores remotos em Claude e ChatGPT, mas só faz sentido com exposição pública. Fica para a fase de exposição, com ADR próprio. |
| Token estático no `.env` do MCP | Credencial sem revogação por utilizador e sem rasto de auditoria. |

## Consequências

- A tabela `sessions` ganha a coluna `apiReadOnly` (migração aditiva
  `20261213100000_api_readonly_sessions`). As sessões existentes continuam a ser
  sessões do browser.
- O guard passa a aceitar `Authorization: Bearer`. O teste de rotas do guard
  continua a exigir que a lista de rotas acessíveis a leitores seja a mesma.
- Uma credencial de API expira por inatividade ao fim de 7 dias (regra existente).
  Um cliente parado mais tempo recebe «credencial recusada» e precisa de uma nova.
- Um token emitido para uma conta de OWNER continua a só ler, por construção.
- A revogação de uma conta (`revokeAllSessions`) também revoga estas credenciais,
  porque são sessões da mesma tabela.

## Verificação

- Testes unitários do guard: leitura com bearer, escrita recusada com bearer de
  OWNER, cookie com credencial de API recusado, cabeçalho mal formado recusado,
  sessão do browser inalterada.
- Testes de integração contra PostgreSQL: emissão, validação, isolamento entre
  households, revogação, expiração, conta inativa e prazo fora do intervalo.
- Ponta a ponta, em desenvolvimento, com dados sintéticos: leitura 200, escrita 403,
  cookie 401, sem credencial 401, origem não permitida 403, e credencial revogada
  recusada pelo MCP.

## Por decidir

- **Por decidir (MCP-1):** modelo de exposição externa e autenticação para
  conectores remotos (Claude, ChatGPT). Fora desta fase.
- **Por decidir (MCP-2):** ferramentas de escrita e confirmação prévia. Gate 10,
  fase 2; sem decisão nesta fase.
