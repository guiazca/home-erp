# Servidor MCP do Home ERP

**Estado:** em desenvolvimento, só leitura, só em loopback. Não está instalado em
nenhum ambiente nem exposto. Desenho em [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md);
pedido em [issue #65](https://github.com/guiazca/home-erp/issues/65).

O serviço (`apps/mcp-server`) dá a clientes de IA compatíveis com MCP acesso de
**leitura** às finanças e aos preços acompanhados do household. Não tem acesso à base de dados: chama a API
existente com a credencial de quem liga. A API decide o que essa credencial vê.

## 1. Emitir uma credencial

A credencial é uma sessão só de leitura, com prazo, revogável, ligada ao household
em que foi emitida. Emite-se no servidor onde corre a API, nunca pelo browser:

```bash
cd apps/api
node dist/cli/api-token.js issue <email> 30     # 1 a 90 dias; o token é mostrado uma vez
node dist/cli/api-token.js revoke <email>       # revoga todas as credenciais de leitura desse utilizador
```

Cada emissão e revogação fica registada na auditoria, sem o token. A credencial
nunca funciona como cookie, recusa qualquer método que não seja leitura, mesmo para
um OWNER, e só entra nas oito rotas que o MCP usa. Expira também por inatividade (7
dias, regra da sessão).

A credencial termina com a alteração ou recuperação da palavra-passe, com a retirada
do acesso ao household, com a revogação pela CLI e quando o utilizador é desativado.
**Não** termina com o logout do browser.

## 2. Configurar e arrancar

| Variável | Por omissão | Função |
| --- | --- | --- |
| `HOME_ERP_API_URL` | `http://127.0.0.1:3000/api/v1` | Base da API. Tem de ser http ou https. |
| `MCP_HOST` | `127.0.0.1` | Só aceita loopback (`127.0.0.1`, `localhost`, `::1`). |
| `MCP_PORT` | `3333` | Porta do endpoint. |
| `MCP_ALLOWED_ORIGINS` | vazio | Origens de browser aceites, separadas por vírgulas. Vazio: nenhuma. |

```bash
pnpm --filter @home-erp/mcp-server build
HOME_ERP_API_URL=http://127.0.0.1:3000/api/v1 node apps/mcp-server/dist/main.js
```

O endpoint é `http://127.0.0.1:3333/mcp`, em Streamable HTTP, sem estado. Cada
pedido leva `Authorization: Bearer <token>`. Sem credencial ou com uma credencial
mal formada, a resposta é 401. Um pedido com cabeçalho `Origin` que não esteja na
lista é recusado com 403. `GET` e `DELETE` devolvem 405 (não há stream de sessão).

## 3. Ligar um cliente

Um cliente liga-se com o endpoint e o cabeçalho de autorização. Exemplo para o Claude
Code (sintaxe a confirmar com a versão instalada):

```bash
claude mcp add --transport http home-erp http://127.0.0.1:3333/mcp \
  --header "Authorization: Bearer <token>"
```

**Compatibilidade, com o que foi verificado:**

| Cliente | Estado |
| --- | --- |
| Cliente oficial do SDK TypeScript, Streamable HTTP | **Verificado** (testes automáticos e o script de smoke contra a API real) |
| Claude Code, Claude Desktop, ChatGPT | **Não verificado.** Os conectores remotos desses clientes pedem um endpoint HTTPS público e autenticação OAuth. Nenhum dos dois existe nesta fase, por decisão do ADR-0034. |

## 4. Ferramentas (só leitura)

| Ferramenta | Dados | Rota da API |
| --- | --- | --- |
| `list_accounts` | Contas, saldo de cada uma e totais por moeda | `GET /accounts`, `GET /accounts/totals` |
| `list_categories` | Categorias ativas e nome da categoria-mãe | `GET /categories/flat` |
| `list_movements` | Movimentos por período, conta, categoria ou texto; paginado | `GET /transactions` |
| `list_income_expenses` | Só receitas (`INCOME`) ou só despesas (`EXPENSE`); paginado | `GET /transactions` |
| `list_cards` | Cartões, limite, dívida atual e limite disponível | `GET /cards` |
| `get_card_statements` | Faturas de um cartão (datas, totais, pago, em aberto, estado) | `GET /cards/:id/statements` |
| `get_budget_status` | Estado dos orçamentos de um mês (`AAAA-MM`) | `GET /budgets/status` |
| `list_contracts` | Contratos, fornecedor, preço esperado hoje e número de cobranças | `GET /contracts` |
| `list_price_items` | Produtos acompanhados: preço, preço-alvo, estado e última leitura | `GET /price-tracking/items` |
| `get_price_history` | Preços observados de um produto (os mais recentes) | `GET /price-tracking/items/:id/observations` |
| `list_price_alerts` | Alertas de preço (descida e preço-alvo atingido) | `GET /price-tracking/alerts` |

Todas as ferramentas declaram `readOnlyHint`. A credencial só entra nas rotas acima,
todas `GET`; qualquer outra rota responde 403 mesmo com leitura. Os argumentos são validados antes de
qualquer chamada à API: datas `AAAA-MM-DD`, `limit` de 1 a 100, `cardId` um UUID.

**Fora desta fase:** calendário, investimentos e qualquer escrita.

## 5. Dados que não saem

Cada ferramenta envia só os campos da sua lista branca (ver
`apps/mcp-server/src/projections.ts`). Ficam de fora, entre outros: últimos dígitos
de cartão, IBAN, titulares e responsáveis, histórico de preços dos contratos e
ligações de reembolso. Um erro da API é devolvido como mensagem genérica, sem o corpo
da resposta nem o token. Cada chamada gera uma linha de auditoria no stderr, com a
ferramenta, o resultado, o motivo do erro, os **nomes** dos argumentos e a duração.

## 6. Testes

```bash
pnpm --filter @home-erp/mcp-server test                  # unitários e HTTP ponta a ponta com fake API
pnpm --filter @home-erp/api test                         # inclui o guard com credencial de API
cd apps/api && TEST_DATABASE_URL=<base terminada em _it> pnpm test:integration -- api-token
HOME_ERP_MCP_TOKEN=<token> node apps/mcp-server/scripts/smoke.mjs   # contra o serviço a correr
```

O smoke test imprime só contagens, nunca os dados.

## 7. O que não está feito

- Ferramentas de escrita (fase 2 do MCP, com pré-visualização e confirmação; não autorizada).
- Exposição externa, OAuth e conectores remotos (decisão MCP-1 no ADR-0034).
- Verificação com Claude Code, Claude Desktop e ChatGPT.
- Rotação automática de credenciais. Hoje renova-se por emissão e revogação manual.
