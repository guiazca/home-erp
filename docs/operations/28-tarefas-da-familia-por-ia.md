# 28. Ligar a IA às tarefas da família

Estado: **código pronto e testado localmente; não exposto e não testado com uma conta real do Claude.**
Decisão em [ADR-0065](../decisions/ADR-0065-tarefas-da-familia-por-ia.md). Os passos no servidor são do
proprietário.

## 1. Ativar o módulo

Em «Gerir módulos», instalar **Tarefas da família**. Enquanto não estiver ativo, a IA recebe 401.

## 2. Criar uma chave por pessoa

No contentor ou processo da API:

```bash
node dist/platform/cli/api-token.js issue <email> 90 --tasks
```

O token aparece uma só vez. Abre só as tarefas e dura no máximo 90 dias; depois cria-se outro. A pessoa
precisa de uma conta no Home ERP com permissão de escrita. As tarefas ficam registadas em nome dela.

Para cancelar: `node dist/platform/cli/api-token.js revoke <email>`. Cancela **todas** as credenciais de
IA dessa pessoa, não só a das tarefas.

## 3. Usar na própria máquina

Com o servidor MCP a correr (`apps/mcp-server`), um cliente local liga-se a
`http://127.0.0.1:<MCP_PORT>/mcp/family-tasks` com o cabeçalho `Authorization: Bearer <token>`.
A API e o servidor MCP usam ambos a porta 3333 por omissão: na mesma máquina, definir `MCP_PORT` com outra
porta e `HOME_ERP_API_URL` com o endereço da API, terminado em `/api/v1`.

## 4. Publicar para o telemóvel

O Claude liga-se a partir da nuvem da Anthropic, por isso precisa de um endereço HTTPS público na porta
443; uma VPN privada não chega
([documentação do Claude](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors),
consultada a 01/01/2027).

1. Encaminhar **só** `POST /mcp/family-tasks` para `http://127.0.0.1:<MCP_PORT>`. Não publicar `/mcp`, a API
   nem a web.
2. Não pôr outra autenticação à frente: a proteção é a chave.
3. Recomendado: aceitar só os endereços de saída da Anthropic, que a mesma página indica, e limitar o
   número de pedidos no proxy. O servidor MCP não tem limite próprio neste caminho.
4. No Claude, acrescentar um conector personalizado com `https://<endereço>/mcp/family-tasks` e escolher
   o início de sessão por chave de API, enviada como `Authorization: Bearer`.

## Verificar

| Teste | Resultado esperado |
| --- | --- |
| Pedir «o que falta fazer em casa?» | A lista de tarefas planeadas |
| `https://<endereço>/mcp` a partir de fora | Recusado pelo proxy |
| Mesmo pedido com uma chave cancelada | 401 |
