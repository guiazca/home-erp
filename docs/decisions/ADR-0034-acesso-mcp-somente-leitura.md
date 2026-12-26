# ADR-0034 — Acesso de clientes de IA por servidor MCP, só de leitura, com credencial de API revogável

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-13 |
| **Gate** | 10 (abertura parcial, só o servidor MCP, só leitura) |
| **Aprovador** | Proprietário: desenho autorizado a 13/12/2026 (issue [#65](https://github.com/guiazca/home-erp/issues/65)). Aceitação pelo proprietário a 19/12/2026. O ponto MCP-2 foi alterado pelo ADR-0038. |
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
   - uma credencial `apiReadOnly` só entra nas rotas marcadas com
     `@ApiReadOnlyAllowed()`. São doze, todas `GET`, as que o MCP usa: contas e
     totais, categorias, movimentos, cartões, faturas de cartão, orçamentos,
     contratos e, desde 26/12/2026 por aprovação do proprietário (auditoria
     financeira, FIN-008), calendário, regras recorrentes, carteiras e ativos de
     investimento. O conjunto é fixado por teste, que também verifica que todas as
     rotas lidas pelo MCP estão nele; acrescentar uma rota é uma decisão de
     revisão;
   - um cabeçalho `Bearer` mal formado recusa o pedido, mesmo com cookie, sem cair
     para o cookie. Outro esquema (p.ex. `Basic`, posto por um proxy) é ignorado e a
     sessão do browser continua a valer.
3. **Household fixado na emissão.** Uma credencial guarda o household da sua
   emissão (`apiHouseholdId`) e só vale enquanto o utilizador tiver associação ativa
   a esse household. Sem isto, a leitura passava para o primeiro household que o
   utilizador ainda tivesse, quando o acesso ao primeiro era retirado. Uma sessão do
   browser continua a resolver pela associação ativa mais antiga, como antes.
4. **Emissão e revogação só no servidor**, por CLI (`apps/api/src/platform/cli/api-token.ts`):
   `issue <email> [dias]` mostra o token uma vez (1 a 90 dias); `revoke <email>`
   revoga as credenciais de leitura desse utilizador e nenhuma sessão do browser.
   Cada operação grava um evento de auditoria (`api_token.issued`,
   `api_token.revoked`) sem o token.
5. **Serviço MCP `apps/mcp-server`, sem acesso à base de dados.** Usa o SDK oficial
   `@modelcontextprotocol/sdk` (versão fixada em `1.32.2`, linha estável 1.x) e
   chama só as rotas `GET` existentes da API, com o token do próprio cliente. A API
   decide o que esse token vê; o serviço não repete regras de negócio.
6. **Sem estado entre pedidos.** Cada pedido HTTP cria um servidor MCP ligado a esse
   token. Um cliente nunca usa dados de outro. Não há sessões MCP nem SSE.
7. **Minimização.** Cada ferramenta devolve uma lista branca de campos. Sem
   `lastFour`, IBAN, titulares, responsáveis, histórico de preços de contratos,
   ligações de reembolso nem detalhe de parcelas.
8. **Só loopback.** O serviço recusa escutar em qualquer endereço que não seja de
   loopback. A exposição externa fica fora desta fase e exigiria um ADR próprio.
9. **Auditoria.** Uma linha JSON por chamada de ferramenta (ferramenta, resultado,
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
- Terminam com a palavra-passe alterada ou recuperada, com a associação ao
  household retirada, com `revokeAllSessions` e com a revogação pela CLI. **Não**
  terminam com o logout do browser: a credencial é independente da sessão do browser.

## Verificação

Revisão de segurança de 13/12/2026 (`home-erp-security-audit`), sobre as alterações
à autenticação:

| Achado | Gravidade | Estado |
| --- | --- | --- |
| Um cabeçalho `Authorization` não-Bearer (p.ex. `Basic`, posto por um proxy) recusava sessões do browser válidas | Alta (regressão introduzida por esta alteração) | Corrigido, com teste de regressão |
| Uma credencial de leitura entrava em **qualquer** `GET` da API, não só nas rotas do MCP | Alta | Corrigido: lista fixa de rotas, com teste |
| A leitura de uma credencial passava para outro household do utilizador quando o primeiro era retirado | Alta (isolamento) | Corrigido: household fixado na emissão, com teste de integração que falhava antes |
| As sessões do browser não ficam ligadas a um household; resolvem pela associação ativa mais antiga | Média (desenho existente) | **Não alterado.** Mudança de sessão e de regra de negócio, a decidir pelo proprietário |
| Um `GET` de rota marcada pode escrever | Alta, se existir | Não encontrado. Corpos dos métodos lidos, e um instantâneo das tabelas confirmou que as leituras não escrevem |

Verificado em execução (base descartável com dados sintéticos):

- CSRF: POST com cookie e `Sec-Fetch-Site: cross-site` → 403. POST sem `Origin` nem
  `Sec-Fetch-Site` passa a guarda, como antes desta alteração (ver `same-origin.middleware.ts`).
- Sessão do browser: login 200, leitura com cookie 200, com cookie e cabeçalho
  `Basic` 200, logout 204 e cookie 401 depois.
- Credencial de leitura: as oito rotas 200; escritas em rotas existentes 403;
  rotas fora da lista 403; o cookie com o valor de uma credencial de API 401.
- Instantâneo das tabelas (hash de todas as tabelas, exceto `sessions`) antes e depois
  das oito leituras do MCP e das escritas recusadas: **igual**.
- Logs da API e do MCP: sem token, cookie, palavra-passe nem cabeçalho `Authorization`.

- Testes unitários do guard: leitura com bearer numa rota marcada, escrita recusada
  com bearer de OWNER, rota não marcada recusada, cookie com credencial de API
  recusado, `Bearer` mal formado recusado, `Basic` ignorado, sessão do browser
  inalterada, conjunto de rotas fixado.
- Testes de integração contra PostgreSQL: emissão, validação, isolamento entre
  households, revogação, revogação da associação com o household fixado, expiração,
  conta inativa e prazo fora do intervalo. A suite completa de integração da API
  passa (ver PR).
- Ponta a ponta, em desenvolvimento, com dados sintéticos: leitura 200, escrita 403,
  cookie 401, sem credencial 401, origem não permitida 403, e credencial revogada
  recusada pelo MCP.

## Por decidir

- **Por decidir (MCP-1):** modelo de exposição externa e autenticação para
  conectores remotos (Claude, ChatGPT). Fora desta fase.
- **Decidido (MCP-2), em [ADR-0038](ADR-0038-escrita-mcp-por-permissao.md) (19/12/2026):**
  a escrita pelo MCP é aceite em princípio, uma ferramenta de cada vez, com permissão
  própria na credencial e só para áreas de revisão humana. Este ADR continua válido para
  a leitura; a regra «só leitura» deixa de ser geral (ver ADR-0037 e ADR-0038).
