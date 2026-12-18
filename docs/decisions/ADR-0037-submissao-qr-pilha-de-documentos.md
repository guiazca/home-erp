# ADR-0037 — Submissão de QR fiscal por credencial de API, para uma pilha de documentos por rever

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (18/12/2026) |
| **Data** | 2026-12-17 |
| **Gate** | 10 (MCP) e documentos (#231) |
| **Aprovador** | Proprietário: escolheu a opção A (17/12/2026, issue [#231](https://github.com/guiazca/home-erp/issues/231)). ADR aceite pelo proprietário a 18/12/2026 |
| **Estende** | [ADR-0034](ADR-0034-acesso-mcp-somente-leitura.md) (a regra «só leitura» passa a ter uma exceção explícita) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A issue #231 pede que um cliente de IA leia o QR de uma fatura, ou uma foto dela, e envie
o documento para uma pilha de notas. O utilizador revê essa pilha depois e decide o que
entra nas finanças. O ADR-0034 deixou o MCP só de leitura. Esta decisão cria a única
exceção, e só para essa submissão.

## Decisão

1. **Uma credencial de leitura pode ter uma permissão extra: `apiSubmitInbox`.** É uma
   coluna da tabela `sessions` (migração aditiva `20261217100000_document_inbox`). Sem
   ela, a credencial continua a só ler, como no ADR-0034.
2. **Uma única rota de escrita.** `POST /documents/inbox/qr`, marcada com
   `@ApiSubmitInboxAllowed()`. O conjunto é fixado por teste: acrescentar uma rota é uma
   decisão de revisão, como no ADR-0034.
3. **Só para papéis que podem escrever.** A credencial de submissão exige que o papel do
   utilizador possa escrever (`canWrite`). Fail-closed: a credencial não alarga o papel.
   A CLI recusa `--inbox` para um papel só de leitura.
4. **Nada de finanças.** A submissão cria um `DocumentInboxItem` com estado `PENDING`.
   Não cria despesas, movimentos, pagamentos nem faturas. A importação é uma decisão
   futura e separada, tomada pelo utilizador na revisão.
5. **Guarda só os campos do QR**, nunca o texto bruto. O campo `contentHash` (SHA-256 do
   texto) impede duplicados dentro de um household, e o mesmo documento de outro
   household conta como novo.
6. **Isolamento.** Todas as leituras e escritas filtram por `householdId` do pedido. Um
   cursor de outro household devolve página vazia sem ler dados. A credencial fixa o
   household da emissão (ADR-0034, ponto 3).
7. **Auditoria.** Cada submissão grava `document_inbox.submitted` com o ator (`AI` para a
   credencial, `HUMAN` para o browser) e sem o texto do QR.
8. **MCP.** A ferramenta `submit_fiscal_qr` envia `{ raw }` e devolve id, estado, duplicado
   e avisos. Não devolve o texto, o NIF nem o total. Os erros da API não são repetidos.
9. **Fora desta decisão:** leitura de fotos (o cliente de IA extrai o QR da imagem antes de
   chamar a ferramenta; uma biblioteca de leitura de QR no servidor seria uma dependência
   nova e precisa de aprovação), armazenamento dos originais, ecrã de revisão na web e
   importação para as finanças. Ficam para entregas seguintes.

## Alternativas consideradas

| Alternativa | Porque não |
| --- | --- |
| Manter o MCP só de leitura e pôr a submissão só na web | Obriga a copiar o QR à mão; o pedido do proprietário era o cliente de IA. Fica como fallback. |
| Uma credencial de escrita geral | Alarga a superfície para lá da pilha de documentos. Proibido pelo ADR-0034. |
| Submeter diretamente a despesa | A IA não escreve em dados financeiros (AGENTS.md). A revisão é obrigatória. |

## Consequências

- Uma credencial emitida com `--inbox` pode, no máximo, acrescentar documentos pendentes.
  Revogar com `revoke` termina todas as credenciais de leitura do utilizador, com ou sem
  submissão.
- Testes: guarda (submissão só na rota certa, só com a flag, só com papel de escrita,
  cookie recusado, sessão do browser inalterada), serviço (duplicados por household, cursor
  alheio, corrida com P2002, dados brutos fora da escrita e da auditoria), MCP (um único
  POST com o token do chamador, validação antes da API, erros sem eco).
- Não verificado nesta entrega: testes de integração com PostgreSQL (migração e
  restrições reais) e `prisma migrate diff`. Não há PostgreSQL neste ambiente.
