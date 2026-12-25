# ADR-0051 — MCP remoto com autorização OAuth 2.1 para clientes de IA (ChatGPT e Claude)

| Campo                   | Valor                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**              | Aceite (23/12/2026), para o código e o desenho. A exposição pública em produção não está decidida (ver Decisão, ponto 9)                                    |
| **Data**                | 2026-12-23                                                                                                                                                  |
| **Gate**                | 10 (abertura de exposição externa, só leitura)                                                                                                              |
| **Aprovador**           | Proprietário: ordem de 23/12/2026 («O proprietário autoriza esta evolução arquitetural»). Implantação em máquina pública: ainda não autorizada              |
| **Substitui**           | —                                                                                                                                                           |
| **Substituído por**     | —                                                                                                                                                           |
| **Altera parcialmente** | [ADR-0034](ADR-0034-acesso-mcp-somente-leitura.md), ponto 8 (só loopback). O ADR-0034 previa que a exposição externa exigia um ADR próprio: este é esse ADR |

## Contexto

O servidor MCP (`apps/mcp-server`) expõe 12 ferramentas de leitura e de revisão ao
cliente de IA, com credencial de API (`Bearer`) ligada a um household (ADR-0034,
ADR-0038). Hoje só escuta em loopback e só clientes locais o alcançam.

ChatGPT e Claude ligam-se a conectores MCP remotos a partir da cloud do fornecedor.
Por isso:

- O endpoint MCP tem de ser HTTPS público.
- O servidor de autorização tem de ser HTTPS público. O Secure MCP Tunnel da OpenAI
  encaminha apenas o tráfego MCP de saída; não expõe o servidor de autorização
  (documentação de OpenAI, consultada a 23/12/2026). O túnel é uma opção de
  exposição privada para o MCP, mas não resolve a autorização e não serve para a
  submissão pública de plugins.
- ChatGPT exige OAuth 2.1 com PKCE S256, metadados de recurso protegido
  (`/.well-known/oauth-protected-resource`), metadados de servidor de autorização
  (RFC 8414), desafio `WWW-Authenticate` com `resource_metadata` no 401, e
  parâmetro `resource` nos pedidos. Aceita registo dinâmico de clientes (RFC 7591)
  ou identificador de cliente por URL (CIMD).
- Os requisitos exatos de plano e de modo de programador do ChatGPT não constam da
  documentação consultada. Ficam por confirmar com uma conta real.

Restrições que se mantêm:

- Só leitura por esta via. Nenhuma credencial OAuth escreve movimentos financeiros
  (ADR-0038 mantém a escrita por permissão própria e só em áreas de revisão humana).
- Isolamento por household e por utilizador, sem exceções.
- Sem segredos no repositório, sem dados reais em testes, sem produção.
- Dependências estruturais novas exigem aprovação. Este desenho usa só o que já está
  no projeto (Node `crypto`, Prisma, NestJS, SDK MCP já instalado).

## Decisão

1. **O servidor de autorização vive na API.** A API já tem utilizadores, palavras-passe,
   sessões e o `household` de cada utilizador. Não há um serviço de autenticação
   novo. Os endpoints OAuth ficam no módulo de autenticação da API, sob
   `/api/v1/oauth/*` e `/.well-known/*`.

2. **O token de acesso OAuth é uma sessão de leitura da API (ADR-0034).** Cada token
   emitido cria uma `Session` com `apiReadOnly = true` e `apiHouseholdId` do
   utilizador autorizado, com validade curta (1 hora). O `validateSession` existente
   aplica o mesmo filtro de rotas que hoje (`@ApiReadOnlyAllowed()`). Não há um
   segundo mecanismo de autorização. Só o hash do token é guardado.

3. **Renovação com rotação e deteção de reutilização.** O `refresh_token` é opaco,
   guardado apenas como hash, com validade de 90 dias. Cada uso emite um novo par e
   invalida o anterior. Se um refresh já usado for apresentado de novo, toda a
   concessão (`grant`) é revogada e o evento é auditado.

4. **Concessão, código e PKCE.** O código de autorização tem 60 segundos, uso único,
   guardado como hash, ligado ao `client_id`, ao `redirect_uri`, ao `resource` e ao
   `code_challenge` (S256). Só S256 é anunciado e aceite. Sem fluxo implícito, sem
   `password`, sem `client_credentials`.

5. **Registo de clientes.** Registo dinâmico (RFC 7591) em `POST /api/v1/oauth/register`,
   com `redirect_uri` restritos aos valores das plataformas conhecidas (ChatGPT e
   Claude). Clientes registados são públicos (sem segredo de cliente). O
   consentimento é dado pelo utilizador num ecrã web autenticado, que mostra o nome
   do cliente e o household. Sem consentimento, não há código.

6. **Âmbito único: `home-erp:read`.** Não há âmbito de escrita por OAuth nesta fase.

7. **Revogação.** `POST /api/v1/oauth/revoke` (RFC 7009) revoga um refresh token e a
   sessão associada. Revogar a sessão do utilizador ou o token de API existente
   também invalida as concessões OAuth associadas.

8. **Exceções de redirect (decisão do proprietário, 25/12/2026).** Além da lista fixa
   (`FIXED_REDIRECTS` em `oauth-rules.ts`: `https://chatgpt.com/connector_platform_oauth_redirect`,
   `https://claude.ai/api/mcp/auth_callback` e `https://claude.com/api/mcp/auth_callback`),
   o código aceita duas exceções registadas aqui:
   - **ChatGPT:** `https://chatgpt.com/connector/oauth/<id>`, com `<id>` só de letras, dígitos,
     `_` e `-`, sem query nem fragmento;
   - **Loopback:** `http://localhost` ou `http://127.0.0.1`, em qualquer porta, só no caminho
     `/oauth/callback`, sem query, fragmento ou dados de utilizador. O loopback exige PKCE S256
     (ponto 4) para trocar qualquer código.

   Testes: `oauth-rules.spec.ts`.

9. **Teto e remoção de clientes (decisão do proprietário, 25/12/2026).** O registo aceita no
   máximo 500 clientes (`MAX_CLIENTS` em `oauth.service.ts`). A remoção é feita por CLI no
   servidor, `node dist/platform/cli/oauth-client.js remove <client_id>`: apaga o cliente, revoga
   as suas concessões e as sessões de acesso associadas, e audita cada revogação. Depois disso o
   cliente, os seus refresh tokens e os seus tokens de acesso deixam de funcionar, e um código
   aprovado antes da remoção já não se troca. Testes: `oauth-client.spec.ts` e
   `oauth-remote-mcp.itest.ts` (secção «removing an OAuth client»).

10. **Servidor MCP.** O servidor MCP:
    - publica `GET /.well-known/oauth-protected-resource` com `resource`,
      `authorization_servers` e `scopes_supported`;
    - responde 401 com `WWW-Authenticate: Bearer resource_metadata="…", scope="home-erp:read"`;
    - aceita o `Bearer` OAuth e o token de API atual (compatibilidade com clientes
      locais, ADR-0034);
    - continua a rejeitar `Origin` não permitida e a usar POST.
      O URL público vem de configuração (`MCP_PUBLIC_URL`). Sem essa variável, o
      comportamento é o atual.

11. **Exposição pública é uma decisão separada e ainda não tomada.** Este ADR aprova o
    código, o desenho e os testes. Não aprova instalar nem expor o serviço. Antes
    disso, o proprietário decide onde o serviço corre, o domínio, o TLS e o caminho de
    entrada. A máquina de produção (Proxmox) continua fora de alcance para agentes
    (AGENTS.md). Na ausência dessa decisão, o servidor continua só em loopback.

12. **Secure MCP Tunnel.** Fica como opção de exposição privada apenas para o tráfego
    MCP, e só se o servidor de autorização continuar público. Não é adotado nesta fase.

## Alternativas consideradas

### Alternativa A — Serviço de autorização separado (Keycloak, Authentik ou similar)

Recusada. Seria uma dependência estrutural nova e um segundo sistema de identidade
para uma única pessoa manter. A API já tem o modelo de utilizadores e sessões.

### Alternativa B — Token próprio do MCP, sem OAuth

Recusada. O ChatGPT exige OAuth 2.1 para conectores com autenticação. Sem OAuth, a
integração não funciona no ChatGPT.

### Alternativa C — Expor só o MCP pelo Secure MCP Tunnel, com autorização por chave

Recusada. O túnel não serve para o servidor de autorização, e o ChatGPT não suporta
client credentials nem mTLS do lado do cliente, por isso não há autenticação
equivalente a OAuth por esta via.

### Alternativa D — Token JWT assinado, sem sessão na base de dados

Recusada. Não permitiria revogação imediata nem reutilização da validação de sessão
de ADR-0034. Um JWT de curta duração com lista de revogação seria mais código sem
ganho.

## Consequências

### Positivas

- Reutiliza utilizadores, sessões, filtro de rotas e revogação existentes.
- A mesma credencial de leitura serve o MCP local, o ChatGPT e o Claude.
- A revogação é imediata, porque o token é uma sessão na base de dados.

### Negativas

- A API passa a ter endpoints públicos de autorização, uma superfície nova que exige
  testes negativos e revisão de segurança (`home-erp-security-audit`).
- Exige tabelas novas (clientes, códigos, concessões), em migração aditiva.
- A exposição pública amplia o risco. Por isso fica uma decisão própria e separada.

## Plano de implementação

Incrementos, cada um com testes antes da correção:

1. Metadados e desafio `WWW-Authenticate` no servidor MCP, com `MCP_PUBLIC_URL`.
2. Tabelas aditivas e serviço de autorização na API: registo, código com PKCE, token,
   rotação, revogação.
3. Ecrã de consentimento na web, com i18n em `packages/i18n`.
4. Validação com o MCP Inspector (executado com `npx`, sem instalação no sistema).
5. Teste real com ChatGPT e Claude: depende de exposição pública, ainda não decidida.
   Fica documentado como limitação externa, com evidência.

## Referências

- Documentação OpenAI, autenticação de plugins: https://developers.openai.com/plugins/build/auth
- Ligação do ChatGPT: https://developers.openai.com/plugins/deploy/connect-chatgpt
- Túneis MCP seguros: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- ADR-0034, ADR-0037, ADR-0038, ADR-0050.

## Estado da implementação (23/12/2026)

- Feito: metadados e desafio 401 no servidor MCP (PR #573); servidor de autorização na
  API, com migração aditiva, PKCE S256, rotação com deteção de reutilização, revogação
  e revogação em cascata a partir da CLI; ecrã de consentimento na web; 401 HTTP quando
  a API recusa o token.
- Testes: MCP 63 unitários; API 1456 unitários; integração 1079 contra PostgreSQL
  descartável em loopback; web com os três testes do ecrã de consentimento.
- Fluxo validado em processos reais, em loopback, com dados sintéticos.
- Limite de taxa por endereço nos endpoints públicos (registo 20 por hora; token e revogação
  60 por minuto), em memória.
- Decisões do proprietário de 25/12/2026: teto de 500 clientes e remoção por CLI (ponto 12); exceções de redirect registadas (ponto 11).
- Por fazer: teste real com ChatGPT e Claude; MCP Inspector; exposição pública (decisão do
  proprietário, por qualquer meio que cumpra os requisitos do runbook).
  [o runbook](../operations/26-conectores-mcp-remotos.md).
