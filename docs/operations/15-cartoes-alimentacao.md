# Cartões alimentação/refeição

**Estado:** implementado e testado com dados sintéticos em desenvolvimento
(26/11/2026), [issue #24](https://github.com/guiazca/home-erp/issues/24). **Não
instalado em produção nem usado com dados reais.** Modelo e questões em aberto:
[ADR-0017](../decisions/ADR-0017-meal-benefit-cards.md) (aceite em princípio a 26/11/2026).

## O que existe

| Área             | Comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cadastro         | Vários cartões por household: nome, emissor, últimos 4 dígitos, titular (membro) ou partilhado, país, moeda, saldo inicial. Editar, arquivar, reativar, com auditoria. Nunca número completo nem PIN (a API recusa)                                                                                                                                                                                                                                                      |
| Carregamento     | Registo manual do carregamento confirmado (`BENEFIT_LOAD`). Não é receita nem despesa em nenhum relatório                                                                                                                                                                                                                                                                                                                                                                |
| Previsão         | Valor e dia mensais opcionais; o ecrã compara previsto com recebido no mês e, com dia definido, aparece no [calendário](17-calendario-financeiro.md). Não cria movimentos                                                                                                                                                                                                                                                                                                |
| Titulares        | Qualquer [pessoa](../decisions/ADR-0018-people-holders-and-invites.md), com ou sem login; várias por pessoa; mudança auditada; filtro por pessoa ou família                                                                                                                                                                                                                                                                                                              |
| Relatório mensal | Por cartão: início, carregado, outras entradas, compras, estornos e fim; carregamentos do mês; despesa por categoria; **poder de compra** (dinheiro e benefícios lado a lado, nunca como património)                                                                                                                                                                                                                                                                     |
| Importação       | CSV manual com pré-visualização, pelo pipeline existente (ficheiro e linhas originais preservados). Positivo exige dizer se é carregamento ou estorno de uma compra. A conta nunca fica com mais cópias de uma linha do que as de um mesmo ficheiro (comparação por data, valor e texto normalizados; movimentos anulados não contam). «É outro movimento, igual a este» ultrapassa-o linha a linha, com auditoria. Uma linha recusada é reportada e não trava as outras |
| Compra           | Despesa normal, com categoria; entra uma vez em relatórios e orçamentos                                                                                                                                                                                                                                                                                                                                                                                                  |
| Pagamento misto  | Uma compra, cartão + conta bancária ou dinheiro na mesma moeda. As vistas por titular repartem-na                                                                                                                                                                                                                                                                                                                                                                        |
| Estorno          | Parcial ou total, ligado à compra, limitado ao que o cartão pagou; na data do estorno                                                                                                                                                                                                                                                                                                                                                                                    |
| Anulação         | Movimento registado por engano fica no histórico como anulado. Compra com estornos ativos não se anula nem se recategoriza                                                                                                                                                                                                                                                                                                                                               |
| Idempotência     | Carregamento, compra e estorno aceitam `idempotencyKey`; a interface envia sempre uma por formulário. A mesma chave com dados diferentes é recusada (409)                                                                                                                                                                                                                                                                                                                |
| Saldos           | Separados do banco no dashboard, nos totais, no relatório de saldos e no património líquido                                                                                                                                                                                                                                                                                                                                                                              |
| Regras           | Sem receitas, sem saída por transferência, sem pagamento de faturas de cartão de crédito, fora do emparelhamento. Carregar do próprio banco é uma transferência normal                                                                                                                                                                                                                                                                                                   |

Ecrã `/beneficios`. API `/api/v1/finance/benefit-cards` (`GET`, `POST`, `PATCH /:id`,
`POST /:id/archive|reactivate`, `GET /:id/movements`, `POST /:id/top-ups`,
`POST /:id/purchases`, `POST /:id/purchases/:txId/reversals`, `GET /:id/top-up-matches`, `POST /:id/top-up-links`,
`GET /:id/payment-accounts`, `POST /:id/purchases/preview`).
A anulação usa `DELETE /api/v1/finance/transactions/:id`.

`GET /:id/movements` responde por páginas (`limit`, 50 por omissão e 200 no máximo, e
`cursor`), da mais recente para a mais antiga; `nextCursor` é `null` na última. Com
`reversibleOnly=true` devolve só as compras ainda estornáveis, com `balanceAfter` a `null`.

`POST /:id/purchases/preview` diz quanto uma compra tira do cartão e com que saldo ele fica, sem
gravar nada; o ecrã usa essa resposta para pedir confirmação quando o saldo não chega.
`GET /:id/payment-accounts` lista as contas que podem pagar o resto: ativas, na moeda do cartão e
visíveis para quem pergunta.

**Conciliação de carregamentos (issue #288).** `GET /:id/top-up-matches` sugere, para
cada carregamento, as transferências bancárias da mesma moeda, com o mesmo montante
exato e até 3 dias de diferença (`TOP_UP_MATCH_WINDOW_DAYS`). Duas situações:
`SAME_LOAD_AS_TRANSFER`, em que a transferência do banco já carregou o cartão
(lançar também o carregamento contaria o saldo duas vezes), e
`POSSIBLE_BANK_SOURCE`, saída bancária sem ligação ao cartão. Mostra movimentos de todas
as contas do agregado ([ADR-0050](../decisions/ADR-0050-visibilidade-global-do-agregado.md)).
Um carregamento do empregador sem movimento bancário devolve lista vazia, o caso normal.

**Decisão de uma pessoa.** No ecrã `/beneficios`, a secção «Origem dos carregamentos» de cada cartão mostra as sugestões e permite confirmar ou rejeitar. Por baixo, `POST /:id/top-up-links` com `{ topUpId, bankTransactionId,
decision: CONFIRMED | REJECTED }` regista a origem escolhida na tabela
`benefit_top_up_links`. Só aceita um par que as sugestões produzam no momento da gravação, com as linhas bloqueadas, para que uma edição concorrente não deixe passar uma sugestão que já não existe. Não cria,
altera nem apaga transações e não muda saldos. Repetir a mesma decisão não duplica.
Um carregamento e uma transferência têm no máximo uma ligação confirmada; para
mudar, rejeite primeiro. Cada decisão gera um evento de auditoria
(`benefit_top_up_link.confirmed|rejected`). Se a transferência já carregou o cartão,
o carregamento duplicado continua a contar até ser anulado pelo fluxo normal de
anulação: a ligação só o assinala.

## Casos de aceitação da issue #24

| #   | Caso                                                  | Evidência                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | €120 + €250 = €370 em benefícios, separados do banco  | Integração PostgreSQL                                                                                                                                                                                                                                     |
| 2   | Carregamento de €180 sem receita bancária             | Integração e smoke HTTP                                                                                                                                                                                                                                   |
| 3   | Compra de €65 (€40 + €25) conta €65 uma vez           | Integração, smoke HTTP e browser                                                                                                                                                                                                                          |
| 4   | Estorno de €15 corrige saldo e despesa, com histórico | Integração, smoke HTTP e browser                                                                                                                                                                                                                          |
| 5   | Repetição não duplica                                 | Registo manual (chave de idempotência) e importação CSV (mesmo ficheiro, exportações sobrepostas e confirmações simultâneas), em integração e HTTP                                                                                                        |
| 6   | Titulares e households sem fuga de dados              | Isolamento entre households testado (404). Visibilidade global do agregado ([ADR-0050](../decisions/ADR-0050-visibilidade-global-do-agregado.md)): todos os membros veem o cartão e os movimentos. Teste em `test/integration/global-visibility.itest.ts` |

## Evidência de 26/11/2026

- `apps/api/test/integration/benefit-cards.itest.ts` (21) e os casos de `review-findings.itest.ts`, em PostgreSQL 17,
  incluindo concorrência (estornos, chave repetida, categoria de sistema,
  cancelamento contra estorno) e atomicidade com falha forçada.
- `scripts/smoke-test-benefit-cards.mjs`: 46 verificações HTTP com dois households.
- [Percursos de browser](../../scripts/e2e/README.md) (Chrome headless, 1280 px e
  390 px), sem exceções de JavaScript nem scroll horizontal da página.

## Lacunas

1. Um segundo titular **com login** depende de um convite do administrador.
2. Visibilidade global do agregado ([ADR-0050](../decisions/ADR-0050-visibilidade-global-do-agregado.md)). Os avisos de validade na caixa de entrada usam só os cartões partilhados.
3. Só CSV e sem integração com emissores. **Decisão (issue #288):** não há integração por emissor no repositório, e não se presume acesso automático. Levantamento feito a 19/12/2026: não se encontrou API pública e oficial para consulta de saldo ou extrato de portador nos emissores Edenred (Ticket), Pluxee (ex-Sodexo) e Alelo. O que existe é o app de cada emissor e, na Edenred, um portal de APIs corporativas sem API de saldo de benefício. A Alelo oferece um extrato eletrónico para estabelecimentos (conciliação de recebíveis), não para o portador. Sem uma via oficial verificada e aprovação do proprietário, não se liga nenhum serviço externo. Reabrir só com uma fonte oficial que descreva a API e o acesso. A validade dos saldos é indicada pelo utilizador em cada carregamento (issue #287, [ADR-0039](../decisions/ADR-0039-validade-saldo-cartoes-alimentacao.md)); não vem do CSV nem do emissor, e o aviso chega só a «Precisa de atenção».
4. A deduplicação reconhece linhas iguais (data, valor e descrição) ou o
   identificador do banco; se o emissor mudar o texto, a linha parece nova. Um
   movimento já registado **à mão** é apenas assinalado como parecido.
5. Pagamento misto com cartão de crédito como segundo meio.
6. O estorno de um pagamento misto devolve só a parte do cartão alimentação; o resto, se for devolvido em dinheiro, [liga-se como reembolso](19-reembolsos.md).
7. Sem componentes de Storybook.
8. O saldo pode ficar negativo, também depois de anular um carregamento já gasto.
   O sistema mostra o valor em vez de bloquear
   ([ADR-0033](../decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md), decisão 2).

## Atualização e rollback

Migration `20261126110000_meal_benefit_cards`, aditiva (dois valores de enum e a
coluna `transactions.reversalOfId`). Fazer backup antes de atualizar: o
PostgreSQL não remove valores de enum, por isso voltar atrás é restaurar esse
backup. Sem a página nova, os dados antigos não mudam.
