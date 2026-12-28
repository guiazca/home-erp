# ADR-0062 — Preço registado pela IA atualiza o último preço e gera alertas

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (28/12/2026), por decisão do proprietário |
| **Data** | 2026-12-28 |
| **Gate** | Fora de Gate (decisão do proprietário) |
| **Aprovador** | Proprietário, 28/12/2026. Motivo: com a busca automática, a IA encontra uma descida de preço e o sistema não avisava. |
| **Substitui** | [ADR-0056](ADR-0056-escrita-mcp-historico-de-precos.md), ponto 6 (efeitos colaterais) |
| **Substituído por** | — |
| **Relacionado** | [ADR-0053](ADR-0053-seguidor-de-precos.md), [ADR-0056](ADR-0056-escrita-mcp-historico-de-precos.md), [issue #26](https://github.com/guiazca/home-erp/issues/26) |

## Contexto

O ADR-0056 aceitou que uma entrada de preço escrita pela IA apenas acrescenta ao histórico: não muda o último preço, não muda o preço-alvo, não gera alertas. O motivo era não automatizar notificações a partir de escrita da IA.

Esse desenho falha no fluxo que o proprietário quer. Com a IA a pesquisar preços nas lojas e a gravá-los, o último preço fica desatualizado e uma descida encontrada pela IA não gera aviso. A própria lista de «quando reconsiderar» do ADR-0056 prevê esta mudança: «se o histórico passar a alimentar alertas automáticos».

## Decisão

1. **O preço da IA passa a ser o último preço do item.** A entrada atualiza a moeda e o último preço do produto, para que a verificação automática compare com o preço mais recente.
2. **Os mesmos alertas da verificação automática.** Uma entrada da IA gera alerta de queda de preço e de preço-alvo atingido, com a mesma regra que a verificação automática usa. Os alertas são criados pelo sistema, não pela IA.
3. **Atomicidade.** A entrada no histórico, a atualização do último preço, os alertas e o evento de auditoria são uma única escrita.
4. **Repetição.** Uma repetição com a mesma chave não gera segundo alerta nem nova atualização (ADR-0056, ponto 9 mantém-se).
5. **O que não muda.** O preço-alvo não é alterado pela IA. A data da última verificação (`lastCheckedAt`) não é movida, para não adiar a verificação automática do item. A disponibilidade continua `UNKNOWN`.
6. **Isolamento.** A atualização filtra por `householdId`, como as restantes escritas do módulo (ADR-0056, ponto 8).

Os pontos 1 a 5, 7, 8 e 10 do ADR-0056 mantêm-se.

## Consequências

### Positivas

- Uma descida de preço encontrada pela IA gera o mesmo aviso que uma verificação automática.
- O último preço reflete a informação mais recente, de qualquer origem.

### Negativas

- Um preço errado da IA passa a gerar alertas e a alterar o último preço, não apenas o histórico. A correção pela web (ADR-0056, ponto 5) continua por fazer e torna-se mais necessária.
- Uma verificação automática concorrente pode sobrescrever o último preço com a leitura da loja. Aceite: a leitura automática da loja é a mais recente quando ocorre.

## Quando reconsiderar

- Se a correção e a remoção lógica pela web (ADR-0056, ponto 5) não estiverem implementadas antes de a IA gravar em produção sem revisão.
- Se a IA gravar em outros destinos além do histórico de preços.

## Reversibilidade

Reversível: a atualização do último preço pode ser refeita pela verificação automática seguinte, e os alertas da IA são identificáveis pela origem da entrada.
