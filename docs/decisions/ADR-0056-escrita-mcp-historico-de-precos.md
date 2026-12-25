# ADR-0056 — Escrita pelo MCP no histórico de preços do Seguidor de preços

| Campo | Valor |
| --- | --- |
| **Estado** | Rejeitado (25/12/2026) pelo proprietário: o histórico de preços é dado pessoal, e a escrita direta da IA é proibida pelo AGENTS.md e pelo ADR-0038. |
| **Data** | 2026-12-25 |
| **Gate** | 5C (Seguidor de preços) e 10 (MCP, fase 2) |
| **Aprovador** | Proprietário, a confirmar. Escolha da opção a 25/12/2026 em conversa, sem aprovação formal desta versão. |
| **Substitui** | — |
| **Substituído por** | — |
| **Relacionado** | [ADR-0034](ADR-0034-acesso-mcp-somente-leitura.md), [ADR-0038](ADR-0038-escrita-mcp-por-permissao.md) (ponto 3 alterado só para este destino), [ADR-0053](ADR-0053-seguidor-de-precos.md), [issue #26](https://github.com/guiazca/home-erp/issues/26) |

## Contexto

O Seguidor de preços regista produtos por URL, o preço atual, um preço-alvo e um histórico de preços por household (ADR-0053). Hoje o histórico só se preenche pela extração do próprio sistema, que ainda não tem verificação automática em produção.

O proprietário quer que uma IA com acesso ao MCP pesquise preços de produtos em lojas e os grave no sistema, sem passar por revisão a cada registo. Exemplo: pedir promoções de vinhos e gravar os preços e os links encontrados.

Restrições que se aplicam:

- O ADR-0038 (ponto 3) só permite escrita da IA em áreas de revisão humana, e proíbe a escrita direta em dados pessoais.
- O AGENTS.md proíbe deixar a IA escrever diretamente em dados financeiros, médicos ou pessoais.
- O ADR-0053 não permite contornar proteções nem consultas proibidas pelo site visitado. Nenhum passo deste ADR faz o sistema visitar lojas.

O que não se sabe: se a informação de preços de um household conta como dado pessoal para efeitos do AGENTS.md. O proprietário deve decidir essa interpretação, e este ADR só é aceite depois dessa decisão.

## Decisão rejeitada

O proprietário rejeitou esta proposta a 25/12/2026, por considerar o histórico de preços dado pessoal. Não há exceção ao AGENTS.md nem ao ADR-0038. Ficam as alternativas abaixo.

## Decisão proposta (não aplicada)

1. **Uma ferramenta de escrita, uma permissão própria.** A credencial de escrita do MCP tem a permissão `priceHistoryWrite`. Só pode criar entradas no histórico de preços de itens do próprio household. Não tem permissão para alterar itens, preços-alvo, notificações ou finanças.
2. **Destino permitido:** o histórico de preços (`price_tracking`). Não altera `Transaction`, contas, cartões, faturas, contratos, orçamentos, investimentos nem dados médicos.
3. **Registos de origem obrigatórios.** Cada entrada leva: URL do produto (nunca um link de pesquisa como item acompanhado), loja, moeda, preço, data e hora da observação, e o ator `AI`. Um link de pesquisa pode ser guardado como origem descritiva da descoberta, mas não identifica um produto.
4. **Marca de origem.** Entradas escritas pela IA ficam marcadas como tal, para serem filtradas no ecrã e na API.
5. **Correção e remoção pelo proprietário.** Cada entrada pode ser apagada ou corrigida na web, por uma pessoa com papel `OWNER` ou `MEMBER`, com registo de auditoria. A remoção é lógica, para não reescrever silenciosamente o histórico.
6. **Sem efeitos colaterais.** Uma entrada da IA não dispara notificações de alvo atingido, não muda o preço-alvo e não cria itens acompanhados. Se a IA encontrar um produto novo, grava primeiro o link do produto como item de descoberta, sem verificação automática.
7. **Respostas mínimas.** A ferramenta devolve identificador, estado e avisos, sem devolver o conteúdo enviado (ADR-0038, ponto 7).
8. **Isolamento.** Todas as escritas filtram pelo `householdId` fixado na emissão da credencial (ADR-0034, ponto 3). Testes negativos de isolamento entre households são obrigatórios.
9. **Auditoria.** Cada escrita grava um evento com ator `AI`, sem o URL completo nem o conteúdo de páginas, mais o identificador da entrada.
10. **Emissão e revogação só no servidor**, pela CLI, como no ADR-0034.

## O que este ADR alteraria (não aplicado)

- **ADR-0038, ponto 3:** acrescenta uma exceção para o histórico de preços, que não é área de revisão humana. A exceção vale só para o destino descrito no ponto 2.
- **AGENTS.md, secção «Nunca»:** a exceção só é válida se o proprietário decidir que o histórico de preços não é dado pessoal. Sem essa decisão, este ADR não entra em vigor.

## Alternativas consideradas

### A — Fila de revisão antes do histórico (caminho compatível)

A IA grava numa área `pendente`, e o proprietário confirma cada entrada. Cumpre o ADR-0038 sem alterações. Fica como caminho a propor em ADR próprio, se o proprietário o quiser.

### B — Escrita direta sem marca de origem

Recusada. Impede auditar e corrigir entradas erradas.

### C — Sistema pesquisa as lojas sozinho

Fica fora deste ADR. Qualquer consulta automática do sistema exige um ADR próprio, com a aprovação do proprietário por loja, conforme o ADR-0053.

## Consequências

### Positivas

- O acompanhamento de preços deixa de depender de digitação manual.
- Cada registo é rastreável até à origem, e pode ser corrigido.

### Negativas

- O histórico pode conter preços errados até alguém os corrigir.
- A IA é a única fonte de parte dos dados, sem verificação independente.
- Um cliente de IA com credencial de escrita aumenta a superfície em relação ao ADR-0034.

### Riscos aceites

- Preços errados ou desatualizados. Mitigação: marca de origem, correção e remoção lógica.

## Quando reconsiderar

- Se a interpretação de dado pessoal mudar.
- Se o histórico passar a alimentar cálculos financeiros ou alertas automáticos.
- Se a IA gravar em mais destinos.

## Implementação

Não há código neste ADR. A implementação começa só depois de aceite, com testes de conjunto de rotas, de isolamento e de auditoria.

## Reversibilidade

Sem efeito, por rejeição. Se a proposta voltar, será um ADR novo.

Reversível: a ferramenta pode ser removida da credencial, e as entradas da IA podem ser apagadas pela marca de origem.
