# ADR-0038 — Escrita pelo MCP com permissão por ferramenta, só para áreas de revisão

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-19 |
| **Gate** | 10 (MCP, fase 2) |
| **Aprovador** | Proprietário: decisão de 19/12/2026, registada nas issues [#65](https://github.com/guiazca/home-erp/issues/65) (escrita pelo MCP aceite) e [#231](https://github.com/guiazca/home-erp/issues/231) (IAs externas podem enviar documentos) |
| **Estende** | [ADR-0034](ADR-0034-acesso-mcp-somente-leitura.md) (resolve o ponto «Por decidir (MCP-2)») e [ADR-0037](ADR-0037-submissao-qr-pilha-de-documentos.md) (generaliza a exceção a outras ferramentas) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O ADR-0034 deixou o MCP só de leitura e deixou as ferramentas de escrita por decidir
(MCP-2). O ADR-0037 abriu uma exceção, só para a submissão de QR fiscal para a pilha de
documentos. O proprietário decidiu, a 19/12/2026, que a escrita pelo MCP é aceite. A
decisão não diz quais operações, e o AGENTS.md mantém a regra de que a IA não escreve
diretamente em dados financeiros, médicos ou pessoais. Este ADR fixa o princípio e as
condições; cada ferramenta de escrita continua a precisar da sua própria decisão.

## Decisão

1. **A escrita pelo MCP é aceite em princípio**, sob as regras deste ADR, para uma
   ferramenta de cada vez.
2. **Cada ferramenta de escrita tem uma permissão própria na credencial** (como
   `apiSubmitInbox` no ADR-0037), não uma permissão geral. Uma credencial só pode fazer
   as operações para que foi emitida. O conjunto de rotas de escrita é fixado por teste;
   acrescentar uma rota é uma decisão de revisão.
3. **Destinos permitidos para escrita pela IA:** apenas áreas de revisão humana, como a
   pilha de documentos. A IA não escreve diretamente em `Transaction`, pagamentos,
   faturas, contratos, recorrências, saldos, investimentos ou dados médicos e pessoais.
   Um movimento financeiro só entra nas finanças por ação de uma pessoa, na web, depois
   de revisão.
4. **Papel:** a credencial de escrita exige que o papel do utilizador possa escrever
   (`canWrite`). Fail-closed, como no ADR-0037.
5. **Isolamento:** todas as escritas filtram por `householdId` da credencial, que é fixado
   na emissão (ADR-0034, ponto 3).
6. **Auditoria:** cada escrita grava um evento com o ator `AI` e sem o conteúdo enviado
   (sem texto de QR, documento, valores ou dados pessoais).
7. **Respostas mínimas:** a ferramenta de escrita devolve só o identificador, o estado e
   os avisos. Não devolve o conteúdo que acabou de enviar.
8. **Sem confirmação prévia substitutiva:** o ADR não dispensa a revisão humana quando ela
   for exigida pela área de destino. A confirmação prévia de cada ferramenta é definida na
   decisão própria dessa ferramenta.
9. **Emissão e revogação continuam só no servidor, pela CLI.** Uma credencial de escrita
   não é emitida pela web nem por uma sessão do MCP.

## Alternativas consideradas

| Alternativa | Porque não |
| --- | --- |
| Uma credencial de escrita geral, para qualquer rota | Alarga a superfície para lá de cada decisão. Já recusada no ADR-0037. |
| Escrita direta em finanças pela IA, com confirmação no cliente | Contraria o AGENTS.md («a IA não escreve em dados financeiros»). Exigiria alterar o AGENTS.md, decisão separada. |
| Manter só a leitura e a submissão pela web | Obriga a copiar à mão o que a IA já extraiu. Fica como fallback de cada ferramenta. |

## Consequências

### Positivas

- O MCP pode evoluir por ferramentas pequenas, cada uma com permissão, teste e decisão
  própria.
- A pilha de revisão continua a ser o único ponto de entrada de dados vindos da IA para o
  financeiro.

### Negativas

- Cada ferramenta de escrita precisa de um ciclo de decisão e de testes antes de existir.
- A credencial de escrita aumenta a superfície de ataque em relação ao ADR-0034; a
  revogação por utilizador continua a cobrir todas as credenciais.

### Riscos aceites

- Um cliente de IA pode submeter lixo à pilha de revisão. Aceite: a pilha não altera
  finanças e o utilizador pode rejeitar cada item.
- Se uma ferramenta de escrita for implementada sem a sua decisão própria, o teste de
  conjunto de rotas deve falhar. Se a falha não existir, trata-se como defeito de segurança.

## Quando reconsiderar

- Se for pedido a uma ferramenta de escrita que altere dados financeiros ou pessoais
  diretamente: exige alteração do AGENTS.md e novo ADR.
- Se uma credencial de escrita for usada fora do loopback (exposição externa): exige o
  ADR próprio de exposição (MCP-1).
