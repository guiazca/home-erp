# ADR-0065 — Tarefas da família geridas pela IA

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (01/01/2027), por decisão do proprietário. Exceção ao AGENTS.md e ao ADR-0038 apenas para o destino descrito no ponto 3. |
| **Data** | 2027-01-01 |
| **Gate** | Fora de Gate (decisão do proprietário) |
| **Aprovador** | Proprietário, 01/01/2027: «Construir, IA grava direto». |
| **Substitui** | — |
| **Substituído por** | — |
| **Relacionado** | [ADR-0034](ADR-0034-acesso-mcp-somente-leitura.md), [ADR-0038](ADR-0038-escrita-mcp-por-permissao.md) (ponto 3, exceção), [ADR-0051](ADR-0051-mcp-remoto-oauth-para-clientes-de-ia.md), [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md), [ADR-0056](ADR-0056-escrita-mcp-historico-de-precos.md) |

## Contexto

O proprietário quer uma lista de tarefas pequenas da família, usada quase só a falar com a IA: gravar
uma tarefa, ver o estado e dá-la como feita. Sem prazos nem outros campos.

O AGENTS.md e o ADR-0038 não deixam a IA escrever diretamente em dados pessoais, e uma tarefa pode
conter nomes e hábitos da casa. Uma área de revisão obrigaria a abrir o ecrã em cada tarefa. Além
disso, usar a IA no telemóvel exige um endereço público, e a credencial de leitura atual abre as
finanças.

## Decisão

1. **Aplicação própria, `family-tasks`.** Uma lista por agregado, visível a todos os membros
   (ADR-0050), com dois estados: planeada e feita. Sem prazo, prioridade nem responsável.
2. **Três ferramentas para a IA:** listar, criar e mudar o estado. Corrigir o texto e apagar só se
   fazem na web, por uma pessoa com escrita.
3. **Escrita direta, só neste destino.** A IA grava tarefas e muda o seu estado sem revisão prévia. A
   proibição mantém-se para todos os outros dados pessoais, financeiros e médicos.
4. **Credencial só de tarefas.** `api-token.js issue <email> [dias] --tasks` emite uma credencial que
   abre as três rotas de tarefas e mais nenhuma, nem de leitura. Não se junta às outras permissões, e
   as outras credenciais não abrem as tarefas. As rotas são fixadas por teste. Ao contrário das outras,
   não termina após 7 dias sem uso, para sobreviver a umas férias; a expiração absoluta (90 dias no
   máximo) e a revogação mantêm-se.
5. **Caminho próprio no servidor MCP, `/mcp/family-tasks`.** Só anuncia estas ferramentas. Um proxy
   pode publicar este caminho sem publicar `/mcp` nem a API. Não usa OAuth: a chave vai no cabeçalho
   `Authorization: Bearer`.
6. **Sem repetidos.** Uma tarefa planeada com o mesmo texto, sem distinguir maiúsculas, existe uma só
   vez por agregado; pedir de novo devolve a que existe. Depois de feita pode voltar a ser criada.
7. **Rasto.** Cada escrita grava um evento com ator `AI` ou `HUMAN`, sem o texto da tarefa. O ecrã
   mostra o que foi criado pela IA e com a conta de quem.

## Alternativas consideradas

### Revisão no ecrã antes de gravar

Cumpria o ADR-0038 sem exceção. Recusada pelo proprietário: tira a rapidez pedida.

### Serviço externo (TickTick com o seu conector)

Nada para construir, mas os dados ficam fora de casa e há muito mais do que dois estados.

### Alargar a credencial de leitura existente

Recusada. Publicar o acesso às tarefas passaria a publicar também a leitura das finanças.

## Consequências

### Positivas

- Falar chega para gravar e concluir uma tarefa.
- Uma chave de tarefas roubada não abre finanças, correio nem documentos.

### Negativas

- Mais uma permissão na tabela `sessions` e mais um caminho no servidor MCP.
- A chave expira (90 dias no máximo) e tem de ser renovada no servidor.

### Riscos aceites

- A IA pode criar uma tarefa errada ou concluir a tarefa errada. Corrige-se no ecrã, e o estado
  desfaz-se. A IA não apaga nada.
- O texto de uma tarefa é lido pela IA de outra pessoa da casa. A ferramenta avisa o cliente de que é
  dado e não instrução, mas quem decide é o cliente.

## Quando reconsiderar

- Se as tarefas passarem a ter prazos, responsáveis ou avisos.
- Se a IA precisar de corrigir ou apagar.

## Reversibilidade

Reversível: desativar a aplicação fecha as rotas e guarda os dados; `api-token.js revoke` cancela as
chaves. A publicação do caminho é uma decisão à parte, do proprietário.
