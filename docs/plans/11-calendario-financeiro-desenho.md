# Calendário financeiro — desenho técnico

**Estado:** C1–C4 **implementados** a 26/11/2026 sob a
[extensão E2](00-roadmap.md#extensões-limitadas-de-26112026) (o Gate 6
continua fechado). C5, alertas antes do prazo, está feito na Inbox em forma de leitura (sem notificações nem gravação, ver [17](../operations/17-calendario-financeiro.md)). Estado real:
[17](../operations/17-calendario-financeiro.md). [Issue #28](https://github.com/guiazca/home-erp/issues/28).

## 1. Decisão central: eventos derivados são calculados, não copiados

Os eventos vindos de dados existentes são **calculados na leitura**. Só os eventos
manuais são guardados. Assim, mudar um vencimento na origem muda o calendário sem
sincronização, e não podem existir duplicados nem eventos órfãos. O calendário não
cria transações nem executa pagamentos.

Identidade estável: `<fonte>:<id da origem>`, ou `manual:<id>:<data nominal>` para
uma ocorrência. A data não faz parte da identidade de eventos derivados.

## 2. Fontes (verificadas no código a 26/11/2026)

| Fonte | Data | Pago quando | Armadilha |
| --- | --- | --- | --- |
| `card_statements` | `dueDate`; `closingDate` como informativo | `status = PAID`; parcial = `PARTIALLY_PAID` | `OVERDUE` não é atualizado automaticamente: derivar da data |
| `installments` | `dueDate` | segue a fatura | **Já estão no total da fatura:** mostrar como detalhe, nunca somar (mesma regra do dashboard) |
| `bills` | `dueDate` | Σ débitos ligados ≥ total ([16](../operations/16-contratos-e-auditoria.md)) | A coluna `bills.isPaid` existe e **nada a escreve**: não a usar |
| `expected_charges` | `dueDate` | `MATCHED`; `MISSING` e `DISMISSED` já existem | Uma recorrência paga por cartão acaba na fatura: não somar as duas |
| `recurring` + `contracts` | via `expected_charges` | — | Contrato sem recorrência não gera vencimento (o dia de cobrança não é conhecido) |
| `contracts` | `promoEndsOn`, `lockInUntil`, `endDate` | informativos | Nunca têm montante a pagar |
| Eventos manuais | do utilizador (IRS, IRPF, IUC, IMI, seguros) | marcado pelo utilizador | Sem datas fiscais pré-preenchidas nem inventadas |

## 3. Estados

| Estado | Regra |
| --- | --- |
| `FORECAST` previsto | ocorrência esperada, sem documento (cobrança esperada, evento manual com valor estimado) |
| `CONFIRMED` confirmado | existe documento com valor (fatura, fatura de cartão fechada) |
| `PARTIALLY_PAID` | pago em parte; o evento mostra o remanescente |
| `PAID` pago/concluído | prova na origem ou marcação manual. **A passagem da data nunca paga nada** |
| `OVERDUE` vencido | não pago e `dueDate < hoje` |
| `CANCELLED` | origem cancelada ou ocorrência manual cancelada |
| `INFO` | fecho de cartão, fim de desconto ou fidelização |

«Hoje» é a data civil no fuso do household (`households.timezone`). O código atual
usa a data UTC: perto da meia-noite, e sobretudo para utilizadores no Brasil, isso
muda o dia. O calendário tem de receber o «hoje» por parâmetro, calculado no fuso
certo, e testado com relógio controlado.

## 4. Datas

Datas civis (`date`), sem hora. Dia 29–31 num mês curto passa ao último dia
(`resolveDayInMonth`, já usado nas recorrências), mantendo o **dia nominal**: 31 jan
→ 28/29 fev → 31 mar. Um evento anual a 29/02 cai a 28/02 em anos comuns.

## 5. Eventos manuais (única persistência nova)

`calendar_events`: `householdId`, `title`, `kind` (TAX, INSURANCE, OTHER),
`description`, `startDate`, `frequency?`, `endDate?`, `amount?` + `currency?`
(ambos ou nenhum), `ownerMembershipId?`, `status`.
`calendar_event_occurrences`: só as ocorrências alteradas (`eventId`, `nominalDate`,
`movedTo?`, `status?`, `paidAt?`), com `@@unique([eventId, nominalDate])`. Remover é
cancelar, com auditoria. Um evento manual **não cria despesa**.

## 6. API proposta

| Rota | Descrição |
| --- | --- |
| `GET /calendar?from&to&source&status&ownerMembershipId` | eventos do intervalo (máx. 400 dias), totais **por moeda** apenas do que é saída de caixa |
| `POST /calendar/events`, `PATCH /calendar/events/:id` | eventos manuais |
| `PATCH /calendar/events/:id/occurrences/:date` | mover, concluir ou cancelar uma ocorrência |

Cada evento: `id`, `source`, `sourceRef` (para navegar à origem), `date`, `title`,
`status`, `amount?`, `outstanding?`, `currency?`, `countsInTotal`, `holder?`.

## 7. Critérios de aceitação

1. Fatura criada aparece sem outra ação.
2. Mudar o vencimento move o evento; continua a haver um só.
3. Pagamento parcial mantém o remanescente; quitação passa a pago.
4. Cancelar a recorrência deixa de gerar ocorrências futuras; o passado fica.
5. Fatura de cartão + parcelas não contam duas vezes; EUR e BRL não se somam.
6. 31 de janeiro, fevereiro bissexto e passagem de ano, com relógio controlado.
7. IRS anual manual é editável e não cria despesa.
8. Household B recebe 404 e nunca vê eventos de A.
9. Desligar o módulo não altera o financeiro (exigência do Gate 6).

## 8. Incrementos

| # | Entrega | Migration |
| --- | --- | --- |
| C1 | Função pura de agregação e estados + testes de datas | não |
| C2 | `GET /calendar` só de leitura sobre as fontes existentes + agenda em lista | não |
| C3 | Vista mensal, filtros e navegação à origem | não |
| C4 | Eventos manuais pontuais e recorrentes | sim, aditiva |
| C5 | Alertas antes do prazo na Financial Inbox, sem repetição | a avaliar |

## 9. Decisões do proprietário

1. Abrir o Gate 6, **ou** autorizar C1–C3 como vista de leitura do financeiro
   (Gate 5, dashboard). Sem uma das duas, nada se implementa.
2. Titular nos eventos antes de existirem convites e perfis ([12](12-perfis-e-estrutura-familiar-proposta.md))?
3. Antecedência dos alertas (C5).
