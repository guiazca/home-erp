# Cartões alimentação/refeição

**Estado:** implementado e testado com dados sintéticos em desenvolvimento
(26/11/2026), [issue #24](https://github.com/guiazca/home-erp/issues/24). **Não
instalado em produção nem usado com dados reais.** Modelo e questões em aberto:
[ADR-0017](../decisions/ADR-0017-meal-benefit-cards.md) (estado «Proposto»).

## O que existe

| Área | Comportamento |
| --- | --- |
| Cadastro | Vários cartões por household: nome, emissor, últimos 4 dígitos, titular (membro) ou partilhado, país, moeda, saldo inicial. Editar, arquivar, reativar, com auditoria. Nunca número completo nem PIN (a API recusa) |
| Carregamento | Registo manual do carregamento confirmado (`BENEFIT_LOAD`). Não é receita nem despesa em nenhum relatório |
| Previsão | Valor e dia mensais opcionais; o ecrã compara previsto com recebido no mês. A previsão não cria movimentos nem compromissos |
| Compra | Despesa normal, com categoria; entra uma vez em relatórios e orçamentos |
| Pagamento misto | Uma compra, cartão + conta bancária ou dinheiro na mesma moeda. As vistas por titular repartem-na |
| Estorno | Parcial ou total, ligado à compra, limitado ao que o cartão pagou; na data do estorno |
| Anulação | Movimento registado por engano fica no histórico como anulado. Compra com estornos ativos não se anula nem se recategoriza |
| Idempotência | Carregamento, compra e estorno aceitam `idempotencyKey`; a interface envia sempre uma por formulário. A mesma chave com dados diferentes é recusada (409) |
| Saldos | Separados do banco no dashboard, nos totais, no relatório de saldos e no património líquido |
| Regras | Sem receitas, sem saída por transferência, sem pagamento de faturas de cartão de crédito, fora do emparelhamento. Carregar do próprio banco é uma transferência normal |

Ecrã `/beneficios`. API `/api/v1/benefit-cards` (`GET`, `POST`, `PATCH /:id`,
`POST /:id/archive|reactivate`, `GET /:id/movements`, `POST /:id/top-ups`,
`POST /:id/purchases`, `POST /:id/purchases/:txId/reversals`). A anulação usa
`DELETE /transactions/:id`.

## Casos de aceitação da issue #24

| # | Caso | Evidência |
| --- | --- | --- |
| 1 | €120 + €250 = €370 em benefícios, separados do banco | Integração PostgreSQL |
| 2 | Carregamento de €180 sem receita bancária | Integração e smoke HTTP |
| 3 | Compra de €65 (€40 + €25) conta €65 uma vez | Integração, smoke HTTP e browser |
| 4 | Estorno de €15 corrige saldo e despesa, com histórico | Integração, smoke HTTP e browser |
| 5 | Repetição não duplica | **Só para registo manual** (chave de idempotência, incluindo concorrência). A importação de extratos de benefícios **não existe** |
| 6 | Titulares e households sem fuga de dados | Isolamento entre households testado (404). **Não há permissões por titular** |

## Evidência de 26/11/2026

- `apps/api/test/integration/benefit-cards.itest.ts` (21) e os casos de `review-findings.itest.ts`, em PostgreSQL 17,
  incluindo concorrência (estornos, chave repetida, categoria de sistema,
  cancelamento contra estorno) e atomicidade com falha forçada.
- `scripts/smoke-test-benefit-cards.mjs`: 39 verificações HTTP com dois households.
- Browser (Chrome headless, 1280 px e 390 px): 13 passos, sem exceções de
  JavaScript e sem scroll horizontal da página.

## Lacunas

1. **Segundo titular:** o titular tem de ser membro do household e ainda não há
   convites ([#7](https://github.com/guiazca/home-erp/issues/7)); um registo novo
   cria outro household. Hoje só é possível ter um titular identificado. Os
   cartões da outra pessoa ficam «Partilhados», com o nome no próprio cartão.
2. **Permissões por titular:** todos os membros veem todos os cartões. Depende da
   decisão sobre visibilidade dentro do household.
3. Importação CSV/PDF, validade/expiração, alertas, integração com emissores.
4. Pagamento misto com cartão de crédito como segundo meio.
5. O estorno de um pagamento misto devolve só a parte do cartão alimentação; a
   parte bancária depende do [desenho de reembolsos](../plans/10-reembolsos-desenho.md),
   por aprovar.
6. Sem componentes de Storybook (a biblioteca não existe).

## Atualização e rollback

Migration `20261126110000_meal_benefit_cards`, aditiva (dois valores de enum e a
coluna `transactions.reversalOfId`). Fazer backup antes de atualizar: o
PostgreSQL não remove valores de enum, por isso voltar atrás é restaurar esse
backup. Sem a página nova, os dados antigos não mudam.
