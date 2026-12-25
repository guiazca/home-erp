# 26. Conectores MCP remotos (ChatGPT e Claude)

Estado: **código pronto, não exposto.** Descrição da decisão em
[ADR-0051](../decisions/ADR-0051-mcp-remoto-oauth-para-clientes-de-ia.md). Este
documento diz o que configurar quando o proprietário decidir a exposição pública.

## O que existe

- Servidor de autorização OAuth 2.1 na API: registo dinâmico de clientes, PKCE S256,
  tokens de acesso de 1 hora (sessões só de leitura, ADR-0034), renovação com rotação,
  deteção de reutilização e revogação.
- Metadados: `/.well-known/oauth-authorization-server` (API) e
  `/.well-known/oauth-protected-resource` (servidor MCP).
- Ecrã de consentimento na web (`/oauth/consent`), com o nome do cliente e a permissão
  de leitura. O proprietário aprova ou recusa.
- Os 12 ferramentas MCP existentes, sem regras novas. Continuam só de leitura.

## Expor o serviço (requisitos, qualquer proxy ou túnel)

O projeto não impõe nenhum fornecedor. Para o ChatGPT ou o Claude alcançarem o serviço,
quem expõe (proxy reverso, túnel ou outra forma) tem de cumprir estes requisitos:

1. **HTTPS público** para o servidor OAuth (a API) e para o servidor MCP, cada um com
   o seu nome. O certificado é da responsabilidade de quem expõe.
2. **Encaminhar só o necessário**: `/.well-known/*`, `/api/v1/oauth/*` e `/mcp` na
   origem certa. O resto da API não deve ter rota pública.
3. **Não pôr uma autenticação na frente destas rotas.** Os clientes de IA não iniciam
   sessão num portal. A proteção está no próprio OAuth (PKCE, consentimento do
   proprietário, tokens de 1 hora, revogação).
4. **Limite de taxa** é aplicado pela aplicação (`/register`, `/token` e `/revoke`,
   por endereço). Um limite extra no proxy é recomendado, não obrigatório.
5. **Endereço do cliente**: a aplicação lê o endereço do pedido com `trust proxy`
   (`TRUST_PROXY` na API). Sem isso, todos os pedidos parecem vir do proxy e o limite
   de taxa conta tudo junto.
6. Preencher as variáveis de ambiente com os URLs públicos que o proxy expõe.

O processo MCP continua a escutar só em loopback. Quem expõe liga o proxy a esse
endereço.

## O que não existe

- Exposição pública do serviço. O servidor MCP escuta em loopback. Um URL público exige
  um proxy TLS ou túnel escolhido pelo proprietário (ADR-0051, ponto 9).
- Teste real com ChatGPT e Claude. Ver «Limitações».

## Variáveis de ambiente

API (`apps/api`), todas opcionais. Sem `OAUTH_ISSUER_URL` e `OAUTH_RESOURCE_URL` os
endpoints OAuth respondem 404.

| Variável             | Exemplo                       | Regra                                                                          |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| `OAUTH_ISSUER_URL`   | `https://api.exemplo.org`     | Só a origem. https, ou http só para loopback.                                  |
| `OAUTH_RESOURCE_URL` | `https://mcp.exemplo.org/mcp` | Tem de terminar em `/mcp`. Os dois definem-se em conjunto.                     |
| `PUBLIC_WEB_URL`     | `https://erp.exemplo.org`     | Origem da web, para o ecrã de consentimento. Omissão: `http://localhost:5173`. |

Servidor MCP (`apps/mcp-server`):

| Variável                   | Regra                                                                            |
| -------------------------- | -------------------------------------------------------------------------------- |
| `MCP_PORT`, `MCP_HOST`     | `MCP_HOST` tem de ser loopback.                                                  |
| `HOME_ERP_API_URL`         | https, ou http só para loopback.                                                 |
| `MCP_PUBLIC_URL`           | https, só a origem (sem caminho). Ativa os metadados e o 401 com desafio.        |
| `MCP_AUTHORIZATION_SERVER` | https. Obrigatório com `MCP_PUBLIC_URL`. Normalmente igual a `OAUTH_ISSUER_URL`. |

## Configurar o cliente

Os passos abaixo seguem a documentação da OpenAI consultada a 23/12/2026. As restantes
partes são de Claude.

1. Ligar o URL público `https://<mcp>/mcp` como conector remoto.
2. Escolher autenticação OAuth. O cliente regista-se sozinho (registo dinâmico).
3. Aprovar no ecrã de consentimento, com a sessão do proprietário iniciada.

**Por confirmar:** o plano e o modo de programador exigidos pelo ChatGPT e pelo Claude
não constam da documentação consultada. Confirmar com uma conta real antes de anunciar.

## Revogar o acesso

- Um cliente: `node dist/cli/api-token.js revoke <email>` (no servidor). Revoga todas as
  credenciais de leitura do utilizador, incluindo as concessões OAuth.
- Pelo próprio cliente: `POST /api/v1/oauth/revoke` (RFC 7009).
- Mudar ou repor a palavra-passe, retirar o acesso de um membro e repor um acesso no servidor
  terminam também as concessões OAuth da pessoa (ADR-0051, ponto 7). O cliente tem de ser
  autorizado de novo. Terminar só a sessão do browser (sair) não desliga os clientes.

## Limitações (com evidência)

- **Limite de taxa**: por endereço, em memória. Reinicia com o processo. Não é partilhado entre várias instâncias (o projeto corre numa só).
- **Teste real com ChatGPT e Claude: não feito.** Exige URL público HTTPS, ainda não
  decidido, e uma conta de cada plataforma.
- **MCP Inspector: não corrido.** Não foi instalado nem executado nesta fase.
- **Fluxo validado localmente, em processos reais:** registo, consentimento, troca de
  código com PKCE e chamada de `list_accounts` com o token emitido. Ver PR #573.
- **401 com desafio, com OAuth ativo:** validado só por testes unitários. O modo OAuth
  exige `MCP_PUBLIC_URL` em https, que não existe em loopback.
- **URIs de redirect do Claude:** `https://claude.ai/api/mcp/auth_callback` e
  `https://claude.com/api/mcp/auth_callback` vêm de memória, não da documentação
  consultada. Confirmar antes de publicar.
- **Regresso ao ecrã de consentimento depois do início de sessão:** não verificado no
  browser.
